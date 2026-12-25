# Sovereign

Chess and checkers (American 8x8, International 10x10) in a 3D gallery.

![Sovereign with the walnut and ivory set](docs/burl.jpg)

- **Play** a friend on one device, or the computer at eight strengths.
- **Three sets**: Staunton Burl & Ivory, Carrara Marble & Obsidian, Gilded Glass & Smoked Quartz.
- **Openings**: 3,865 named chess lines with ECO codes and strategy notes, plus the traditional American checkers names. Any of them can be previewed on the board.
- **Coaching**: live evaluation, graded moves, and callouts for forks, pins, skewers, sacrifices, multi-jumps and kings.
- **Replay, save and export** games as PGN or PDN. Works on phones and desktops.

| Marble & Obsidian | Glass & Quartz |
| --- | --- |
| ![Marble set](docs/marble.jpg) | ![Glass set](docs/glass.jpg) |

## Run it

You need [Node.js](https://nodejs.org) 20 or later.

    npm install
    npm run dev      # local server
    npm test         # rules, openings, tactics, search
    npm run build    # static site in dist/

The contents of `dist/` can go on any static web host.

## Where things live

| Folder | Job |
| --- | --- |
| `src/rules` | Legal moves, notation, results. Chess goes through chess.js; draughts has its own engine, checked against published perft counts. No 3D or interface imports. |
| `src/ai` | Web Workers: Stockfish 10 (WebAssembly), a chess.js fallback search, and alpha-beta for checkers. Strengths are in `levels.ts`. |
| `src/analysis` | Opening lookup by position, fork/pin/skewer/sacrifice detection, move grading. |
| `src/scene` | Three.js room, board, pieces, animation, camera. Receives snapshots and plies, never decides anything about the game. |
| `src/app/controller.ts` | The only place where rules, AI, scene and sound meet. |
| `src/ui` | Panels, drawers, callouts, shortcuts. |
| `scripts` | `sculpt.mjs` bakes the knight and bishop meshes. `build-data.mjs <openings-dir> <stockfish.js-package-dir>` rebuilds the opening book and engine file. |

## Credits and licences

- Stockfish 10, compiled by Niklas Fiekas (github.com/niklasf/stockfish.js), GPL-3.0. Licence text: `public/engine/COPYING.txt`. Because the engine ships with the site, share the site under GPL-3.0 terms or remove `public/engine`; the built-in search then takes over.
- Opening names: lichess-org/chess-openings, CC0.
- chess.js (BSD-2-Clause), three.js (MIT), Marcellus and Instrument Sans (OFL).
