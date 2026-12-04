# One app with the settings page in it

The settings are kept in a JSON file. From the root of the repository:

```
npm install
npm run demo
```

Open http://127.0.0.1:6870/ and change a value: the terminal prints the new settings.

| variable | default | |
|---|---|---|
| `PORT` | `6870` | the port on 127.0.0.1 |
| `SETTINGS_FILE` | `tunables-embedded.json` in the temporary directory | the file the settings are kept in |
