// An app that does not host the settings page: it serves only their API, the page is in tuneboard.
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTunables, fileStore, t } from '@nikulex/tunables'

const token = process.env.TUNEBOARD_TOKEN
if (!token) throw new Error('set TUNEBOARD_TOKEN, the same that tuneboard is given')

const settings = await createTunables({
  name: 'Shop on TypeScript',
  description: 'An app without a settings page of its own',
  token,
  store: fileStore(join(tmpdir(), 'tunables-tuneboardsource.json')),
  schema: {
    title: t.string({ default: 'Shop' }),
    max_items: t.int({ default: 10, min: 1, max: 100, ui: 'slider' }),
    open: t.bool({ default: true }),
  },
})
settings.onChange(values => console.log(values))

const port = Number(process.env.PORT || 6871)
createServer(settings.nodeHandler({ basePath: '/tunables', page: false }))
  .listen(port, '127.0.0.1', () => console.log(`settings API: http://127.0.0.1:${port}/tunables`))
