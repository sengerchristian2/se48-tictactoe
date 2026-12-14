# Tic Tac Toe – a game for your SE48 server

The classic 3×3 game for **two players on two devices**: phone, computer or Smart TV, with
a chat on the side. Or play against the cat, or with two players on one device.
Nothing to install on the devices, no account, no app: everything runs in the browser.

![The cat logo](logo.svg)

## Play with a friend

1. Open `https://<name>.local/play` and pick **Tic Tac Toe**, or go straight to
   `https://<name>.local/tictactoe/`. (`<name>` is your Pi's name.)
2. Type your name (optional) and tap **Start a new game**. You get a **4‑letter code**,
   for example `K7QM`.
3. Your friend opens the same address on their device and enters the code under
   **join a friend's game**, or opens the link you send them (**Copy link**).
4. You play X, your friend plays O. Tap a field to place your mark. Three in a row –
   across, down or diagonally – wins.
5. **New round** starts the next game; you take turns starting. The score is kept until you
   leave.

**Chat:** write in the chat panel next to the board (on phones: below it), or tap one of the
quick replies such as 👍 or *Good game!* – handy with a TV remote.

**Good to know:**
- Reloading the page or a short loss of the connection is fine: you come back to your seat.
  Each game is for two players; a third device can't join.
- On a TV, use the arrow keys of the remote to move between the fields and **OK** to play.
- Games are not saved. A game ends when both players leave, after 30 minutes without
  anybody playing, or when the Pi restarts.

## Play on one device

Under **Or play on this device**:

| | |
|---|---|
| **Cat · easy** | You play X against the cat (O). The cat is playful: every other move or so is a random one. |
| **Cat · hard** | The cat plays perfectly. You can draw, but you can't win. |
| **Two players here** | Two people take turns on the same device. |

**Menu** takes you back to the start.

## Install it on your Pi (admin)

You need the Pi's admin password, and the Pi needs internet over its ethernet cable.

1. Open the Pi's configuration page and log in.
2. Go to **Plugins** → **Add a plugin**.
3. Paste `https://github.com/sengerchristian2/se48-tictactoe.git` and click **Add**.

The game shows up in the list, ticked, as `/tictactoe/`, marked *with its own server*: the Pi
also starts the small game server that connects the two devices. You don't have to set
anything up.

- **Update:** click **Update from repository** next to it.
- **Remove:** untick it and click **Save**. This also stops and deletes the game server.

This version needs an SE48 server that supports plugin servers. On an older one the game page
opens, but games on two devices don't work: update SE48 first.

## Who can do what

| | Who |
|---|---|
| Play the game and chat | everyone who can reach the Pi – no password |
| Install, update or remove it on the Pi | only the Pi's admin |
| Read or download the game's code | everyone – the repository is public, so the Pi can download it |
| Change the game's code | only the repository owner |

The game page runs in a sandbox in the browser: it can't see the admin login or change the
Pi's settings, and it stores nothing on the device. The game server runs locked down on the
Pi as well. It can't reach the internet or other parts of the Pi, and it keeps games and chat
messages only in memory.

## Problems?

- **"There is no game with this code":** check the code. Games end 30 minutes after the last
  move, or when the Pi restarts. Start a new one.
- **"This game already has all its players":** a game is for two devices. Start a new game.
- **"The game server can't be reached" / "Reconnecting …":** the device lost the Wi‑Fi, or
  the game server is restarting. It reconnects by itself. If it doesn't, the admin can click
  **Update from repository** on the Plugins page.
- **"git: … not found" when adding:** check the address. It must be exactly the one above,
  starting with `https://`.
- **"pip: …" when adding:** the Pi couldn't download the game server's packages. Check its
  internet connection and try again.

More about plugins in the SE48 server's help: **Help** → **Plugins: games & apps**.

---

Developers: see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
