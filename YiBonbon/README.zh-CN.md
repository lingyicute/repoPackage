<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiBonbon Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">寻糖 · YiBonbon</h1>
<h3 align="center">每一颗糖，都能靠推理找出来。</h3>

<p align="center">一款简洁、轻量、注重隐私的找糖逻辑小游戏，以 Material You 与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiBonbon">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiBonbon/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20180%20KB-blue" alt="Single File about 180 KB"></a>
  <a href="https://github.com/lingyicute/YiBonbon"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiBonbon"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 简介

棋盘被分成若干块不同颜色的区域，里面藏着糖果：**每个颜色里恰好一颗，每一行恰好一颗，每一列恰好一颗**，并且**任意两颗糖都不能相邻**——斜角也不行，也就是每颗糖周围 3×3 的范围内没有别的糖。规则就这么多。

这类游戏的题目通常要么是固定的几张图，要么是随机生成、悄悄需要“蒙一把”的盘面。**YiBonbon 每一局都现场出新题，并且在你看到它之前就已经证明：它可以只靠逻辑推理解开。** 内置求解器必须只用演绎规则（不允许试错回溯）走完整局，这同时也保证了解的唯一性。整个游戏是**一个自包含的 HTML 文件**。

<br>

## ✨ 特性

- **🧠 每一局都保证可推理**
  - 生成器先摆出合法的糖果位置，围绕糖果长出相互连通的颜色区域，再用爬山法微调区域边界，直到只剩唯一解。
  - 随后由模拟人类思路的逻辑求解器验证：必须只用下文的规则解完整盘，需要猜测的题目会被直接丢弃。测试套件里还有一个独立的暴力计数器再次确认解的唯一性。
  - 题目每次都不同；下一局会在后台预先生成，点“新的一局”几乎是瞬间的事。

- **🎯 四档难度** —— 难度不只看尺寸，更取决于**需要用到哪种推理**。

  | 难度 | 棋盘 | 需要掌握的推理 |
  | --- | --- | --- |
  | **简单** | 6×6 | 唯一候选 + **区块锁定** |
  | **中等** | 8×8 | 同样的技巧，需要反复运用 |
  | **困难** | 10×10 | 另需 **多区域联合**（k 个颜色被限制在 k 行/列里） |
  | **专家** | 12×12 | 另需 **反证法**（“如果这里有糖就会出矛盾”） |

- **🍬 公平的玩法**
  - 点击格子：**标记 × → 放糖 → 清除**；右键直接标记。
  - 冲突的糖果立刻出现红色斜纹；支持无限次**撤销**和一键**清空**。
  - **提示**每局 3 次：由同一个求解器挑出一个“一定有糖”的格子（优先最简单的推理），并说明理由。
  - 计时从你点开“开始寻糖”才开始，页面切到后台或弹出对话框时自动暂停。

- **📊 值得追逐的记录**
  - 按难度分别保存最短用时与通关次数；菜单里可查看或清除。

- **🎨 Material You 与精致设计**
  - **动态配色**：八套色板，各自生成完整的明/暗两套色彩令牌。区域颜色沿色相环均匀分布，并尽量让相邻区域差异最大，再配以粗边界，一眼分得清。
  - 内嵌字体加载时有加载遮罩；支持 `prefers-color-scheme`、`prefers-reduced-motion`，`theme-color` 实时更新。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**，直接从本地打开也能玩。
  - 偏好与记录只存在 `localStorage`（键名 `yibonbon.web.v1`），不会上传任何数据。
  - 采用 **AGPL-3.0** 许可。

- **♿ 可访问性**
  - 全键盘操作：`↑ ↓ ← →` / `W A S D` 移动，`空格` 切换格子状态，`X` 标记，`Z` 撤销，`H` 提示，`R` 新的一局。
  - ARIA 网格与逐格语义标签、实时播报区域、清晰的焦点轮廓。

<br>

## 🛠️ 实现细节

### 1. 先生成，再证明
```
随机摆放合法糖果 ──▶ 围绕糖果生长颜色区域 ──▶ 对区域边界爬山微调
        直到唯一解 ──▶ 用逻辑求解器评级 ──▶ 合格留用，不合格丢弃
```
爬山的评分是“用规则 1–3 推理后仍未确定的格子数”，变异方向由一个基于传播的搜索找出的“另一个解”来引导。出题按时间片分段执行，界面不会卡住；你在玩的时候，下一题已经在后台准备好了。

### 2. 求解器就是规则书
| 等级 | 规则 |
| --- | --- |
| 1 | 某个颜色 / 行 / 列只剩一个候选格 → 这里有糖 |
| 2 | **区块锁定**：某颜色只能出现在同一行(列)，则该行(列)其它颜色的格子全部排除；反过来亦然 |
| 3 | **联合推理**：k 个颜色的候选格全落在 k 条行(列)内，则这些行(列)里其它颜色的格子排除；反过来亦然 |
| 4 | **反证法**：假设这里有糖，仅凭 1–2 级规则就会让某个颜色/行/列无处可放 → 这里没有糖 |

每条规则都是可靠的排除，所以只要求解器能解完，这道题就一定恰好只有一个解。提示功能用的也是同一个求解器。

### 3. 内嵌字体，零额外资源
糖果是内联 SVG，唯一内嵌的资源是 **“Nebulove”字体的子集**（外加三个 Yomi-UI-Emoji 的 emoji 字形），由 `scripts/subset_font.py` 生成。

<br>

## 🚀 立即游玩

### 方式一：直接打开
下载 `index.html`，双击即可，无需联网。

### 方式二：本地服务
```bash
git clone https://github.com/lingyicute/YiBonbon.git
cd YiBonbon
python3 -m http.server 8000     # 然后访问 http://localhost:8000
```

### 方式三：发布到任意静态托管
把 `index.html` 丢到 GitHub Pages、Cloudflare Pages、Netlify 等任意静态站点即可。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码也是成品。出题器与求解器位于 `@core:start` 和 `@core:end` 标记之间，不依赖 DOM。

```bash
# 测试 —— 生成器 + 求解器（仅需 Node，无依赖）
npm test                  # PUZZLES=20 npm test 可增加每个难度的题目数

# 端到端界面测试（可选）
npm i && npx playwright install chromium && npm run test:ui

# 修改界面文案后，刷新内嵌字体子集
pip install -r requirements-dev.txt
python3 scripts/subset_font.py            # 首次运行会自动下载源字体
python3 scripts/subset_font.py --check    # 仅报告需要的字符集
```

核心测试会对每个难度检查：区域连通且数量等于边长、保存的答案合法、**独立的暴力计数器恰好找到一个解**、逻辑求解器在允许的规则等级内得到同一个解、提示永远指向真正有糖的格子。

`games-list-entry.html` 提供了把本游戏加入 [games.92li.uk](https://games.92li.uk) 陈列室所需的卡片代码与计数改动说明。

<br>

## 🤗 参与贡献

- **问题反馈与功能建议**：请在 GitHub Issue 中提交。
- **Pull Request**：请保持单文件、零依赖的理念，并与现有代码风格一致；提交前先运行 `npm test`。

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
