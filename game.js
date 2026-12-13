// Tic Tac Toe - plugin for the SE48 Raspberry Pi server.
// Plain script (no modules, no inline code, no storage): the server runs plugins sandboxed.
(function () {
  "use strict";

  var LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];

  var cells = Array.prototype.slice.call(document.querySelectorAll(".cell"));
  var statusEl = document.getElementById("status");
  var modeButtons = Array.prototype.slice.call(document.querySelectorAll(".modes button"));
  var score = { X: 0, O: 0, draw: 0 };
  var mode = "cat-easy"; // "cat-easy" | "cat-hard" | "two"
  var board, turn, over, starter = "X";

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

  // Minimax: the cat (O) never loses on "hard".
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

  function catMove() {
    var options = free(board);
    // easy: a playful cat - only every other move is a good one
    if (mode === "cat-easy" && Math.random() < 0.5) {
      return options[Math.floor(Math.random() * options.length)];
    }
    return minimax(board.slice(), "O", 0).move;
  }

  function names() {
    var vsCat = mode !== "two";
    document.getElementById("name-x").textContent = vsCat ? "You (X)" : "Player X";
    document.getElementById("name-o").textContent = vsCat ? "Cat (O)" : "Player O";
  }

  function render() {
    cells.forEach(function (c, i) {
      c.textContent = board[i];
      c.className = "cell" + (board[i] === "O" ? " o" : "");
      c.disabled = over || !!board[i] || (mode !== "two" && turn === "O");
      c.setAttribute("aria-label", "Field " + (i + 1) + (board[i] ? ": " + board[i] : ""));
    });
    document.getElementById("score-x").textContent = score.X;
    document.getElementById("score-o").textContent = score.O;
    document.getElementById("score-draw").textContent = score.draw;
  }

  function finish(w) {
    over = true;
    if (w.mark === "draw") {
      score.draw++;
      statusEl.textContent = "Draw!";
      statusEl.className = "status";
    } else {
      score[w.mark]++;
      var vsCat = mode !== "two";
      statusEl.textContent = vsCat ? (w.mark === "X" ? "You win! 🎉" : "The cat wins 🐾") : "Player " + w.mark + " wins! 🎉";
      statusEl.className = "status win";
    }
    render();
    w.line.forEach(function (i) { cells[i].classList.add("line"); });
  }

  function play(i) {
    if (over || board[i]) return;
    board[i] = turn;
    var w = winner(board);
    if (w) return finish(w);
    turn = turn === "X" ? "O" : "X";
    statusEl.className = "status";
    if (mode !== "two" && turn === "O") {
      statusEl.textContent = "The cat is thinking …";
      render();
      setTimeout(function () { play(catMove()); }, 450);
      return;
    }
    statusEl.textContent = mode === "two" ? "Player " + turn + "'s turn" : "Your turn";
    render();
  }

  function newRound() {
    board = ["", "", "", "", "", "", "", "", ""];
    over = false;
    turn = starter;
    starter = starter === "X" ? "O" : "X"; // take turns starting
    names();
    statusEl.className = "status";
    if (mode !== "two" && turn === "O") {
      statusEl.textContent = "The cat starts …";
      render();
      setTimeout(function () { play(catMove()); }, 450);
      return;
    }
    statusEl.textContent = mode === "two" ? "Player " + turn + " starts" : "Your turn";
    render();
  }

  cells.forEach(function (c) {
    c.addEventListener("click", function () { play(Number(c.dataset.i)); });
  });
  modeButtons.forEach(function (b) {
    b.addEventListener("click", function () {
      mode = b.dataset.mode;
      modeButtons.forEach(function (o) { o.setAttribute("aria-pressed", String(o === b)); });
      score = { X: 0, O: 0, draw: 0 };
      starter = "X";
      newRound();
    });
  });
  document.getElementById("again").addEventListener("click", newRound);

  newRound();
})();
