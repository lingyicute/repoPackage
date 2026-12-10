<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiSchulte Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiSchulte</h1>
<h3 align="center">眼神所至，一触即发。</h3>

<p align="center">一款干净、轻量、尊重隐私的舒尔特方格（Schulte Table）专注力训练小游戏，以 Material You 设计与现代 Web 工程打造。</p>
<p align="center">由 <a href="https://github.com/lingyicute">lingyicute</a> 用 ❤️ 制作。</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiSchulte">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiSchulte/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20128%20KB-blue" alt="单文件约 128 KB"></a>
  <a href="https://github.com/lingyicute/YiSchulte"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="零依赖"></a>
  <a href="https://github.com/lingyicute/YiSchulte"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="无广告无追踪"></a>
  <a href="https://github.com/lingyicute/YiSchulte"><img src="https://img.shields.io/github/stars/lingyicute/YiSchulte?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 简介

舒尔特方格是一块数字被打乱的方阵，你需要**按 1 到 N 的顺序、尽可能快地依次找出所有数字**。它是训练视觉搜索、周边视野和持续注意力的经典方法。网页上常见的版本往往只有一块固定的 5×5 方格、一个无法暂停的秒表，也看不出自己有没有进步。

**YiSchulte** 把这个练习认真重做了一遍：**四种方格尺寸**、数字在你准备好之前会被**模糊遮罩**挡住、秒表只统计真正的游玩时间、带有**失误计数**、卡住时可以使用次数有限的**提示**，并且分别记录**最短用时**与**最少失误**。整个游戏是**一个自包含的 HTML 文件**，不需要任何图片或脚本资源。

<br>

## ✨ 功能特性

- **🔢 公平的练习**
  - 点击**「准备好了」**之前数字都被模糊遮罩挡住；计时从那一刻开始，而不是页面加载时。
  - 按 **1 → N** 的顺序依次点击数字。点对的格子会填上主题色；点错的格子会晃动一下，并记一次**失误**。
  - **下一个目标**与实时**计时**（精确到 0.1 秒）始终可见；打开对话框或切到后台时计时会**自动暂停**。
  - **提示**会让下一个数字闪烁；每局限用两次，徽标显示剩余次数。使用过提示的对局不会刷新任何记录。

- **🎯 四种方格尺寸**
  - **简单** 3×3（1–9）· **中等** 4×4（1–16）· **困难** 5×5（1–25）· **专家** 6×6（1–36）。
  - 点击难度芯片即可立刻重建方格，布局会随视口自适应。

- **📊 值得追逐的记录**
  - 按难度分别记录**最短用时**与**最少失误**——仅限未使用提示的对局。
  - 「最佳成绩」对话框会列出每个难度的成绩及通关次数；菜单里也提供一键清除记录。

- **🎨 Material You 与精致设计**
  - **动态主题**：八种配色，每种都会生成完整的色调令牌（表面、容器、主色、轮廓等），同时支持浅色与深色模式。
  - 样式与内嵌字体初始化期间显示加载遮罩；发牌入场动画、点对时的弹跳、点错时的晃动。
  - 日间 / 夜间模式的初始选择取自 `prefers-color-scheme`（首帧绘制前就已应用），`theme-color` 实时更新，并支持 `prefers-reduced-motion`。
  - 宽屏与横屏下自动切换为双栏布局。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**——页面、字体与图标全部内联，可完全离线使用。
  - 成绩与偏好仅保存在 `localStorage` 的单个键（`yischulte.web.v1`）中，不会上传任何数据。
  - 采用 **AGPL-3.0** 许可证。

- **♿ 可用性优先**
  - 全键盘操作（`↑ ↓ ← →` / `W A S D` 移动，`空格` / `回车` 选择，`H` 提示，`R` 重开，`Esc` 关闭浮层），并附屏幕按键说明。
  - 完整的 ARIA 角色、带标签的控件、会播报下一个目标与失误的实时区域，以及处处可见的焦点轮廓。

<br>

## 🛠️ 为什么选择 YiSchulte？（技术细节）

### 1. 只统计真正游玩时间的秒表
计时在你揭开「准备好了」遮罩后才开始，打开对话框或页面进入后台时会暂停，并显示到 0.1 秒——所以记录下来的是你的搜索速度，而不是你伸手够鼠标的速度。用时与失误分开排名，因为速度和准确度本来就是两种不同的能力。

### 2. 提供辅助，但不污染成绩
很多训练器要么完全不给帮助，要么悄悄让你作弊。YiSchulte 每局只给两次可见、可计数的提示，并且让借助过提示的对局不进入记录，让你的个人最佳始终有含金量。

### 3. 单文件、内嵌字体、零资源
唯一内嵌的资源是「Nebulove」字体的**子集**以及一个只有三个字形的 emoji 子集，由随附的 `scripts/subset_font.py` 生成：脚本会扫描页面，收集它能渲染的全部字符（外加 ASCII 与中文标点），再把 base64 的 WOFF2 写回 HTML。图标与 favicon 同样以 `data:` URI 内联。最终得到一个外观丰富、**完全没有外部请求**的游戏。

<br>

## 🚀 立即游玩

无需安装——游戏本身就是一个 HTML 文件。

### 方式一 — 直接打开
下载 `index.html`（或克隆仓库），双击即可。可直接从磁盘离线运行。

### 方式二 — 本地启动服务
```bash
git clone https://github.com/lingyicute/YiSchulte.git
cd YiSchulte
python3 -m http.server 8000     # 然后访问 http://localhost:8000
```

### 方式三 — 随处发布
把 `index.html` 放到 GitHub Pages、Cloudflare Pages、Netlify 或任意静态托管上即可——一个文件就是全部部署内容。

### 运行要求
- **浏览器**：任意现代浏览器（Chrome、Edge、Firefox、Safari 及其移动端）。
- **网络**：不需要。不会向任何服务器发起请求。
- **存储**：仅使用 `localStorage` 保存偏好与成绩。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码，也是成品。

1. **克隆仓库**：
   ```bash
   git clone https://github.com/lingyicute/YiSchulte.git
   cd YiSchulte
   ```

2. **编辑并刷新**——标记、样式与游戏逻辑都在同一个文件里；脚本顶部的 `DIFFS` 表定义了每个难度（列 × 行），是最快的调参入口。

3. **刷新内嵌字体（可选）**——修改界面文案后，重新生成内嵌字体子集，让新增字形被收录（缺失的字形会回退到系统字体，页面不会下载任何远程字体）：
   ```bash
   pip install fonttools brotli
   python3 scripts/subset_font.py --check    # 仅报告
   python3 scripts/subset_font.py            # 自动下载源字体，子集化并原地内嵌
   # 或使用本地源字体：
   python3 scripts/subset_font.py --nebulove /path/to/Nebulove.woff2 --emoji /path/to/Yomi-UI-Emoji.ttf
   ```

<br>

## 🤗 参与贡献

欢迎任何形式的贡献！

- **问题反馈与功能建议**：请在 [GitHub Issue](https://github.com/lingyicute/YiSchulte/issues) 提交。
- **Pull Request**：请保持单文件、零依赖的理念，并与现有代码风格一致。
- **翻译**：界面目前为简体中文——欢迎提供 i18n 层与多语言文案表。

<br>

## 📄 许可证

```text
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
