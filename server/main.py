"""Tic Tac Toe server: two devices play one game and chat.

The SE48 server starts this as se48-plugin@tictactoe.service and forwards
https://<pi>/tictactoe/api/... to it. Environment (set by SE48):
    SE48_HOST, SE48_PORT   where to listen (always localhost on the Pi)
    STATE_DIRECTORY        a private data folder (unused: games live in memory)

Development:  uv run python server/main.py --dev   serves the web files as well, at
http://127.0.0.1:8049/ - see docs/DEVELOPMENT.md.

API - every call is a POST with a JSON object as body, answered with JSON:
    /api/rooms                      {name}               create a game, join it as X
    /api/rooms/<code>/join          {name, key?}         join (key: come back after reload)
    /api/rooms/<code>/poll          {key, since}         news since chat message `since`
    /api/rooms/<code>/chat          {key, text, since}
    /api/rooms/<code>/move          {key, cell, since}   cell 0-8, row by row
    /api/rooms/<code>/new-round     {key, since}
    /api/rooms/<code>/leave         {key}
    GET /api/health
chat, move and new-round answer like poll, so the caller sees the result at once.
Errors: HTTP 4xx/5xx with {"error": "text for the player"}.
"""

import argparse
import contextlib
import json
import mimetypes
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from rooms import RoomError, Rooms
from tictactoe import TicTacToe

MAX_BODY = 16 * 1024
ROOT = Path(__file__).resolve().parent.parent  # the plugin's files (for --dev)
ROUTE = re.compile(r"^/api/rooms(?:/([A-Za-z0-9]{1,8})/([a-z-]+))?$")

rooms = Rooms(TicTacToe, seats=2)


def handle(path, body):
    """Dispatch one API call. Returns (status, JSON-able answer)."""
    match = ROUTE.match(path)
    if not match:
        return 404, {"error": "Not found."}
    code, action = match.groups()
    key = body.get("key")
    try:
        if code is None:
            return 200, rooms.create(body.get("name", ""))
        if action == "join":
            return 200, rooms.join(code, body.get("name", ""), key)
        if action == "poll":
            return 200, rooms.poll(code, key, body.get("since", 0))
        if action == "chat":
            return 200, rooms.chat(code, key, body.get("text", ""), body.get("since", 0))
        if action == "leave":
            return 200, rooms.leave(code, key)
        if action in ("move", "new-round"):
            return 200, rooms.act(code, key, action, body, body.get("since", 0))
        return 404, {"error": "Not found."}
    except RoomError as err:
        return err.status, {"error": str(err)}


class Handler(BaseHTTPRequestHandler):
    server_version = "tictactoe"
    dev = False

    def _send(self, status, data, ctype="application/json"):
        out = data if isinstance(data, bytes) else json.dumps(data, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(out)))
        self.send_header("Cache-Control", "no-store")
        if self.dev:
            self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(out)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            return self._send(413, {"error": "Request too large."})
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._send(400, {"error": "Expected a JSON object."})
        self._send(*handle(self.path.split("?")[0], body))

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/health":
            return self._send(200, {"ok": True})
        if self.dev and not path.startswith("/api/"):
            return self._static(path)
        self._send(404, {"error": "Not found."})

    def _static(self, path):
        """--dev only: the web files, like SE48 would serve them (no hidden files)."""
        rel = path.lstrip("/") or "index.html"
        file = (ROOT / rel).resolve()
        if ROOT not in file.parents or any(p.startswith(".") for p in Path(rel).parts) or not file.is_file():
            return self._send(404, b"not found", "text/plain")
        ctype = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        self._send(200, file.read_bytes(), ctype)

    def log_message(self, fmt, *args):
        if self.dev:
            sys.stderr.write(f"{self.command} {self.path}\n")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--dev", action="store_true", help="also serve the web files (development)")
    args = p.parse_args(argv)
    host = os.environ.get("SE48_HOST", "127.0.0.1")
    port = int(os.environ.get("SE48_PORT", "8049"))
    Handler.dev = args.dev
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True
    print(f"Tic Tac Toe server on http://{host}:{port}/", flush=True)
    with contextlib.suppress(KeyboardInterrupt):
        httpd.serve_forever()


if __name__ == "__main__":
    main()
