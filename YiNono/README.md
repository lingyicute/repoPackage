<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiNono Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiNono</h1>
<h3 align="center">A simple and beautiful H5 Nonogram.</h3>

<p align="center">A clean, lightweight, and privacy-first 数织 (Nonogram / Picross) game, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/YiNono">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiNono/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20175%20KB-blue" alt="Single File about 175 KB"></a>
  <a href="https://github.com/lingyicute/YiNono"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiNono"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 Overview

Most web Nonograms are either a fixed handful of hand-drawn pictures, or random noise that cannot actually be solved without guessing. Both stop being fun quickly.

**YiNono** generates a fresh puzzle every time — and **verifies it with a built-in line solver**, so every board can be finished by pure logic, no guessing required. It offers **four board sizes**, drag-to-paint input, a mark pen for known-empty cells, undo, limited hints, per-difficulty auto-saved progress, and a reveal of the finished picture when you win. It ships as **one self-contained HTML file** and even synthesises its own sound effects.

<br>

## ✨ Features

- **🧩 Puzzles You Can Always Solve**
  - Every puzzle is generated randomly and **checked by a row/column line solver** before you see it — the clues are guaranteed to be solvable by logic alone.
  - Lines count as solved by **matching the clues**, not by matching one stored answer, so any valid solution wins.
  - Clues dim as soon as their row or column is satisfied.

- **🎯 Four Board Sizes**
  - **简单 Easy** 5×5 · **中等 Medium** 10×10 · **困难 Hard** 15×15 · **专家 Expert** 20×20.
  - Cell size is computed from the clue lengths and the viewport, so the whole board fits on phones and desktops alike; guide gaps every five cells keep large boards readable.

- **🖌️ Input That Feels Right**
  - **Click or drag** to paint a whole row or column in one stroke; the stroke locks to the axis you start moving along.
  - **Fill / Mark** pens (the mark pen puts a ✕ on cells that must be empty); right-click temporarily swaps pens.
  - **Undo**, plus **hints** that first fix a wrongly filled cell and otherwise reveal one correct cell (limited per round).
  - Row and column of the cell under your pointer or keyboard cursor are highlighted.

- **📊 Records & Resume**
  - **Fastest time** and **clear count** tracked per difficulty.
  - Your in-progress puzzle is saved **per difficulty** as you play — switch sizes or close the tab and pick up exactly where you left off.

- **🎨 Material You & Polished Design**
  - **Dynamic theming**: eight palettes (紫罗兰, 天空蓝, 青色, 翠绿, 琥珀黄, 暖橙, 玫粉, 珊瑚红), each generating a full tonal token set — surfaces, containers, primary, tertiary, outlines — for both light and dark modes.
  - Segmented buttons, tonal round actions, chips, switches, dialogs, popovers and a snackbar, all following Material 3 shapes and motion.
  - Day / Night mode with the initial choice taken from `prefers-color-scheme`, live `theme-color` updates, and `prefers-reduced-motion` support.
  - Winning reveals the finished picture.

- **🔊 Sound Without Audio Files**
  - Effects are **synthesised at runtime** with the Web Audio API and can be switched off from the menu.

- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — fonts, icons and favicons are all inlined.
  - Preferences, records and saved puzzles live in `localStorage` under a single key (`yinono.web.v1`); nothing is uploaded.
  - Licensed under **AGPL-3.0**.

- **♿ Built to Be Usable**
  - Full keyboard play (`↑ ↓ ← →` / `W A S D` to move, `Space` to fill, `X` to mark, `Backspace` to clear, `T` to switch pens, `Z` to undo, `H` for a hint, `R` for a new puzzle).
  - ARIA labels on every cell and clue, live regions, focus-visible outlines.

<br>

## 🛠️ Why YiNono? (Under the Hood)

### 1. A Solver That Guards Every Puzzle
For each candidate picture the generator computes the clues and runs a **dynamic-programming line solver** (prefix/suffix feasibility over each row and column, iterated to a fixed point). Only pictures that the solver can fully determine are served; bad ones are discarded in milliseconds, even at 20×20.

### 2. Layout That Adapts to the Clues
Clue gutters are sized from the actual clues of the current puzzle, then the largest cell size that fits the viewport (and, on wide screens, its height) is chosen. Five-cell guide gaps are made with zero-width grid tracks, so the DOM stays a single flat grid.

### 3. Embedded Font, Synthesised Audio, Zero Assets
The only embedded assets are subsets of the "Nebulove" typeface and the Yomi UI emoji font, generated by the included `font_subsetting.py`, which writes base64 WOFF2 back into the HTML. Sound is generated with Web Audio. The net result is a rich-looking game with **no external requests at all**.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

### Option 1 — Just open it
Download `index.html` (or clone the repository) and double-click the file. It works straight from disk, offline.

### Option 2 — Serve it locally
```bash
git clone https://github.com/lingyicute/YiNono.git
cd YiNono
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 3 — Publish it anywhere
Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host — a single file is the entire deployment.

### Requirements
- **Browser**: any modern browser (Chrome, Edge, Firefox, Safari, or their mobile counterparts).
- **Network**: not required.
- **Storage**: `localStorage` only.
- **Permissions**: none — sound plays only after you interact with the page.

<br>

## 🔨 Building from Source

There is no build step: `index.html` is the source *and* the artifact.

1. **Clone the repository**:
   ```bash
   git clone https://github.com/lingyicute/YiNono.git
   cd YiNono
   ```

2. **Edit and reload** — markup, styles and game logic live in the same file. The pure puzzle logic (clues, line solver, generator) sits between the `CORE:BEGIN` / `CORE:END` banner comments and has no DOM dependency; the difficulty table (`DIFFS`) is at the top of the script.

3. **Regenerate the embedded fonts (optional)** — after changing UI copy, refresh the inlined subsets so new glyphs are included:
   ```bash
   pip install fonttools brotli
   python3 font_subsetting.py index.html \
     --nebulove /path/to/Nebulove.woff2 \
     --emoji /path/to/Yomi-UI-Emoji.ttf
   ```

<br>

## 🤗 Contributing

Contributions are always welcome!
- **Bug Reports & Feature Requests**: submit an issue on the [GitHub Issue Tracker](https://github.com/lingyicute/YiNono/issues).
- **Pull Requests**: keep the single-file, zero-dependency philosophy intact and match the existing code style.
- **Translations**: the interface is currently Simplified Chinese — an i18n layer plus translated string tables would be very welcome.

<br>

## 📄 License

```text
Copyright (C) 2026 lingyicute <li@92li.uk>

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
