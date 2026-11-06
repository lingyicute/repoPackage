<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiNono Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiNono</h1>
<h3 align="center">简洁、好看的 H5 数织小游戏。</h3>

<p align="center">一款干净、轻量、注重隐私的 数织（Nonogram / Picross）游戏，采用 Material You 设计与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiNono">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiNono/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20175%20KB-blue" alt="单文件约 175 KB"></a>
  <a href="https://github.com/lingyicute/YiNono"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="零依赖"></a>
  <a href="https://github.com/lingyicute/YiNono"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="无广告无追踪"></a>
</p>
<br>

## 📖 简介

网上的数织要么只有固定的几幅手绘图案，要么是随机噪点——根本无法靠推理解开，只能靠猜。两者都很快就会玩腻。

**YiNono** 每次都会生成一道全新的题目，并用**内置的行列求解器验证**：每一道题都保证能够纯靠逻辑推理完成，不需要瞎猜。它提供**四种棋盘尺寸**、拖动涂格、专用的标记笔、撤销、有限次数的提示、按难度自动保存的进度，通关后还会展示完成的图案。整个游戏是**一个自包含的 HTML 文件**，连音效都由程序实时合成。

<br>

## ✨ 特性

- **🧩 一定能解的题目**
  - 每道题随机生成，并在呈现给你之前由**行列求解器**检验——提示数字保证可以仅凭逻辑解出。
  - 以**与提示数字吻合**作为通关判定，而不是比对某一份唯一答案，任何合法解都算通关。
  - 某行或某列一旦满足，它的提示数字会立即变暗。

- **🎯 四种难度**
  - **简单** 5×5 · **中等** 10×10 · **困难** 15×15 · **专家** 20×20。
  - 格子大小会根据提示长度与视口自动计算，手机和桌面都能完整显示；每 5 格留出辅助间隙，大棋盘也不容易看花。

- **🖌️ 顺手的操作**
  - **点击或拖动**涂格，一笔可涂满一行或一列，笔画会锁定在你开始移动的方向上。
  - **填充 / 标记**两支笔（标记笔会在确定为空的格子上打 ✕），鼠标右键可临时换笔。
  - **撤销**，以及**提示**：优先纠正一处涂错的格子，否则揭示一格应涂的格子（每局次数有限）。
  - 鼠标或键盘光标所在的行与列会高亮。

- **📊 记录与续玩**
  - 按难度分别记录**最短用时**和**通关次数**。
  - 进行中的题目**按难度分别自动保存**——切换尺寸或关闭页面后，都能从原处继续。

- **🎨 Material You 与精致设计**
  - **动态配色**：八种主题色（紫罗兰、天空蓝、青色、翠绿、琥珀黄、暖橙、玫粉、珊瑚红），每种都生成完整的明暗两套色调——表面、容器、主色、第三色、描边等。
  - 分段按钮、色调圆形按钮、Chip、开关、对话框、弹出菜单与 Snackbar，形状与动效遵循 Material 3。
  - 明暗模式默认跟随 `prefers-color-scheme`，实时更新 `theme-color`，并支持 `prefers-reduced-motion`。
  - 通关后展示完成的图案。

- **🔊 无需音频文件的音效**
  - 音效由 Web Audio API **实时合成**，可在菜单中关闭。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**——字体、图标、网站图标全部内嵌。
  - 偏好、记录和存档统一存放在 `localStorage` 的单个键（`yinono.web.v1`）中，不会上传任何数据。
  - 采用 **AGPL-3.0** 许可。

- **♿ 可访问性**
  - 完整的键盘操作（`↑ ↓ ← →` / `W A S D` 移动，`空格` 填充，`X` 标记，`Backspace` 清除，`T` 换笔，`Z` 撤销，`H` 提示，`R` 换题）。
  - 每个格子和提示都带有 ARIA 标签，另有 live region 与清晰的焦点轮廓。

<br>

## 🛠️ 为什么选择 YiNono？（技术细节）

### 1. 把关每一道题的求解器
生成器对每幅候选图案计算提示数字，并运行**动态规划行列求解器**（对每行每列做前缀 / 后缀可行性分析，反复迭代直至不动点）。只有能被求解器完全确定的图案才会交给你，不合格的在毫秒内被丢弃，20×20 也一样。

### 2. 随提示数字自适应的布局
提示区的宽高依据当前题目的实际提示计算，再选出能放进视口（宽屏下还要考虑高度）的最大格子尺寸。每 5 格的辅助间隙用零宽度的网格轨道实现，DOM 始终是一张扁平的网格。

### 3. 内嵌字体、合成音效、零资源
唯一内嵌的资源是「Nebulove」字体与 Yomi UI Emoji 字体的**子集**，由随附的 `font_subsetting.py` 生成，并把 base64 的 WOFF2 写回 HTML。音效由 Web Audio 合成。最终的效果是：外观丰富，却**没有任何外部请求**。

<br>

## 🚀 立即游玩

无需安装——游戏本身就是一个 HTML 文件。

### 方式一：直接打开
下载 `index.html`（或克隆仓库），双击即可。直接从本地磁盘打开也能离线运行。

### 方式二：本地启动服务
```bash
git clone https://github.com/lingyicute/YiNono.git
cd YiNono
python3 -m http.server 8000     # 然后打开 http://localhost:8000
```

### 方式三：部署到任意位置
把 `index.html` 放到 GitHub Pages、Cloudflare Pages、Netlify 或任何静态主机上即可——一个文件就是全部部署内容。

### 运行要求
- **浏览器**：任意现代浏览器（Chrome、Edge、Firefox、Safari 及其移动版）。
- **网络**：不需要。
- **存储**：仅使用 `localStorage`。
- **权限**：无——声音仅在你与页面交互后才会播放。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码，也是成品。

1. **克隆仓库**：
   ```bash
   git clone https://github.com/lingyicute/YiNono.git
   cd YiNono
   ```

2. **编辑并刷新**——标记、样式与游戏逻辑都在同一个文件里。纯算法部分（提示计算、行列求解器、题目生成器）位于 `CORE:BEGIN` / `CORE:END` 注释之间，不依赖 DOM；难度表 `DIFFS` 在脚本开头。

3. **重新生成内嵌字体（可选）**——修改界面文案后，刷新内嵌的字体子集，让新字形被包含进去：
   ```bash
   pip install fonttools brotli
   python3 font_subsetting.py index.html \
     --nebulove /path/to/Nebulove.woff2 \
     --emoji /path/to/Yomi-UI-Emoji.ttf
   ```

<br>

## 🤗 参与贡献

欢迎任何形式的贡献！
- **问题反馈与功能建议**：请到 [GitHub Issues](https://github.com/lingyicute/YiNono/issues) 提交。
- **Pull Request**：请保持单文件、零依赖的理念，并与现有代码风格一致。
- **翻译**：目前界面仅有简体中文，欢迎提供 i18n 层与其他语言的文案表。

<br>

## 📄 许可证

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
