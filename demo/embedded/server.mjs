// One app with the settings page in it, kept in a JSON file: every type there is.
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTunables, fileStore, t } from '@nikulex/tunables'

const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

const settings = await createTunables({
  name: 'Shop',
  description: 'One app with the settings page in it',
  store: fileStore(process.env.SETTINGS_FILE || join(tmpdir(), 'tunables-embedded.json')),
  schema: {
    maintenance: t.bool({ name: 'Maintenance mode', desc: 'Show the maintenance banner' }),
    banner: t.string({ default: 'We will be back soon', ui: 'textarea' }),
    checkout: t.group({
      enabled: t.bool({ name: 'New checkout', ui: 'checkbox' }),
      max_items: t.int({ default: 10, min: 1, max: 100, ui: 'slider' }),
      discount: t.float({ default: 0.05, min: 0, max: 1, precision: 2 }),
      button: t.group({
        color: t.enum(['blue', 'green', 'red']),
        shape: t.enum(['round', 'square', 'pill'], { ui: 'buttons' }),
        label: t.string({ default: 'Buy now' }),
      }, { name: 'Buy button' }),
    }, { desc: 'Cart and payment' }),
    access: t.group({
      admins: t.set(t.int(), { desc: 'Ids of the admins', default: [101, 205], minLength: 1 }),
      days: t.set(t.enum(days), { name: 'Working days', default: days }),
      origins: t.list(t.string(), { desc: 'Allowed origins, in this order', default: ['https://a.example'], maxLength: 5 }),
    }, { collapsed: true }),
  },
})

// the app just reads the object; here it is printed after every change
settings.onChange(values => console.log(values))

const port = Number(process.env.PORT || 6870)
createServer(settings.nodeHandler()).listen(port, '127.0.0.1', () => console.log(`settings: http://127.0.0.1:${port}/`))
