<br>
<br>
<br>
<br>
<p align="center">
  <img src="./assets/icon.svg" alt="YiStack Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">YiStack 叠叠高</h1>
<h3 align="center">稳住别慌，叠往天际！</h3>

<p align="center">一款干净、轻量、注重隐私的「叠叠高」，用 Material You 与现代 Web 工程打造。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/YiStack">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/YiStack/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-orange.svg" alt="License: AGPL-3.0"></a>
  <a href="index.html"><img src="https://img.shields.io/badge/Single%20File-about%20180%20KB-blue" alt="Single File about 180 KB"></a>
  <a href="https://github.com/lingyicute/YiStack"><img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies"></a>
  <a href="https://github.com/lingyicute/YiStack"><img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking"></a>
</p>
<br>

## 📖 简介

一块方块在塔顶上方来回滑动，在它与塔顶对齐的瞬间点击：超出的部分会被切掉，塔越来越窄，一旦完全落空，游戏结束。规则一句话就能讲完，但要把「手感」做对并不容易。

**YiStack** 是它的完整版：**四档难度**、完美对齐的吸附与连击计分、连续完美后方块会重新变宽、越叠越快的速度曲线、随塔高从白昼渐变到星空的天空，以及结算时自动拉远、把整座塔收进画面的镜头。整个游戏是**一个自包含的 HTML 文件**，音效也由程序实时合成，没有任何需要下载的资源。

<br>

## ✨ 特色

- **🏗️ 不是棋盘的舞台**
  - 没有使用方形棋盘，而是一座顶部大圆角、底部柔和收口的**拱形塔台**。
  - 天空随塔高由白昼渐变为星空，太阳慢慢变成月亮，云层带视差缓缓飘过。
  - 每 10 层出现一条淡淡的刻度线，目标层则用虚线「旗标」标出。

- **🎯 四档难度**

  | 难度 | 起始宽度 | 速度（单位/秒 → 上限） | 完美容差 | 回宽 | 目标 | 辅助线 |
  | --- | --- | --- | --- | --- | --- | --- |
  | **简单** | 55% | 135 → 240 | ±9 | 3 连完美起，每次 +7 | 30 层 | 完整 |
  | **中等** | 50% | 175 → 310 | ±7 | 4 连完美起，每次 +5 | 40 层 | 70% |
  | **困难** | 44% | 220 → 390 | ±5 | 5 连完美起，每次 +4 | 50 层 | 35% |
  | **专家** | 38% | 265 → 470 | ±3.5 | 不回宽 | 60 层 | 无 |

  每多叠一层，速度就提高一点，直到上限。达到目标层会有庆祝动画，之后可以继续无限挑战。

- **✨ 完美对齐**
  - 误差在容差内会**自动吸附**到塔顶，整块保留。
  - 连续完美每次得 `1 + 连击数` 分（最多 +10），音高沿音阶逐级上升；前三档难度下还会让方块**重新变宽**。
  - 没对齐则切掉多出的部分，被切下的碎块会真的掉下去。

- **🔊 无需音频文件的音效**
  - 所有音效都用 Web Audio API **实时合成**，连续完美的音高会一路向上。
  - 按浏览器策略在首次交互时解锁音频，可在菜单中关闭。

- **📊 成绩与续玩**
  - **每个难度分别记录最高分与最高塔**。
  - 每次落块后都会保存进度；关掉页面再回来，会看到「欢迎回来」的暂停画面，点一下继续往上叠。
  - 当前这座塔有进度时，重开或切换难度都会先确认。

- **🎨 Material You 与精致细节**
  - **动态取色**：八种强调色（紫罗兰、天空蓝、青色、翠绿、琥珀黄、暖橙、玫粉、珊瑚红），各自生成完整的 Material 色板；方块配色与天空都由当前强调色的色相衍生。
  - 日间 / 夜间模式默认跟随 `prefers-color-scheme`，实时更新 `theme-color`；分数使用机械**里程表**滚轮；支持 `prefers-reduced-motion`。

- **🔒 100% 隐私、离线、无广告**
  - **零网络请求**：字体、图标、favicon 全部内联。
  - 偏好、成绩和存档只存在 `localStorage`（`yistack-*`），不会上传任何数据。
  - 以 **AGPL-3.0** 协议开源。

- **♿ 可访问性**
  - `空格` / `回车` / `↓` 放置方块，`P` 暂停，`R` 重开，`Esc` 关闭弹窗。
  - 切到其他标签页或打开弹窗时自动暂停。
  - 按钮带标签，分数变化通过 `aria-live` 播报。

<br>

## 🛠️ 实现要点

### 1. 与分辨率无关的世界坐标
舞台逻辑宽度恒为 **360 个单位**，方块高度、速度、容差都用这个单位表示，所以手机和 4K 显示器上的手感完全一致。画布只是等比缩放（设备像素比上限 2.5）。

### 2. 跟随塔身的镜头
镜头让滑动的方块始终停在舞台约 38% 的高度，并在水平方向缓动追随塔顶；游戏结束时会自动拉远，把整座塔框进结算画面。

### 3. 合成音效与内嵌字体
音效由 Web Audio API 生成。「Nebulove」字体通过 `scripts/subset_font.py` 按页面实际用到的字形裁剪成约 **50 KB** 的子集后内嵌。

<br>

## 🚀 立即游玩

无需安装——游戏本身就是一个 HTML 文件。

```bash
python3 -m http.server 8000     # 然后打开 http://localhost:8000
```

也可以直接双击 `index.html`，离线即可运行；发布时把它丢到任意静态托管即可。

**运行要求**：任意现代浏览器；无需网络；仅使用 `localStorage`；无需任何权限。

<br>

## 🔨 从源码构建

没有构建步骤：`index.html` 既是源码也是成品。脚本顶部的 `CONFIGS` 表定义了每档难度的全部参数（宽度、速度、容差、回宽、目标），想调手感改它最快。

修改界面文案之后，重新裁剪内嵌字体：

```bash
pip install -r requirements-dev.txt
python3 scripts/subset_font.py --ttf Nebulove.woff2   # 使用本地完整字体；省略则自动下载
```

仓库里的 `arcade-card.html` 是为 [games.92li.uk](https://games.92li.uk) 陈列室准备的现成卡片，按文件内说明粘贴即可。

<br>

## 📄 许可证

基于 **GNU AGPL-3.0** 协议发布，详见 [LICENSE](LICENSE)。
