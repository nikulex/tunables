import { wait } from './backoff.js'
import type { Data, Store } from './store.js'

/** What is used of a connected client of the package redis (node-redis 4 or later). */
export interface RedisClient {
  get(key: string): Promise<unknown>
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>
  duplicate(overrides?: { disableOfflineQueue?: boolean }): RedisSubscriber
}

export interface RedisSubscriber {
  connect(): Promise<unknown>
  subscribe(channel: string, listener: () => void): Promise<unknown>
  on(event: string, listener: (argument?: any) => void): unknown
  destroy?(): void
  disconnect?(): Promise<unknown>
}

/** How long writes of others are waited out before giving up. */
const TIMEOUT = 5000

// writes the value if it is still the one expected (empty: there is none), and tells the others
const PUT = `
local now = redis.call('GET', KEYS[1])
if (now or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('PUBLISH', KEYS[1], '')
return 1`

/** The settings under a key of Redis or Valkey; instances follow each other at once (pub/sub). The layout and the
 * channel are those of store/redis of gotunables. The server has to keep its data (appendonly yes, noeviction). */
export function redisStore(client: RedisClient, key: string, { warn = (m: string, e?: unknown) => console.warn(`tunables: ${m}`, e) } = {}): Store {
  let seen: string | undefined // the value as last written or noticed here

  const get = async () => {
    const value = await client.get(key)
    return value === null || value === undefined ? '' : String(value)
  }
  const put = async (expected: string, value: string) => {
    const written = Number(await client.eval(PUT, { keys: [key], arguments: [expected, value] })) === 1
    if (written) seen = value
    return written
  }
  const parse = (text: string) => (text ? (JSON.parse(text) as Data) : undefined)

  /** Again, after a short random wait, for as long as others keep writing first. */
  async function write(make: (now: string) => string) {
    const end = Date.now() + TIMEOUT
    for (let attempt = 1; ; attempt++) {
      const now = await get()
      if (await put(now, make(now))) return
      if (Date.now() > end) throw new Error(`tunables: redis ${key}: others keep writing`)
      await new Promise(done => setTimeout(done, Math.random() * Math.min(attempt, 20) * 5))
    }
  }

  return {
    async load() {
      return parse(await get())
    },
    save: data => write(() => JSON.stringify(data)),
    update: change => write(now => JSON.stringify(change(parse(now)))),
    async watch(onChange) {
      // the subscriber keeps its queue whatever the client does: it has to subscribe again after a lost connection
      const subscriber = client.duplicate({ disableOfflineQueue: false })
      let stopped = false
      let timer: NodeJS.Timeout | undefined
      const stop = async () => {
        stopped = true
        clearTimeout(timer)
        if (subscriber.destroy) subscriber.destroy()
        else await subscriber.disconnect?.()
      }
      // tried again until it is read: the client may be back later than the subscriber
      const look = (attempt = 0) => {
        get().then(value => {
          if (stopped || value === seen) return // our own write
          seen = value
          onChange()
        }, e => {
          if (stopped) return
          warn('redis: cannot read after a change, trying again', e)
          clearTimeout(timer)
          timer = setTimeout(look, wait(attempt), attempt + 1)
        })
      }
      let listening = false
      // the client connects and subscribes again by itself; what happened meanwhile is looked for
      subscriber.on('error', e => warn('redis: the subscription has trouble', e))
      subscriber.on('ready', () => {
        if (listening) look()
      })
      try {
        await subscriber.connect()
        await subscriber.subscribe(key, () => look())
        seen = await get()
      } catch (e) {
        await stop()
        throw e
      }
      listening = true
      return stop
    },
  }
}
