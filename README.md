# Tic Tac Toe – a game for your SE48 server

The classic 3×3 game, as a plugin for the SE48 Raspberry Pi server.
Everyone who can reach your Pi can play it in the browser, on a phone or a computer.
Nothing to install on the devices, no account, no app.

![The cat logo](logo.svg)

## Play

Open `https://<name>.local/play` and pick **Tic Tac Toe**, or go straight to
`https://<name>.local/tictactoe/`. (`<name>` is your Pi's name.)

Choose your opponent at the top:

| Mode | What happens |
|---|---|
| **Cat · easy** | You play X against the cat (O). The cat is playful: about every other move is a random one. |
| **Cat · hard** | The cat plays perfectly. You can draw, but you can't win. |
| **2 players** | Two people take turns on the same device. |

- Tap a field to place your mark. Three in a row – across, down or diagonally – wins.
- **New round** starts the next game. The players take turns starting.
- The score counts wins and draws. It starts at 0 when you switch modes or reload the page;
  nothing is saved.
- **← All games** takes you back to the list of games.

## Install it on your Pi (admin)

You need the Pi's admin password, and the Pi needs internet over its ethernet cable.

1. Open the Pi's configuration page and log in.
2. Go to **Plugins** → **Add a plugin**.
3. Paste `https://github.com/sengerchristian2/se48-tictactoe.git` and click **Add**.

The game shows up in the list, ticked, as `/tictactoe/`.

- **Update:** click **Update from repository** next to it to get the newest version.
- **Remove:** untick it and click **Save**.

## Who can do what

| | Who |
|---|---|
| Play the game | everyone who can reach the Pi – no password |
| Install, update or remove it on the Pi | only the Pi's admin |
| Read or download the game's code | everyone – the repository is public, so the Pi can download it |
| Change the game's code | only the repository owner |

The game runs entirely in the player's browser, in a sandbox: it can't see the admin
login, can't change the Pi or its settings, and stores nothing on the device.

## Problems?

- **"git: … not found" or "Authentication failed" when adding:** check the address – it must
  be exactly the one above, starting with `https://`.
- **"git took too long":** the Pi has no internet. Check its ethernet cable.
- **The page loads but the board doesn't react:** reload the page. If that doesn't help,
  update the plugin from the Plugins page.

More about plugins in the SE48 server's help: **Help** → **Plugins: games & apps**.

---

Developers: see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
