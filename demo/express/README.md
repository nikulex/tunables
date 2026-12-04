# Mounted in Express

Build the library in the root of the repository (`npm install && npm run build`), then here:

```
npm install
npm start
```

The app answers at http://127.0.0.1:6873/ with the greeting; change it at http://127.0.0.1:6873/tunables/.

Mount the handler before any body parser, and give it the same `basePath`.
