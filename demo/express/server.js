// Mounted in Express, beside the routes of the app.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { createTunables, fileStore, t } from '@nikulex/tunables'

const settings = await createTunables({
  name: 'Shop on Express',
  store: fileStore(join(tmpdir(), 'tunables-express.json')),
  schema: {
    greeting: t.string({ default: 'Hello' }),
  },
})

const app = express()
// before any body parser: the handler reads the body itself. basePath is where it is mounted.
app.use('/tunables', settings.nodeHandler({ basePath: '/tunables' }))
app.get('/', (request, response) => response.send(settings.get().greeting))

const port = Number(process.env.PORT || 6873)
app.listen(port, '127.0.0.1', () => console.log(`app: http://127.0.0.1:${port}/  settings: http://127.0.0.1:${port}/tunables/`))
