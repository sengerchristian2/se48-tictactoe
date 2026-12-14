# Next steps: live connections instead of polling

Status: **planned, not started.** First test version 2.0 (checklist below), then pick
option 1 or option 2.

## Where we are (2.0)

- The game pages ask the plugin's server for news every **0.5 s** (`POLL` in `rooms.js`;
  every 4 s while the tab is hidden). Every move, chat message and "player left" reaches the
  other device within about half a second.
- The reason: SE48 runs Flask under gunicorn with **1 worker × 4 threads**
  (`pi/webui/gunicorn.conf.py` in SE48). Each thread serves one request at a time. A live
  connection is a request that stays open for the whole game (server-sent events,
  long-polling, websockets) and holds a thread the entire time. With 4 players, the admin
  UI, `/play` and all plugins would hang. Websockets also can't pass through SE48's
  forwarding (`plugin_api` in `app.py` uses plain `http.client` request/response).
- Polling costs one short request per device every 0.5 s: a few milliseconds each, which the
  Pi handles easily for a handful of games.

## Before deciding: test 2.0

On a real Pi, with the SE48 `plugins` branch installed:

- [ ] Add the plugin: it shows *with its own server*. `systemctl status se48-plugin@tictactoe`
      shows it running, and `journalctl -u se48-plugin@tictactoe` shows no errors.
- [ ] Play on two devices (phone + computer), chat, play a new round, reload a page while
      playing.
- [ ] Try a Smart TV browser: the layout, the remote's arrow keys and OK, the quick chat
      replies.
- [ ] Update from repository, then reboot the Pi: the server comes back by itself.
- [ ] Remove the plugin: the service is gone (`systemctl list-units 'se48-plugin@*'`), as are
      `/var/lib/se48/plugin-envs/tictactoe` and the state folder.
- [ ] While two devices play, check that the admin pages still respond quickly, and look at
      the load in the status page.
- [ ] Is 0.5 s good enough? If yes, this whole document can wait.

## Option 1: nginx in front of SE48 (recommended)

nginx takes over HTTPS and forwards: `/<id>/api/` directly to the plugin's server
(websockets included), everything else to gunicorn on localhost. nginx is event-driven, so
thousands of open connections cost almost nothing, and gunicorn's threads are never involved.

**SE48 changes**

1. `install.sh`: `apt install nginx`. gunicorn binds to `127.0.0.1:8000` instead of
   `[::]:443`; nginx listens on the configured `web.port` (IPv4 + IPv6, as gunicorn does now)
   with the certificate from `/var/lib/se48/tls`.
2. The nginx site `/etc/nginx/sites-available/se48`:
   - `location /` → `proxy_pass http://127.0.0.1:8000`, with `X-Forwarded-For`/`-Proto`.
   - `include /etc/nginx/se48-plugins/*.conf;` – one file per plugin server.
   - Remove the default site.
3. Per plugin server, `se48-plugin-server start <id>` (root) writes
   `/etc/nginx/se48-plugins/<id>.conf` from the port in `plugin-run/<id>.env` (check that it is
   an integer in `PORTS`), runs `nginx -t` and reloads nginx; `stop`/`remove` deletes the
   file and reloads. Content:
   ```nginx
   location /<id>/api/ {
       proxy_pass http://127.0.0.1:<port>/api/;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;          # websockets
       proxy_set_header Connection $connection_upgrade;  # map in the site config
       proxy_set_header Cookie "";                       # admin cookies never reach plugins
       proxy_hide_header Set-Cookie;
       proxy_buffering off;                              # server-sent events
       proxy_read_timeout 1h;
       client_max_body_size 64k;
       add_header Access-Control-Allow-Origin * always;
       if ($se48_foreign_origin) { return 403; }         # map: Origin not null/own host
   }
   ```
4. `app.py`:
   - Remove `plugin_api` and `api_guard`, or keep them as a fallback when nginx has no file
     for a plugin.
   - Add `werkzeug.middleware.proxy_fix.ProxyFix(x_for=1, x_proto=1)`. **Important:** login
     rate-limiting uses the client IP, which would otherwise always be 127.0.0.1.
   - Add `wss://<host>` to `PLUGIN_CSP`'s `connect-src`, built from `request.host`. Newer
     browsers already count wss:// on the same host as `'self'`, but older TV browsers
     might not.
5. `se48-cert`: after renewing, `systemctl reload nginx` instead of restarting the web UI.
   `se48-apply`: when `web.port` changes, rewrite the nginx `listen` line and reload.
6. Tests: generating the per-plugin nginx config, the helper's argument checks, ProxyFix,
   CSP. On the Pi: `nginx -t` in the installer.
7. Docs: `docs/plugins.md` (websockets/SSE allowed, no 10 s limit), README, troubleshooting
   (`journalctl -u nginx`).

**Plugin changes (Tic Tac Toe)**

- `server/rooms.py`: a version counter per room plus a `threading.Condition`;
  `wait_for_change(code, key, version, timeout)` for push.
- The transport, choose one:
  - **Server-sent events** (`GET /api/rooms/<code>/events?key=…`): it stays on the standard
    library, with one thread per connection in `ThreadingHTTPServer`, which is fine for a
    few dozen players. Moves and chat stay `POST` as now. The simplest step.
  - **Websockets**: one connection for everything. This needs a library, e.g.
    `websockets` (pure Python, a wheel exists) as a `dependency` in `pyproject.toml`, and
    `server/main.py` rewritten with asyncio.
- `rooms.js`: try live first (`EventSource` or `WebSocket`), and fall back to polling when
  it's missing (old TV browsers) or the connection keeps failing. Same events (`game`,
  `members`, `chat`), so `game.js` and `chat.js` stay unchanged.

**Pros:** no limit from gunicorn threads; real websockets; nginx handles HTTPS and slow
clients better than gunicorn; ready for future real-time plugins.
**Cons:** the biggest change. One more service, a new HTTPS setup, certificate reloads,
and the port configuration moves to nginx. Needs a careful test on a fresh card
(installer) and on an existing Pi (upgrade).
**Effort:** about 1–2 days including tests and a Pi test.

## Option 2: gevent worker for gunicorn

gunicorn runs with an event-based worker (`worker_class = "gevent"`): every connection is a
cheap greenlet instead of a thread, so open connections cost almost nothing. Flask passes
server-sent events from the plugin server through as a stream.

**SE48 changes**

1. `install.sh`: `apt install python3-gevent` (Bookworm: 22.10). Add `gevent` to
   `pyproject.toml` with the Debian version, so tests run against what the Pi has.
2. `gunicorn.conf.py`: `worker_class = "gevent"`, `worker_connections = 500`, still
   `workers = 1` (login rate-limiting lives in memory).
3. `app.py` `plugin_api`: stream the answer instead of `read()` – `Response(generator)`
   reading the plugin's response in chunks. The 10 s timeout applies only until the first
   byte; event streams (`text/event-stream`) may stay open (cap at e.g. 1 h).
4. Check everything that blocks under gevent's monkey-patching: `subprocess` (git, pip,
   sudo, nmcli) and `threading.Lock` in `plugins.py`; `time.sleep` is patched. Run the full
   test suite with gevent patched in.
5. Websockets: **not** covered. Flask/werkzeug 2.2 has no websocket support, and
   `gevent-websocket` is not packaged for Bookworm. So server-sent events + POST only.
6. Docs as in option 1.

**Plugin changes:** the same as option 1 with **server-sent events** (rooms.py change
counter, events endpoint, `EventSource` in `rooms.js` with polling as fallback).

**Pros:** a small change to SE48: no new service, HTTPS stays as it is.
**Cons:**
- No websockets.
- gevent changes how *all* of SE48 runs: subtle blocking or monkey-patching bugs are possible
  (git/pip installs, applying the network settings).
- Every event still passes through Python twice: SE48, then the plugin server.
- Harder to debug.

**Effort:** about half a day to a day, plus a careful test of the existing pages under gevent.

## Comparison

| | Option 1: nginx | Option 2: gevent |
|---|---|---|
| Live updates | websockets or SSE | SSE only |
| Open connections | thousands, no effect on the admin UI | hundreds, shared with the admin UI |
| SE48 change | large (new service, HTTPS setup) | small (worker class, streaming) |
| Risk | installer/upgrade, certificate reload | subtle gevent side effects everywhere |
| Plugin change | SSE (stdlib) or websockets (library) | SSE (stdlib) |
| Future real-time plugins | well suited | OK for SSE-style updates |

**Recommendation:** option 1 with server-sent events first, which keeps the plugin on
the standard library. Add websockets later only if a game really needs them. Option 2 if the
smaller SE48 change matters more than websockets.
