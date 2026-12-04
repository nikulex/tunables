# An app without a settings page, for tuneboard

The app serves only the API of its settings; the page is in [tuneboard](https://github.com/nikulex/tuneboard).

## The app

From the root of the repository:

```
npm install
npm run build
TUNEBOARD_TOKEN=secret node demo/tuneboardsource/server.mjs
```

Its API is at http://127.0.0.1:6871/tunables.

## tuneboard

Node 22.13 or later and bun:

```
git clone https://github.com/nikulex/tuneboard
cd tuneboard
cp .env.example .env
```

Fill in `.env`:

- `TUNEBOARD_ADMIN_PASSWORD`
- `NEXTAUTH_SECRET`: `openssl rand -base64 32`
- `TUNEBOARD_TOKEN`: the one the app is given
- `NEXTAUTH_URL`: the address people open

```
bun install
bun run build
bun run start
```

Open http://127.0.0.1:6767/, sign in as the administrator, press **Add source** and paste
http://127.0.0.1:6871/tunables.
