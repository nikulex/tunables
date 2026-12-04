// Takes the settings page of a release of tuneboard into page/ and writes down which it is:
//   npm run fetch-page v0.1.1
//   npm run fetch-page ../tuneboard/embed/index.html     # a file, to try a change out: the tests fail until a tag is taken
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const from = process.argv[2]
if (!from) throw new Error('give a tag of tuneboard (vX.Y.Z) or a file')
let page, version = 'local'
if (/^v\d+\.\d+\.\d+$/.test(from)) {
  version = from
  const res = await fetch(`https://raw.githubusercontent.com/nikulex/tuneboard/refs/tags/${from}/embed/index.html`, { signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`GitHub answers ${res.status}`)
  page = Buffer.from(await res.arrayBuffer())
} else {
  page = await readFile(from)
}
await writeFile('page/index.html', page)
await writeFile('page/version.json', `${JSON.stringify({ version, sha256: createHash('sha256').update(page).digest('hex') }, null, 2)}\n`)
console.log(`page of ${version}`)
