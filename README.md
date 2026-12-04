# tunables

Runtime settings with a built-in page, for TypeScript and JavaScript on Node 20 or later (and what runs Node's
modules). The same protocol as [gotunables](https://github.com/nikulex/gotunables): an app is a source of
[tuneboard](https://github.com/nikulex/tuneboard).

```ts
import { createServer } from 'node:http'
import { createTunables, fileStore, t } from '@nikulex/tunables'

const settings = await createTunables({
  name: 'Shop',
  store: fileStore('settings.json'),
  schema: {
    max_items: t.int({ default: 10, min: 1, max: 100, ui: 'slider' }),
    checkout: t.group({
      enabled: t.bool({ name: 'New checkout' }),
      color: t.enum(['blue', 'green'], { ui: 'buttons' }),
    }),
  },
})

settings.get().checkout.color // 'blue' | 'green'
settings.onChange(values => console.log(values))

createServer(settings.nodeHandler()).listen(6870, '127.0.0.1')
```

The page can change how the app behaves: keep it off public addresses (a VPN, or loopback behind a proxy). A `token`
makes the API ask for it.

## Types

| | value | options |
|---|---|---|
| `t.bool` | `boolean` | `ui`: `switch`, `checkbox` |
| `t.string` | `string` | `ui`: `input`, `textarea` |
| `t.int`, `t.float` | `number` | `min`, `max`, `ui`: `counter`, `slider`, `input`; `precision` of a float |
| `t.enum([...])` | one of them | `ui`: `select`, `buttons` |
| `t.list(item)` | array, order and repeats kept | `minLength`, `maxLength` |
| `t.set(item)` | array, sorted, no repeats | `minLength`, `maxLength` |
| `t.group({...})` | object | `name`, `desc`, `collapsed`; at most 3 levels |

Every field takes `name`, `desc` and `default`.

## Mounting

`settings.handler()` takes a web `Request` and answers a `Response`; `settings.nodeHandler()` is the same for
`node:http` and Express. Both take `{ basePath: '/tunables', page: false }`: where it is mounted, and whether there is
a page or only the API.

In Express: `app.use('/tunables', settings.nodeHandler({ basePath: '/tunables' }))`, before any body parser.

In Next.js, `app/tunables/[[...path]]/route.ts` (the config needs `skipTrailingSlashRedirect: true`, for the page needs
its slash, and `serverExternalPackages: ['@nikulex/tunables']`):

```ts
const handle = settings.handler({ basePath: '/tunables' })
export { handle as GET, handle as PUT, handle as DELETE }
```

## tuneboard

Give the app the token of tuneboard (`token: process.env.TUNEBOARD_TOKEN`) and add its base URL as a source.

## Stores

`memoryStore()` (the default: lost on restart) and `fileStore(path)`, for one instance. The file is laid out as the
one of gotunables. A store of your own is `load()` and `save(data)`. `settings.reload()` reads it again.

## Not yet

Of gotunables: durations, features with targeting, data sources, stores for several instances and `peers`.

## The page

`page/index.html` is `embed/index.html` of tuneboard, taken by a tag. Do not edit it here; to take a new one:

```
npm run fetch-page v0.1.1
npm test
```

## Try it

```
npm install
npm test
```

| demo | what it shows |
|---|---|
| [embedded](demo/embedded/README.md) | one app with the page in it, a JSON file, every type |
| [tuneboardsource](demo/tuneboardsource/README.md) | an app without a page, for tuneboard |
| [store](demo/store/README.md) | a store of your own: SQLite |
| [express](demo/express/README.md) | mounted in Express |
| [bun](demo/bun/README.md) | served by Bun |
| [nextjs](demo/nextjs/README.md) | in the server of a Next.js app |
