<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiFlow Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiFlow</h1>
<h3 align="center">A simple and beautiful H5 one-stroke drawing puzzle.</h3>

<p align="center">A clean, lightweight, and privacy-first "draw it without lifting your pen" game, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/YiFlow">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiFlow/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20174%20KB-blue" alt="Single File about 174 KB"></a>
  <a href="https://github.com/lingyicute/YiFlow"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiFlow"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiFlow"><img src="https://img.shields.io/github/stars/lingyicute/YiFlow?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 Overview

The one-stroke puzzle (一笔画, *Eulerian path*) is as old as the Seven Bridges of Königsberg: trace every line of a figure exactly once, without lifting your pen. Most web versions ship a handful of hand-made levels, let you wander into dead ends without telling you, and feel the same on every level.

**YiFlow** is the careful version: **an endless supply of freshly generated puzzles that are guaranteed to be solvable**, **four difficulties** with their own grid size, line count, time budget and score multiplier, a pen that **snaps to the figure** while you drag, and a **time-attack run** that rewards clean, confident drawing. It ships as **one self-contained HTML file** and synthesises its own sound effects, so there is no asset to download.

<br>

## ✨ Features

- **✏️ The One-Stroke Rule Set, Done Right**
  - Press a dot and drag along the lines; the pen snaps onto the next dot as you pass it, even if your finger moves fast.
  - Every line can be drawn **only once**, dots can be visited as often as you like.
  - Drag back (or tap the previous dot) to retract a step. Tap a neighbouring dot to walk there, or move the pen with the arrow keys / `W` `A` `S` `D`.
  - Puzzles are built by a random **edge-unique walk** over a dot lattice, so every level is solvable by construction, and a loop bias makes sure there are cycles and forks instead of a plain snake.
  - A real **Euler-path checker** (connectivity + odd-vertex parity) powers hints and dead-end detection.

- **🎯 Four Difficulties**
  | Difficulty | Dot lattice | Lines per level | Run time | Diagonals | Dead-end warning | Score multiplier |
  | --- | --- | --- | --- | --- | --- | --- |
  | **简单 Easy** | 4×4 | 9–12 | 120 s (+8 s / level) | – | ✓ | ×1 |
  | **中等 Medium** | 5×5 | 15–19 | 150 s (+12 s / level) | – | ✓ | ×2 |
  | **困难 Hard** | 6×6 | 22–27 | 180 s (+15 s / level) | some | – | ×3 |
  | **专家 Expert** | 7×7 | 32–40 | 210 s (+20 s / level) | every cell | – | ×5 |

  Best scores and the most levels cleared are tracked separately for every difficulty.

- **⏱️ Time-Attack Run**
  - One countdown for the whole run; every cleared level adds time (capped at 1.5× the starting time).
  - **Flawless clear** — no undo, no reset, no hint, no skip — earns bonus points, bonus seconds and builds a **combo**.
  - **Hint** (💡) highlights a line that cannot lead into a dead end (or a valid starting dot) and costs time. **Skip** swaps the puzzle for a fresh one, also for time. Both break your combo.

- **🏆 Clear, Honest Feedback**
  - **Smooth drawing** — a glossy pen trail, a pulsing pen head, a partial segment that follows your finger, and a shimmering sweep when you finish.
  - **Dead ends** — Easy and Medium warn you as soon as the figure can no longer be completed; Hard and Expert only speak up when you are truly stuck.
  - **Record tracking** — the result screen states exactly whether you set a new best, or how far you are from it.
  - **Pause anywhere** — `Space` / `P`, the pause button, opening any dialog, or switching tabs pauses automatically (and the board is covered, so no peeking).

- **🔊 Sound Without Audio Files**
  - Effects are **synthesised at runtime** with the Web Audio API; every line you draw climbs a pentatonic scale.
  - Audio unlocks on first interaction (per browser policy) and can be switched off from the menu.

- **🎨 Material You & Polished Design**
  - **Dynamic theming**: eight accents (紫罗兰, 天空蓝, 青色, 翠绿, 琥珀黄, 暖橙, 玫粉, 珊瑚红) each generating a full Material token set; the canvas is painted with the active tokens.
  - Day / Night mode with the initial choice taken from `prefers-color-scheme`, live `theme-color` updates, and `prefers-reduced-motion` support.
  - Crisp on high-DPI screens: the canvas is rendered at the device pixel ratio and re-fitted on resize.

- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — fonts and icons are inlined as `data:` URIs.
  - Preferences and records live in `localStorage` (`yiflow-*`); nothing is uploaded.
  - Licensed under **AGPL-3.0**.

- **♿ Built to Be Usable**
  - Playable with mouse, touch **or keyboard only** (arrow keys pick a starting dot and then move the pen), labelled buttons, a focus-trapped dialog system and an `Esc` shortcut for overlays.

<br>

## 🛠️ Why YiFlow? (Under the Hood)

### 1. A Pure, Testable Core
All rules live in a small block of DOM-free functions (`generatePuzzle`, `canFinish`, `findHint`, `scoreLevel`) fenced by `CORE-START` / `CORE-END` comments. The automated tests load exactly that block, so puzzle solvability, the Euler-path checker, dead-end detection and scoring are verified without a browser.

### 2. Solvable by Construction
A puzzle is the trail of a random walk that never reuses a line. That trail *is* a valid solution, so no solver is needed at generation time; the solver-style checker is only used at play time for hints and dead-end warnings. Diagonals are limited to one per lattice cell, which keeps every figure planar — lines never cross.

### 3. Synthesised Audio, Zero Assets
Sound is generated with the Web Audio API. The same philosophy applies to type: the "Nebulove" typeface is embedded as a **subset** produced by `scripts/subset_font.py` from the glyphs this page renders, so not even the font is fetched from the network.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

### Option 1 — Just open it
Download `index.html` (or clone the repository) and double-click the file. It works straight from disk, offline.

### Option 2 — Serve it locally
```bash
git clone https://github.com/lingyicute/YiFlow.git
cd YiFlow
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 3 — Publish it anywhere
Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host — a single file is the entire deployment.

### Controls

| Action | Keyboard | Mouse / Touch |
| --- | --- | --- |
| Draw | `↑ ↓ ← →` or `W A S D` (move the pen) | Press a dot and drag along the lines / tap a neighbouring dot |
| Choose a starting dot (keyboard) | Arrow keys, then `Enter` | Press any dot |
| Undo one step | `Z` or `Backspace` | Drag back / **撤销** |
| Reset the figure | `X` | **重置** |
| Hint | `H` | **提示** |
| Skip to a new puzzle | `N` | **换题** |
| Start | `Space` or `Enter` | **开始游戏** |
| Pause / resume | `Space` or `P` | Pause button |
| Restart the run | `R` | Restart button |

### Requirements
- **Browser**: any modern browser (Chrome, Edge, Firefox, Safari, or their mobile counterparts).
- **Network**: not required. Zero requests are made to any server.
- **Storage**: `localStorage` only, for preferences and records.
- **Permissions**: none — sound plays only after you interact with the page.

<br>

## 🔨 Building from Source

There is no build step: `index.html` is the source *and* the artifact.

1. **Clone the repository**:
   ```bash
   git clone https://github.com/lingyicute/YiFlow.git
   cd YiFlow
   ```

2. **Edit and reload** — the `CONFIGS` table at the top of the script defines every difficulty (lattice size, line-count range, diagonal density, time budget, score multiplier, hint / skip cost, dead-end warning), which is the quickest way to tune the feel.

3. **Refresh the embedded font (optional)** — after changing UI copy, re-subset the inlined "Nebulove" typeface so the new glyphs are included (the script keeps only the characters the page actually renders, and falls back to system fonts if a glyph is unavailable; the page never downloads a remote font):
   ```bash
   pip install -r requirements-dev.txt
   python3 scripts/subset_font.py --check    # report only
   python3 scripts/subset_font.py            # subset & embed in place
   ```

<br>

## 🤗 Contributing

Contributions are always welcome!
- **Bug Reports & Feature Requests**: submit an issue on the [GitHub Issue Tracker](https://github.com/lingyicute/YiFlow/issues).
- **Pull Requests**: keep the single-file, zero-dependency philosophy intact and match the existing code style.
- **Translations**: the interface is currently Simplified Chinese — an i18n layer plus translated string tables would be very welcome.

<br>

## 🧪 Development & Automated Tests

```bash
# Node 18+ — pure core-rule tests (every generated puzzle is solvable, Euler-path checker, dead ends, scoring)
npm test

# Re-subset the embedded font or verify that it is up to date
python3 scripts/subset_font.py --check
```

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
