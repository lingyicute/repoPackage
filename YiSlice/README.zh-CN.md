<div align="center">
<br>
<br>
<br>
<br>

<img src="assets/icon.svg" alt="YiSlice Logo" width="96" height="96">

### 抓准时机，一刀两断，精准五五分。

一款干净、轻量、注重隐私的“一刀切”小游戏，使用 Material You 与现代 Web 工程打造。

Made with ❤️ by [lingyicute](https://github.com/lingyicute).

[🇺🇸 English](README.md) • 🇨🇳 简体中文 • [🌐 源码](index.html) • [🐛 反馈问题](https://github.com/lingyicute/YiSlice/issues)

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-orange.svg)](#-许可证)
[![Single File about 165 KB](https://img.shields.io/badge/Single%20File-about%20165%20KB-blue)](index.html)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-brightgreen)](#)
[![No Ads No Tracking](https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen)](#)
<br>
<br>
<br>

</div>

## 📖 概述

一块不规则的图形绕着自己的重心不停旋转，中间立着一条竖线。你要做的只有一件事：在竖线恰好把图形**平分成面积相等的两半**的那一瞬间落刀。规则一句话就能讲完，但要把手感做对，需要花不少功夫。

**YiSlice（一刀切）** 是它的完整版本：**四档难度 + 一个无尽模式**、每关都由算法保证“有解且有人类可达的时机”、落刀后用**精确的多边形裁剪**结算面积、两半真实地分开坠落。它是**一个自包含的 HTML 文件**，连音效都是现场合成的，没有任何需要下载的资源。

## ✨ 特性

* **🔪 一刀切的玩法**

  * 图形绕**重心**旋转，落刀线是穿过重心的竖线。重心 + 过重心的直线意味着：旋转一周，左侧面积占比**必然两次穿过 50%**——每个图形都有解。
  * 左块用主题色、右块用互补色，面积谁大谁小一眼可见；但具体差多少，需要你自己判断。
  * 点击舞台、按 `空格` / `回车` / `↓` 落刀。以画面上看到的角度为准，面积由精确的多边形裁剪计算（Sutherland–Hodgman，对凹多边形同样正确）。
  * 结算时显示左右占比（保留两位小数）与评价：**完美 / 漂亮 / 达标 / 失手**。
* **🎯 四档难度，十关一档**

  * 每档固定 **10 关**；转速依次变快、图形不规则度依次变高、精度要求依次变严。
  * **满足该关精度要求才能进入下一关**；失手只会重来本关（换一个新图形），不会倒退。
  * **每个难度的第 1 关，参数就是上一难度的第 10 关**：难度曲线是一条连续的线，而不是四段台阶。
  * 以**通关总用时**作为成绩（失手重来的时间照常累计；落刀动画、暂停与弹窗期间不计时）。

  | 难度 | 关卡 | 转速（圈/分） | 不规则度 | 精度要求（左侧面积偏离 50%） |
  | --- | --- | --- | --- | --- |
  | **简单** | 1 – 10 | 8 → 11 | 22% → 35% | ±2.00% → ±1.51% |
  | **中等** | 1 – 10 | 11 → 15 | 35% → 47% | ±1.51% → ±1.14% |
  | **困难** | 1 – 10 | 15 → 18 | 47% → 60% | ±1.14% → ±0.86% |
  | **专家** | 1 – 10 | 18 → 22 | 60% → 72% | ±0.86% → ±0.65% |

* **♾️ 无尽模式**

  * 从最简单的一关出发，沿同一条难度曲线一路攀升，**超过专家第 10 关之后继续加难（有上限）**。
  * 失手一次即结束；成绩是**通过的关数**（关数相同则用时更短者胜）。
* **🧪 每个图形都“公平”**

  * 生成图形时会对旋转一整圈采样，算出玩家实际拥有的**最宽命中窗口**（毫秒），低于该关的最低窗口就重新生成。
  * 同时限制“一圈里有多大比例的时间都算命中”，避免图形过于对称、闭着眼也能切中。
  * 这样每一关都有一个人类可达、又随难度收紧的时机。
* **🔊 无音频文件的音效**

  * 落刀的“嗖”声、通关的音阶、失手的低鸣、通关的小号，全部由 Web Audio API 现场合成。
  * 浏览器要求先有交互才会出声，可在菜单里关闭。
* **📊 记录与续玩**

  * 每个难度单独记录**最佳通关用时**，无尽模式记录**最远关数**；刷新纪录时有金色横幅提示。
  * 打到一半关掉页面，再回来会出现“欢迎回来”的暂停界面，进度（关卡、用时、失手次数）保持不变。
  * 重新开始或切换难度时，只要当前一局有进度，都会先确认。
* **🎨 Material You 与细节打磨**

  * **动态主题**：八种强调色（紫罗兰、天空蓝、青色、翠绿、琥珀黄、暖橙、玫粉、珊瑚红），每种都生成完整的 Material 色彩令牌；左右两块图形的颜色也由强调色推导。
  * 日间 / 夜间模式，初始选择跟随 `prefers-color-scheme`，实时更新 `theme-color`，支持 `prefers-reduced-motion`。
  * 舞台是一个大圆角的“砧板”；刀光、分离坠落的两半、火花粒子、失手时的轻微抖动，共同构成反馈。
* **🔒 100% 隐私、离线、无广告**

  * **零网络请求**——字体、图标、favicon 全部内联。
  * 偏好、记录与存档保存在 `localStorage`（`yislice-*`），不会上传任何东西。
  * 采用 **AGPL-3.0** 许可。
* **♿ 可用性**

  * `空格` / `回车` / `↓` 落刀，`P` 暂停，`R` 重开，`Esc` 关闭弹窗。
  * 切到后台或打开弹窗时自动暂停。
  * 带标签的按钮与 `aria-live` 区域会播报结算结果。

## 🛠️ 实现细节

### 1. 为什么每个图形都有解

图形围绕自己的重心旋转，落刀线恰好穿过重心。设旋转角为 θ，左侧面积占比为 f(θ)：f 连续，且 f(θ + π) = 1 − f(θ)，所以由介值定理，每转一圈 f 至少两次恰好等于 50%。游戏要解决的不是“有没有解”，而是“解的窗口够不够宽”。

### 2. 用窗口宽度而不是参数来校准难度

只调“容差”会遇到一个问题：接近正多边形的图形，左右面积几乎一直相等，容差再小也闭着眼能过。所以难度由三件事共同决定——转速、不规则度（含三叶起伏，它决定了面积摆动的幅度）、容差——而生成图形时再用“最宽命中窗口”和“命中占比”两个指标做拒绝采样，保证每一关的手感与它在难度曲线上的位置一致。

### 3. 世界与画布

舞台逻辑边长恒为 **400 个单位**，图形、刀、容差、速度都以它为基准，手机与 4K 显示器的玩法完全一致；画布只是缩放适配（DPR 上限 2.5）。

### 4. 现场合成的音效，内嵌的字体

声音由 Web Audio API 生成。“Nebulove”字体以约 **54 KB 的子集** 内嵌，由 `scripts/subset_font.py` 根据页面实际渲染的字形生成，所以连字体都不用联网获取。

## 🚀 现在就玩

无需安装——游戏本身就是一个 HTML 文件。

### 方式一：直接打开

下载 `index.html`（或克隆仓库），双击即可。可以直接从磁盘运行，完全离线。

### 方式二：本地起个服务

```bash
git clone https://github.com/lingyicute/YiSlice.git
cd YiSlice
python3 -m http.server 8000     # 然后打开 http://localhost:8000
```

### 方式三：发布到任何地方

把 `index.html` 丢到 GitHub Pages、Cloudflare Pages、Netlify 或任何静态托管上——一个文件就是全部部署。

### 运行要求

* **浏览器**：任何现代浏览器（Chrome、Edge、Firefox、Safari 及其移动端）。
* **网络**：不需要，不会向任何服务器发起请求。
* **存储**：仅用到 `localStorage`（偏好、记录与存档）。
* **权限**：无；声音只在你与页面交互之后才会播放。

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码，也是产物。

1. **克隆仓库**：

   ```bash
   git clone https://github.com/lingyicute/YiSlice.git
   cd YiSlice
   ```
2. **修改后刷新**——脚本中以 `CORE BEGIN / CORE END` 注释圈出了纯几何与难度曲线（不依赖 DOM），其中的 `params(index)` 决定了每一关的转速、不规则度、容差与最低窗口，是调手感最快的地方。
3. **刷新内嵌字体（可选）**——改动界面文案后，重新子集化内嵌的“Nebulove”字体，让新字形被包含进去（脚本只保留页面实际渲染的字符，缺字或字体不可用时回退到系统字体）：

   ```bash
   pip install -r requirements-dev.txt
   python3 scripts/subset_font.py --check    # 只报告
   python3 scripts/subset_font.py            # 子集化并原地写入
   ```

`arcade-card.html` 里是一张可直接粘贴到 [games.92li.uk](https://games.92li.uk) 游戏列表中的卡片（第 21 款）。

## 🤗 参与贡献

欢迎任何形式的贡献！

* **问题反馈与功能建议**：请在 GitHub Issue 里提交。
* **Pull Request**：请保持“单文件、零依赖”的理念，并与现有代码风格一致。
* **翻译**：目前界面为简体中文，欢迎提交 i18n 层与多语言文案。

## 📄 许可证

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
