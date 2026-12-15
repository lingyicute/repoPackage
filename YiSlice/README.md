<div align="center">
<br>
<br>
<br>
<br>

<img src="assets/icon.svg" alt="YiSlice Logo" width="96" height="96">

### Wait for the moment. Cut it clean. Fifty–fifty.

A clean, lightweight, and privacy-first slicing game, crafted with Material You and modern web engineering.

Made with ❤️ by [lingyicute](https://github.com/lingyicute).

\[🇺🇸 English\] • [🇨🇳 简体中文](README.zh-CN.md) • [🌐 Source Code](index.html) • [🐛 Report Bug](https://github.com/lingyicute/YiSlice/issues)

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-orange.svg)](#-license)
[![Single File about 164 KB](https://img.shields.io/badge/Single%20File-about%20164%20KB-blue)](index.html)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-brightgreen)](#)
[![No Ads No Tracking](https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen)](#)
<br>
<br>
<br>

</div>

## 📖 Overview

An irregular shape spins around its centre of mass with a vertical blade standing in the middle. You have one job: drop the blade at the instant the line splits the shape into two halves of **equal area**. The idea fits in one sentence; getting the _feel_ right takes more.

**YiSlice** (一刀切, "one cut") is the full version: **four difficulties plus an endless mode**, every shape generated so that a human-reachable timing window is guaranteed, areas settled by **exact polygon clipping**, and two halves that really fall apart. It ships as **one self-contained HTML file** and synthesises its own sound effects, so there is no asset to download.

## ✨ Features

* **🔪 The Rules of the Cut**

  * The shape rotates about its **centroid**; the blade is the vertical line through it. A line through the centroid means the left-hand area fraction **crosses 50% at least twice per revolution** — every shape is solvable.
  * The left half is tinted with the accent colour and the right half with a complementary one, so you can eyeball which side is bigger — but not by how much.
  * Click the stage or press `Space` / `Enter` / `↓`. The angle you *see* is the angle that counts; areas come from exact Sutherland–Hodgman clipping (correct for concave shapes too).
  * You get both percentages to two decimals and a verdict: **Perfect / Nice / Pass / Miss**.
* **🎯 Four Difficulties, Ten Levels Each**

  * Every difficulty has exactly **10 levels**; rotation gets faster, shapes get more irregular, and the precision requirement gets stricter.
  * You must meet the level's precision to advance; a miss simply replays the level with a fresh shape.
  * **Level 1 of each difficulty uses the parameters of level 10 of the previous one** — the curve is continuous, not four separate steps.
  * Your record is the **total time** (retries count; the cut animation, pauses and dialogs don't).

  | Difficulty | Levels | Rotation (rpm) | Irregularity | Precision (left area vs. 50%) |
  | --- | --- | --- | --- | --- |
  | **Easy** | 1 – 10 | 8 → 11 | 22% → 35% | ±2.00% → ±1.51% |
  | **Medium** | 1 – 10 | 11 → 15 | 35% → 47% | ±1.51% → ±1.14% |
  | **Hard** | 1 – 10 | 15 → 18 | 47% → 60% | ±1.14% → ±0.86% |
  | **Expert** | 1 – 10 | 18 → 22 | 60% → 72% | ±0.86% → ±0.65% |

* **♾️ Endless Mode**

  * Starts at the very first level and follows the same curve, then **keeps getting harder past Expert level 10** (with caps).
  * One miss ends the run; the score is **levels cleared** (ties broken by time).
* **🧪 Every Shape Is Fair**

  * Each candidate shape is sampled over a full revolution to measure the **widest hit window in milliseconds**; shapes below the level's minimum are rejected.
  * The share of a revolution that counts as a hit is capped too, so a near-symmetric shape can't be cut with your eyes closed.
* **🔊 Sound Without Audio Files** — blade swish, success chimes, a miss thud and a fanfare, all synthesised at runtime with Web Audio. Can be switched off from the menu.
* **📊 Records & Resume** — best total time per difficulty, furthest level for endless; a run in progress is saved, and you're greeted with a _Welcome back_ pause screen. Restarting or switching asks for confirmation whenever there is progress to lose.
* **🎨 Material You & Polished Design** — eight accents (紫罗兰, 天空蓝, 青色, 翠绿, 琥珀黄, 暖橙, 玫粉, 珊瑚红) each generating a full Material token set; day / night mode from `prefers-color-scheme`; live `theme-color`; `prefers-reduced-motion` support.
* **🔒 100% Privacy, Offline & Ad-Free** — zero network requests (font, icons and favicon are inlined); preferences, records and the saved run live in `localStorage` (`yislice-*`). Licensed under **AGPL-3.0**.
* **♿ Built to Be Usable** — `Space` / `Enter` / `↓` cut, `P` pauses, `R` restarts, `Esc` closes dialogs; auto-pause when the tab is hidden or a dialog opens; `aria-live` announces each result.

## 🛠️ Under the Hood

1. **Why a shape always has a solution.** With θ the rotation and f(θ) the left area fraction, f is continuous and f(θ + π) = 1 − f(θ), so f hits 50% at least twice per turn. The real question is whether the window is wide enough.
2. **Calibrating by window, not just by parameters.** Shrinking the tolerance alone doesn't work: a near-regular polygon is balanced at every angle. Difficulty is therefore speed + irregularity (including a three-lobe term that sets how far the split swings) + tolerance, and shape generation rejects candidates by widest window and hit share.
3. **A resolution-independent world.** The stage is always **400 logical units** wide; the canvas is scaled to fit (DPR capped at 2.5).
4. **Synthesised audio, embedded type.** The "Nebulove" typeface is embedded as a **~51 KB subset** produced by `scripts/subset_font.py`.

## 🚀 Play It Now

There is nothing to install — the game _is_ one HTML file.

```bash
git clone https://github.com/lingyicute/YiSlice.git
cd YiSlice
python3 -m http.server 8000     # then open http://localhost:8000
```

Or just double-click `index.html` — it works from disk, offline. To publish, drop it on any static host.

**Requirements**: any modern browser; no network; `localStorage` only; no permissions.

## 🔨 Building from Source

There is no build step: `index.html` is the source _and_ the artifact. The pure geometry and difficulty curve sit between the `CORE BEGIN` / `CORE END` comments; `params(index)` there defines every level (rotation, irregularity, tolerance, minimum window) — the quickest way to experiment.

After changing UI copy, re-subset the embedded font:

```bash
pip install -r requirements-dev.txt
python3 scripts/subset_font.py --check    # report only
python3 scripts/subset_font.py            # subset & embed in place
```

`arcade-card.html` contains a ready-to-paste card (#21) for the [games.92li.uk](https://games.92li.uk) showcase.

## 🤗 Contributing

Bug reports and feature requests go to the issue tracker. Pull requests should keep the single-file, zero-dependency philosophy intact and match the existing code style. The interface is currently Simplified Chinese — an i18n layer would be very welcome.

## 📄 License

```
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
