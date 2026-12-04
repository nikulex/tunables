// One instance of an app that keeps its settings in Redis or Valkey. Every instance is started by hand: see README.md.
import { createServer } from 'node:http'
import { createClient } from 'redis'
import { createTunables, t } from '@nikulex/tunables'
import { redisStore } from '@nikulex/tunables/redis'

// without the offline queue a change fails at once while the server is away, instead of waiting for it
const redis = createClient({ url: process.env.REDIS_URL || 'redis://127.0.0.1:6379', disableOfflineQueue: true })
redis.on('error', e => console.warn('redis:', e.message))
await redis.connect()

const port = Number(process.env.PORT || 6891)
const settings = await createTunables({
  name: `Instance ${port}`,
  store: redisStore(redis, 'tunables-demo'),
  schema: {
    title: t.string({ default: 'Shop' }),
    max_items: t.int({ default: 10, min: 1, max: 100, ui: 'slider' }),
    open: t.bool({ default: true }),
  },
})
settings.onChange(values => console.log(values))

createServer(settings.nodeHandler()).listen(port, '127.0.0.1', () => console.log(`instance: http://127.0.0.1:${port}/`))
