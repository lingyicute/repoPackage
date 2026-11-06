<br>
<br>
<br>
<br>
<p align="center">
  <img src="./icon.svg" alt="YiRect Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiRect</h1>
<h3 align="center">Drag a box, make it ten.</h3>

<p align="center">A clean, lightweight, and privacy-first number-clearing puzzle, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="https://rect.92li.uk">🎮 Play Online</a> •
  <a href="https://github.com/lingyicute/YiRect">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiRect/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-83%20KB-blue" alt="Single File 83 KB"></a>
  <a href="https://github.com/lingyicute/YiRect"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiRect"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiRect"><img src="https://img.shields.io/github/stars/lingyicute/YiRect?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 Overview

Number-clearing games usually come in two flavours: a wall of ads wrapped around a random grid that might not even be finishable, or a rigid "pick two that add up to ten" routine that stops being interesting after a minute and forgets your best score the moment you close the tab.

**YiRect** turns the idea into a spatial puzzle. Press, drag, and frame **any rectangle** on the board — if the digits inside add up to **exactly 10**, they vanish. Every board is **solvable by construction**, chains of quick clears build a **combo multiplier**, and your best scores are kept locally. The entire game — markup, styles, logic, font — is **one self-contained HTML file** with **zero dependencies** and **zero network requests**.

<br>

## ✨ Features

- **🔟 A Puzzle You Can Always Finish**
  - **Drag to frame a rectangle** — empty cells inside the box count as zero, so a box can sweep across gaps left by earlier clears.
  - **Every board is guaranteed solvable** — the grid is generated backwards from a clearable tiling, so a perfect clear always exists at the start of a round.
  - **No spoilers while dragging** — the live sum is hidden during the drag, and a missed box only flashes its total briefly (over 10 is styled differently from under 10) before fading away.
- **🎯 Five Modes**
  - **简单 Easy** 6×6 · **中等 Medium** 8×8 · **困难 Hard** 10×10 · **专家 Expert** 12×12.
  - **无尽 Endless** — start at Easy, clear the board to move up to Medium, then Hard, and Hard from there on. Scores accumulate across levels while hints and shuffles reset each level.
  - Mode chips switch instantly, and the last mode you played is remembered.
- **🔥 Combos, Hints & Shuffles**
  - **Combo scoring** — every cleared cell is one point, and clearing again within **5 seconds** chains a combo with a live countdown bar: each extra link adds a **+50% bonus**, capped at **+250%**.
  - **4 hints per level** highlight a clearable rectangle for a few seconds.
  - **3 shuffles per level** rearrange the remaining digits and try hard to leave you with at least one valid move.
  - If no move is left and the shuffles are gone, the round ends in a defeat; only a fully cleared board counts as a win.
- **📊 Records**
  - **Best score per mode**, shown live above the board and in the "How to play & records" dialog.
  - A **"new record"** callout on the result screen, plus a button to wipe all records.
  - The timer pauses while the tab is hidden, so switching windows never costs you time.
- **📳 Responsive & Tactile**
  - Pointer Events with pointer capture: mouse, touch and pen all drag the same way, and dragging outside the board keeps tracking.
  - Short **haptic tick** on every successful clear via `navigator.vibrate` on supporting devices.
  - Clearing, shuffling and score animations, all reduced to near-instant under `prefers-reduced-motion`.
- **🎨 Material You & Polished Design**
  - **Dynamic theming**: twelve preset accent hues plus a **custom hue slider (0–359°)**, each generating a complete Material token set (background, surfaces, primary, containers, outlines, tertiary) for both modes.
  - **Day / Night mode** with the initial choice taken from `prefers-color-scheme`, `<meta name="theme-color">` kept in sync, and a logo and favicon that retint with your accent.
  - Result dialogs with score, time and best for the round.
- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — the game is fully self-contained and works with the network switched off.
  - Records, mode and theme live in `localStorage` (`tc_best`, `tc_mode`, `tc_theme`); nothing is ever uploaded.
  - Licensed under **AGPL-3.0**.
- **⌨️ Keyboard Shortcuts**
  - `H` shows a hint, `R` shuffles, `N` starts a new game, `Esc` closes any dialog.
  - Starting over in the middle of a scoring round asks for confirmation first, so a stray key never throws away a good run.

<br>

## 🛠️ Why YiRect? (Under the Hood)

### 1. Boards Are Built Solvable, Not Hoped Solvable

Instead of scattering random digits and checking afterwards, the generator works backwards. It first **tiles the whole grid with rectangles** (2×1, 1×2, 3×1, 2×2 and so on up to 5×1 and 1×5, weighted so small pieces dominate) using a node-budgeted backtracking search. Each tile is then filled with a **random composition of 10** into 2–5 parts of 1–9, shuffled inside the tile. Clearing the tiles in any order always empties the board, so the opening position is never a dead end. If a tiling attempt blows its search budget, the generator retries, and as a last resort falls back to simple horizontal pairs.

### 2. Instant Move Detection with Prefix Sums

Hints, "no moves left" detection and shuffle validation all depend on answering one question quickly: *is there any rectangle whose sum is 10?* YiRect builds a **2D prefix-sum table** and evaluates every candidate rectangle in constant time, breaking out early as soon as a row span overshoots 10. Found boxes are then **shrunk to the tightest bounding box** around their non-empty cells, so hints point at exactly the digits that matter. Even on the 12×12 Expert board the check is effectively instantaneous.

### 3. Honest Shuffling

A shuffle doesn't just permute and hope. It reshuffles the remaining digits up to **400 times**, stopping at the first arrangement that contains at least one valid move. Only if every attempt fails does it tell you so — and if that happens with no shuffles left, the round ends rather than leaving you staring at an unwinnable board.

### 4. Zero-Dependency, Zero-Network Architecture

`index.html` contains everything — including a base64-embedded subset of the "Nebulove" typeface — and makes **no external requests at all**. That means it runs from `file://`, from a static host, or offline on a phone, and there is nothing to audit: no framework, no bundler, no analytics, no backend.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

### Option 1 — Play online

Open **[rect.92li.uk](https://rect.92li.uk)** in any modern browser.

### Option 2 — Just open it

Download `index.html` (or clone the repository) and double-click the file. It works straight from disk, offline.

### Option 3 — Serve it locally

```bash
git clone https://github.com/lingyicute/YiRect.git
cd YiRect
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 4 — Publish it anywhere

Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host — a single file is the entire deployment.

### How to Play

1. **Press and drag** across the board to frame a rectangle.
2. **Release** — if the numbers inside add up to exactly **10**, they are cleared and you score one point per cleared cell.
3. **Chain clears within 5 seconds** to build a combo and multiply your gains.
4. **Stuck?** Use a **hint** to see a valid box, or a **shuffle** to rearrange what is left.
5. **Clear every cell** to win.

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
   git clone https://github.com/lingyicute/YiRect.git
   cd YiRect
   ```
2. **Edit and reload** — the script is organised with banner comments (constants, storage, theming, board generation, move search, game flow, interaction, scoring, hints & shuffles, dialogs), so the generator and the UI parts stay easy to navigate.
3. **Ship it** — commit and push; with GitHub Pages enabled, the update is live immediately.

### Regenerating the embedded font subset

The page embeds a ~32 KB subset (296 glyphs) of the 1.25 MB "Nebulove" typeface instead of linking it from a CDN, which is what keeps the "zero network requests" promise. When you add or change **user-visible text**, regenerate the subset — otherwise the new characters are simply not in the font and fall back to a system font:

```bash
pip install fonttools brotli
python3 scripts/subset_font.py                     # rewrites the @font-face block of index.html in place
python3 scripts/subset_font.py --check             # only report, write nothing
python3 scripts/subset_font.py -o out.woff2        # optionally export the standalone subset font file
python3 scripts/subset_font.py --all-text          # conservative mode: keep every character found in the file
python3 scripts/subset_font.py --extra-chars glyphs.txt   # add characters from a text file
```

- The script downloads the source typeface from the [Nebulove](https://github.com/lingyicute/Nebulove) repository (or use `--ttf` to point at a local copy), and by default only collects text that is actually rendered — comments, CSS and script-internal text are ignored.
- It is **idempotent**: re-running it on an unchanged page produces no diff, and it replaces the previously generated comment block rather than stacking a new one.

<br>

## 🤗 Contributing

Contributions are always welcome!

- **Bug Reports & Feature Requests**: submit an issue on the [GitHub Issue Tracker](https://github.com/lingyicute/YiRect/issues).
- **Pull Requests**: keep the single-file, zero-dependency philosophy intact and match the existing code style.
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
