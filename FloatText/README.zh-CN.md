<br>
<br>
<br>
<br>
<p align="center">
  <img src="./app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" alt="Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">FloatText · 悬浮文字</h1>
<h3 align="center">简单的 Android 悬浮文字小工具。</h3>

<p align="center">一款干净、轻量、尊重隐私的悬浮文字 App，纯原生实现，以 Material You 设计语言打造，零第三方依赖。</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<p align="center">
  <a href="README.md">🇺🇸 English</a> •
  [🇨🇳 简体中文] •
  <a href="https://github.com/lingyicute/FloatText">🌐 源代码</a> •
  <a href="https://github.com/lingyicute/FloatText/issues">🐛 反馈问题</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-GPLv3-blue.svg" alt="License: GPLv3">
  <img src="https://img.shields.io/badge/Android-8.0%2B-3DDC84" alt="Android 8.0+">
  <img src="https://img.shields.io/badge/Language-Java%20(native)-blue" alt="Native Java">
  <img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking">
</p>
<br>

## 📖 简介

想把一句座右铭、一段待办、一个提醒钉在屏幕上，却被“只能竖屏好看、横屏就错位”“折叠屏一展开位置全乱”“浮层挡住下面的按钮”这些问题劝退？

**FloatText** 为此而生：每段文字都可以**单独指定显示在竖屏、横屏或两者**，也可以限定只在**折叠屏的小屏 / 展开后的大屏**上出现；位置**按“方向 × 屏幕大小”分别记忆**。再配上 **App 白名单** 与 **编辑 / 锁定** 两种模式，文字想放哪儿放哪儿，不用时点击完全穿透。整个 App 仅用 Android 框架本身编写（无 AndroidX、无 Compose、无任何第三方库），界面由代码直接构建，体积极小。

<br>

## ✨ 特色

- **📱 严格区分横竖屏**
  - 每段文字可选 **横竖屏 / 仅竖屏 / 仅横屏**，不属于当前方向的文字会被立即移除，而不是被挤到屏幕外。
  - 位置以屏幕比例保存，**竖屏与横屏各记一份**，互不干扰。

- **📖 为折叠屏而设计**
  - 以短边 **600 dp** 为界区分 **小屏**（外屏、折叠态）与 **大屏**（内屏、展开态、平板）。
  - 每段文字可选 **任意屏幕 / 仅小屏 / 仅大屏**，位置按 **4 个槽位（方向 × 屏幕大小）** 分别保存。
  - 通过 `DisplayListener` 监听旋转、折叠、展开，实时重新布局，无需重启服务。
  - 刘海 / 挖孔屏使用 `layoutInDisplayCutoutMode` 保证坐标一致。

- **✋ 编辑模式 / 锁定模式**
  | 模式 | 行为 |
  | --- | --- |
  | **编辑模式** | 文字带虚线框，可**拖动**调整位置，松手即保存；此时**忽略白名单**，方便随处摆放。 |
  | **锁定模式** | 文字**不可拖动**，所有点击**穿透**到下方 App（`FLAG_NOT_TOUCHABLE`）。 |

  可在 App 内切换，也可直接在**通知栏**一键切换，无需回到 App。

- **✅ App 白名单**
  - 开启后，文字**仅在选中的 App 中显示**（也可以选择桌面启动器，让文字只出现在桌面）。
  - 通过 `UsageStatsManager` 事件识别前台应用，仅在白名单开启时每秒轮询一次，熄屏时自动暂停。
  - 未授予使用情况访问权限时，**宁可不显示也不乱显示**（fail-closed）。
  - 只用 `<queries>` 读取桌面应用列表，**不申请** `QUERY_ALL_PACKAGES`。

- **🎨 Material You**
  - Android 12+ 使用系统**动态取色**（`system_accent1_*` / `system_neutral*`），随壁纸换色；Android 8–11 回退到 Material 3 基准色。
  - 自动适配浅色 / 深色，支持**主题图标**（monochrome）。
  - 胶囊按钮、分段按钮、大圆角卡片，全部由代码绘制。

- **🪶 极简 & 原生**
  - 纯 Java + Android 框架，`dependencies {}` 为空；Release 开启 R8 压缩与资源收缩。
  - 中英文界面自动跟随系统语言。

- **🔒 100% 隐私、离线、无广告**
  - 应用**没有 `INTERNET` 权限**，数据只保存在本地 `SharedPreferences`。

<br>

## 🚀 使用方法

1. 打开 App，打开 **悬浮文字** 开关，按提示授予 **显示在其他应用上层** 权限。
2. 点击 **添加文字**，输入内容，选择字号、颜色、不透明度，以及 **显示的屏幕方向 / 屏幕**。
3. 切到 **编辑模式**，直接拖动屏幕上的文字摆放位置。
   - 想摆放横屏文字？旋转手机。想摆放大屏文字？展开折叠屏。再拖一次即可，每种布局都单独记忆。
4. 切回 **锁定模式**，文字不再拦截任何触摸。
5.（可选）开启 **App 白名单**，授予 **使用情况访问权限**，选择要显示文字的 App。

<br>

## 🔑 权限说明

| 权限 | 用途 | 是否必需 |
| --- | --- | --- |
| `SYSTEM_ALERT_WINDOW` | 在其他应用上层绘制文字 | 必需 |
| `FOREGROUND_SERVICE` / `…_SPECIAL_USE` | 保持悬浮服务常驻 | 必需 |
| `POST_NOTIFICATIONS` | 前台服务通知（含“切换模式 / 停止”按钮） | 推荐 |
| `PACKAGE_USAGE_STATS` | 白名单识别前台应用 | 仅白名单需要 |

<br>

## 🛠️ 构建

需要 **Android Studio（Ladybug 或更新）** 或 JDK 17 + Android SDK 35。

```bash
# 方式一：Android Studio 打开本目录，直接 Run
# 方式二：命令行（已内置 Gradle Wrapper）
./gradlew assembleDebug     # 调试包
./gradlew assembleRelease   # 发布包，使用默认 debug 密钥签名（app/debug.keystore）
```

### Nightly 构建

Push 会触发 `.github/workflows/nightly.yml`：构建 release APK，用默认 debug 密钥签名，并发布为 **`nightly`** 预发布版。建议你自行实施签名哦！

<br>

## 🗂️ 项目结构

```
.
├── app/src/main/
│   ├── AndroidManifest.xml
│   ├── java/app/lyi/floattext/
│   │   ├── Store.java         # 数据（SharedPreferences + JSON）与屏幕分类
│   │   ├── FloatService.java  # 前台服务：悬浮窗、拖动、白名单、折叠屏监听
│   │   └── MainActivity.java  # Material You 界面（纯代码构建）
│   └── res/                   # 动态取色、主题、图标、中英文字符串
└── README.md / README.zh-CN.md
```

<br>

## ⚠️ 已知限制

- 部分中国大陆魔改 Android 需要在系统设置中额外允许“悬浮窗 / 后台弹出界面 / 自启动 / 电池无限制”，服务才能长期存活。
- 受 Android 限制，悬浮窗无法显示在锁屏界面及部分系统安全界面之上。
- 本项目未包含开机自启动，重启后需手动打开一次开关。

<br>

## 📄 许可证

[GPL-3.0](LICENSE)
