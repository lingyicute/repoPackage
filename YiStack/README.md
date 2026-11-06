<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiStack Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiStack</h1>
<h3 align="center">Stack it high. Keep your nerve.</h3>

<p align="center">A clean, lightweight, and privacy-first tower-stacking game, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/YiStack">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiStack/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20180%20KB-blue" alt="Single File about 180 KB"></a>
  <a href="https://github.com/lingyicute/YiStack"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiStack"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 Overview

A block slides back and forth above your tower. Tap at the instant it lines up with the top — whatever overhangs is sliced off, the tower gets narrower, and the moment a block misses completely, it is over. The idea fits in one sentence; getting the *feel* right takes more.

**YiStack** is the full version: **four difficulties**, a perfect-alignment snap with a combo-driven score, blocks that grow back when you chain perfects, a speed ramp that tightens with every floor, a sky that turns from day to starlight as you climb, and a camera that zooms out to show the whole tower when it ends. It ships as **one self-contained HTML file** and synthesises its own sound effects, so there is no asset to download.

<br>

## ✨ Features

- **🏗️ A Stage That Is Not a Board**
  - Instead of a square grid, the play area is a tall **arch-shaped tower stage** — big rounded shoulders on top, soft feet below.
  - The sky shifts from daylight to a starry night as the tower grows; a sun slowly becomes a moon; clouds drift with parallax.
  - Every 10 floors a faint ruler line appears, and a dashed **goal flag** marks your target floor.

- **🎯 Four Difficulties**

  | Difficulty | Start width | Speed (units/s → cap) | Perfect tolerance | Regrow | Goal | Guide lines |
  | --- | --- | --- | --- | --- | --- | --- |
  | **简单 Easy** | 55% | 135 → 240 | ±9 | from 3-chain, +7 | 30 floors | full |
  | **中等 Medium** | 50% | 175 → 310 | ±7 | from 4-chain, +5 | 40 floors | 70% |
  | **困难 Hard** | 44% | 220 → 390 | ±5 | from 5-chain, +4 | 50 floors | 35% |
  | **专家 Expert** | 38% | 265 → 470 | ±3.5 | never | 60 floors | none |

  Speed rises with every floor until it reaches the cap. Reaching the goal floor triggers a celebration — and the run keeps going.

- **✨ Perfect Alignment**
  - Inside the tolerance, the block **snaps** to the tower and keeps its full width.
  - Chained perfects score `1 + combo` points (capped at +10), play a rising scale, and (on the easier three difficulties) make the block **wider again**.
  - Misses slice off the overhang, which tumbles away as real falling pieces.

- **🔊 Sound Without Audio Files**
  - Effects are **synthesised at runtime** with the Web Audio API; perfect chains climb a musical scale.
  - Audio unlocks on first interaction (per browser policy) and can be switched off from the menu.

- **📊 Records & Resume**
  - **Best score and best tower per difficulty**, kept separately.
  - Your in-progress tower is saved after every drop — close the tab and the game greets you with a *Welcome back* pause screen.
  - Restarting or switching difficulty asks for confirmation whenever the current tower has progress to lose.

- **🎨 Material You & Polished Design**
  - **Dynamic theming**: eight accents (紫罗兰, 天空蓝, 青色, 翠绿, 琥珀黄, 暖橙, 玫粉, 珊瑚红), each generating a full Material token set; the block palette and sky are derived from the chosen accent hue.
  - Day / Night mode with the initial choice taken from `prefers-color-scheme`, live `theme-color` updates, a mechanical **odometer** score readout, and `prefers-reduced-motion` support.

- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests** — fonts, icons and favicon are inlined.
  - Preferences, records and the saved tower live in `localStorage` (`yistack-*`); nothing is uploaded.
  - Licensed under **AGPL-3.0**.

- **♿ Built to Be Usable**
  - `Space` / `Enter` / `↓` drop the block, `P` pauses, `R` restarts, `Esc` closes dialogs.
  - The game pauses automatically when the tab is hidden or a dialog is open.
  - Labelled buttons and `aria-live` regions announce score changes.

<br>

## 🛠️ Under the Hood

### 1. Resolution-Independent World
The stage is always **360 logical units wide**; block height, speed and tolerance are all expressed in those units, so a phone and a 4K monitor play identically. The canvas is simply scaled to fit (capped at 2.5× DPR).

### 2. A Camera That Follows the Tower
The camera keeps the sliding block at roughly 38% of the stage height and eases horizontally toward the tower's top. When the run ends it zooms out to frame the whole tower for the result screen.

### 3. Synthesised Audio, Embedded Type
Sound is generated with the Web Audio API. The "Nebulove" typeface is embedded as a **~50 KB subset** produced by `scripts/subset_font.py` from the glyphs the page actually renders.

<br>

## 🚀 Play It Now

There is nothing to install — the game *is* one HTML file.

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

Or just double-click `index.html` — it works from disk, offline. To publish, drop it on any static host.

**Requirements**: any modern browser; no network; `localStorage` only; no permissions.

<br>

## 🔨 Building from Source

There is no build step: `index.html` is the source *and* the artifact. A small `CONFIGS` table at the top of the script defines every difficulty (width, speed, tolerance, regrow, goal) — the quickest way to experiment.

After changing UI copy, re-subset the embedded font:

```bash
pip install -r requirements-dev.txt
python3 scripts/subset_font.py --ttf Nebulove.woff2   # local full font, or omit to download
```

`arcade-card.html` contains a ready-to-paste card for the [games.92li.uk](https://games.92li.uk) showcase.

<br>

## 📄 License

Licensed under the **GNU AGPL-3.0** — see [LICENSE](LICENSE).
