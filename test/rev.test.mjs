import assert from 'node:assert/strict'
import test from 'node:test'
import { createTunables, memoryStore, t } from '../dist/index.js'

const schema = { limit: t.int({ default: 10 }), title: t.string({ default: 'Shop' }) }
const put = (handle, key, body) => handle(new Request(`http://app/values/${key}`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}))

// a store of several instances: a change is applied to what is saved, one at a time
function shared() {
  const inner = memoryStore()
  let queue = Promise.resolve()
  return { ...inner, update: change => (queue = queue.catch(() => {}).then(async () => inner.save(change(await inner.load())))) }
}

for (const [name, instances] of [['one instance', 1], ['two instances', 2]]) {
  test(`of the changes over one revision one wins: ${name}`, async () => {
    const store = shared()
    const apps = await Promise.all(Array.from({ length: instances }, () => createTunables({ schema, store })))
    const handles = apps.map(a => a.handler({ page: false }))
    const over = apps[0].info('limit').rev
    const answers = await Promise.all(Array.from({ length: 8 }, (_, i) => put(handles[i % instances], 'limit', { value: i + 1, rev: over })))
    assert.deepEqual(answers.map(r => r.status).sort(), [200, 409, 409, 409, 409, 409, 409, 409])
    // an instance that refused knows what was saved
    for (const h of handles) assert.equal((await put(h, 'limit', { value: 50, rev: 'stale' })).status, 409)
    const now = apps[0].info('limit')
    assert.notEqual(now.rev, over)
    for (const a of apps) assert.equal(a.info('limit').rev, now.rev)
    assert.equal((await put(handles[0], 'title', { value: 'other', rev: apps[0].info('title').rev })).status, 200)
    assert.equal((await put(handles[0], 'limit', { value: 51, rev: now.rev })).status, 200)
    assert.equal((await put(handles[0], 'limit', { value: 52 })).status, 200)
  })
}

test('over a store with no update', async () => {
  const s = await createTunables({ schema })
  const { rev } = s.info('limit')
  await s.set('limit', 20, { rev })
  await assert.rejects(s.set('limit', 30, { rev }), /changed in the meantime/)
  assert.equal(s.get().limit, 20)
})
