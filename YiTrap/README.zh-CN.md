<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiTrap Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiTrap · 围住小猫</h1>
<h3 align="center">一次封一格，赶在小猫溜出院子之前把它围住。</h3>

<p align="center">一款干净、轻量、尊重隐私的六边形「围住小猫」策略小游戏，融合 Material You 设计语言与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute">🌐 GitHub</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20172%20KB-blue" alt="Single File about 172 KB"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 简介

围住小猫前几步总显得游刃有余——直到那只小猫从你刚刚漏掉的一格缝隙里灵巧钻过，一溜烟跑出院子。

**YiTrap** 将经典的六边形围猫玩法以 **Material You** 风格重新设计，并封装在**一个完全自包含的单文件 HTML** 里。你在奇偶错排的六边形棋盘上每次点击封锁一格，表情丰富的小猫则会不断寻找通往虚线边界的逃生路线。游戏提供**四种难度与一个无尽模式**，**零外部依赖**、**零音频下载**、**零网络请求**。

<br>

## ✨ 特性

- **⬡ 六边形院落与原汁原味规则**
  - 采用 **odd-r** 尖顶六边形错排网格，搭配柔和圆角的 Material You 格块与悬停预览。
  - 最外圈带虚线描边的格子代表**院子边界出口**：小猫一旦踏上未封锁的边界格即成功溜走；玩家也可主动封锁边界格堵住去路。
  - 切断所有出口后继续收紧包围圈，直到小猫**六个方向均无路可走**即获胜。

- **🎯 四种难度，棋盘与小猫智商同步升级**
  - **简单**：`9×9` 棋盘 · 12 块初始路障 · 小猫偶尔会走神分心，适合轻松上手。
  - **中等**：`11×11` 经典棋盘 · 11 块初始路障 · 始终沿 BFS 最短逃生路线前进。
  - **困难**：`11×11` 经典棋盘 · 仅 8 块路障 · 优先挑选**最短路条数最多、邻域更开阔**的方向。
  - **专家**：`13×13` 宽阔大院 · 仅 6 块路障 · 搭载 **1-ply 极小化极大前瞻 AI**，主动预判并绕开你的封锁咽喉。
  - 所有生成的棋盘均通过开局公平性校验（初始距出口 `>= 3` 步、至少 `2` 条逃生路径、`>= 3` 个空闲邻格）。

- **♾️ 无尽模式（连环围猫）**
  - 从第 1 关（`9×9`）起连续围捕小猫，逐步扩展至 `11×11` 与 `13×13`，初始路障递减、小猫越来越机灵。
  - 每成功围住一只小猫都会获得**关卡分 + 速胜奖励**（`100 × 关卡 + max(20, (3n − 步数) × 15)`）；一旦放跑小猫即结算本轮总成绩。
  - 对局进度与历史最高关卡/积分自动保存在本地 `localStorage`。

- **🐱 灵动可爱的矢量小猫**
  - 跨格顺滑跳跃、定期眨眼、视线随移动方向偏移；当出口全部被封锁时会流汗紧张，被彻底围住后晕乎乎蜷起来，溜走时则会敏捷跃出棋盘。
  - 上一步离开的格子会留下淡淡的猫爪印迹。

- **🧠 贴心操作与智能辅助**
  - **无限撤销**（`Z` / `Backspace`）：同步回退你的围栏与小猫的跳跃。
  - **重来本局**（`R`）可复用当前同一张地图再挑战一次；**新的一局**（`N`）生成全新布局（对局进行中会弹窗确认防止误触）。
  - **每局 3 次智能提示**（`H`）：实时评估全部空地，标出当前最能拉远小猫逃生距离、封锁唯一出口或最小化封闭口袋的格子。
  - 棋盘上方信息栏实时显示已封锁格数、距出口最短步数，以及「小猫就在出口旁！」「出口已封锁 · 继续合围」状态徽章。

- **🔊 Web Audio 实时合成音效**
  - 落子木块声、小猫轻跳声、封锁出口提示音以及胜利/逃脱旋律全部在浏览器内由 **Web Audio API 实时合成**，无需任何音频文件。
  - 可在右上角菜单开关或按 `M` 一键静音。

- **🎨 Material You 动态取色**
  - 内置 **12 个预设主题色**外加 **0–359° 自定义色相滑块**，实时生成明暗两套完整的 Material 色彩令牌。
  - **日 / 夜模式**初始遵循系统 `prefers-color-scheme`，同步更新 `<meta name="theme-color">`，Logo 与 Favicon 也会随主题色同步变色。
  - 支持方向键移动棋盘焦点与 `prefers-reduced-motion` 减弱动画偏好。

- **🔒 100% 隐私、离线可用、无广告**
  - 通过 `scripts/subset_font.py` 内嵌 **Nebulove** 字体子集（约 53 KB woff2），零外部请求，双击 `index.html` 或离线环境下同样完整运行。
  - 所有偏好、成绩与残局仅保存在 `localStorage`（`yitrap-*`），不上传任何数据。
  - 以 **AGPL-3.0** 协议开源。

<br>

## 🛠️ 为什么选 YiTrap？（技术细节）

### 1. 多源边界 BFS（距离与路径数双计算）
每次状态变化时，核心引擎会从所有未被封锁的外圈边界格同时发起多源广度优先搜索，一次性算出棋盘每个格子到自由边界的最短步数 `dist[u]`，以及最短路径条数 `ways[u]`。

### 2. 四级渐进小猫 AI
- **简单**：大多数时候走最短路，但有 30% 概率走偏到次优邻格。
- **中等**：严格从所有最短路邻格中等概率挑选。
- **困难**：在最短路相同时，优先选择 `ways[m]`（逃生路线数）与空邻格度更高的方向，主动避开单通道死胡同。
- **专家**：对候选落脚点执行 **1 步前瞻博弈（Lookahead）**——枚举玩家下一步最致命的封锁位置并重算 BFS，选择在最坏情况下依然保有最大逃生余地的路线。

### 3. 零依赖、零网络的架构
`index.html` 内聚了全部结构、样式、矢量猫、AI 与提示求解器、Web Audio 合成器以及 base64 内嵌的 Nebulove 字体子集；可直接双击运行，也可部署到任意静态托管。

<br>

## 🚀 马上开玩

无需安装——游戏本身就是一个独立的 HTML 文件。

### 方式一：直接打开
下载 `index.html`（或克隆仓库）后双击用任意现代浏览器打开即可，断网也能畅玩。

### 方式二：本地起一个静态服务
```bash
python3 -m http.server 8000     # 然后打开 http://localhost:8000
```

### 方式三：运行单元测试
```bash
node --test tests/core.test.cjs
```
