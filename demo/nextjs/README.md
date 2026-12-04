# In the server of a Next.js app

The settings are read by the pages and changed at `/tunables/`: a way to give a backend for a front end settings of its
own. Build the library in the root of the repository (`npm install && npm run build`), then here:

```
npm install
npm run dev
```

Open http://127.0.0.1:6874/, then change the greeting at http://127.0.0.1:6874/tunables/ and reload.

- `next.config.mjs` needs `skipTrailingSlashRedirect` and `serverExternalPackages`.
- The route has no sign-in: check who asks, or keep it off the public address.
- The file store is for one instance of the app.
