<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiSnake Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiSnake</h1>
<h3 align="center">简单而漂亮的 H5 贪吃蛇。</h3>

<p align="center">一款干净、轻量、尊重隐私的贪吃蛇小游戏，以 Material You 设计语言与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>。</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiSnake">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiSnake/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20165%20KB-blue" alt="Single File about 165 KB"></a>
  <a href="https://github.com/lingyicute/YiSnake"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiSnake"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
  <a href="https://github.com/lingyicute/YiSnake"><img src="https://img.shields.io/github/stars/lingyicute/YiSnake?style=flat&color=yellow" alt="GitHub Stars"></a>
</p>
<br>

## 📖 简介

贪吃蛇是世界上最容易上手的游戏，也是最容易做“糙”的游戏：很多网页版把蛇一格一格地“瞬移”，快速连按两次方向键就会掉头咬到自己，而且无论水平高低玩起来都一模一样。

**YiSnake** 是认真做的那一版：**四档难度**各有独立的棋盘大小、速度曲线与得分倍率；蛇在逻辑帧之间被**平滑插值**，行进如丝般顺滑；带有**方向输入缓冲队列**，再快的连续转向也不会被吞掉；规则也很干脆——**撞墙就会死**。整个游戏只有**一个自包含的 HTML 文件**，连音效都是现场合成的，没有任何音频资源需要下载。

<br>

## ✨ 特色

- **🐍 规则做得扎实**
  - 蛇会一直向前爬，用方向键、`W` `A` `S` `D`、在棋盘上滑动，或触屏设备上的屏幕方向键来转向。
  - **撞墙会死**：蛇头一碰到棋盘边界立即失败；咬到自己的身体同样失败。
  - 不能直接掉头；而“追着自己的尾巴走”是安全的，因为尾巴会在同一步让开。
  - 最多缓冲 3 次转向，连按“上→左”这样的快速操作一定会变成两次连续转向，不会丢键。
  - 让蛇铺满整张棋盘，即可**完美通关**。

- **🎯 四种难度**
  | 难度 | 棋盘 | 速度（格/秒） | 得分倍率 |
  | --- | --- | --- | --- |
  | **简单** | 12×12 | 5.0 → 7.7 | ×1 |
  | **中等** | 16×16 | 6.7 → 10.0 | ×2 |
  | **困难** | 20×20 | 8.7 → 13.9 | ×3 |
  | **专家** | 24×24 | 11.4 → 18.5 | ×5 |

  每吃一个苹果蛇就会加快一点，直到该难度的最高速度。每个难度的最高分单独记录。

- **⭐ 金色奖励星**
  - 每吃 5 个苹果，棋盘上会出现一颗停留 7 秒的金色星星，带倒计时圆环，快消失时会闪烁提醒。
  - 吃到可得 5 倍苹果的分数（再乘以难度倍率），值得冒一点险。

- **🏆 清晰、诚实的反馈**
  - **丝滑动画**：蛇在逻辑帧之间插值，绘制成尾部渐细、带高光的管状身体，眼睛始终朝向前进方向。
  - **爆发特效**：每次进食都有光环、星屑与飘起的 **+N**；撞车时棋盘抖动，蛇眼变成 ×。
  - **纪录追踪**：一超过最佳成绩就弹出提示，结算页会明确告诉你离纪录还差多少分。
  - **随时暂停**：`空格` / `P`、暂停按钮；打开任何弹窗或切换到其他标签页时也会自动暂停。
  - **重新开始**（`R`）只在当前对局有进度可能丢失时才会二次确认。

- **🔊 无需音频文件的音效**
  - 音效由 Web Audio API **实时合成**，连续吃到苹果时音高沿音阶上行。
  - 按浏览器策略，音频会在首次交互后解锁，也可以随时在菜单里关闭。

- **🎨 Material You 与精致设计**
  - **动态主题**：八种强调色（紫罗兰、天空蓝、青色、翠绿、琥珀黄、暖橙、玫粉、珊瑚红），各自生成完整的 Material 色板；蛇身颜色也会跟随当前配色。
  - 明暗模式初始值取自 `prefers-color-scheme`，`theme-color` 实时更新，并支持 `prefers-reduced-motion`。
  - 高清屏清晰锐利：画布按设备像素比渲染，并在窗口变化时自动适配。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**：字体与图标全部以 `data:` URI 内嵌。
  - 偏好设置与最佳成绩保存在 `localStorage`（`yisnake-*`），不会上传任何数据。
  - 采用 **AGPL-3.0** 许可证。

- **♿ 好用，也要人人能用**
  - 键盘优先的操作、带标签的按钮、带焦点陷阱的弹窗系统，以及可用 `Esc` 关闭的浮层。
  - 触屏友好：在棋盘任意位置滑动即可转向，触屏设备上还会出现方向键。

<br>

## 🛠️ 为什么选 YiSnake？（实现细节）

### 1. 纯粹、可测试的核心
全部规则都放在一小段不依赖 DOM 的函数里（`createGame`、`stepGame`、`canTurn`、`tickMs`），并用 `CORE-START` / `CORE-END` 注释圈出。自动化测试只载入这一段，因此撞墙、咬自己、追尾、增长、奖励星计时、完美通关等规则都能在没有浏览器的情况下验证。

### 2. 在逻辑帧之间渲染
游戏逻辑按难度对应的节拍推进，但画面每个动画帧都会重绘：每一节身体都从上一步所在位置插值到当前位置，所以蛇是“滑行”而不是“瞬移”，专家难度也一样顺滑。

### 3. 合成音效，零素材
声音由 Web Audio API 生成——音高随连击而变化的短促音符。字体也是同样的思路：“Nebulove” 字体由 `scripts/subset_font.py` 根据页面实际渲染的字符裁剪后内嵌，连字体都不需要联网获取。

<br>

## 🚀 立即开玩

无需安装——游戏本身就是一个 HTML 文件。

### 方式一：直接打开
下载 `index.html`（或克隆仓库），双击文件即可，直接从磁盘运行，离线可用。

### 方式二：本地服务
```bash
git clone https://github.com/lingyicute/YiSnake.git
cd YiSnake
python3 -m http.server 8000     # 然后访问 http://localhost:8000
```

### 方式三：部署到任何地方
把 `index.html` 丢到 GitHub Pages、Cloudflare Pages、Netlify 或任何静态托管上即可——一个文件就是全部部署内容。

### 操作方式

| 操作 | 键盘 | 触屏 |
| --- | --- | --- |
| 转向 | `↑ ↓ ← →` 或 `W A S D` | 在棋盘上滑动 / 屏幕方向键 |
| 开始 | 任意方向键或 `空格` | 滑动，或点击“开始游戏” |
| 暂停 / 继续 | `空格` 或 `P` | 暂停按钮 |
| 重新开始 | `R` | 重开按钮 |

### 运行要求
- **浏览器**：任意现代浏览器（Chrome、Edge、Firefox、Safari 及其移动端）。
- **网络**：不需要，不会向任何服务器发起请求。
- **存储**：仅使用 `localStorage` 保存偏好设置与最佳成绩。
- **权限**：无——声音只会在你与页面交互之后播放。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码，也是成品。

1. **克隆仓库**：
   ```bash
   git clone https://github.com/lingyicute/YiSnake.git
   cd YiSnake
   ```

2. **修改后刷新即可**——脚本开头的 `CONFIGS` 表定义了每个难度（棋盘大小、基础 / 最小步进间隔、每个苹果带来的加速量、得分倍率），想调手感改这里最快。

3. **刷新内嵌字体（可选）**——修改界面文案后，重新裁剪内嵌的 “Nebulove” 字体，让新字符包含进去（脚本只保留页面实际渲染的字符，缺字时回退到系统字体；页面永远不会下载远程字体）：
   ```bash
   pip install -r requirements-dev.txt
   python3 scripts/subset_font.py --check    # 仅报告
   python3 scripts/subset_font.py            # 裁剪并就地内嵌
   ```

<br>

## 🤗 参与贡献

欢迎任何形式的贡献！
- **缺陷反馈与功能建议**：请在 [GitHub Issues](https://github.com/lingyicute/YiSnake/issues) 提交。
- **Pull Request**：请保持“单文件、零依赖”的理念，并与现有代码风格一致。
- **翻译**：目前界面为简体中文，欢迎贡献 i18n 层与其他语言的文案表。

<br>

## 🧪 开发与自动化测试

```bash
# 需要 Node 18+ —— 纯核心规则测试（撞墙、咬自己、增长、奖励星、完美通关、40 局随机对局）
npm test

# 重新裁剪内嵌字体，或检查它是否是最新的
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
