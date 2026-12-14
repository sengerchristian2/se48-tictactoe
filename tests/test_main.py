"""The HTTP server, as the SE48 server's forwarding reaches it."""

import json
import threading
import urllib.error
import urllib.request

import pytest

import main
from rooms import Rooms
from tictactoe import TicTacToe


@pytest.fixture
def url(monkeypatch):
    monkeypatch.setattr(main, "rooms", Rooms(TicTacToe, seats=2))
    httpd = main.ThreadingHTTPServer(("127.0.0.1", 0), main.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()


def call(url, path, body=None, status=200, raw=None):
    data = raw if raw is not None else json.dumps(body or {}).encode()
    req = urllib.request.Request(url + path, data=data, headers={"Content-Type": "text/plain"})
    try:
        with urllib.request.urlopen(req) as r:
            assert r.status == status
            return json.load(r)
    except urllib.error.HTTPError as err:
        assert err.code == status, err.read()
        return json.load(err)


def test_two_devices_play_and_chat(url):
    a = call(url, "/api/rooms", {"name": "Anna"})
    code = a["code"]
    assert call(url, f"/api/rooms/{code}/move", {"key": a["key"], "cell": 0}, 409)["error"]
    b = call(url, f"/api/rooms/{code}/join", {"name": "Ben"})
    call(url, f"/api/rooms/{code}/move", {"key": a["key"], "cell": 4})
    got = call(url, f"/api/rooms/{code}/move", {"key": b["key"], "cell": 0})
    assert got["game"]["board"][:5] == ["O", "", "", "", "X"]
    call(url, f"/api/rooms/{code}/chat", {"key": b["key"], "text": "nice"})
    got = call(url, f"/api/rooms/{code}/poll", {"key": a["key"], "since": 2})
    assert [c["text"] for c in got["chat"]] == ["nice"]
    assert got["you"]["seat"] == 0 and got["game"]["turn"] == "X"
    call(url, f"/api/rooms/{code}/leave", {"key": a["key"]})
    call(url, f"/api/rooms/{code}/poll", {"key": a["key"]}, 403)


def test_errors(url):
    call(url, "/api/nope", status=404)
    call(url, "/api/rooms/ABCD/dance", status=404)
    call(url, "/api/rooms/ABCD/poll", {"key": "x"}, 404)
    assert "JSON" in call(url, "/api/rooms", raw=b"[1]", status=400)["error"]
    assert call(url, "/api/rooms", raw=b"x" * (main.MAX_BODY + 1), status=413)["error"]


def test_health_and_no_static_files_without_dev(url):
    with urllib.request.urlopen(url + "/api/health") as r:
        assert json.load(r) == {"ok": True}
    with pytest.raises(urllib.error.HTTPError):
        urllib.request.urlopen(url + "/index.html")


def test_dev_serves_web_files_but_no_hidden_ones(url, monkeypatch):
    monkeypatch.setattr(main.Handler, "dev", True)
    with urllib.request.urlopen(url + "/") as r:
        assert b"<!DOCTYPE html>" in r.read()
    for bad in ("/.gitignore", "/../etc/passwd", "/nope.js"):
        with pytest.raises(urllib.error.HTTPError):
            urllib.request.urlopen(url + bad)
