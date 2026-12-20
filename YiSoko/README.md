<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiSoko Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiSoko</h1>
<h3 align="center">Push every box home.</h3>

<p align="center">A clean, lightweight, and privacy-first Sokoban (推箱子), crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://soko.92li.uk">🎮 Play Online</a> •
  <a href="https://github.com/lingyicute/YiSoko">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiSoko/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20115%20KB-blue" alt="Single File about 115 KB"></a>
  <a href="https://github.com/lingyicute/YiSoko"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiSoko"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiSoko"><img src="https://img.shields.io/github/stars/lingyicute/YiSoko?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 Overview

Sokoban games tend to ship either a fixed handful of hand-made levels you finish in an evening, or a flood of random maps nobody has checked — some of which turn out to be impossible, and you only find out after twenty minutes of pushing.

**YiSoko** generates a fresh level every time and **proves it is solvable before you see it**. You play as a smiley face, push boxes onto the glowing rings, and pick one of **four difficulties that differ by the number of boxes**. The whole game — markup, styles, logic, level generator, solver, font — is **one self-contained HTML file** with **zero dependencies** and **zero network requests**.

<br>

## ✨ Features

- **📦 Always Solvable**
  - Levels are generated **backwards** (see below), so a solution is known by construction — and it is replayed and verified before the level is shown.
  - Never a dead-end opening, never a "sorry, this one is impossible".
- **🎯 Four Difficulties, Split by Box Count**
  - **简单 Easy** 2 boxes · 7×7 · **中等 Medium** 3 boxes · 7×7 · **困难 Hard** 5 boxes · 7×7 · **专家 Expert** 7 boxes · 8×8.
  - Typical shortest solutions grow from ~5–13 pushes (Easy) to ~25–40 pushes (Expert).
  - The last difficulty you played is remembered.
- **🙂 A Solid-Circle Smiley for a Porter**
  - It blinks, looks where it is heading, bumps into walls, and bounces when you win.
- **🕹️ Play Your Way**
  - **Keyboard**: arrow keys or `W` `A` `S` `D`, hold to keep walking.
  - **Touch**: swipe on the board to step, **tap any empty cell and the smiley walks there by itself**, plus an on-screen D-pad on touch devices.
  - Pointer Events throughout, so mouse, touch and pen behave the same.
- **🧠 Helpful, Not Hand-Holding**
  - **Unlimited undo** (`Z`), **restart** the same level (`R`), or roll a **new one** (`N`).
  - **3 hints per level**: an A\* solver computes the next push from *your current position* and puts an arrow on the box.
  - **Deadlock warning**: when a box is frozen in a corner, against a wall, or by other boxes, or when no push can get a box off a dead square, the game tells you so you can undo instead of pushing on in vain.
- **📊 Records**
  - **Fewest moves per difficulty** plus a solved counter: the current difficulty's best is shown above the board, and the full per-difficulty table lives in the "How to play & records" dialog.
  - A **"new record"** callout on the result screen, and a button to wipe all records.
  - The timer starts on your first move and pauses while the tab is hidden.
- **🎨 Material You & Polished Design**
  - **Dynamic theming**: twelve preset accent hues plus a **custom hue slider (0–359°)**, each generating a complete Material token set (background, surfaces, primary, containers, outlines, tertiary) for both modes.
  - **Day / Night mode** with the initial choice taken from `prefers-color-scheme`, `<meta name="theme-color">` kept in sync, and a logo and favicon that retint with your accent.
  - Boxes change colour and show a tick once they are home; all animation is reduced to near-instant under `prefers-reduced-motion`.
- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — fully self-contained, works with the network switched off.
  - Records, mode and theme live in `localStorage` (`ys_best`, `ys_stats`, `ys_mode`, `ys_theme`); nothing is ever uploaded.
  - Licensed under **AGPL-3.0**.
- **⌨️ Keyboard Shortcuts**
  - `Z` / `Backspace` undo, `R` restart, `H` hint, `N` new level, `Esc` closes any dialog.
  - Restarting or starting a new level in the middle of a game asks for confirmation first.

<br>

## 🛠️ Why YiSoko? (Under the Hood)

### 1. Levels Are Built Solvable, Not Hoped Solvable

Instead of scattering boxes and checking afterwards, the generator **plays the game in reverse**. It carves a room by dropping small random wall blocks (rejecting any that would split the floor into islands), puts every box **on a goal**, and then lets the player wander: each step it may **pull** the box behind it instead of pushing. A pull is the exact inverse of a push, so the final position is, by construction, one from which pushing everything back is possible. The generator keeps the most "scrambled" snapshot it saw, reverses the recorded moves into a forward solution, and **replays that solution on a fresh copy of the level** — a level that fails the replay is thrown away. The same seed always gives the same map.

### 2. A Solver That Answers From Wherever You Are

Hints can't just replay the generator's solution once you have wandered off it, so YiSoko ships a real solver: a **push-level, weighted A\*** over `(box positions, normalised player region)`. The heuristic is a **minimum-cost matching of boxes to distinct goals**, using precomputed per-goal push distances (reverse BFS). A separate nearest-goal push-distance map serves as a **dead-square map**: cells from which a box can never reach any goal are pruned immediately. The search runs in ~14 ms slices, yielding to the event loop between slices, so the page never freezes — even on a 7-box Expert board.

### 3. Deadlocks Detected the Moment They Happen

Besides dead squares, YiSoko recognises **freeze deadlocks** (a box that cannot move along either axis because of walls, dead squares, or other boxes that are themselves frozen), positions where the player can no longer reach a box to push into a non-dead cell, and boards where the boxes can no longer be matched one-to-one with the goals. Tests cover every position along the generator's solution path — and the solver's own solutions — to ensure they are never flagged, so the warning has no false alarms.

### 4. Zero-Dependency, Zero-Network Architecture

`index.html` contains everything — including a base64-embedded subset of the "Nebulove" typeface — and makes **no external requests at all**. It runs from `file://`, from a static host, or offline on a phone; there is no framework, no bundler, no analytics, no backend.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

### Option 1 — Play online

Open **[soko.92li.uk](https://soko.92li.uk)** in any modern browser.

### Option 2 — Just open it

Download `index.html` (or clone the repository) and double-click the file. It works straight from disk, offline.

### Option 3 — Serve it locally

```bash
git clone https://github.com/lingyicute/YiSoko.git
cd YiSoko
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 4 — Publish it anywhere

Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host — a single file is the entire deployment.

### How to Play

1. **Move** with the arrow keys / `WASD`, by swiping, or by tapping an empty cell.
2. **Push** a box by walking into it. You can push only one box at a time, and you can never pull.
3. **Cover every ring** with a box. Boxes turn colour and show a tick when they are home.
4. **Stuck?** Undo as often as you like, or spend a hint.
5. Fewer moves means a better record.

### Requirements

- **Browser**: any modern browser (Chrome, Edge, Firefox, Safari, or their mobile counterparts) with Pointer Events support.
- **Network**: not required. Zero requests are made to any server.
- **Storage**: `localStorage` only, for settings and records.
- **Permissions**: none — vibration is used only if your device offers it.

<br>

## 🔨 Building from Source

There is no bundler and no dependency to install: `index.html` *is* the artifact. The one generated part — the embedded font subset — has its generator checked in.

1. **Clone the repository**:
   ```bash
   git clone https://github.com/lingyicute/YiSoko.git
   cd YiSoko
   ```
2. **Edit and reload** — the script is split into a DOM-free `CORE` section (random, grid helpers, level generator, movement, deadlock detection, solver) followed by the UI (theme, game flow, interaction, hints, dialogs).
3. **Run the tests** (Node 18+, no packages needed):
   ```bash
   npm test        # or: node --test tests/core.test.cjs
   ```
   The tests load the shipped `index.html` itself and check that hundreds of generated levels across all four difficulties replay to a win, that the same seed gives the same map, that undo restores state exactly, that the deadlock detector never fires along a known solution, and that the solver's output really solves the level.
4. **Ship it** — commit and push; with GitHub Pages enabled, the update is live immediately.

### Regenerating the embedded font subset

The page embeds a ~44 KB subset (about 370 glyphs) of the 1.25 MB "Nebulove" typeface instead of linking it from a CDN, which is what keeps the "zero network requests" promise. When you add or change **user-visible text**, regenerate the subset — otherwise the new characters are simply not in the font and fall back to a system font:

```bash
pip install fonttools brotli
python3 scripts/subset_font.py                     # rewrites the @font-face block of index.html in place
python3 scripts/subset_font.py --check             # only report, write nothing
python3 scripts/subset_font.py -o out.woff2        # optionally export the standalone subset font file
python3 scripts/subset_font.py --all-text          # conservative mode: keep every character found in the file
python3 scripts/subset_font.py --extra-chars glyphs.txt   # add characters from a text file
```

- The script downloads the source typeface from the [Nebulove](https://github.com/lingyicute/Nebulove) repository (or use `--ttf` to point at a local copy). By default it drops HTML comments, `<style>` blocks and JavaScript comments, while script string contents still count because user-visible UI text lives in them.
- It is **idempotent**: re-running it on an unchanged page produces no diff, and it replaces the previously generated comment block rather than stacking a new one.
- The [Font Subset workflow](.github/workflows/subset.yml) runs the same script on pushes to `main` that touch `index.html`, the script, or the workflow itself (and when run manually), and commits only when the glyph set actually changes.

<br>

## 🤗 Contributing

Contributions are always welcome!

- **Bug Reports & Feature Requests**: submit an issue on the [GitHub Issue Tracker](https://github.com/lingyicute/YiSoko/issues).
- **Pull Requests**: keep the single-file, zero-dependency philosophy intact and match the existing code style. Run `npm test` first.
- **Translations**: the interface is currently Simplified Chinese — an i18n layer plus translated string tables would be very welcome.

<br>

## 📄 License

```
Copyright (C) 2026 lingyicute

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.
```
