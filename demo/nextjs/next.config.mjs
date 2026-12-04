import { fileURLToPath } from 'node:url'

/** @type {import('next').NextConfig} */
export default {
  // only for this demo: it takes the library from the folder two levels up
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
  // the settings page asks with relative addresses: its own has to keep the slash at the end
  skipTrailingSlashRedirect: true,
  agentRules: false,
  // the library reads its page from its own directory: it is not to be bundled
  serverExternalPackages: ['@nikulex/tunables'],
}
