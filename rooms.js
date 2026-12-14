/* Rooms client - talks to the plugin's own server (server/rooms.py) through SE48, which
 * forwards <plugin>/api/... to it. Reusable for other games together with server/rooms.py.
 *
 *   Rooms.create("Anna", function (err, room) { ... });
 *   Rooms.join("K7QM", { name: "Ben", key: optionalKeyFromEarlier }, function (err, room) { ... });
 *
 *   room.code, room.key, room.me, room.members, room.game
 *   room.on("members", fn(members))   [{id, name, seat, online}], sorted by seat
 *   room.on("game", fn(game))          the game's snapshot changed
 *   room.on("chat", fn(entry))         {seq, kind: "chat"|"join"|"leave", from, name, text, t}
 *   room.on("connection", fn(ok))      server unreachable (false) / back (true)
 *   room.on("closed", fn(message))     the room is gone or we were removed; polling stops
 *   room.act(action, body, cb)         a game action, e.g. room.act("move", {cell: 4})
 *   room.chat(text, cb)
 *   room.leave()
 *   room.inviteUrl()                   this page with #CODE
 *
 * Plain ES5 + XMLHttpRequest, so it also runs on older Smart TV browsers. Polls every 0.5 s
 * (4 s while the tab is hidden); requests are JSON sent as text/plain (no CORS preflight from
 * the sandboxed page).
 */
(function (global) {
  "use strict";

  var API = "api/rooms"; // relative: /<plugin>/api/rooms on the Pi
  var POLL = 500; // ms between polls while the page is visible
  var POLL_HIDDEN = 4000;
  var RETRY_MAX = 8000;

  function call(path, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", API + path);
    xhr.setRequestHeader("Content-Type", "text/plain;charset=UTF-8");
    xhr.timeout = 10000;
    xhr.onload = function () {
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && data) return cb(null, data);
      var err = new Error((data && data.error) || "Something went wrong (" + xhr.status + ").");
      err.status = xhr.status;
      cb(err);
    };
    xhr.onerror = xhr.ontimeout = function () {
      var err = new Error("The game server can't be reached.");
      err.status = 0;
      cb(err);
    };
    xhr.send(JSON.stringify(body || {}));
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function Room(snap) {
    var self = this;
    this.code = snap.code;
    this.key = snap.key;
    this.me = snap.you;
    this.members = snap.members; // usable at once; chat entries follow via "chat" events
    this.game = snap.game;
    this.seq = 0;
    this.online = true;
    this.closed = false;
    this._handlers = {};
    this._timer = null;
    this._busy = false;
    this._again = false;
    this._wait = POLL;
    this._onVisible = function () { if (!document.hidden) self.poll(); };
    document.addEventListener("visibilitychange", this._onVisible);
    // the first chat entries once the caller has registered its handlers
    setTimeout(function () { self._apply(snap); self._schedule(POLL); }, 0);
  }

  Room.prototype.on = function (event, fn) {
    (this._handlers[event] = this._handlers[event] || []).push(fn);
    return this;
  };

  Room.prototype._emit = function (event, arg) {
    (this._handlers[event] || []).forEach(function (fn) {
      try { fn(arg); } catch (e) { setTimeout(function () { throw e; }, 0); }
    });
  };

  Room.prototype._apply = function (snap) {
    var self = this;
    // update everything first, then tell: handlers always see a complete room
    var membersChanged = !same(snap.members, this.members);
    var gameChanged = !same(snap.game, this.game);
    var news = snap.chat.filter(function (entry) { return entry.seq > self.seq; });
    this.me = snap.you;
    this.members = snap.members;
    this.game = snap.game;
    if (news.length) this.seq = news[news.length - 1].seq;
    if (membersChanged) this._emit("members", this.members);
    if (gameChanged) this._emit("game", this.game);
    news.forEach(function (entry) { self._emit("chat", entry); });
  };

  Room.prototype._setOnline = function (ok) {
    if (ok !== this.online) {
      this.online = ok;
      this._emit("connection", ok);
    }
  };

  /** Handles an error; true if the room is finished for us. */
  Room.prototype._fail = function (err) {
    if (err.status === 403 || err.status === 404) {
      this._close(err.message);
      return true;
    }
    if (err.status === 0 || err.status >= 500) this._setOnline(false);
    return false;
  };

  Room.prototype._close = function (message) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this._timer);
    document.removeEventListener("visibilitychange", this._onVisible);
    this._emit("closed", message);
  };

  Room.prototype._schedule = function (ms) {
    var self = this;
    clearTimeout(this._timer);
    if (!this.closed) this._timer = setTimeout(function () { self.poll(); }, ms);
  };

  Room.prototype._path = function (action) {
    return "/" + encodeURIComponent(this.code) + "/" + action;
  };

  Room.prototype.poll = function () {
    var self = this;
    if (this.closed) return;
    if (this._busy) { this._again = true; return; }
    this._busy = true;
    clearTimeout(this._timer);
    call(this._path("poll"), { key: this.key, since: this.seq }, function (err, snap) {
      self._busy = false;
      if (err) {
        if (!self._fail(err)) {
          self._wait = Math.min(self._wait * 2, RETRY_MAX);
          self._schedule(self._wait);
        }
        return;
      }
      self._wait = POLL;
      self._setOnline(true);
      self._apply(snap);
      if (self._again) {
        self._again = false;
        return self.poll();
      }
      self._schedule(document.hidden ? POLL_HIDDEN : POLL);
    });
  };

  Room.prototype._post = function (action, body, cb) {
    var self = this;
    body = body || {};
    body.key = this.key;
    body.since = this.seq; // the answer brings everything new, not just our own change
    call(this._path(action), body, function (err, snap) {
      if (err) {
        self._fail(err);
      } else {
        self._setOnline(true);
        self._apply(snap);
      }
      if (cb) cb(err);
    });
  };

  Room.prototype.act = function (action, body, cb) {
    this._post(action, body, cb);
  };

  Room.prototype.chat = function (text, cb) {
    this._post("chat", { text: text }, cb);
  };

  Room.prototype.leave = function () {
    if (this.closed) return;
    call(this._path("leave"), { key: this.key }, function () {});
    this._close("You left the game.");
  };

  Room.prototype.inviteUrl = function () {
    return location.protocol + "//" + location.host + location.pathname + "#" + this.code;
  };

  function cleanCode(code) {
    return String(code || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  }

  function join(code, opts, cb) {
    opts = opts || {};
    code = cleanCode(code);
    if (code.length < 4) return cb(new Error("The code has 4 characters."));
    call("/" + code + "/join", { name: opts.name || "", key: opts.key || null }, function (err, snap) {
      if (err) return cb(err);
      cb(null, new Room(snap));
    });
  }

  function create(name, cb) {
    call("", { name: name || "" }, function (err, snap) {
      if (err) return cb(err);
      cb(null, new Room(snap));
    });
  }

  global.Rooms = { create: create, join: join, cleanCode: cleanCode };
})(this);
