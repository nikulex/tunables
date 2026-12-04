// A store of your own: the settings in a row of SQLite (node:sqlite). A store is load() and save().
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createTunables, t } from '@nikulex/tunables'

function sqliteStore(db, name) {
  db.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const select = db.prepare('SELECT value FROM settings WHERE name = ?')
  const upsert = db.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value')
  return {
    async load() {
      const row = select.get(name)
      return row && JSON.parse(row.value)
    },
    async save(data) {
      upsert.run(name, JSON.stringify(data))
    },
  }
}

const db = new DatabaseSync(process.env.DATABASE || join(tmpdir(), 'tunables-store.db'))
const settings = await createTunables({
  name: 'Shop in SQLite',
  store: sqliteStore(db, 'shop'),
  schema: {
    title: t.string({ default: 'Shop' }),
    max_items: t.int({ default: 10, min: 1, max: 100 }),
  },
})

const port = Number(process.env.PORT || 6875)
createServer(settings.nodeHandler()).listen(port, '127.0.0.1', () => console.log(`settings: http://127.0.0.1:${port}/`))
