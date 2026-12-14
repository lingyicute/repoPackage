<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiFlow Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiFlow</h1>
<h3 align="center">一款简洁、好看的 H5 一笔画。</h3>

<p align="center">以 Material You 与现代 Web 工程打造的清爽、轻量、隐私优先的“不抬笔、不重复”小游戏。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiFlow">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiFlow/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20174%20KB-blue" alt="单文件约 174 KB"></a>
  <a href="https://github.com/lingyicute/YiFlow"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="零依赖"></a>
  <a href="https://github.com/lingyicute/YiFlow"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="无广告无追踪"></a>
  <a href="https://github.com/lingyicute/YiFlow"><img src="https://img.shields.io/github/stars/lingyicute/YiFlow?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 项目简介

一笔画（数学上叫**欧拉通路**）和“柯尼斯堡七桥问题”一样古老：一笔把图形的每条线都画一遍，不抬笔，也不重复。大多数网页版只有寥寥几关手工关卡，走进死胡同也不会告诉你，每一关玩起来都差不多。

**YiFlow** 是认真做过的版本：**源源不断、现场生成且保证有解的题目**；**四种难度**，各有点阵大小、线条数量、时间预算与得分倍率；拖动时笔尖会**自动吸附**到图形上；整局是**限时挑战**，奖励干净利落的一笔成型。它是**一个独立的 HTML 文件**，连音效都是现场合成的，没有任何需要下载的资源。

<br>

## ✨ 功能特色

- **✏️ 把一笔画的规则做对**
  - 按住圆点沿线拖动，经过下一个圆点时笔尖会自动吸附，手指划得再快也不会漏点。
  - 每条线**只能画一次**，圆点可以反复经过。
  - 把笔尖往回拖（或点上一个圆点）即可退回一步；点击相邻的圆点会直接走过去；也可以用方向键 / `W` `A` `S` `D` 移动笔尖。
  - 题目由点阵上的**不重复走线随机游走**生成，所以每一关天生有解；游走偏向回到已走过的点，保证图形里有环和岔路，而不是一条直线。
  - 真正的**欧拉通路判定**（连通性 + 奇点个数）驱动提示与死胡同检测。

- **🎯 四种难度**
  | 难度 | 点阵 | 每关线条 | 整局时间 | 对角线 | 死胡同提醒 | 得分倍率 |
  | --- | --- | --- | --- | --- | --- | --- |
  | **简单 Easy** | 4×4 | 9–12 | 120 秒（每关 +8 秒） | 无 | ✓ | ×1 |
  | **中等 Medium** | 5×5 | 15–19 | 150 秒（每关 +12 秒） | 无 | ✓ | ×2 |
  | **困难 Hard** | 6×6 | 22–27 | 180 秒（每关 +15 秒） | 部分 | – | ×3 |
  | **专家 Expert** | 7×7 | 32–40 | 210 秒（每关 +20 秒） | 每格都有 | – | ×5 |

  每个难度的最高分与最多通关数分别记录。

- **⏱️ 限时闯关**
  - 整局只有一个倒计时，每通过一关就增加时间（上限为初始时间的 1.5 倍）。
  - **一气呵成**——不撤销、不重置、不提示、不换题——可获得额外分数、额外加时，并累积**连击**。
  - **提示**（💡）会指出一条不会走进死胡同的线（或一个合法的起点），消耗倒计时；**换题**会换一道新题，同样消耗倒计时；二者都会打断连击。

- **🏆 清晰、诚实的反馈**
  - **流畅的绘制**——有光泽的笔迹、会呼吸的笔尖、跟随手指的半截线段，完成时还有一道流光扫过。
  - **死胡同**——简单与中等在图形无法再画完的那一刻就会提醒；困难与专家只有在真的无路可走时才会出声。
  - **记录追踪**——结算页会明确告诉你是否刷新纪录，或者距离最高分还差多少。
  - **随处可暂停**——`空格` / `P`、暂停按钮、打开任意弹窗或切换标签页都会自动暂停（并遮住棋盘，不能偷看）。

- **🔊 无需音频文件的音效**
  - 所有音效都由 Web Audio API **实时合成**；每画一条线，音高就沿五声音阶上行。
  - 按浏览器策略，首次交互后才解锁音频，也可以在菜单中关闭。

- **🎨 Material You 与精致设计**
  - **动态配色**：八种主题色（紫罗兰、天空蓝、青色、翠绿、琥珀黄、暖橙、玫粉、珊瑚红），各自生成一整套 Material 色彩令牌，画布也使用当前令牌上色。
  - 日间 / 夜间模式，初始选择跟随 `prefers-color-scheme`，`theme-color` 实时更新，并支持 `prefers-reduced-motion`。
  - 高分屏清晰：画布按设备像素比渲染，并在窗口变化时重新适配。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**——字体与图标都以 `data:` URI 内联。
  - 偏好与记录保存在 `localStorage`（`yiflow-*`），不会上传任何内容。
  - 以 **AGPL-3.0** 许可证发布。

- **♿ 以“好用”为目标**
  - 支持鼠标、触屏，**也支持纯键盘游玩**（方向键先选起点，再移动笔尖）；按钮均带标签，弹窗有焦点陷阱，`Esc` 可关闭浮层。

<br>

## 🛠️ 为什么选择 YiFlow？（技术细节）

### 1. 纯粹、可测试的核心
所有规则都集中在一小段不依赖 DOM 的函数里（`generatePuzzle`、`canFinish`、`findHint`、`scoreLevel`），并用 `CORE-START` / `CORE-END` 注释围起来。自动化测试只载入这一段，因此题目有解性、欧拉通路判定、死胡同检测与计分都不需要浏览器就能验证。

### 2. 天生有解
题目就是一次“绝不重复走线”的随机游走留下的轨迹，这条轨迹本身就是一个合法解，生成时不需要求解器；类似求解器的判定函数只在游玩时用于提示和死胡同提醒。每个点阵小方格最多只放一条对角线，所以图形始终是平面的，线与线不会交叉。

### 3. 合成音效，零资源
声音由 Web Audio API 生成。字体也是同样的思路：“Nebulove” 字体以**子集**形式内嵌，由 `scripts/subset_font.py` 根据页面实际渲染的字形生成，连字体都不需要联网获取。

<br>

## 🚀 立即开玩

无需安装——游戏本身就是一个 HTML 文件。

### 方式一：直接打开
下载 `index.html`（或克隆仓库），双击即可。直接从磁盘运行，离线可用。

### 方式二：本地起服务
```bash
git clone https://github.com/lingyicute/YiFlow.git
cd YiFlow
python3 -m http.server 8000     # 然后打开 http://localhost:8000
```

### 方式三：发布到任何地方
把 `index.html` 放到 GitHub Pages、Cloudflare Pages、Netlify 或任意静态托管上——一个文件就是全部部署内容。

### 操作方式

| 操作 | 键盘 | 鼠标 / 触屏 |
| --- | --- | --- |
| 画线 | `↑ ↓ ← →` 或 `W A S D`（移动笔尖） | 按住圆点沿线拖动 / 点击相邻圆点 |
| 选择起点（键盘） | 方向键选点，`Enter` 落笔 | 直接按住任意圆点 |
| 撤销一步 | `Z` 或 `Backspace` | 往回拖 / **撤销** |
| 重置图形 | `X` | **重置** |
| 提示 | `H` | **提示** |
| 换一题 | `N` | **换题** |
| 开始 | `空格` 或 `Enter` | **开始游戏** |
| 暂停 / 继续 | `空格` 或 `P` | 暂停按钮 |
| 重新开始 | `R` | 重新开始按钮 |

### 运行要求
- **浏览器**：任意现代浏览器（Chrome、Edge、Firefox、Safari 及其移动端）。
- **网络**：不需要，不会向任何服务器发起请求。
- **存储**：仅使用 `localStorage` 保存偏好与记录。
- **权限**：无需任何权限——声音只在你与页面交互之后才会播放。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码，也是成品。

1. **克隆仓库**：
   ```bash
   git clone https://github.com/lingyicute/YiFlow.git
   cd YiFlow
   ```

2. **修改并刷新**——脚本顶部的 `CONFIGS` 表定义了每个难度（点阵大小、线条数范围、对角线密度、时间预算、得分倍率、提示 / 换题消耗、死胡同提醒），是调整手感最快的地方。

3. **更新内嵌字体（可选）**——修改界面文案后，需要重新子集化内联的 “Nebulove” 字体，把新字形收进去（脚本只保留页面实际渲染的字符，缺字时回退到系统字体；页面绝不会下载远程字体）：
   ```bash
   pip install -r requirements-dev.txt
   python3 scripts/subset_font.py --check    # 仅报告
   python3 scripts/subset_font.py            # 子集化并原地内嵌
   ```

<br>

## 🤗 参与贡献

欢迎任何形式的贡献！
- **问题反馈与功能建议**：请在 [GitHub Issue](https://github.com/lingyicute/YiFlow/issues) 中提交。
- **Pull Request**：请保持单文件、零依赖的理念，并与现有代码风格保持一致。
- **翻译**：目前界面为简体中文，欢迎提交 i18n 层与对应的翻译字符串表。

<br>

## 🧪 开发与自动化测试

```bash
# Node 18+ —— 纯核心规则测试（每道生成的题都有解、欧拉通路判定、死胡同、计分）
npm test

# 重新子集化内嵌字体，或检查它是否已是最新
python3 scripts/subset_font.py --check
```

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
