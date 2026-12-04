import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTunables, fileStore, t } from '@nikulex/tunables'

// one for the process: Next loads modules anew for every route, and while developing after every edit
export const settings = await (globalThis.demoSettings ??= createTunables({
  name: 'Shop on Next.js',
  store: fileStore(join(tmpdir(), 'tunables-nextjs.json')),
  schema: {
    greeting: t.string({ default: 'Hello' }),
    dark: t.bool({ name: 'Dark theme' }),
  },
}))
