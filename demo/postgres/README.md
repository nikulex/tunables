# Several instances on one Postgres

A Postgres to try with:

```
docker run --rm -p 127.0.0.1:55432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
```

Build the library in the root of the repository (`npm install && npm run build`), then here `npm install`, and start
every instance by hand, each in a terminal of its own:

```
export DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres
PORT=6881 node server.js
PORT=6882 node server.js
```

Open http://127.0.0.1:6881/, change a setting: the other instance prints it, and shows it at http://127.0.0.1:6882/.

The settings are in the row `tunables-demo` of `tunables.settings`, as `go run ./demo` in `store/pg` of
[gotunables](https://github.com/nikulex/gotunables) keeps them: start both and they follow each other.
