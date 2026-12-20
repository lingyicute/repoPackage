<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiSoko Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiSoko · 推箱子</h1>
<h3 align="center">把每个箱子都推回家。</h3>

<p align="center">一款干净、轻量、尊重隐私的推箱子小游戏，使用 Material You 与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://soko.92li.uk">🎮 在线游玩</a> •
  <a href="https://github.com/lingyicute/YiSoko">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiSoko/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20115%20KB-blue" alt="Single File about 115 KB"></a>
  <a href="https://github.com/lingyicute/YiSoko"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiSoko"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiSoko"><img src="https://img.shields.io/github/stars/lingyicute/YiSoko?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 简介

推箱子要么只有固定的几十个手工关卡，一个晚上就通关；要么靠随机生成海量地图，却没人验证过——有的根本无解，你推了二十分钟才发现。

**YiSoko** 每一局都会现场生成新关卡，并且**在你看到它之前先证明它有解**。你扮演一张笑脸，把箱子推到发光的圆环上；游戏提供**四种难度，按箱子数量区分**。整个游戏——结构、样式、逻辑、关卡生成器、求解器、字体——都在**一个自包含的 HTML 文件**里，**零依赖**、**零网络请求**。

<br>

## ✨ 特性

- **📦 必定有解**
  - 关卡采用**逆向生成**（见下文），解是构造出来的，并且会在展示之前**真的按解推一遍**来验证。
  - 不会出现开局就死局，也不会出现“抱歉，这关无解”。
- **🎯 四种难度，按箱子数量区分**
  - **简单** 2 个箱子 · 7×7，**中等** 3 个箱子 · 7×7，**困难** 5 个箱子 · 7×7，**专家** 7 个箱子 · 8×8。
  - 最短解的推动次数大致从简单的 5–13 次增长到专家的 25–40 次。
  - 会记住你上次玩的难度。
- **🙂 实心圆笑脸搬运工**
  - 它会眨眼、朝前进方向看、撞墙会缩一下，通关时还会蹦蹦跳跳。
- **🕹️ 随你喜欢的操作方式**
  - **键盘**：方向键或 `W` `A` `S` `D`，按住可连续移动。
  - **触屏**：在棋盘上滑动走一步，**轻点任意空地，笑脸会自己走过去**；触屏设备上还有屏幕方向键。
  - 全程使用 Pointer Events，鼠标、触摸、手写笔表现一致。
- **🧠 帮你，但不替你玩**
  - **无限撤销**（`Z`）、**重来**当前关卡（`R`）、或换一个**新关卡**（`N`）。
  - **每局 3 次提示**：A\* 求解器会从**你当前的局面**算出下一步该推哪里，并在对应箱子上显示箭头。
  - **死局提醒**：只要有箱子被卡死在角落、墙边或其他箱子之间，或者已经没有任何办法把箱子推离死格，游戏立刻告诉你，免得白白推下去。
- **📊 记录**
  - 每个难度的**最少步数**与通关次数：棋盘上方显示当前难度的最佳步数，「玩法与记录」对话框里列出各难度的完整记录。
  - 结算界面有**「新纪录」**提示，也可以一键清除所有记录。
  - 计时从第一步开始，标签页隐藏时自动暂停。
- **🎨 Material You 与精致设计**
  - **动态取色**：十二个预设主题色，外加**自定义色相滑块（0–359°）**，每个色相都会为明暗两种模式生成完整的 Material 色彩令牌（背景、表面、主色、容器、描边、第三色）。
  - **日 / 夜模式**，初始值取自 `prefers-color-scheme`，`<meta name="theme-color">` 同步更新，Logo 和 favicon 会随主题色变色。
  - 箱子归位后会变色并打钩；开启 `prefers-reduced-motion` 时动画自动降为近乎瞬时。
- **🔒 100% 隐私、离线可用、无广告**
  - **零网络请求**——完全自包含，断网也能玩。
  - 记录、难度、主题保存在 `localStorage`（`ys_best`、`ys_stats`、`ys_mode`、`ys_theme`），不会上传任何东西。
  - 以 **AGPL-3.0** 授权。
- **⌨️ 快捷键**
  - `Z` / `Backspace` 撤销，`R` 重来，`H` 提示，`N` 新关卡，`Esc` 关闭对话框。
  - 对局进行到一半时重来或换新关卡，会先询问确认。

<br>

## 🛠️ 为什么选 YiSoko？（技术细节）

### 1. 关卡是“造出来就有解”，而不是“希望有解”

生成器不是先随机摆放箱子再检查，而是**倒着玩游戏**。它先在棋盘上随机放置一些小墙块（任何会把地板切成孤岛的放置都会被撤销），把所有箱子**放在目标点上**，然后让玩家随机游走：每走一步，都可能把身后的箱子**拉**过来。“拉”恰好是“推”的逆操作，所以最终局面从构造上就一定能推回去。生成器会保留它见过的“最乱”的那个快照，把记录的动作倒过来得到正向解，并且**在关卡副本上把这份解真的推一遍**——通不过验证的关卡会被直接丢弃。同一个种子永远生成同一张地图。

### 2. 无论你走到哪一步，求解器都能接着算

一旦你偏离了生成器的解，提示就不能只回放原来的解了，所以 YiSoko 内置了一个真正的求解器：以“推一下”为单位、对 `（箱子位置，归一化的玩家可达区域）` 做**加权 A\***。启发函数是**箱子与不同目标点之间的最小代价匹配**，匹配代价来自预先算好的每个格子到各目标点的推动距离（反向 BFS 得到）。另有一张到最近目标点的推动距离图作为**死格地图**：箱子永远送不到任何目标的格子会被立即剪枝。搜索被切成约 14 毫秒一片，片与片之间会让出事件循环，所以页面不会卡住——即便是 7 个箱子的专家棋盘。

### 3. 死局在发生的瞬间就被发现

除了死格，YiSoko 还会在以下情况发出警告：箱子陷入**冻结死局**（一个箱子因为墙、死格，或者另一个本身已被冻结的箱子，而在两个方向上都动不了）；玩家再也够不到任何能把箱子推向非死格的站位；或者箱子已经无法与目标点一一匹配。测试覆盖了沿生成器记录的解以及求解器给出的解走的所有局面，保证这些局面不会被误报，所以这个提醒不会“狼来了”。

### 4. 零依赖、零网络的架构

`index.html` 包含了全部内容——包括 base64 内嵌的「Nebulove」字体子集——**完全不发出任何外部请求**。它可以从 `file://` 打开、放在静态托管上、或者在手机上离线运行；没有框架、没有打包器、没有统计、没有后端。

<br>

## 🚀 马上开玩

无需安装——游戏本身就是一个 HTML 文件。

### 方式一：在线游玩

用任意现代浏览器打开 **[soko.92li.uk](https://soko.92li.uk)**。

### 方式二：直接打开

下载 `index.html`（或克隆仓库），双击即可。直接从磁盘运行，离线也行。

### 方式三：本地起一个服务

```bash
git clone https://github.com/lingyicute/YiSoko.git
cd YiSoko
python3 -m http.server 8000     # 然后打开 http://localhost:8000
```

### 方式四：发布到任意地方

把 `index.html` 丢到 GitHub Pages、Cloudflare Pages、Netlify 或任何静态托管上——一个文件就是全部部署内容。

### 玩法

1. 用方向键 / `WASD` **移动**，滑动棋盘，或轻点一块空地让笑脸自己走过去。
2. 走向箱子就能**推动**它。一次只能推一个箱子，不能拉。
3. 让**每个圆环上都有一个箱子**。箱子归位后会变色并打钩。
4. **卡住了？** 随便撤销，也可以用一次提示。
5. 步数越少，记录越好。

### 运行要求

- **浏览器**：任何支持 Pointer Events 的现代浏览器（Chrome、Edge、Firefox、Safari 及其移动版）。
- **网络**：不需要。不会向任何服务器发出请求。
- **存储**：仅使用 `localStorage` 保存设置与记录。
- **权限**：无——仅在设备支持时使用震动反馈。

<br>

## 🔨 从源码构建

没有打包器，也没有需要安装的依赖：`index.html` 本身就是成品。唯一的生成部分——内嵌字体子集——其生成脚本已随仓库提供。

1. **克隆仓库**：
   ```bash
   git clone https://github.com/lingyicute/YiSoko.git
   cd YiSoko
   ```
2. **修改并刷新**——脚本分成不依赖 DOM 的 `CORE` 部分（随机数、网格工具、关卡生成、移动、死局检测、求解器）和 UI 部分（主题、对局流程、交互、提示、对话框）。
3. **运行测试**（Node 18+，无需安装任何包）：
   ```bash
   npm test        # 或：node --test tests/core.test.cjs
   ```
   测试会直接加载发布用的 `index.html`，检查四种难度下数百个生成关卡都能按解通关、同一种子生成同一张地图、撤销能精确还原状态、死局检测不会在已知解的路径上误报，以及求解器给出的结果真的能通关。
4. **发布**——提交并推送；启用 GitHub Pages 后更新立即生效。

### 重新生成内嵌字体子集

页面里内嵌的是 1.25 MB「Nebulove」字体的一个约 44 KB 子集（约 370 个字形），而不是从 CDN 引用，这是“零网络请求”的关键。当你新增或修改**用户可见的文字**时，请重新生成子集——否则新字符不在字体里，会回退到系统字体：

```bash
pip install fonttools brotli
python3 scripts/subset_font.py                     # 就地改写 index.html 里的 @font-face 块
python3 scripts/subset_font.py --check             # 只报告，不写入
python3 scripts/subset_font.py -o out.woff2        # 可选：导出独立的子集字体文件
python3 scripts/subset_font.py --all-text          # 保守模式：文件里出现的字符全收
python3 scripts/subset_font.py --extra-chars glyphs.txt   # 从文本文件追加字符
```

- 脚本会从 [Nebulove](https://github.com/lingyicute/Nebulove) 仓库下载源字体（也可用 `--ttf` 指向本地副本）。默认会剔除 HTML 注释、`<style>` 块和 JavaScript 注释，但脚本字符串里的内容仍会收集，因为用户可见的界面文字就写在那里。
- 脚本是**幂等**的：对没有改动的页面重复运行不会产生 diff，并且会替换上一次生成的注释块，而不是叠加新的。
- [Font Subset 工作流](.github/workflows/subset.yml) 会在推送到 `main` 且改动了 `index.html`、子集脚本或该工作流时（以及手动触发时）运行同一脚本，只在字形集合真的变化时才提交。

<br>

## 🤗 参与贡献

欢迎任何形式的贡献！

- **问题反馈与功能建议**：请在 [GitHub Issue](https://github.com/lingyicute/YiSoko/issues) 提交。
- **Pull Request**：请保持单文件、零依赖的理念，并与现有代码风格一致；提交前先运行 `npm test`。
- **翻译**：界面目前是简体中文——欢迎加入 i18n 层和各语言字符串表。

<br>

## 📄 许可证

```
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
