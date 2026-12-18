<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiTrap Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiTrap</h1>
<h3 align="center">Block one hex at a time — trap the cat before it slips out of the yard.</h3>

<p align="center">A clean, lightweight, and privacy-first hexagonal Trap the Cat (围住小猫) game, crafted with Material You and modern web engineering.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute">🌐 GitHub</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20172%20KB-blue" alt="Single File about 172 KB"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 Overview

Trap the Cat looks effortless for the first three clicks — until the cat slips cleanly past your half-built wall and darts straight through the gap you didn't notice.

**YiTrap** brings the classic hexagonal yard puzzle to **Material You** in **one self-contained HTML file**. You take turns placing one fence block per move on an odd-r hexagonal board while an expressive vector cat tries to reach the dashed yard exits. Pick from **four distinct difficulties** or test your streak in **Endless Mode**, all with **zero dependencies**, **zero audio downloads**, and **zero network requests**.

<br>

## ✨ Features

- **⬡ Crisp Hexagonal Yard & Authentic Rules**
  - Staggered **odd-r** pointy-top hex grid with softly rounded Material You tiles.
  - Dashed outer boundary tiles clearly mark the yard's **exit perimeter** — if the cat steps onto any unblocked border hex, it escapes.
  - Seal all escape routes (`出口已封锁`) and tighten the pocket until all 6 directions around the cat are blocked to win.

- **🎯 Four Difficulties, Distinct Boards & Cat Smarts**
  - **简单 Easy** · `9×9` · 12 initial stones · Playful cat that occasionally takes a suboptimal step.
  - **中等 Medium** · `11×11` · 11 initial stones · Classic BFS shortest-path escape AI.
  - **困难 Hard** · `11×11` · 8 initial stones · Prefers routes with the **most distinct shortest paths** and open corridors.
  - **专家 Expert** · `13×13` · 6 initial stones · **1-ply lookahead AI** that anticipates your strongest blocking move and steers clear of choke points.
  - Every generated board guarantees a fair opening (`dist >= 3`, multiple escape paths, >= 3 open neighbors around the cat).

- **♾️ Endless Mode (`无尽模式`)**
  - Continuous level-by-level cat trapping starting at `9×9` and scaling up to `11×11` and `13×13` with progressively fewer initial stones and smarter AI.
  - Earn **level + speed bonus points** (`100 × level + max(20, (3n − moves) × 15)`) on every clear; one escaped cat ends the run.
  - Mid-run progress and high scores are saved automatically in `localStorage`.

- **🐱 Expressive Vector Cat**
  - Smoothly hops across hexagons, blinks, glances in the direction it moved, shows a nervous sweat drop when all exits are sealed, curls up dizzy when trapped, and dashes off if it escapes.
  - Leaves a subtle fading paw print on its previous hex.

- **🧠 Helpful Controls & Aids**
  - **Unlimited Undo** (`Z` / `Backspace`) rolls back both your fence and the cat's hop.
  - **Restart** (`R`) replays the exact same starting yard; **New Game** (`N`) generates a fresh map (with confirmation before abandoning progress).
  - **3 Smart Hints per round** (`H`): evaluates every open hex to recommend the strongest blocking move — either sealing the final exit or shrinking the enclosed pocket.
  - Live info bar tracking blocks placed, shortest distance to exit, and instant alert pills (`小猫就在出口旁！` / `出口已封锁 · 继续合围`).

- **🔊 Synthesised Sound Effects**
  - Tactile block-placement thuds, light cat-hop chirps, exit-seal chimes, and win/escape melodies **synthesised at runtime via Web Audio API** — zero media files.
  - Toggleable anytime from the menu or with `M`.

- **🎨 Material You & Dynamic Theming**
  - **12 preset accent hues** plus a **custom hue slider (0–359°)** generating full light & dark Material You tonal tokens.
  - **Day / Night mode** synced to `prefers-color-scheme` on first visit, live `<meta name="theme-color">`, and dynamically re-tinted SVG logo & favicon.
  - Full keyboard grid navigation (arrow keys + Enter/Space) and `prefers-reduced-motion` support.

- **🔒 100% Privacy, Offline & Ad-Free**
  - Embedded **Nebulove** woff2 font subset (~53 KB) — zero external requests, works straight from `file://` or offline.
  - Theme, preferences, records, and current run stay in `localStorage` (`yitrap-*`).
  - Licensed under **AGPL-3.0**.

<br>

## 🛠️ Why YiTrap? (Under the Hood)

### 1. Multi-Source Boundary BFS (`dist` & `ways`)
Every turn runs a fast breadth-first search outward from all unblocked outer-border hexes simultaneously. That gives every tile both its exact shortest escape distance `dist[u]` and the number of distinct shortest paths `ways[u]` to freedom.

### 2. Four-Tier Cat AI
- **Easy**: takes shortest steps most of the time, with a 30% chance of picking a slightly looser neighbor.
- **Medium**: picks uniformly among shortest-path neighbors (`dist[m] === minDist`).
- **Hard**: breaks shortest-path ties by maximizing `ways[m]` and open neighbor degree, steering into wide multi-exit zones.
- **Expert**: evaluates each candidate move with a **1-ply minimax lookahead** — simulating the player blocking each critical neighbor and maximizing the cat's worst-case escape potential.

### 3. Single-File Zero-Network Build
Everything — HTML, CSS, SVG sprites, logic, AI, Web Audio synth, and the subsetted Nebulove typeface generated by `scripts/subset_font.py` — lives inside `index.html`.

<br>

## 🚀 Play It Now

### Option 1 — Just open it
Download `index.html` (or clone the repository) and double-click it in any modern browser. Works offline.

### Option 2 — Serve it locally
```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

### Option 3 — Run tests
```bash
node --test tests/core.test.cjs
```
