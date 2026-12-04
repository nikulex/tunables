# A store of your own

A store is two functions: `load()` gives what is saved (a JSON object, or undefined), `save(data)` writes it. Here it
is a row in SQLite, by `node:sqlite` (Node 22.13 or later). From the root of the repository:

```
npm install
npm run build
node demo/store/server.mjs
```

Open http://127.0.0.1:6875/, change a value, restart the app: it is still there.

One instance only: such a store does not tell the others of a change.
