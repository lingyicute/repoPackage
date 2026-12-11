<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiSnake Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiSnake</h1>
<h3 align="center">A simple and beautiful H5 Snake.</h3>

<p align="center">A clean, lightweight, and privacy-first Snake game, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/YiSnake">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiSnake/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20165%20KB-blue" alt="Single File about 165 KB"></a>
  <a href="https://github.com/lingyicute/YiSnake"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiSnake"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiSnake"><img src="https://img.shields.io/github/stars/lingyicute/YiSnake?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 Overview

Snake is the easiest game in the world to start — and one of the easiest to get wrong. Most web versions jerk the snake from cell to cell, let you reverse into your own neck with a quick double-tap, and play the same way at every skill level.

**YiSnake** is the careful version: **four difficulties** with their own board size, speed curve and score multiplier, a **buttery-smooth** snake rendered between ticks, a **direction input queue** so fast turns are never swallowed, and a rule you can rely on — **hit the wall and you die**. It ships as **one self-contained HTML file**, and it even synthesises its own sound effects, so there is no audio asset to download.

<br>

## ✨ Features

- **🐍 The Snake Rule Set, Done Right**
  - The snake keeps moving; steer with the arrow keys, `W` `A` `S` `D`, a swipe on the board, or the on-screen D-pad on touch devices.
  - **Walls are deadly** — touching the border ends the run immediately. Biting your own body ends it too.
  - You can never reverse straight into yourself, and following your own tail is safe because the tail moves out of the way on the same step.
  - Up to three turns are **buffered**, so two quick taps (e.g. up then left) always become two consecutive turns instead of one being dropped.
  - Fill the whole board and you get a **perfect clear**.

- **🎯 Four Difficulties**
  | Difficulty | Board | Speed (cells / s) | Score multiplier |
  | --- | --- | --- | --- |
  | **简单 Easy** | 12×12 | 5.0 → 7.7 | ×1 |
  | **中等 Medium** | 16×16 | 6.7 → 10.0 | ×2 |
  | **困难 Hard** | 20×20 | 8.7 → 13.9 | ×3 |
  | **专家 Expert** | 24×24 | 11.4 → 18.5 | ×5 |

  Every apple speeds the snake up a little, until it reaches the difficulty's top speed. Best scores are tracked separately for every difficulty.

- **⭐ Golden Bonus Star**
  - Every 5 apples a golden star appears for 7 seconds, with a countdown ring that blinks when time is almost up.
  - It is worth 5× an apple (before the difficulty multiplier) — a nice reason to take a risk.

- **🏆 Clear, Honest Feedback**
  - **Smooth motion** — the snake is interpolated between logic ticks and drawn as a tapered, glossy tube with eyes that look where it is going.
  - **Burst effects** — rings, sparkles and a floating **+N** mark every bite; a shake and crossed-out eyes mark a crash.
  - **Record tracking** — a toast fires the moment you beat your best, and the result screen states exactly how far you are from it.
  - **Pause anywhere** — `Space` / `P`, the pause button, opening any dialog, or switching tabs pauses automatically.
  - **Restart** (`R`) asks for confirmation only when the current run has progress to lose.

- **🔊 Sound Without Audio Files**
  - Effects are **synthesised at runtime** with the Web Audio API; eating several apples in a row climbs a musical scale.
  - Audio unlocks on first interaction (per browser policy) and can be switched off from the menu.

- **🎨 Material You & Polished Design**
  - **Dynamic theming**: eight accents (紫罗兰, 天空蓝, 青色, 翠绿, 琥珀黄, 暖橙, 玫粉, 珊瑚红) each generating a full Material token set; the snake itself is drawn with the active accent.
  - Day / Night mode with the initial choice taken from `prefers-color-scheme`, live `theme-color` updates, and `prefers-reduced-motion` support.
  - Crisp on high-DPI screens: the canvas is rendered at the device pixel ratio and re-fitted on resize.

- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — fonts and icons are inlined as `data:` URIs.
  - Preferences and records live in `localStorage` (`yisnake-*`); nothing is uploaded.
  - Licensed under **AGPL-3.0**.

- **♿ Built to Be Usable**
  - Keyboard-first play, labelled buttons, a focus-trapped dialog system and an `Esc` shortcut for overlays.
  - Touch-friendly: swipe anywhere on the board, or use the D-pad that appears on touch devices.

<br>

## 🛠️ Why YiSnake? (Under the Hood)

### 1. A Pure, Testable Core
All rules live in a small block of DOM-free functions (`createGame`, `stepGame`, `canTurn`, `tickMs`) fenced by `CORE-START` / `CORE-END` comments. The automated tests load exactly that block, so the rules (walls, self-collision, tail-chasing, growth, bonus timing, perfect clear) are verified without a browser.

### 2. Render Between Ticks
Game logic runs at the difficulty's tick rate, but drawing happens every animation frame. Each body segment is interpolated from where it was on the previous tick to where it is now, which is why the snake glides instead of teleporting — even on Expert.

### 3. Synthesised Audio, Zero Assets
Sound is generated with the Web Audio API — short tone bursts whose pitch follows your streak. The same philosophy applies to type: the "Nebulove" typeface is embedded as a **subset** produced by `scripts/subset_font.py` from the glyphs this page renders, so not even the font is fetched from the network.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

### Option 1 — Just open it
Download `index.html` (or clone the repository) and double-click the file. It works straight from disk, offline.

### Option 2 — Serve it locally
```bash
git clone https://github.com/lingyicute/YiSnake.git
cd YiSnake
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 3 — Publish it anywhere
Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host — a single file is the entire deployment.

### Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Steer | `↑ ↓ ← →` or `W A S D` | Swipe on the board / D-pad |
| Start | Any direction key or `Space` | Swipe or tap **开始游戏** |
| Pause / resume | `Space` or `P` | Pause button |
| Restart | `R` | Restart button |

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
   git clone https://github.com/lingyicute/YiSnake.git
   cd YiSnake
   ```

2. **Edit and reload** — the `CONFIGS` table at the top of the script defines every difficulty (board size, base / minimum tick interval, acceleration per apple, score multiplier), which is the quickest way to tune the feel.

3. **Refresh the embedded font (optional)** — after changing UI copy, re-subset the inlined "Nebulove" typeface so the new glyphs are included (the script keeps only the characters the page actually renders, and falls back to system fonts if a glyph is unavailable; the page never downloads a remote font):
   ```bash
   pip install -r requirements-dev.txt
   python3 scripts/subset_font.py --check    # report only
   python3 scripts/subset_font.py            # subset & embed in place
   ```

<br>

## 🤗 Contributing

Contributions are always welcome!
- **Bug Reports & Feature Requests**: submit an issue on the [GitHub Issue Tracker](https://github.com/lingyicute/YiSnake/issues).
- **Pull Requests**: keep the single-file, zero-dependency philosophy intact and match the existing code style.
- **Translations**: the interface is currently Simplified Chinese — an i18n layer plus translated string tables would be very welcome.

<br>

## 🧪 Development & Automated Tests

```bash
# Node 18+ — pure core-rule tests (walls, self-collision, growth, bonus star, perfect clear, 40 random games)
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
