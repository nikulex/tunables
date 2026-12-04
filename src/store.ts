import { randomUUID } from 'node:crypto'
import { open, readFile, rename, unlink } from 'node:fs/promises'

/** The whole settings as one JSON object, nested the way the schema is. */
export type Data = { [key: string]: unknown }

export interface Store {
  /** What is saved; undefined when nothing is yet. */
  load(): Promise<Data | undefined>
  save(data: Data): Promise<void>
}

export function memoryStore(initial?: Data): Store {
  let saved = initial === undefined ? undefined : JSON.stringify(initial)
  return {
    async load() {
      return saved === undefined ? undefined : (JSON.parse(saved) as Data)
    },
    async save(data) {
      saved = JSON.stringify(data)
    },
  }
}

/** A JSON file, written atomically; for one instance. The layout is that of the file store of gotunables. */
export function fileStore(path: string): Store {
  return {
    async load() {
      let text: string
      try {
        text = await readFile(path, 'utf8')
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw e
      }
      return text.trim() ? (JSON.parse(text) as Data) : undefined
    },
    async save(data) {
      const temporary = `${path}.tmp-${randomUUID()}`
      try {
        const file = await open(temporary, 'wx', 0o600)
        try {
          await file.writeFile(`${JSON.stringify(data, null, 2)}\n`)
          await file.sync()
        } finally {
          await file.close()
        }
        await rename(temporary, path)
      } catch (e) {
        await unlink(temporary).catch((u: NodeJS.ErrnoException) => {
          if (u.code !== 'ENOENT') throw new AggregateError([e, u], 'tunables: cannot save')
        })
        throw e
      }
    },
  }
}
