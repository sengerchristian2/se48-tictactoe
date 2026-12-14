/* Chat - a ready-made chat panel for games that use rooms.js. Reusable: copy chat.js and
 * chat.css (and rooms.js + server/rooms.py) into another plugin.
 *
 *   <link rel="stylesheet" href="chat.css">
 *   <script src="rooms.js" defer></script>
 *   <script src="chat.js" defer></script>
 *
 *   var chat = Chat.mount(document.getElementById("chat"), room, {
 *     title: "Chat",                          // heading
 *     quick: ["👍", "😂", "Good game!"],       // one-tap messages - handy with a TV remote
 *     open: true                              // start expanded
 *   });
 *   chat.open(); chat.close(); chat.destroy();
 *
 * Colours follow the CSS variables --chat-accent, --chat-bg, --chat-fg, --chat-muted,
 * --chat-line and --chat-hl (see chat.css).
 */
(function (global) {
  "use strict";

  var MAX_TEXT = 300; // as server/rooms.py
  var DEFAULT_QUICK = ["👍", "😂", "😮", "🎉", "Good game!", "One more?"];
  var ONLY_EMOJI = null; // 1-3 emoji get a big bubble; needs a newer browser, optional
  try { ONLY_EMOJI = new RegExp("^\\p{Extended_Pictographic}{1,3}$", "u"); } catch (e) { /* old TV */ }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function clock(ms) {
    var d = new Date(ms);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }

  function mount(root, room, opts) {
    opts = opts || {};
    var isOpen = opts.open !== false;
    var unread = 0;
    var lastFrom = null;
    var destroyed = false;

    root.classList.add("chat");
    root.innerHTML = "";

    var head = el("button", "chat-head");
    head.type = "button";
    var badge = el("span", "chat-badge");
    var chevron = el("span", "chat-chevron");
    chevron.setAttribute("aria-hidden", "true");
    head.appendChild(el("span", "chat-title", opts.title || "Chat"));
    head.appendChild(badge);
    head.appendChild(chevron);

    var body = el("div", "chat-body");
    var list = el("ol", "chat-list");
    list.setAttribute("role", "log");
    list.setAttribute("aria-live", "polite");
    var empty = el("li", "chat-empty", "No messages yet – say hello!");
    list.appendChild(empty);

    var quick = el("div", "chat-quick");
    (opts.quick || DEFAULT_QUICK).forEach(function (q) {
      var b = el("button", "chat-chip", q);
      b.type = "button";
      b.addEventListener("click", function () { say(q); });
      quick.appendChild(b);
    });

    var form = el("form", "chat-form");
    var input = el("input", "chat-input");
    input.type = "text";
    input.maxLength = MAX_TEXT;
    input.placeholder = "Message …";
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Message");
    var send = el("button", "chat-send");
    send.type = "submit";
    send.setAttribute("aria-label", "Send");
    send.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>';
    form.appendChild(input);
    form.appendChild(send);

    body.appendChild(list);
    body.appendChild(quick);
    body.appendChild(form);
    root.appendChild(head);
    root.appendChild(body);

    function render() {
      root.classList.toggle("chat--closed", !isOpen);
      head.setAttribute("aria-expanded", String(isOpen));
      badge.textContent = unread > 9 ? "9+" : String(unread);
      badge.hidden = unread === 0;
      badge.setAttribute("aria-label", unread + " unread");
    }

    function scrollDown() {
      list.scrollTop = list.scrollHeight;
    }

    function add(item, mine) {
      if (empty.parentNode) list.removeChild(empty);
      var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
      list.appendChild(item);
      if (nearBottom || mine) scrollDown();
    }

    function onEntry(c) {
      if (destroyed) return;
      var mine = c.from === room.me.id;
      if (c.kind === "join" || c.kind === "leave") {
        lastFrom = null;
        add(el("li", "chat-event", (mine ? "You" : c.name) + (c.kind === "join" ? " joined" : " left")), false);
        return;
      }
      if (c.kind !== "chat") return;
      var li = el("li", "chat-msg" + (mine ? " chat-msg--me" : ""));
      if (!mine && c.from !== lastFrom) li.appendChild(el("span", "chat-name", c.name));
      var bubble = el("span", "chat-bubble", c.text);
      if (ONLY_EMOJI && ONLY_EMOJI.test(c.text)) bubble.className += " chat-bubble--emoji";
      bubble.title = clock(c.t);
      li.appendChild(bubble);
      lastFrom = c.from;
      add(li, mine);
      if (!mine && (!isOpen || document.hidden)) {
        unread++;
        render();
      }
    }

    function say(text) {
      text = String(text).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
      if (text) room.chat(text);
    }

    function onVisible() {
      if (!document.hidden && isOpen && unread) {
        unread = 0;
        render();
      }
    }

    head.addEventListener("click", function () {
      isOpen = !isOpen;
      if (isOpen) {
        unread = 0;
        setTimeout(scrollDown, 0);
      }
      render();
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      say(input.value);
      input.value = "";
    });
    document.addEventListener("visibilitychange", onVisible);
    room.on("chat", onEntry);
    render();

    return {
      open: function () { if (!isOpen) head.click(); },
      close: function () { if (isOpen) head.click(); },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        document.removeEventListener("visibilitychange", onVisible);
        root.innerHTML = "";
        root.classList.remove("chat", "chat--closed");
      }
    };
  }

  global.Chat = { mount: mount };
})(this);
