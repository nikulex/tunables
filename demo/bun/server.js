// Served by Bun: the handler takes web requests as they are.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTunables, fileStore, t } from '@nikulex/tunables'

const settings = await createTunables({
  name: 'Shop on Bun',
  store: fileStore(join(tmpdir(), 'tunables-bun.json')),
  schema: {
    greeting: t.string({ default: 'Hello' }),
  },
})
const handle = settings.handler({ basePath: '/tunables' })

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(process.env.PORT || 6872),
  fetch(request) {
    return new URL(request.url).pathname.startsWith('/tunables') ? handle(request) : new Response(settings.get().greeting)
  },
})
console.log(`app: ${server.url}  settings: ${server.url}tunables/`)
