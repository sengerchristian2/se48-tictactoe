// Tic Tac Toe - plugin for the SE48 server.
// Two devices play one game through the plugin's server (rooms.js, chat.js); the cat and
// "two players here" run in this page only. Plain script, no storage: SE48 runs plugin
// pages sandboxed.
(function () {
  "use strict";

  var LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  var SVG_X = '<svg class="mx" viewBox="0 0 100 100" aria-hidden="true"><path d="M22 22 78 78"/><path d="M78 22 22 78"/></svg>';
  var SVG_O = '<svg class="mo" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="30" transform="rotate(-90 50 50)"/></svg>';
  var CAT_DELAY = 450;

  // ------------------------------------------------------------------ rules + the cat
  function winner(b) {
    for (var i = 0; i < LINES.length; i++) {
      var l = LINES[i];
      if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { mark: b[l[0]], line: l };
    }
    return b.indexOf("") === -1 ? { mark: "draw", line: [] } : null;
  }

  function free(b) {
    var out = [];
    for (var i = 0; i < 9; i++) if (!b[i]) out.push(i);
    return out;
  }

  // Minimax: on "hard" the cat (O) never loses.
  function minimax(b, player, depth) {
    var w = winner(b);
    if (w) return { score: w.mark === "O" ? 10 - depth : w.mark === "X" ? depth - 10 : 0 };
    var best = { score: player === "O" ? -Infinity : Infinity, move: -1 };
    free(b).forEach(function (i) {
      b[i] = player;
      var s = minimax(b, player === "O" ? "X" : "O", depth + 1).score;
      b[i] = "";
      if (player === "O" ? s > best.score : s < best.score) best = { score: s, move: i };
    });
    return best;
  }

  function catMove(board, hard) {
    var options = free(board);
    if (!hard && Math.random() < 0.5) return options[Math.floor(Math.random() * options.length)]; // playful
    return minimax(board.slice(), "O", 0).move;
  }

  // ------------------------------------------------------------------ elements
  function $(id) { return document.getElementById(id); }
  var lobby = $("lobby"), play = $("play"), boardEl = $("board"), statusEl = $("status");
  var cells = Array.prototype.slice.call(document.querySelectorAll(".cell"));
  var players = { X: $("player-x"), O: $("player-o") };
  var nameInput = $("name"), codeInput = $("code"), lobbyError = $("lobby-error");
  var invite = $("invite"), chatSlot = $("chat"), conn = $("conn");
  var againBtn = $("again"), leaveBtn = $("leave"), copyBtn = $("copy");

  // ------------------------------------------------------------------ state
  var mode = null; // "online" | "cat-easy" | "cat-hard" | "two"
  var room = null, chat = null, busy = false, note = "";
  var local = null; // {board, turn, starter, result, last, score}
  var shown = ["", "", "", "", "", "", "", "", ""]; // what the cells show (for the draw-in animation)
  var catTimer = null;

  // ------------------------------------------------------------------ drawing
  // One picture of the game, from the online snapshot or the local state.
  function picture() {
    if (mode === "online") return onlinePicture();
    var vsCat = mode !== "two";
    var g = local;
    var p = {
      board: g.board, result: g.result, last: g.last, turn: g.turn, score: g.score,
      X: { name: vsCat ? "You" : "Player X", state: "" },
      O: { name: vsCat ? "Cat" : "Player O", state: vsCat ? (mode === "cat-hard" ? "hard" : "easy") : "" },
      canPlay: !g.result && (!vsCat || g.turn === "X"),
      waiting: false
    };
    if (g.result) {
      if (g.result.mark === "draw") p.status = "Draw!";
      else if (vsCat) p.status = g.result.mark === "X" ? "You win! 🎉" : "The cat wins 🐾";
      else p.status = "Player " + g.result.mark + " wins! 🎉";
      p.tone = g.result.mark === "O" && vsCat ? "lose" : g.result.mark === "draw" ? "" : "win";
    } else if (vsCat) {
      p.status = g.turn === "X" ? "Your turn" : "The cat is thinking …";
    } else {
      p.status = "Player " + g.turn + "’s turn";
    }
    return p;
  }

  function onlinePicture() {
    var g = room.game, me = room.me, mine = me.seat === 0 ? "X" : "O";
    var byMark = { X: null, O: null };
    room.members.forEach(function (m) { byMark[m.seat === 0 ? "X" : "O"] = m; });
    var other = byMark[mine === "X" ? "O" : "X"];
    var p = {
      board: g.board, result: g.result, last: g.last, turn: g.turn, score: g.score,
      waiting: !other
    };
    ["X", "O"].forEach(function (mark) {
      var m = byMark[mark];
      p[mark] = !m ? { name: "Waiting …", state: "" }
        : { name: m.name, state: m.id === me.id ? "you" : m.online ? "online" : "offline" };
    });
    p.canPlay = !!other && !g.result && g.turn === mine && !busy;
    if (!other) p.status = "Waiting for your friend …";
    else if (g.result && g.result.mark === "draw") p.status = "Draw!";
    else if (g.result) {
      p.status = g.result.mark === mine ? "You win! 🎉" : other.name + " wins";
      p.tone = g.result.mark === mine ? "win" : "lose";
    } else if (!other.online) p.status = other.name + " is offline …";
    else p.status = g.turn === mine ? "Your turn" : other.name + "’s turn …";
    return p;
  }

  function draw() {
    var p = picture();
    var line = p.result ? p.result.line : [];
    cells.forEach(function (c, i) {
      var mark = p.board[i];
      if (mark !== shown[i]) {
        c.innerHTML = mark === "X" ? SVG_X : mark === "O" ? SVG_O : "";
        c.classList.toggle("fresh", !!mark);
        shown[i] = mark;
      }
      c.classList.toggle("line", line.indexOf(i) !== -1);
      c.classList.toggle("last", p.last === i && !p.result);
      var playable = p.canPlay && !mark;
      c.setAttribute("aria-disabled", String(!playable));
      c.setAttribute("aria-label", "Field " + (i + 1) + (mark ? ": " + mark : playable ? ", free" : ""));
    });
    boardEl.classList.toggle("over", !!p.result);
    ["X", "O"].forEach(function (mark) {
      var el = players[mark], who = p[mark];
      el.querySelector(".pname").textContent = who.name;
      var st = el.querySelector(".pstate");
      st.textContent = who.state;
      st.className = "pstate " + (who.state === "online" || who.state === "offline" ? who.state : "");
      el.querySelector(".pscore").textContent = p.score[mark];
      el.classList.toggle("turn", !p.result && !p.waiting && p.turn === mark);
    });
    $("draws").textContent = p.score.draw;
    statusEl.textContent = note || p.status;
    statusEl.className = "status " + (note ? "lose" : p.tone || "");
    againBtn.disabled = !p.result;
    againBtn.hidden = p.waiting;
    invite.hidden = !p.waiting;
  }

  function flash(text) {
    note = text;
    draw();
    setTimeout(function () { if (note === text) { note = ""; draw(); } }, 2500);
  }

  // ------------------------------------------------------------------ screens
  function showLobby(error) {
    clearTimeout(catTimer);
    if (chat) chat.destroy();
    chat = null;
    room = null;
    mode = null;
    play.hidden = true;
    play.classList.remove("with-chat");
    chatSlot.hidden = true;
    lobby.hidden = false;
    conn.hidden = true;
    lobbyError.textContent = error || "";
    if (location.hash.indexOf(":") !== -1) location.replace("#");
  }

  function showPlay() {
    lobby.hidden = true;
    play.hidden = false;
    lobbyError.textContent = "";
    shown = ["", "", "", "", "", "", "", "", ""];
    cells.forEach(function (c) { c.innerHTML = ""; c.classList.remove("fresh"); });
    leaveBtn.textContent = mode === "online" ? "Leave game" : "Menu";
    draw();
    var first = mode === "online" && room.members.length < 2 ? copyBtn : cells[4];
    first.focus();
  }

  // ------------------------------------------------------------------ on this device
  function startLocal(m) {
    mode = m;
    local = { board: [], turn: "X", starter: "O", result: null, last: null, score: { X: 0, O: 0, draw: 0 } };
    localRound();
    showPlay();
  }

  function localRound() {
    clearTimeout(catTimer);
    local.board = ["", "", "", "", "", "", "", "", ""];
    local.starter = local.starter === "X" ? "O" : "X"; // take turns starting
    local.turn = local.starter;
    local.result = null;
    local.last = null;
    catTurn();
  }

  function localMove(i) {
    if (local.result || local.board[i]) return;
    local.board[i] = local.turn;
    local.last = i;
    local.result = winner(local.board);
    if (local.result) local.score[local.result.mark]++;
    else local.turn = local.turn === "X" ? "O" : "X";
    catTurn();
    draw();
  }

  function catTurn() {
    if (mode === "two" || local.result || local.turn !== "O") return;
    var token = local;
    catTimer = setTimeout(function () {
      if (local === token && mode !== "two") localMove(catMove(local.board, mode === "cat-hard"));
    }, CAT_DELAY);
  }

  // ------------------------------------------------------------------ on two devices
  function startOnline(r) {
    room = r;
    mode = "online";
    location.replace("#" + r.code + ":" + r.key); // a reload brings you back to your seat
    $("invite-code").textContent = r.code;
    $("invite-url").textContent = location.host + location.pathname.replace(/index\.html$/, "");
    copyBtn.textContent = "Copy link";
    r.on("members", draw).on("game", draw);
    r.on("connection", function (ok) { conn.hidden = ok; });
    r.on("closed", function (message) {
      if (room === r) showLobby(message === "You left the game." ? "" : message);
    });
    chatSlot.hidden = false;
    play.classList.add("with-chat");
    chat = Chat.mount(chatSlot, r, { title: "Chat", open: true });
    showPlay();
  }

  function onlineMove(i) {
    busy = true;
    draw();
    room.act("move", { cell: i }, function (err) {
      busy = false;
      if (err && room) flash(err.message);
      else draw();
    });
  }

  function playerName() {
    return nameInput.value.replace(/\s+/g, " ").trim();
  }

  function joined(err, r) {
    setLobbyBusy(false);
    if (err) {
      lobbyError.textContent = err.message;
      return;
    }
    startOnline(r);
  }

  function setLobbyBusy(on) {
    $("create").disabled = on;
    $("join").querySelector("button").disabled = on;
  }

  // ------------------------------------------------------------------ input
  boardEl.addEventListener("click", function (e) {
    var c = e.target.closest ? e.target.closest(".cell") : null;
    if (!c || c.getAttribute("aria-disabled") === "true") return;
    var i = Number(c.getAttribute("data-i"));
    if (mode === "online") onlineMove(i);
    else localMove(i);
  });

  // arrow keys / TV remote: move between the fields (occupied ones too)
  boardEl.addEventListener("keydown", function (e) {
    var i = cells.indexOf(document.activeElement);
    if (i === -1) return;
    var step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
    if (!step) return;
    var row = Math.floor(i / 3), next = i + step;
    if ((step === -1 || step === 1) && Math.floor(next / 3) !== row) return;
    if (next < 0 || next > 8) return;
    e.preventDefault();
    cells[next].focus();
  });

  againBtn.addEventListener("click", function () {
    if (mode === "online") {
      room.act("new-round", {}, function (err) { if (err) flash(err.message); });
    } else {
      localRound();
      draw();
    }
  });

  leaveBtn.addEventListener("click", function () {
    if (room) room.leave();
    showLobby();
  });

  $("create").addEventListener("click", function () {
    setLobbyBusy(true);
    lobbyError.textContent = "";
    Rooms.create(playerName(), joined);
  });

  $("join").addEventListener("submit", function (e) {
    e.preventDefault();
    setLobbyBusy(true);
    lobbyError.textContent = "";
    Rooms.join(codeInput.value, { name: playerName() }, joined);
  });

  codeInput.addEventListener("input", function () {
    var v = Rooms.cleanCode(codeInput.value).slice(0, 4);
    if (v !== codeInput.value) codeInput.value = v;
  });

  Array.prototype.forEach.call(document.querySelectorAll("[data-local]"), function (b) {
    b.addEventListener("click", function () { startLocal(b.getAttribute("data-local")); });
  });

  copyBtn.addEventListener("click", function () {
    if (!room) return;
    var url = room.inviteUrl();
    function done(ok) {
      copyBtn.textContent = ok ? "Copied ✓" : "Select the link above";
      setTimeout(function () { copyBtn.textContent = "Copy link"; }, 2500);
    }
    function fallback() {
      var t = document.createElement("textarea");
      t.value = url;
      t.setAttribute("readonly", "");
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.appendChild(t);
      t.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(t);
      done(ok);
    }
    try {
      navigator.clipboard.writeText(url).then(function () { done(true); }, fallback);
    } catch (e) {
      fallback();
    }
  });

  // ------------------------------------------------------------------ start
  // #K7QM        an invitation: the code is filled in
  // #K7QM:key    this device's own seat (after a reload): join again silently
  function fromHash() {
    var hash = location.hash.slice(1).split(":");
    if (mode || !hash[0]) return;
    codeInput.value = Rooms.cleanCode(hash[0]).slice(0, 4);
    if (hash[1]) {
      setLobbyBusy(true);
      Rooms.join(hash[0], { key: hash[1] }, function (err, r) {
        if (err) location.replace("#" + codeInput.value);
        joined(err, r);
      });
    } else {
      nameInput.focus();
    }
  }
  window.addEventListener("hashchange", fromHash); // an invitation opened in this tab
  fromHash();
})();
