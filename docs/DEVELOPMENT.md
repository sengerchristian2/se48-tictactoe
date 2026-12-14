# Developer guide

How this plugin is built, how the SE48 server runs it, and how to change and release it.
For players and admins, see the [README](../README.md).

The SE48 server lives in a separate repository (locally `../SE48`). The parts that matter
here are:

- `pi/webui/plugins.py`: installing plugins, and the venv and service for a plugin's server.
- `pi/webui/app.py`: `PLUGIN_CSP`, and `plugin_api`, which forwards `/<id>/api/`.
- `pi/systemd/se48-plugin@.service` and `pi/sbin/se48-plugin-server`: how a plugin's
  server is started and locked down.
- `docs/plugins.md`: the plugin rules for admins and authors.

## Overview

```
 phone / computer / TV                    Raspberry Pi
 ┌──────────────────────┐   https   ┌───────────────────────────────┐
 │ index.html, game.js   │ ────────► │ SE48 web server (gunicorn)    │
 │ rooms.js  chat.js     │           │  /tictactoe/*      files      │
 │ (sandboxed page)      │           │  /tictactoe/api/*  ──┐        │
 └──────────────────────┘           │                       ▼        │
                                     │ se48-plugin@tictactoe.service │
                                     │  server/main.py  127.0.0.1    │
                                     │  rooms.py  tictactoe.py       │
                                     └───────────────────────────────┘
```

- **Two devices:** both pages poll the plugin's server every 0.5 s. The server is
  the source of truth: it checks every move (`server/tictactoe.py`) and keeps the chat.
- **One device** (the cat, two players here): runs entirely in `game.js`, no server calls.

## Files

| File | Purpose |
|---|---|
| `plugin.json` | manifest: `id` (= URL path), `name`, `description`, `version`, `entry`, `server` |
| `pyproject.toml` | Python project: runtime `dependencies` (installed on the Pi), dev tools, ruff, pytest |
| `server/main.py` | the HTTP server SE48 starts: routes `/api/...`, `--dev` mode |
| `server/rooms.py` | **reusable**: rooms, codes, members/seats, chat, polling, limits |
| `server/tictactoe.py` | the rules: moves, turns, winner, score, rounds |
| `index.html` | the page: lobby and game, markup only |
| `game.js` | UI: lobby, board, players, local modes, the cat (minimax) |
| `rooms.js` | **reusable**: client for `server/rooms.py` (create/join, polling, events) |
| `chat.js`, `chat.css` | **reusable**: the chat panel |
| `style.css`, `logo.svg` | look of the game |
| `tests/` | pytest tests for the server |

SE48 serves every file of the repository publicly, except those starting with `.`. So the
server code is readable at `/tictactoe/server/...`. That's fine, because it is public on
GitHub anyway, but never commit anything secret.

## The server API

Everything is `POST` with a JSON object as the body (sent as `text/plain`, see the sandbox
section) and returns JSON. `key` is the member's secret from `create`/`join`.

| Path | Body | Answer |
|---|---|---|
| `/api/rooms` | `{name}` | new room, you at seat 0 (X): snapshot + `key` |
| `/api/rooms/<code>/join` | `{name, key?}` | snapshot + `key`; with an old `key` you get your seat back |
| `/api/rooms/<code>/poll` | `{key, since}` | snapshot with chat entries after `since` |
| `/api/rooms/<code>/chat` | `{key, text, since}` | snapshot |
| `/api/rooms/<code>/move` | `{key, cell, since}` | snapshot; `cell` 0–8, row by row |
| `/api/rooms/<code>/new-round` | `{key, since}` | snapshot; only after a round has ended |
| `/api/rooms/<code>/leave` | `{key}` | `{}` |
| `GET /api/health` | | `{"ok": true}` |

Snapshot: `{code, seq, you, members: [{id, name, seat, online}], chat: [{seq, kind, from,
name, text, t}], game: {board, turn, starter, result, last, round, score}}`.
`kind` is `chat`, `join` or `leave`. Errors are HTTP 4xx/5xx with `{"error": "…"}`, written
for the player: `403` not in the room, `404` no such room, `409` not allowed now (not your
turn, room full, …), `429` too fast.

Limits (`server/rooms.py`): codes have 4 characters without 0/O/1/I/L. Up to 200 rooms. A
room is dropped after 30 min without requests. A member counts as online if seen in the last
8 s; in a full room, a seat whose member has been gone 90 s goes to a newcomer. Rooms keep
100 chat messages of up to 300 characters, and a member may send 20 chat messages or moves
per 10 s.

**No database:** games are short-lived and live in memory, so a restart (update, reboot)
ends them. If you need persistence later, use SQLite (standard library) in
`$STATE_DIRECTORY`. SE48 keeps that folder across updates and deletes it when the plugin is
removed.

## How SE48 runs the server

- **Install/update** (`plugins.install`): clone, refuse symlinks, read `plugin.json`, build a
  venv in `/var/lib/se48/plugin-envs/tictactoe` and `pip install` the `[project]
  dependencies` from `pyproject.toml` as wheels only. Then write
  `/var/lib/se48/plugin-run/tictactoe.env` (port, server file) and call
  `sudo se48-plugin-server start tictactoe`, which enables and restarts
  `se48-plugin@tictactoe.service`. The port stays the same across updates.
- **The service** runs `/srv/venv/bin/python /srv/plugin/server/main.py` with:
  - `DynamicUser`, with its code and venv bind-mounted read-only;
  - a private `StateDirectory`;
  - `IPAddressAllow=localhost` only;
  - `MemoryMax=192M`, `CPUQuota=50%`, and a system call filter.

  It gets `SE48_HOST=127.0.0.1`, `SE48_PORT`, `SE48_PLUGIN_ID` and `STATE_DIRECTORY` from
  its environment.
- **Requests**: `https://<pi>/tictactoe/api/<path>` goes to `http://127.0.0.1:<port>/api/<path>`.
  The forwarding:
  - passes on the method, query, body (up to 64 KB), `Content-Type`, `Accept` and
    `X-Forwarded-For`;
  - passes no cookies in either direction;
  - waits at most 10 s, and answers `502` if the server is down.

  SE48 adds `Access-Control-Allow-Origin: *` and refuses requests carrying another site's
  `Origin`.
- **Remove**: `se48-plugin-server remove` stops and disables the service and deletes its
  data; the venv and `.env` are deleted too.

On the Pi: `systemctl status se48-plugin@tictactoe`, `journalctl -u se48-plugin@tictactoe -f`.

**Answer fast.** The SE48 web server has one worker with 4 threads, and every forwarded
request holds one. So: no long-polling, no websockets, no slow work in a request. That's why
the clients poll every 0.5 s (every 4 s while the tab is hidden). See [NEXT-STEPS.md](NEXT-STEPS.md) for live connections.

## The sandbox (browser)

SE48 serves plugin pages with a Content-Security-Policy containing
`sandbox allow-scripts …` and `script-src 'self'; connect-src 'self'`. Consequences:

- **Own files only.** No CDNs or fonts from elsewhere, no inline `<script>`, no `onclick=""`.
  Inline `style` is fine.
- **Classic scripts** (`<script src defer>`), no ES modules.
- **No storage:** no `localStorage`, `sessionStorage` or cookies. That's why the seat is kept
  in the URL instead: after create/join the page sets `#CODE:key`, so a reload rejoins
  silently. `#CODE` alone is an invitation that fills in the code. The **Copy link** button
  shares only `#CODE`, never the key.
- **API calls are cross-origin** (the page's origin is `null`). `rooms.js` therefore uses
  `POST` with `Content-Type: text/plain`, a "simple" request without a CORS preflight. Call
  the API with a relative URL (`api/rooms`), so it works at `/tictactoe/` on the Pi and at
  `/` in `--dev` mode.

The client code is plain ES5 with `XMLHttpRequest`, so older Smart TV browsers run it too.
Avoid newer syntax: one syntax error and the whole script fails on such a TV.

## Reusing the chat in another game

1. Copy `server/rooms.py`, `rooms.js`, `chat.js` and `chat.css`.
2. Write the game class for the server:
   ```python
   class MyGame:
       min_players = 2                      # act() is refused until this many are in the room
       def act(self, seat, action, body):   # raise rooms.RoomError("…", 409) to refuse
           ...
       def snapshot(self):                  # JSON for the clients
           ...
   rooms = Rooms(MyGame, seats=2)
   ```
   and route the paths as `server/main.py` does (`rooms.act(code, key, action, body, since)`).
3. In the page:
   ```js
   Rooms.create(name, function (err, room) {
     room.on("game", draw).on("members", draw);
     Chat.mount(document.getElementById("chat"), room, { quick: ["👍", "GG"] });
     room.act("move", { cell: 4 });
   });
   ```
   `room.on("connection", ok => …)` and `room.on("closed", message => …)` handle lost
   connections and ended rooms. Theme the chat with `--chat-accent`, `--chat-bg`, … (see the
   top of `chat.css`).

## Development

Requirements: [uv](https://docs.astral.sh/uv/) and Python 3.11+.

```sh
uv sync                              # .venv with pytest and ruff
uv run pytest                        # server tests
uv run ruff check . && uv run ruff format --check .
```

**Play locally, without a Pi:**

```sh
uv run python server/main.py --dev   # http://127.0.0.1:8049/ – serves the web files too
```

Open it in two browser windows (one private) to play against yourself. `--dev` serves the
pages without SE48's sandbox, so also test through SE48 before a release.

**With the SE48 server** (sandbox and forwarding as on the Pi): run SE48 in development
mode (`SE48_DRY_RUN=1`, see its README). There `plugins.server_ctl` starts plugin servers
as child processes instead of systemd services, with their data in `$SE48_STATE_DIR/plugin-data/`.
Install the plugin from a branch on the Plugins page.

**On a Pi:** push a branch and add the repository with that branch under **Branch or tag
(optional)**. Afterwards add it again with that field empty, to go back to `main`. To try a
Smart TV, open the address in the TV's browser.

## Release

1. Change the code. Then run the tests and ruff, and play on two devices: through SE48, and
   ideally on a phone and a TV.
2. Raise `version` in **both** `plugin.json` and `pyproject.toml` (semantic versioning:
   bug fix → patch, new feature → minor, incompatible API → major).
3. Commit and push to `main`. Optionally tag it: `git tag v2.1.0 && git push --tags`.
4. Admins get it with **Update from repository**. That restarts the server, which ends running
   games.

Don't change `id`: it is the plugin's address, and Pis that already have the plugin would end
up with two copies. Keep runtime `dependencies` small: each one has to exist as a wheel for
the Pi (aarch64, Python 3.11), or installing fails.

## Access to the repository

The repository is public **for reading only**, because the Pis need to clone it without a
password. Writing is restricted:

- Only the owner has write access; there are no other collaborators or deploy keys.
- `main` is protected against force pushes and deletion.
- The wiki and projects are turned off, so there is nothing anonymous users can edit.
- GitHub Actions tokens are read-only and can't approve pull requests. Workflows from outside
  contributors' pull requests only run after the owner approves them.
- Anyone can fork the repository or open a pull request, but only the owner can merge.

To contribute: fork, change, open a pull request against `main`.
