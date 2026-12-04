import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Shape } from './schema.js'
import type { Tunables } from './tunables.js'

export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https: data:",
  'X-Content-Type-Options': 'nosniff',
}

let page: Promise<string> | undefined

// a path and not a URL object: that of a bundled server (next dev) is not the one node:fs knows
const file = () => join(dirname(fileURLToPath(import.meta.url)), '..', 'page', 'index.html')

const load = () => (page ??= readFile(file(), 'utf8').catch(e => {
  page = undefined
  throw e
}))

const escape = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** The page with the name, the description and the values already in it (PROTOCOL.md of tuneboard). With a token it
 * is served bare: it is public, the values are not. */
export async function renderPage<S extends Shape>(tunables: Tunables<S>): Promise<string> {
  let html = await load()
  if (tunables.token) return html
  const boot = JSON.stringify({ meta: tunables.meta(), schema: tunables.schema(), items: {}, tag: tunables.tag() })
    .replace(/[<>&]/g, c => `\\u00${c.charCodeAt(0).toString(16)}`)
  const name = escape(tunables.name)
  const places: [string, string][] = [
    ['<title>tunables</title>', `<title>${name} · tunables</title>`],
    ['<span class="bar-title" id="name">tunables</span>', `<span class="bar-title" id="name">${name}</span>`],
    ['<h1 class="hero-title" id="heroName">tunables</h1>', `<h1 class="hero-title" id="heroName">${name}</h1>`],
    ['<p class="hero-desc" id="desc"></p>', `<p class="hero-desc" id="desc">${escape(tunables.description.trim())}</p>`],
    ['<script type="application/json" id="boot">null</script>', `<script type="application/json" id="boot">${boot}</script>`],
  ]
  for (const [place, filled] of places) html = html.replace(place, () => filled)
  return html
}
