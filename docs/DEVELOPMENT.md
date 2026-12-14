# Developer guide

How this plugin is built, how the SE48 server loads it, and how to change and release it.
For players and admins, see the [README](../README.md).

The server lives in a separate repository (locally: `../SE48`). The parts that matter here:
`pi/webui/plugins.py` (install/update), `pi/webui/app.py` (`PLUGIN_CSP`, the `/<id>/` routes)
and `docs/plugins.md` (the plugin rules for admins and authors).

## Files

| File | Purpose |
|---|---|
| `plugin.json` | manifest: `id` (= URL path), `name`, `description`, `version`, `entry` |
| `index.html` | the entry page: markup only, no inline script |
| `game.js` | all game logic, one classic script in an IIFE |
| `style.css` | layout and colours |
| `logo.svg` | the cat, used as favicon and in the header |
| `README.md` | for players and admins |
| `docs/DEVELOPMENT.md` | this file |

There is no build step and no dependency. What is in the repository is what the Pi serves.

## How the server loads the plugin

1. The admin pastes the repository address on **Plugins**. The Pi runs a shallow
   `git clone --depth 1` over **https only**, with no credentials
   (`GIT_TERMINAL_PROMPT=0`) – so the repository **must stay public**.
2. It deletes `.git`, reads `plugin.json` and checks it:
   - `id`: `^[a-z][a-z0-9-]{1,30}$`, not a name the server uses itself (`play`, `plugins`,
     `login`, `static`, …), and not already used by a plugin from a different repository.
   - `entry` must exist (default `index.html`). `name` is cut to 60 characters,
     `description` to 300, `version` to 30.
   - Total size at most 50 MB.
3. It swaps the new folder into place. **Update from repository** repeats this from the same
   address and branch/tag; the installed commit is recorded.
4. Files are served at `/<id>/<path>`. Paths with a segment starting with `.` are never
   served. **Every other file in the repository is public on the Pi**, including this
   documentation – so never commit anything private.

The Pi only serves files; it never executes plugin code.

## The sandbox

Plugin pages are served with this Content-Security-Policy (from `app.py`):

```
default-src 'self'; img-src 'self' data:; media-src 'self' data:;
style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self';
base-uri 'none'; form-action 'self'; frame-ancestors 'none';
sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads
```

Consequences for the code:

- **Own files only.** No CDNs, fonts or images from elsewhere.
- **No inline JavaScript**: no `<script>…</script>`, no `onclick=""`. Inline `style` is fine.
- **Classic scripts**, not `type="module"`: the sandboxed page has an opaque origin, so
  module scripts fail the CORS check.
- **No `localStorage`, `sessionStorage`, IndexedDB or cookies**: they throw in the sandbox.
  Keep state in variables (that's why the score resets on reload).
- Links to the server (`/play`) and between the plugin's own pages work normally.
- The page cannot read the admin session or the configuration pages.

## Game code (`game.js`)

All state lives in the closure:

| Variable | Meaning |
|---|---|
| `board` | array of 9 strings: `""`, `"X"` or `"O"`, indices 0–8 row by row |
| `turn` | whose move it is, `"X"` or `"O"` |
| `over` | the round has ended |
| `starter` | who starts the next round; alternates every round |
| `mode` | `"cat-easy"`, `"cat-hard"` or `"two"` |
| `score` | `{X, O, draw}`, reset when the mode changes |

Flow: `newRound()` → clicks call `play(i)` → `winner(board)` checks the 8 `LINES` →
`finish(w)` on a win or draw, otherwise the turn passes. Against the cat, the human is
always X; when it's O's turn, `catMove()` runs after a 450 ms delay. `render()` redraws
everything from state – it is the only function that touches the cells.

The cat:

- **hard:** full `minimax` (O maximises, X minimises; scores `10 − depth` / `depth − 10`,
  so it prefers quick wins and slow losses). The tree is small enough to search completely.
  It never loses.
- **easy:** with probability 0.5 a random free field, otherwise the minimax move.

Accessibility: cells are `<button>`s with `aria-label`s that include their mark; the status
line is `aria-live="polite"`; the mode buttons use `aria-pressed`.

## Run locally

```sh
python3 -m http.server 8000     # then open http://localhost:8000
```

Opening `index.html` as a file also works. Neither applies the server's CSP, so check in
the browser console that you didn't add inline script or storage – or test it on a Pi.

### Test on a Pi

Push to a branch, then on the Pi's **Plugins** page add the repository with that branch in
**Branch or tag (optional)**. Afterwards add it again with that field empty, to go back to `main`.

## Release

1. Change the code, test locally and on a Pi.
2. Raise `version` in `plugin.json` (semantic versioning: bug fix → patch, new feature →
   minor).
3. Commit and push to `main`. Optionally tag it: `git tag v1.1.0 && git push --tags`.
4. Admins get it with **Update from repository**. Nothing updates automatically.

Do not change `id`: it is the plugin's address, and Pis that already have it installed would
end up with two copies.

## Access to the repository

The repository is public **for reading only**: the Pis need to clone it without a password.
Writing is restricted:

- Only the owner has write access; there are no other collaborators or deploy keys.
- `main` is protected against force pushes and deletion.
- The wiki and projects are turned off, so there is nothing anonymous users can edit.
- GitHub Actions tokens are read-only and can't approve pull requests; workflows from
  outside contributors' pull requests only run after the owner approves them.
- Anyone can fork the repository or open a pull request, but only the owner can merge.

To contribute: fork, change, open a pull request against `main`.
