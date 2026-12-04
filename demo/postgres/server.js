// One instance of an app that keeps its settings in Postgres. Every instance is started by hand: see README.md.
import { createServer } from 'node:http'
import pg from 'pg'
import { createTunables, t } from '@nikulex/tunables'
import { pgStore } from '@nikulex/tunables/pg'

if (!process.env.DATABASE_URL) throw new Error('set DATABASE_URL')
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000 })
pool.on('error', e => console.warn('postgres:', e.message)) // without a listener a lost connection ends the process

const port = Number(process.env.PORT || 6881)
const settings = await createTunables({
  name: `Instance ${port}`,
  store: pgStore(pool, 'tunables-demo'),
  schema: {
    title: t.string({ default: 'Shop' }),
    max_items: t.int({ default: 10, min: 1, max: 100, ui: 'slider' }),
    open: t.bool({ default: true }),
  },
})
settings.onChange(values => console.log(values))

createServer(settings.nodeHandler()).listen(port, '127.0.0.1', () => console.log(`instance: http://127.0.0.1:${port}/`))
