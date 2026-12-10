<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiSchulte Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiSchulte</h1>
<h3 align="center">Where your eyes lead, your fingers follow.</h3>

<p align="center">A clean, lightweight, and privacy-first Schulte Table (舒尔特方格) attention trainer, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/YiSchulte">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiSchulte/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20128%20KB-blue" alt="Single File about 128 KB"></a>
  <a href="https://github.com/lingyicute/YiSchulte"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiSchulte"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiSchulte"><img src="https://img.shields.io/github/stars/lingyicute/YiSchulte?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 Overview

A Schulte Table is a grid of shuffled numbers that you must find **in order, from 1 to N, as fast as you can**. It is a classic exercise for visual search, peripheral vision and sustained attention. Most web versions are one fixed 5×5 grid, a stopwatch you cannot pause, and no record of how you are improving.

**YiSchulte** rebuilds the exercise properly: **four grid sizes**, a **"ready" veil** that hides the numbers until you are set, a stopwatch that only counts real play, a **miss counter**, a limited **hint** for when you are truly stuck, and records kept separately for **fastest time** and **fewest misses**. It ships as **one self-contained HTML file** with no image or script assets.

<br>

## ✨ Features

- **🔢 A Fair Exercise**
  - Numbers are hidden behind a blurred veil until you press **Ready (准备好了)**; the clock starts at that moment, not when the page loads.
  - Tap the numbers **1 → N** in order. A correct tap fills the cell with the theme colour; a wrong tap shakes the cell and adds one **miss**.
  - The **next target** and the live **timer** (to 0.1 s) are always visible, and the clock **pauses** when a dialog is open or the tab is hidden.
  - **Hint (提示)** flashes the next number; two hints per round, with a badge showing how many remain. Runs that used a hint never set a record.

- **🎯 Four Grid Sizes**
  - **简单 Easy** 3×3 (1–9) · **中等 Medium** 4×4 (1–16) · **困难 Hard** 5×5 (1–25) · **专家 Expert** 6×6 (1–36).
  - Difficulty chips rebuild the grid instantly, and the layout scales with the viewport.

- **📊 Records Worth Chasing**
  - **Fastest time** and **fewest misses** are tracked separately, per difficulty — only for hint-free runs.
  - The best-times dialog lists every difficulty together with how many times you have cleared it; and one menu item to clear the records.

- **🎨 Material You & Polished Design**
  - **Dynamic theming**: eight palettes, each generating a full tonal token set — surfaces, containers, primary, outlines — for both light and dark modes.
  - A loading veil while styles and the embedded font initialise; deal-in animation, pop on a correct tap, shake on a miss.
  - Day / Night mode with the initial choice taken from `prefers-color-scheme` (applied before first paint), live `theme-color` updates, and `prefers-reduced-motion` support.
  - Two-column layout on wide and landscape screens.

- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — the page, fonts and icons are all inlined, so it works offline.
  - Records and preferences sit in `localStorage` under a single key (`yischulte.web.v1`); nothing is uploaded.
  - Licensed under **AGPL-3.0**.

- **♿ Built to Be Usable**
  - Full keyboard play (`↑ ↓ ← →` / `W A S D` to move, `Space` / `Enter` to select, `H` for a hint, `R` to restart, `Esc` to close overlays) with an on-screen key legend.
  - ARIA roles, labelled controls, a live region that announces the next target and misses, and focus-visible outlines throughout.

<br>

## 🛠️ Why YiSchulte? (Under the Hood)

### 1. A Stopwatch That Only Counts Real Play
The clock does not start until you lift the "ready" veil, pauses while a dialog is open or the tab is in the background, and is shown to a tenth of a second — so a recorded time measures searching speed, not how fast you can reach the mouse. Time and misses are ranked separately because speed and accuracy are different skills.

### 2. Assists Without Cheating the Leaderboard
Many trainers either offer no help or quietly let you peek. YiSchulte budgets two visible hints per round and keeps any assisted run out of your records, so your personal bests always mean something.

### 3. One File, Embedded Font, Zero Assets
The only embedded assets are a **subset of the "Nebulove" typeface** and a three-glyph emoji subset, generated by the included `scripts/subset_font.py`, which walks the page, collects exactly the characters it can render (plus ASCII and CJK punctuation) and writes base64 WOFF2 back into the HTML. Icons and favicons are inlined as `data:` URIs too. The result is a rich-looking game with **no external requests at all**.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

### Option 1 — Just open it
Download `index.html` (or clone the repository) and double-click the file. It works straight from disk, offline.

### Option 2 — Serve it locally
```bash
git clone https://github.com/lingyicute/YiSchulte.git
cd YiSchulte
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 3 — Publish it anywhere
Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host — a single file is the entire deployment.

### Requirements
- **Browser**: any modern browser (Chrome, Edge, Firefox, Safari, or their mobile counterparts).
- **Network**: not required. Zero requests are made to any server.
- **Storage**: `localStorage` only, for preferences and records.

<br>

## 🔨 Building from Source

There is no build step: `index.html` is the source *and* the artifact.

1. **Clone the repository**:
   ```bash
   git clone https://github.com/lingyicute/YiSchulte.git
   cd YiSchulte
   ```

2. **Edit and reload** — markup, styles and game logic live in the same file; the `DIFFS` table at the top of the script defines every difficulty (columns × rows), which is the quickest way to experiment.

3. **Refresh the embedded font (optional)** — after changing UI copy, re-subset the inlined typefaces so new glyphs are included (the page falls back to system fonts for anything missing and never downloads a remote font):
   ```bash
   pip install fonttools brotli
   python3 scripts/subset_font.py --check    # report only
   python3 scripts/subset_font.py            # download source fonts, subset & embed in place
   # or use local source fonts:
   python3 scripts/subset_font.py --nebulove /path/to/Nebulove.woff2 --emoji /path/to/Yomi-UI-Emoji.ttf
   ```

<br>

## 🤗 Contributing

Contributions are always welcome!
- **Bug Reports & Feature Requests**: submit an issue on the [GitHub Issue Tracker](https://github.com/lingyicute/YiSchulte/issues).
- **Pull Requests**: keep the single-file, zero-dependency philosophy intact and match the existing code style.
- **Translations**: the interface is currently Simplified Chinese — an i18n layer plus translated string tables would be very welcome.

<br>

## 📄 License

```text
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
