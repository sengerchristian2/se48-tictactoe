# Tic Tac Toe – plugin for the SE48 Raspberry Pi server

The classic 3×3 game, as a plugin for the SE48 Wi‑Fi access point server.
Two players on one device, or against the cat (easy or hard; on hard it never loses).

## Install on the Pi

In the Pi's configuration page: **Plugins** → **Add a plugin** → paste
`https://github.com/sengerchristian2/se48-tictactoe.git` → **Add**.
Then everyone on the Wi‑Fi can play at `https://<name>.local/tictactoe/` (or via `/play`).
To remove it: untick it and click **Save**.

## Files

| File | Purpose |
|---|---|
| `plugin.json` | id (= URL path), name, description, version, entry page |
| `index.html`, `style.css`, `game.js` | the game – plain HTML/CSS/JavaScript |
| `logo.svg` | the cat logo |

## Rules for plugins (the server runs them sandboxed)

- Only the plugin's own files: no CDNs, no inline `<script>` code.
- Classic scripts, not ES modules (`type="module"` needs CORS in a sandbox).
- No `localStorage`/cookies: a sandboxed page has no storage of its own.
- Links back to the server (e.g. `/play`) work normally.

## Develop

Open `index.html` directly in a browser, or serve the folder:

```sh
python3 -m http.server 8000   # then http://localhost:8000
```
