// Run against real servers; TUNABLES_PG_DSN and TUNABLES_REDIS (a URL), else skipped. With TUNABLES_PG_STOP and
// TUNABLES_PG_START (or TUNABLES_REDIS_STOP/_START), shell commands, an outage of the server is tried too.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import test from 'node:test'
import { createTunables, t } from '../dist/index.js'
import { pgStore } from '../dist/pg.js'
import { redisStore } from '../dist/redis.js'

const schema = { title: t.string({ default: 'Shop' }), max_items: t.int({ default: 10 }), g: t.group({ n: t.int(), tags: t.set(t.string()) }) }
const quiet = () => {}
const pause = ms => new Promise(done => setTimeout(done, ms))

async function eventually(check, limit = 5000) {
  const end = Date.now() + limit
  for (;;) {
    try {
      return await check()
    } catch (e) {
      if (Date.now() > end) throw e
      await pause(50)
    }
  }
}

function scenarios(kind, env, open) {
  test(kind, { skip: !process.env[env] && `${env} is not set` }, async suite => {
    const server = await open(process.env[env])
    suite.after(server.close)
    const cluster = async test => {
      const name = `test-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const all = []
      test.after(async () => {
        for (const s of all) await s.close()
      })
      const boot = async () => {
        const s = await createTunables({ schema, store: server.store(name), warn: quiet })
        all.push(s)
        return s
      }
      return { boot, all: [await boot(), await boot(), await boot()] }
    }
    const everywhere = (all, read, want, limit) => eventually(() => {
      for (const s of all) assert.deepEqual(read(s.get()), want)
    }, limit)

    await suite.test('a change reaches all, a later one starts with it, a reset too', async test => {
      const { all, boot } = await cluster(test)
      await all[0].set('max_items', 42)
      await all[1].set('g.tags', ['b', 'a'])
      await everywhere(all, v => [v.max_items, v.g.tags], [42, ['a', 'b']])
      assert.equal((await boot()).get().max_items, 42)
      await all[2].reset('max_items')
      await everywhere(all, v => v.max_items, 10)
    })

    await suite.test('changes at the same time are all kept', async test => {
      const { all } = await cluster(test)
      for (let round = 1; round <= 20; round++) {
        await Promise.all([all[0].set('title', `r${round}`), all[1].set('max_items', round), all[2].set('g.n', round)])
        await everywhere(all, v => [v.title, v.max_items, v.g.n], [`r${round}`, round, round])
      }
    })

    const stop = process.env[`TUNABLES_${kind.toUpperCase()}_STOP`]
    const start = process.env[`TUNABLES_${kind.toUpperCase()}_START`]
    await suite.test('the server goes away and comes back', { skip: !(stop && start) && 'no commands to stop it' }, async test => {
      const { all, boot } = await cluster(test)
      await all[0].set('max_items', 11)
      await everywhere(all, v => v.max_items, 11)
      execSync(stop, { stdio: 'ignore' })
      let started = false
      test.after(() => started || execSync(start, { stdio: 'ignore' }))
      await assert.rejects(all[0].set('max_items', 12))
      await pause(10_000)
      assert.deepEqual(all.map(s => s.get().max_items), [11, 11, 11])
      execSync(start, { stdio: 'ignore' })
      started = true
      const back = Date.now()
      await eventually(() => all[1].set('max_items', 13), 90_000)
      await everywhere(all, v => v.max_items, 13, 90_000)
      test.diagnostic(`every instance has it ${Date.now() - back}ms after the start`)
      await all[2].set('title', 'back')
      await everywhere(all, v => v.title, 'back', 90_000)
      assert.equal((await boot()).get().max_items, 13)
    })
  })
}

scenarios('pg', 'TUNABLES_PG_DSN', async dsn => {
  const { default: pg } = await import('pg')
  const pools = []
  return {
    store(name) {
      const pool = new pg.Pool({ connectionString: dsn, max: 3, connectionTimeoutMillis: 3000 })
      pool.on('error', quiet)
      pools.push(pool)
      return pgStore(pool, name, { warn: quiet })
    },
    close: () => Promise.all(pools.map(p => p.end())),
  }
})

scenarios('redis', 'TUNABLES_REDIS', async url => {
  const { createClient } = await import('redis')
  const clients = []
  const connected = []
  return {
    store(name) {
      const client = createClient({ url, disableOfflineQueue: true })
      client.on('error', quiet)
      clients.push(client)
      const ready = client.connect()
      connected.push(ready)
      const store = redisStore(client, name, { warn: quiet })
      // the client of a real app is connected before the settings are made
      return Object.fromEntries(Object.entries(store).map(([k, f]) => [k, async (...a) => { await ready; return f(...a) }]))
    },
    async close() {
      for (const c of clients) c.destroy()
    },
  }
})
