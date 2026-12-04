import { randomUUID } from 'node:crypto'
import { wait } from './backoff.js'
import type { Data, Store } from './store.js'

/** What is used of a Pool of the package pg. */
export interface PgPool {
  connect(): Promise<PgClient>
}

export interface PgClient {
  query(text: string, values?: unknown[]): Promise<{ rows: any[] }>
  on(event: string, listener: (argument?: any) => void): unknown
  removeListener(event: string, listener: (argument?: any) => void): unknown
  release(destroy?: boolean): void
}

/** Creates the table; run on first use, or in a migration if the role cannot create schemas. */
export const SCHEMA = `CREATE SCHEMA IF NOT EXISTS tunables;
CREATE TABLE IF NOT EXISTS tunables.settings (
	name       text        PRIMARY KEY,
	value      jsonb       NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);`

const CHANNEL = 'tunables' // the payload is "<name>|<id of the store that wrote>"

/** The settings in a row of Postgres; instances follow each other at once (LISTEN/NOTIFY). The table, the lock and
 * the notifications are those of store/pg of gotunables. The listener keeps one connection of the pool. */
export function pgStore(pool: PgPool, name: string, { warn = (m: string, e?: unknown) => console.warn(`tunables: ${m}`, e) } = {}): Store {
  const id = randomUUID()
  let ready: Promise<void> | undefined

  /** Runs on a connection of its own; one that failed is not given back to the pool. */
  async function using<R>(job: (client: PgClient) => Promise<R>): Promise<R> {
    const client = await pool.connect()
    // an error of the connection also fails the query; without a listener it would end the process
    const ignore = () => {}
    client.on('error', ignore)
    let broken = false
    try {
      return await job(client)
    } catch (e) {
      broken = true
      throw e
    } finally {
      client.removeListener('error', ignore)
      client.release(broken)
    }
  }

  async function transaction<R>(client: PgClient, lock: string, job: () => Promise<R>): Promise<R> {
    await client.query('BEGIN')
    try {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lock])
      const result = await job()
      await client.query('COMMIT')
      return result
    } catch (e) {
      try {
        await client.query('ROLLBACK')
      } catch (r) {
        throw new AggregateError([e, r], 'tunables: cannot roll back')
      }
      throw e
    }
  }

  const ensure = () => (ready ??= using(c => transaction(c, 'tunables:schema', async () => void (await c.query(SCHEMA)))).catch(e => {
    ready = undefined
    throw e
  }))

  async function read(client: PgClient): Promise<Data | undefined> {
    const { rows } = await client.query('SELECT value FROM tunables.settings WHERE name = $1', [name])
    return rows[0]?.value
  }

  // one statement, so the notification is part of the same transaction as the write
  const write = (client: PgClient, data: Data) => client.query(
    `WITH up AS (
       INSERT INTO tunables.settings (name, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
       RETURNING name)
     SELECT pg_notify('${CHANNEL}', $3) FROM up`,
    [name, JSON.stringify(data), `${name}|${id}`])

  return {
    async load() {
      await ensure()
      return using(read)
    },
    async save(data) {
      await ensure()
      await using(c => write(c, data))
    },
    async update(change) {
      await ensure()
      // a lock on the name and not on the row: there is no row before the first change
      await using(c => transaction(c, `tunables:${name}`, async () => void (await write(c, change(await read(c))))))
    },
    async watch(onChange) {
      let stopped = false
      let drop: (() => void) | undefined
      let timer: NodeJS.Timeout | undefined
      let attempt = 0

      async function listen() {
        const client = await pool.connect()
        let released = false
        const release = () => {
          if (released) return
          released = true
          client.release(true) // not back into the pool: it listens
        }
        const lost = (e?: unknown) => {
          if (released || stopped) return
          release()
          warn('pg: the listener is lost, starting again', e)
          again()
        }
        client.on('error', lost)
        client.on('end', lost)
        client.on('notification', (n: { payload?: string }) => {
          if (n.payload?.startsWith(`${name}|`) && n.payload !== `${name}|${id}`) onChange()
        })
        try {
          await client.query(`LISTEN ${CHANNEL}`)
        } catch (e) {
          release()
          throw e
        }
        if (stopped) return release()
        drop = release
      }

      function again() {
        timer = setTimeout(() => {
          listen().then(() => {
            attempt = 0
            onChange() // something may have been missed
          }, e => {
            if (stopped) return
            warn('pg: cannot listen yet', e)
            again()
          })
        }, wait(attempt++))
      }

      await listen()
      return async () => {
        stopped = true
        clearTimeout(timer)
        drop?.()
      }
    },
  }
}
