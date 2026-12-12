<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiPour Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiPour 倒水挑战</h1>
<h3 align="center">简单而愉悦的 H5 倒水（Water Sort）益智小游戏。</h3>

<p align="center">一款干净、轻量、尊重隐私的倒水挑战，用 Material You 与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiPour">🌐 源代码</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20180%20KB-blue" alt="Single File about 180 KB"></a>
  <img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking">
</p>
<br>

## 📖 简介

网页上的倒水游戏常常是这样：一排长得一模一样的瓶子、随机发牌后可能根本无解、走错一步还不能后悔。

**YiPour** 把“倒一倒、分颜色”这个经典玩法认真重做了一遍：**四种难度**、**经求解器验证的出题**（每一局都保证有解）、**不限次数的撤销**、由同一个求解器支撑的**提示**，以及分别记录的**最少步数**与**最短用时**。它也不是方形棋盘——玻璃试管摆在“实验台”上，会按你的屏幕**自动换成最合适的排数**。整个游戏是**一个自包含的 HTML 文件**，连音效都是现场合成的。

<br>

## ✨ 特性

- **🧪 公平的谜题**
  - 点一支试管拿起，再点另一支倒入。顶部连续同色的水整段一起倒，受目标试管剩余空间限制。
  - 一支试管装满同一种颜色就会**封盖**并锁定。
  - 每局开局前都用**最佳优先求解器**验证过，不会给你无解的题。
  - **撤销**不限次数；**提示**每局 3 次，用发光的源试管和虚线框的目标试管指出一步可行的倒法；**加一支管**每局 1 次，是救场按钮——用过的对局不计入最佳成绩。

- **🎯 四种难度**
  - **简单** 4 色 / 6 支管 · **中等** 7 色 / 9 支 · **困难** 10 色 / 12 支 · **专家** 12 色 / 14 支。每支试管容量 4 份，开局另有 2 支空管。

- **🫗 不只是方格**
  - 试管会倾斜到目标上方，倒出可见的水柱，两边液面同步升降。
  - 试管架会在 1–5 排之间挑选让试管最大的排法，窗口缩放或加管时自动重排。

- **📊 成绩与续玩**
  - **最少步数**与**最短用时**按难度分别记录。
  - 计时从第一次倒水开始，弹窗或切到后台时暂停。进行中的对局会自动保存，刷新后接着玩。

- **🎨 Material You 与精致设计**
  - **动态配色**：八套调色板，各自生成完整的浅色 / 深色色阶令牌。
  - 昼夜模式跟随 `prefers-color-scheme`，实时更新 `theme-color`，并支持 `prefers-reduced-motion`。
  - **色盲辅助**：给每种液体颜色加上不同的形状标记（菜单 → 色盲辅助图形）。

- **🔊 没有音频文件的音效**：用 Web Audio API 现场合成，可在菜单里关闭。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**：字体以子集形式内嵌，图标是内联 SVG。
  - 偏好、成绩与当前对局只保存在 `localStorage` 的一个键（`yipour.web.v1`）里，不会上传任何数据。
  - 采用 **AGPL-3.0** 许可证。

- **♿ 可用性**
  - 完整键盘操作（`← → ↑ ↓` / `W A S D` 切换试管，`空格` 拿起 / 倒入，`Z` 撤销，`H` 提示，`R` 新的一局，`Esc` 关闭）。
  - 每支试管都有 `aria-label`，按从下到上列出颜色；全程使用 ARIA 角色、实时区域与可见焦点轮廓。

<br>

## 🛠️ 实现要点

1. **规则是纯函数**：`pourAmount`、`applyPour`、`isSolved`、`solve` 放在脚本开头带标记的 `CORE` 段里。每一步先更新数据，再让动画把画面追上去，所以倒水途中重开也能干净地取消。
2. **最佳优先求解器**：以“不属于试管底部同色段的份数”为启发函数，既用来验证出题，也用来给提示。专家难度的出题与验证只需几毫秒。
3. **零外部资源**：“Nebulove”字体与 Yomi UI Emoji 以子集形式内嵌，由 `scripts/subset_font.py` 生成。

<br>

## 🚀 马上开玩

不需要安装任何东西——游戏本身就是一个 HTML 文件。

- **直接打开**：双击 `index.html`，离线也能玩。
- **本地服务**：`python3 -m http.server 8000`，然后访问 <http://localhost:8000>。
- **随处发布**：把 `index.html` 丢到 GitHub Pages、Cloudflare Pages、Netlify 或任何静态主机即可。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码，也是成品。

1. **修改后刷新**：脚本开头的 `DIFFS` 表定义各难度（颜色数），`COLORS` 定义液体调色板。
2. **运行核心测试**（Node 18+）：
   ```bash
   node tests/core.test.cjs
   ```
3. **刷新内嵌字体（可选）**：修改界面文案后执行：
   ```bash
   pip install fonttools brotli
   python3 scripts/subset_font.py --check   # 只报告
   python3 scripts/subset_font.py           # 下载完整字体，裁剪并原地内嵌
   ```

<br>

## 🤗 参与贡献

- **Pull Request**：请保持单文件、零依赖的理念，并与现有代码风格一致。
- **翻译**：目前界面只有简体中文，欢迎贡献 i18n 层。

<br>

## 📄 许可证

本项目以 **GNU Affero General Public License v3.0 或更高版本** 授权，详见 [LICENSE](LICENSE)。

```text
Copyright (C) 2026 lingyicute <li@92li.uk>
```
