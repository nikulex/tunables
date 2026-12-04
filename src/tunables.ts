import { createHash, randomBytes } from 'node:crypto'
import { InvalidValue, walk, type Leaf, type Shape, type Values } from './schema.js'
import { memoryStore, type Data, type Store } from './store.js'
import { handler, nodeHandler, type HandlerOptions, type NodeHandler } from './http.js'

export interface Options<S extends Shape> {
  schema: S
  /** Shown on the page; tuneboard names the source after it. */
  name?: string
  description?: string
  /** Where the settings are kept (default: in memory, lost on restart). */
  store?: Store
  /** When set, the API asks for it (Authorization: Bearer). */
  token?: string
  /** Where problems that are not thrown go (default: console.warn). */
  warn?: (message: string, error?: unknown) => void
}

export class UnknownKey extends Error {}
/** A change was made over a revision of the setting that is not the current one. */
export class Changed extends Error {}

export interface FieldInfo {
  key: string
  name: string
  type: string
  item?: string
  ui: string
  precision?: number
  desc?: string
  default: unknown
  value: unknown
  modified: boolean
  /** Of the value: a change may name it, to be refused when the setting is another by then. */
  rev: string
  enum?: readonly string[]
  min?: number
  max?: number
  minlen?: number
  maxlen?: number
}

const revOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value) ?? '').digest('hex').slice(0, 16)

const isObject = (v: unknown): v is Data => typeof v === 'object' && v !== null && !Array.isArray(v)

function read(data: unknown, path: string[]): unknown {
  for (const k of path) {
    if (!isObject(data) || !Object.hasOwn(data, k)) return undefined
    data = data[k]
  }
  return data
}

function write(data: Data, path: string[], value: unknown): void {
  for (const k of path.slice(0, -1)) {
    if (!Object.hasOwn(data, k) || !isObject(data[k])) data[k] = {}
    data = data[k] as Data
  }
  data[path[path.length - 1]!] = value
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export class Tunables<S extends Shape> {
  readonly name: string
  readonly description: string
  readonly token: string
  readonly warn: (message: string, error?: unknown) => void

  readonly #store: Store
  readonly #leaves: Leaf[]
  readonly #byKey: Map<string, Leaf>
  readonly #groups
  readonly #nonce = randomBytes(6).toString('hex')
  readonly #listeners = new Set<(values: Values<S>) => void>()
  #current = new Map<string, unknown>()
  #values!: Values<S>
  #version = 0
  #queue: Promise<unknown> = Promise.resolve()
  #stop?: () => Promise<void>

  /** Use createTunables: the settings have to be loaded first. */
  constructor(options: Options<S>) {
    const { leaves, groups } = walk(options.schema)
    this.#leaves = leaves
    this.#groups = groups
    this.#byKey = new Map(leaves.map(l => [l.key, l]))
    this.#store = options.store ?? memoryStore()
    this.name = options.name ?? 'tunables'
    this.description = options.description ?? ''
    this.token = options.token ?? ''
    this.warn = options.warn ?? ((message, error) => console.warn(`tunables: ${message}`, error ?? ''))
    this.#publish(new Map(leaves.map(l => [l.key, l.field.default])))
  }

  /** The settings as they are now: a frozen object, a new one after every change. */
  get(): Values<S> {
    return this.#values
  }

  /** Changes a setting by its key ("checkout.color") and saves it; throws UnknownKey or InvalidValue. With rev (see
   * info) the change is made only over that revision, else Changed is thrown. */
  async set(key: string, value: unknown, { rev }: { rev?: string } = {}): Promise<void> {
    const leaf = this.#leaf(key)
    await this.#change(leaf, leaf.field.parse(value), rev)
  }

  /** Puts a setting back to its default. */
  async reset(key: string): Promise<void> {
    const leaf = this.#leaf(key)
    await this.#change(leaf, leaf.field.default)
  }

  /** Reads the store again, e.g. after the saved settings were changed by something else. */
  reload(): Promise<void> {
    return this.#serial(async () => this.#publish(this.#accept(await this.#store.load())))
  }

  /** Follows the changes of the other instances, if the store tells of them, and reads what is saved. The watching
   * starts first, so that a change that lands in between is not missed. */
  async start(): Promise<void> {
    this.#stop = await this.#store.watch?.(() => {
      this.reload().catch(e => this.warn('cannot read the settings after a change, keeping the current ones', e))
    })
    try {
      await this.reload()
    } catch (e) {
      await this.close()
      throw e
    }
  }

  /** Stops following the other instances. get keeps working. */
  async close(): Promise<void> {
    const stop = this.#stop
    this.#stop = undefined
    await stop?.()
  }

  /** Calls listener after every change; the result stops it. */
  onChange(listener: (values: Values<S>) => void): () => void {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  /** The page and the API as a handler of web requests (Next.js, Bun, Deno, Hono). */
  handler(options?: HandlerOptions): (request: Request) => Promise<Response> {
    return handler(this, options)
  }

  /** The same for node:http and what is built on it (Express). */
  nodeHandler(options?: HandlerOptions): NodeHandler {
    return nodeHandler(this.handler(options))
  }

  meta() {
    return { name: this.name, description: this.description, protocol: 1 }
  }

  schema() {
    return {
      groups: this.#groups.map(g => ({ key: g.key, name: g.name, desc: g.desc, collapsed: g.collapsed })),
      fields: this.#leaves.map(l => this.info(l.key)),
      groupSets: [] as never[],
    }
  }

  info(key: string): FieldInfo {
    const { field, name } = this.#leaf(key)
    const of = field.item ?? field
    const value = this.#current.get(key)
    return {
      key, name, type: field.kind, item: field.item?.kind, ui: field.ui, precision: of.precision, desc: field.desc,
      default: field.default, value, modified: !same(value, field.default), enum: of.values, min: of.min, max: of.max,
      minlen: field.minLength, maxlen: field.maxLength, rev: revOf(value),
    }
  }

  /** Changes with every change of the settings, and with every start. */
  tag(): string {
    return `"${this.#nonce}-${this.#version}"`
  }

  #leaf(key: string): Leaf {
    const leaf = this.#byKey.get(key)
    if (!leaf) throw new UnknownKey(`unknown key: "${key}"`)
    return leaf
  }

  /** Changes happen one at a time. */
  #serial<R>(job: () => Promise<R>): Promise<R> {
    const done = this.#queue.then(job)
    this.#queue = done.catch(() => {}) // the failure goes to whoever asked, the next one still runs
    return done
  }

  /** Applied to what is saved now, so that what others changed stays, and a key this schema does not have too.
   * Published once it is saved. */
  #change(leaf: Leaf, value: unknown, rev?: string): Promise<void> {
    return this.#serial(async () => {
      let next!: Map<string, unknown>
      let newer: Map<string, unknown> | undefined
      const apply = (saved: Data | undefined) => {
        const data = saved ?? {}
        next = this.#accept(data)
        newer = undefined
        if (rev && revOf(next.get(leaf.key)) !== rev) {
          newer = next
          throw new Changed('it was changed in the meantime')
        }
        next.set(leaf.key, value)
        for (const l of this.#leaves) write(data, l.path, next.get(l.key))
        return data
      }
      try {
        if (this.#store.update) await this.#store.update(apply)
        else await this.#store.save(apply(await this.#store.load()))
      } catch (e) {
        // what another instance saved, which this one may not know of yet: the next read has it
        if (e instanceof Changed && newer) this.#publish(newer)
        throw e
      }
      this.#publish(next)
    })
  }

  /** The saved values over the defaults; one that is not allowed falls back to its default. */
  #accept(data: Data | undefined): Map<string, unknown> {
    return new Map(this.#leaves.map(({ key, path, field }) => {
      const saved = read(data, path)
      if (saved === undefined || saved === null) return [key, field.default]
      try {
        return [key, field.parse(saved)]
      } catch (e) {
        if (!(e instanceof InvalidValue)) throw e
        this.warn(`saved value of ${key} is invalid, using the default`, e.message)
        return [key, field.default]
      }
    }))
  }

  #publish(next: Map<string, unknown>): void {
    if (this.#values && this.#leaves.every(l => same(this.#current.get(l.key), next.get(l.key)))) return
    const values: Data = {}
    for (const g of this.#groups) write(values, g.key.split('.'), {})
    for (const l of this.#leaves) write(values, l.path, next.get(l.key))
    const freeze = (o: Data): Data => {
      for (const v of Object.values(o)) if (isObject(v)) freeze(v)
      return Object.freeze(o)
    }
    const first = !this.#values
    this.#current = next
    this.#values = freeze(values) as Values<S>
    this.#version++
    if (first) return
    for (const listener of this.#listeners) {
      try {
        listener(this.#values)
      } catch (e) {
        this.warn('a listener of onChange failed', e)
      }
    }
  }
}

/** The settings of an app: the schema, what is saved of it, and the page to change them. */
export async function createTunables<const S extends Shape>(options: Options<S>): Promise<Tunables<S>> {
  const tunables = new Tunables(options)
  await tunables.start()
  return tunables
}
