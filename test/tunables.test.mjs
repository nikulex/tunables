import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createTunables, fileStore, memoryStore, t } from '../dist/index.js'

const schema = {
  title: t.string({ default: 'Shop' }),
  max_items: t.int({ default: 10, min: 1, max: 100 }),
  checkout: t.group({
    color: t.enum(['blue', 'red']),
    admins: t.set(t.int(), { maxLength: 3 }),
    origins: t.list(t.string(), { default: ['b', 'a'] }),
  }),
}
const quiet = () => {}

test('defaults, changes and resets', async () => {
  const s = await createTunables({ schema })
  assert.deepEqual(s.get(), { title: 'Shop', max_items: 10, checkout: { color: 'blue', admins: [], origins: ['b', 'a'] } })
  const seen = []
  s.onChange(v => seen.push(v.max_items))
  const before = s.get()
  await s.set('max_items', 20)
  await s.set('checkout.admins', [3, 1, 3])
  assert.equal(before.max_items, 10)
  assert.deepEqual(s.get().checkout.admins, [1, 3])
  await s.reset('max_items')
  assert.deepEqual(seen, [20, 20, 10])
  assert.throws(() => { s.get().checkout.color = 'red' }, TypeError)
})

test('a value that is not allowed changes nothing', async () => {
  const s = await createTunables({ schema })
  for (const [key, value, message] of [
    ['max_items', 500, /above the maximum 100/], ['max_items', 1.5, /expected int/], ['max_items', '5', /expected int/],
    ['checkout.color', 'green', /not one of/], ['checkout.admins', [1, 2, 3, 4], /at most 3/],
    ['checkout.origins', [1], /item 1: expected string/], ['nothing', 1, /unknown key/], ['checkout', {}, /unknown key/],
  ]) await assert.rejects(s.set(key, value), message)
  assert.equal(s.get().max_items, 10)
})

test('a default that is not allowed is refused at once', () => {
  assert.throws(() => t.int({ default: 0, min: 1 }), /below the minimum/)
})

test('a save that fails changes nothing, the next one works', async () => {
  let broken = true
  const inner = memoryStore()
  const s = await createTunables({ schema, store: { load: inner.load, save: d => broken ? Promise.reject(new Error('disk')) : inner.save(d) } })
  await assert.rejects(s.set('max_items', 20), /disk/)
  assert.equal(s.get().max_items, 10)
  broken = false
  await s.set('max_items', 20)
  assert.equal(s.get().max_items, 20)
})

test('the file keeps the settings, what it does not know too; a bad value falls back', async test => {
  const dir = await mkdtemp(join(tmpdir(), 'tunables-'))
  test.after(() => rm(dir, { recursive: true }))
  const path = join(dir, 's.json')
  await writeFile(path, JSON.stringify({ max_items: 5000, other: { x: 1 }, checkout: { color: 'red' } }))
  const s = await createTunables({ schema, store: fileStore(path), warn: quiet })
  assert.equal(s.get().max_items, 10)
  assert.equal(s.get().checkout.color, 'red')
  await Promise.all([s.set('title', 'Рынок ✓'), s.set('max_items', 7)])
  const saved = JSON.parse(await readFile(path, 'utf8'))
  assert.deepEqual(saved.other, { x: 1 })
  assert.deepEqual([saved.title, saved.max_items, saved.checkout.color], ['Рынок ✓', 7, 'red'])
  assert.deepEqual(await readdir(dir), ['s.json'])
  assert.equal((await createTunables({ schema, store: fileStore(path) })).get().title, 'Рынок ✓')
})

async function serve(options, handlerOptions) {
  const s = await createTunables({ schema, ...options })
  const server = createServer(s.nodeHandler(handlerOptions))
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { s, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

const put = (url, value, headers = {}) =>
  fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ value }) })

test('the API of the protocol over node:http', async t => {
  const { url, close } = await serve({ name: 'Shop', token: 'secret' }, { basePath: '/tunables' })
  t.after(close)
  const auth = { Authorization: 'Bearer secret' }
  assert.equal((await fetch(`${url}/tunables/meta`)).status, 401)
  assert.equal((await fetch(`${url}/tunables/meta`, { headers: { Authorization: 'Bearer wrong' } })).status, 401)
  assert.deepEqual(await (await fetch(`${url}/tunables/meta`, { headers: auth })).json(), { name: 'Shop', description: '', protocol: 1 })
  const first = await fetch(`${url}/tunables/schema`, { headers: auth })
  const tag = first.headers.get('etag')
  const body = await first.json()
  assert.deepEqual(body.groups, [{ key: 'checkout', name: 'Checkout' }])
  const { rev, ...field } = body.fields.find(f => f.key === 'max_items')
  assert.match(rev, /^[0-9a-f]{16}$/)
  assert.deepEqual(field, { key: 'max_items', name: 'Max items', type: 'int', ui: 'counter', default: 10, value: 10, modified: false, min: 1, max: 100 })
  assert.equal((await fetch(`${url}/tunables/schema`, { headers: { ...auth, 'If-None-Match': tag } })).status, 304)

  const changed = await put(`${url}/tunables/values/max_items`, 42, auth)
  assert.equal(changed.status, 200)
  assert.equal((await changed.json()).modified, true)
  assert.equal((await fetch(`${url}/tunables/schema`, { headers: { ...auth, 'If-None-Match': tag } })).status, 200)
  assert.equal((await put(`${url}/tunables/values/max_items`, 500, auth)).status, 400)
  assert.equal((await put(`${url}/tunables/values/nothing`, 1, auth)).status, 404)
  assert.equal((await put(`${url}/tunables/values/max_items`, 1, { ...auth, 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await put(`${url}/tunables/values/max_items`, 1, { ...auth, Origin: 'http://evil.example' })).status, 403)
  assert.equal((await put(`${url}/tunables/values/max_items`, 2, { ...auth, Origin: url })).status, 200)
  assert.equal((await put(`${url}/tunables/values/title`, 'x'.repeat(1 << 17), auth)).status, 400)
  assert.equal((await fetch(`${url}/tunables/values/max_items`, { method: 'DELETE', headers: auth })).status, 200)
  assert.equal((await fetch(`${url}/elsewhere`, { headers: auth })).status, 404)

  const redirect = await fetch(`${url}/tunables`, { redirect: 'manual' })
  assert.equal(redirect.headers.get('location'), '/tunables/')
  const page = await (await fetch(`${url}/tunables/`)).text()
  assert.ok(page.includes('<script type="application/json" id="boot">null</script>'), 'with a token no values are in the page')
})

test('without a token the page comes with the values, and cannot be broken out of', async t => {
  const { url, close } = await serve({ name: '</script><b>$&', description: 'd' })
  t.after(close)
  const page = await (await fetch(`${url}/`)).text()
  assert.ok(!page.includes('</script><b>'))
  const boot = JSON.parse(page.split('id="boot">')[1].split('</script>')[0])
  assert.equal(boot.meta.name, '</script><b>$&')
  assert.equal(boot.schema.fields.length, 5)
})

test('mounted by Express, which keeps the whole path in originalUrl', async t => {
  const s = await createTunables({ schema })
  const handle = s.nodeHandler({ basePath: '/admin' })
  const server = createServer((request, response) => {
    request.originalUrl = request.url
    request.url = request.url.slice('/admin'.length) || '/'
    handle(request, response)
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}`
  assert.equal((await fetch(`${url}/admin`, { redirect: 'manual' })).headers.get('location'), '/admin/')
  assert.equal((await fetch(`${url}/admin/meta`)).status, 200)
})

test('API only', async t => {
  const { url, close } = await serve({}, { page: false })
  t.after(close)
  assert.equal((await fetch(`${url}/`)).status, 404)
  assert.equal((await fetch(`${url}/meta`)).status, 200)
})

test('the page is that of a release of tuneboard', async () => {
  const page = await readFile('page/index.html')
  const { version, sha256 } = JSON.parse(await readFile('page/version.json', 'utf8'))
  assert.equal(createHash('sha256').update(page).digest('hex'), sha256, 'do not edit the page here, see README.md')
  assert.match(version, /^v\d+\.\d+\.\d+$/, 'fetch a tag of tuneboard, see README.md')
})
