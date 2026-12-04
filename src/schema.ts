/** The most items a list or a set may hold. */
const MAX_ITEMS = 1000
/** How many levels of groups a schema may have (the page draws 3 levels of headings). */
const MAX_DEPTH = 3

export type Kind = 'bool' | 'int' | 'float' | 'string' | 'enum' | 'list' | 'set'

/** A value that is not allowed for its setting; the message is for a person. */
export class InvalidValue extends Error {}

export interface Common<T> {
  name?: string
  desc?: string
  default?: T
}

export interface NumberOptions extends Common<number> {
  min?: number
  max?: number
  ui?: 'counter' | 'slider' | 'input'
}

export interface CollectionOptions<T> extends Common<readonly T[]> {
  minLength?: number
  maxLength?: number
}

export interface Field<T> {
  readonly node: 'field'
  readonly kind: Kind
  readonly ui: string
  readonly name?: string
  readonly desc?: string
  readonly default: T
  readonly values?: readonly string[]
  readonly min?: number
  readonly max?: number
  readonly precision?: number
  readonly item?: Field<unknown>
  readonly minLength?: number
  readonly maxLength?: number
  /** Checks a value and gives it in its canonical form; throws InvalidValue. */
  parse(value: unknown): T
}

export interface Group<S extends Shape> {
  readonly node: 'group'
  readonly name?: string
  readonly desc?: string
  readonly collapsed?: boolean
  readonly shape: S
}

export type Shape = { readonly [key: string]: Field<unknown> | Group<Shape> }

/** The values of a schema, as the program reads them. */
export type Values<S extends Shape> = {
  readonly [K in keyof S]: S[K] extends Field<infer T> ? T : S[K] extends Group<infer G> ? Values<G> : never
}

type Spec<T> = Omit<Field<T>, 'node' | 'parse' | 'default'> & { default: T; check(value: unknown): T }

function field<T>({ check, ...spec }: Spec<T>): Field<T> {
  const f: Field<T> = { ...spec, node: 'field', parse: check }
  try {
    return { ...f, default: check(spec.default) }
  } catch (e) {
    throw new Error(`tunables: default ${JSON.stringify(spec.default)}: ${(e as Error).message}`)
  }
}

function number(kind: 'int' | 'float', o: NumberOptions & { precision?: number }): Field<number> {
  return field<number>({
    kind, ui: o.ui ?? 'counter', name: o.name, desc: o.desc, min: o.min, max: o.max, precision: o.precision,
    default: o.default ?? 0,
    check(v) {
      if (typeof v !== 'number' || !Number.isFinite(v) || (kind === 'int' && !Number.isSafeInteger(v))) {
        throw new InvalidValue(`expected ${kind}`)
      }
      if (o.min !== undefined && v < o.min) throw new InvalidValue(`${v} is below the minimum ${o.min}`)
      if (o.max !== undefined && v > o.max) throw new InvalidValue(`${v} is above the maximum ${o.max}`)
      return v
    },
  })
}

function collection<T>(kind: 'list' | 'set', item: Field<T>, o: CollectionOptions<T>): Field<readonly T[]> {
  return field<readonly T[]>({
    kind, ui: 'chips', name: o.name, desc: o.desc, item, minLength: o.minLength, maxLength: o.maxLength,
    default: o.default ?? [],
    check(v) {
      if (!Array.isArray(v)) throw new InvalidValue(`expected a list of ${item.kind}`)
      if (v.length > MAX_ITEMS) throw new InvalidValue(`at most ${MAX_ITEMS} items`)
      let out = v.map((x, i) => {
        try {
          return item.parse(x)
        } catch (e) {
          if (e instanceof InvalidValue) throw new InvalidValue(`item ${i + 1}: ${e.message}`)
          throw e
        }
      })
      if (kind === 'set') {
        out = [...new Set(out)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      }
      if (o.minLength !== undefined && out.length < o.minLength) {
        throw new InvalidValue(`needs at least ${o.minLength} items, got ${out.length}`)
      }
      if (o.maxLength !== undefined && out.length > o.maxLength) {
        throw new InvalidValue(`at most ${o.maxLength} items, got ${out.length}`)
      }
      return Object.freeze(out)
    },
  })
}

/** What the settings of an app are made of. */
export const t = {
  bool(o: Common<boolean> & { ui?: 'switch' | 'checkbox' } = {}): Field<boolean> {
    return field<boolean>({
      kind: 'bool', ui: o.ui ?? 'switch', name: o.name, desc: o.desc, default: o.default ?? false,
      check(v) {
        if (typeof v !== 'boolean') throw new InvalidValue('expected bool')
        return v
      },
    })
  },
  string(o: Common<string> & { ui?: 'input' | 'textarea' } = {}): Field<string> {
    return field<string>({
      kind: 'string', ui: o.ui ?? 'input', name: o.name, desc: o.desc, default: o.default ?? '',
      check(v) {
        if (typeof v !== 'string') throw new InvalidValue('expected string')
        return v
      },
    })
  },
  int(o: NumberOptions = {}): Field<number> {
    return number('int', o)
  },
  float(o: NumberOptions & { precision?: number } = {}): Field<number> {
    return number('float', o)
  },
  enum<const V extends string>(values: readonly [V, ...V[]], o: Common<NoInfer<V>> & { ui?: 'select' | 'buttons' } = {}): Field<V> {
    return field<V>({
      kind: 'enum', ui: o.ui ?? 'select', name: o.name, desc: o.desc, values, default: o.default ?? values[0],
      check(v) {
        if (typeof v !== 'string') throw new InvalidValue('expected enum')
        if (!(values as readonly string[]).includes(v)) throw new InvalidValue(`"${v}" is not one of ${values.join(', ')}`)
        return v as V
      },
    })
  },
  /** Items in the order given, repeats kept. */
  list<T>(item: Field<T>, o: CollectionOptions<NoInfer<T>> = {}): Field<readonly T[]> {
    return collection('list', item, o)
  },
  /** Items without repeats, kept sorted. */
  set<T>(item: Field<T>, o: CollectionOptions<NoInfer<T>> = {}): Field<readonly T[]> {
    return collection('set', item, o)
  },
  group<S extends Shape>(shape: S, o: { name?: string; desc?: string; collapsed?: boolean } = {}): Group<S> {
    return { node: 'group', shape, ...o }
  },
}

export interface Leaf {
  key: string
  path: string[]
  name: string
  field: Field<unknown>
}

export interface Heading {
  key: string
  name: string
  desc?: string
  collapsed?: boolean
}

/** "max_items" and "maxItems" -> "Max items". */
function humanize(s: string): string {
  const words = s.replace(/([a-z0-9])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`).replace(/[_-]/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The fields and groups of a schema, in the order they are declared. */
export function walk(shape: Shape): { leaves: Leaf[]; groups: Heading[] } {
  const leaves: Leaf[] = []
  const groups: Heading[] = []
  const visit = (s: Shape, path: string[]) => {
    for (const [k, node] of Object.entries(s)) {
      if (!/^[A-Za-z0-9_-]+$/.test(k) || k === '__proto__') throw new Error(`tunables: "${k}" cannot be a key`)
      const at = [...path, k]
      const key = at.join('.')
      if (node.node === 'group') {
        if (at.length > MAX_DEPTH) throw new Error(`tunables: ${key}: groups nest deeper than ${MAX_DEPTH} levels`)
        groups.push({ key, name: node.name ?? humanize(k), desc: node.desc, collapsed: node.collapsed })
        visit(node.shape, at)
      } else {
        leaves.push({ key, path: at, name: node.name ?? humanize(k), field: node })
      }
    }
  }
  visit(shape, [])
  return { leaves, groups }
}
