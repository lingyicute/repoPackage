<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiMelon Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiMelon · 抓西瓜</h1>
<h3 align="center">从果盘里抓水果，凑齐三个相同的即可消除。别让暂存区被塞满！</h3>

<p align="center">一款干净、轻量、注重隐私的叠放三消游戏，采用 Material You 与现代 Web 工程设计。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="https://github.com/lingyicute/YiMelon">🌐 源码仓库</a> •
  <a href="https://github.com/lingyicute/YiMelon/issues">🐛 问题反馈</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="许可证：AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20274%20KB-blue" alt="单文件约 274 KB"></a>
  <a href="https://github.com/lingyicute/YiMelon"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="零依赖"></a>
  <a href="https://github.com/lingyicute/YiMelon"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="无广告无追踪"></a>
  <a href="https://github.com/lingyicute/YiMelon"><img src="https://img.shields.io/github/stars/lingyicute/YiMelon?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 简介

> [!tip]
>
> 此玩法由梨原创。

一个上方敞开的**果盘**里堆满了西瓜、橙子和各种水果。看中哪个，就把哪个抓进暂存区，凑齐三个相同的立即消除。全部抓完即获胜；暂存区塞满却无法消除则 Game Over。整个游戏就是一个自包含的 `index.html`——连音效与字体都直接内嵌其中。

几秒上手，一玩就停不下来。

<br>

## ✨ 特性

- **💥 打磨至臻，手感丝滑**
  - **看中哪个抓哪个**——堆在顶上的、从底下露出来的，通通能抓。
  - 抓到的水果自动飞入暂存区并按同种排在一起，**凑齐三个立即消除**。
  - **撤销**（`Z`）可撤回刚抓的那一个；但如果那一步触发了消除，就不再允许撤回。

- **🎯 四种难度，以通关用时分高下**
  - **简单** 54 个 / 6 种 / 12 格 · **中等** 90 / 8 / 9 · **困难** 126 / 9 / 6 · **专家** 180 / 12 / 6。
  - 用时越短纪录越高，进度条实时展示已消除的水果数量。

- **♾️ 两种额外模式 — 无尽模式 & 竞速模式**
  - 四个难度按钮下方就是两个额外模式入口。
  - **无尽模式** — 第 1 关简单，第 2 关中等，第 3 关起一直是困难。纪录先比**闯过的关数**，关数相同再比**累计用时**。每过一关自动保存，刷新页面后直接从下一关继续；失败后从第 1 关重来。
  - **竞速模式** — 限时 **90 秒**，暂存区 **9 格**，共 **7 种**水果。抓走一个，同一位置的盘底就补上一个。纪录为消除的水果总数；暂存区塞满会提前结束，已消除的数量照样计入成绩。首次抓取开始计时，不设撤销与中途存档。

- **🏆 清晰反馈与公平计时**
  - 水果飞入暂存区的抛物线动画、三消瞬间的爆裂粒子，以及结算时干脆利落的战绩弹窗。
  - 打开弹窗时自动暂停；切到后台或刷新页面后，果盘会被盖住，点击才继续，彻底杜绝“暂停看牌”。
  - **撤销**（`Z`）与**重开**（`R`）一键直达，局中切换模式或重开会先确认，避免误丢进度。

- **🔊 不带音频文件的实时音效**
  - 所有音效均通过 Web Audio API **在运行时实时合成**——抓取音调随暂存区格数递增，消除则奏出清脆和弦。
  - 可在右上角菜单随时开关音效。

- **📊 纪录与断点续玩**
  - **分模式独立纪录**，四种难度、无尽模式与竞速模式各自保存最佳成绩。
  - 进行中的标准局与无尽局随玩随存，关掉标签页下次打开照样接着抓。

- **🎨 Material You 精致视觉**
  - **动态配色**：八套主题色（紫罗兰、天空蓝、青色、翠绿、琥珀黄、暖橙、玫粉、珊瑚红），搭配层级感色调表面。
  - 明暗两套主题，首次打开跟随 `prefers-color-scheme`，同步更新 `theme-color`，完整支持 `prefers-reduced-motion`。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求** — [Nebulove](https://github.com/lingyicute/Nebulove) 子集直接内嵌在 `index.html` 中。
  - 偏好、纪录与存档全部留在本地 `localStorage`（键名前缀 `yimelon-`），绝不上传任何数据。
  - 以 **AGPL-3.0** 协议开源。

- **♿ 键盘与无障碍支持**
  - 方向键挑选水果，`Enter` 抓取，`Z` 撤销，`R` 重开，`Esc` 关闭弹窗。
  - 所有交互控件均配有语义标签，暂存区状态通过 `aria-live` 实时播报。

<br>

## 🛠️ YiMelon 有啥好？

### 1. 分层果盘与可打断动画
果堆逐层错开铺放并向中心聚拢，堆出真实的层次感。每次飞行与消除爆裂都绑定了 `epoch` 令牌，动画途中按撤销或重开会干净地取消未完成步骤，不会把棋盘状态搞乱。

### 2. 合成音效，零外部资源
音效由 Web Audio API 现场生成；界面字体由 `scripts/subset_font.py` 按页面实际用到的字符子集化后直接打进 `index.html`，单文件落地即完整。

<br>

## 🚀 开始游玩

无需安装任何东西——整个游戏就是这一个 HTML 文件。

### 方式一 — 直接打开
下载 `index.html`（或克隆仓库），双击即可在本地离线畅玩。

### 方式二 — 本地起服务
```bash
git clone https://github.com/lingyicute/YiMelon.git
cd YiMelon
python3 -m http.server 8000     # 然后访问 http://localhost:8000
```

### 方式三 — 随处发布
把 `index.html` 丢上 GitHub Pages、Cloudflare Pages、Netlify 或任意静态托管平台，单文件就是全部部署。

### 运行要求
- **浏览器**：任意现代浏览器（Chrome、Edge、Firefox、Safari 及对应移动端浏览器）。
- **网络**：不需要。不会向任何服务器发起请求。
- **存储**：仅使用 `localStorage`，保存外观偏好、最佳纪录与当前存档。
- **权限**：不需要——音效只在首次页面交互后解锁播放。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码也是成品。

1. **克隆仓库**：
   ```bash
   git clone https://github.com/lingyicute/YiMelon.git
   cd YiMelon
   ```

2. **修改并刷新** — 脚本顶部的 `CONFIGS` 表集中定义了各难度与模式参数（水果数、种类、暂存格、直径），调参立竿见影。

3. **更新内嵌字体（可选）** — 改动界面文案或水果种类后，重新运行字体子集化脚本把新增字形打进页面：
   ```bash
   pip install -r requirements-dev.txt
   python3 scripts/subset_font.py
   ```

<br>

## 🤗 贡献

随时欢迎参与贡献！
- **问题反馈与功能建议**：前往 [GitHub Issue Tracker](https://github.com/lingyicute/YiMelon/issues) 提交 issue。
- **Pull Request**：请保持单文件、零依赖的设计理念，并与现有代码风格一致。
- **多语言翻译**：当前界面为简体中文，非常欢迎补充多语言层与对应翻译表。

<br>

## 🧪 开发与自动化测试

YiMelon 自带零依赖的 Node 测试脚本，直接从 `index.html` 截取 `CORE` 核心段，验证规则不变量以及全难度 400 局随机发牌。

### 环境准备

```bash
# 运行核心规则测试需要 Node 18+
node -v

# 运行字体子集化脚本需要 Python 3.10+ 依赖
pip install -r requirements-dev.txt
```

### 运行测试

```bash
# 规则、暂存区消除与全难度 400 局随机发牌测试（每难度 100 局）
node tests/core.test.cjs

# 重新子集化并内嵌 Nebulove 与 Yomi UI Emoji 字体
python3 scripts/subset_font.py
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
