<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiBonbon Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiBonbon</h1>
<h3 align="center">寻糖 — a logic puzzle where every candy can be deduced.</h3>

<p align="center">A clean, lightweight, and privacy-first candy-hunting puzzle, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/YiBonbon">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/YiBonbon/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20180%20KB-blue" alt="Single File about 180 KB"></a>
  <a href="https://github.com/lingyicute/YiBonbon"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiBonbon"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 Overview

The board is split into coloured regions. Hidden in it are candies — exactly **one per colour, one per row and one per column**, and **no two candies may touch**, not even diagonally (so every candy has an empty 3×3 neighbourhood). That's the whole game.

Puzzle generators for this kind of game usually either hand you a fixed list of boards or generate random ones that quietly need guessing. **YiBonbon generates a fresh board every round and proves, before you ever see it, that it can be solved by pure logic**: a built-in solver must reach the full solution using only deduction — no trial-and-error branching — which also means the solution is unique. It ships as **one self-contained HTML file**.

<br>

## ✨ Features

- **🧠 Every Board Is Provably Solvable**
  - The generator places a legal candy layout, grows connected colour regions around it, then nudges region borders (hill-climbing) until exactly one solution remains.
  - A human-style solver then has to finish the board with the rules below; boards that need guessing are thrown away. Uniqueness is additionally cross-checked by an independent brute-force counter in the test-suite.
  - No two boards are alike, and the next board is pre-generated in the background so "New game" is instant.

- **🎯 Four Difficulties** — each one is defined by *which reasoning is required*, not only by size.

  | Difficulty | Board | Reasoning you need |
  | --- | --- | --- |
  | **简单 Easy** | 6×6 | Only-place-left deductions + **block locking** |
  | **中等 Medium** | 8×8 | Same techniques, used repeatedly |
  | **困难 Hard** | 10×10 | …plus **multi-region sets** (k colours confined to k rows/columns) |
  | **专家 Expert** | 12×12 | …plus **proof by contradiction** ("if a candy were here, something breaks") |

- **🍬 A Fair Game**
  - Tap a cell: **× mark → candy → clear**. Right-click marks directly.
  - Conflicting candies get red stripes immediately; unlimited **undo** and one-tap **clear**.
  - **Hints** (3 per round) point at a cell that *must* hold a candy — chosen by the same solver, simplest reasoning first — and explain why.
  - The clock starts only when you lift the "ready" veil, and pauses when the page is hidden or a dialog is open.

- **📊 Records**
  - Fastest time and clear count are stored per difficulty.

- **🎨 Material You & Polished Design**
  - **Dynamic theming**: eight palettes, each generating a full tonal token set for light and dark mode. Region colours are spread around the colour wheel so neighbouring regions stay distinguishable, with thick borders for extra clarity.
  - Loading veil while the embedded font initialises, `prefers-color-scheme` / `prefers-reduced-motion` support, live `theme-color`.

- **🔒 100% Privacy, Offline & Ad-Free**
  - **Zero network requests**; works offline from disk.
  - Preferences and records sit in `localStorage` under one key (`yibonbon.web.v1`).
  - Licensed under **AGPL-3.0**.

- **♿ Built to Be Usable**
  - Keyboard play: `↑ ↓ ← →` / `W A S D` move, `Space` cycles a cell, `X` marks, `Z` undoes, `H` hints, `R` restarts.
  - ARIA grid with descriptive labels, live regions, focus-visible outlines.

<br>

## 🛠️ Under the Hood

### 1. Generate, then prove
```
random legal candy layout ──▶ grow regions around the candies ──▶ hill-climb on region borders
        until the solver can see exactly one solution ──▶ rate it with the logic solver ──▶ keep or discard
```
The hill-climbing score is "how many cells are still undecided after rules 1–3"; moves are guided by an alternative solution found by a propagation-based search. Generation runs in time-sliced chunks so the UI never freezes, and the next puzzle is prepared while you play.

### 2. The solver is the rulebook
| Level | Rule |
| --- | --- |
| 1 | A colour / row / column with a single remaining cell → candy |
| 2 | **Block locking** — a colour confined to one line clears that line for others, and vice-versa |
| 3 | **Sets** — k colours confined to k lines clear those lines for everyone else (and the reverse) |
| 4 | **Contradiction** — placing a candy here would, by levels 1–2, leave some colour/row/column with no place → eliminate it |

Because each rule is a sound elimination, a board that the solver finishes is guaranteed to have exactly one solution. The very same solver drives the hints.

### 3. Embedded font, zero assets
The candy is an inline SVG, and the only embedded asset is a **subset of the "Nebulove" typeface** (plus three emoji glyphs from Yomi-UI-Emoji), generated by `scripts/subset_font.py`.

<br>

## 🚀 Play It Now

### Option 1 — Just open it
Download `index.html` and double-click it.

### Option 2 — Serve it locally
```bash
git clone https://github.com/lingyicute/YiBonbon.git
cd YiBonbon
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 3 — Publish it anywhere
Drop `index.html` on GitHub Pages, Cloudflare Pages, Netlify or any static host.

<br>

## 🔨 Building from Source

There is no build step: `index.html` is the source *and* the artifact. The generator / solver lives between the `@core:start` and `@core:end` markers and has no DOM dependency.

```bash
# Tests — generator + solver (Node only, no dependencies)
npm test                  # PUZZLES=20 npm test  for more boards per difficulty

# End-to-end UI test (optional)
npm i && npx playwright install chromium && npm run test:ui

# Refresh the embedded font subset after changing UI copy
pip install -r requirements-dev.txt
python3 scripts/subset_font.py            # downloads the source fonts on first run
python3 scripts/subset_font.py --check    # just report the character set
```

The core tests verify, for every difficulty: regions are connected, there are exactly *n* regions, the stored solution is legal, an **independent brute-force counter finds exactly one solution**, the logic solver reaches that same solution within the allowed rule level, and the hint always points at a real candy.

`games-list-entry.html` contains the card + counter changes for adding the game to the [games.92li.uk](https://games.92li.uk) arcade.

<br>

## 🤗 Contributing

- **Bug Reports & Feature Requests**: open an issue on the GitHub Issue Tracker.
- **Pull Requests**: keep the single-file, zero-dependency philosophy and match the existing style; run `npm test` first.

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
