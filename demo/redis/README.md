# Several instances on one Redis or Valkey

A server to try with:

```
docker run --rm -p 127.0.0.1:6379:6379 redis:8-alpine redis-server --appendonly yes
```

Build the library in the root of the repository (`npm install && npm run build`), then here `npm install`, and start
every instance by hand, each in a terminal of its own:

```
PORT=6891 node server.js
PORT=6892 node server.js
```

Open http://127.0.0.1:6891/, change a setting: the other instance prints it, and shows it at http://127.0.0.1:6892/.
`REDIS_URL` names another server.
