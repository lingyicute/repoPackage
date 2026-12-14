<br>
<br>
<br>
<br>
<p align="center">
  <img src="./app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" alt="Logo" width="96" height="96" onerror="this.style.display='none'"/>
</p>
<h1 align="center">FloatText</h1>
<h3 align="center">Simple and beautiful floating text for Android.</h3>

<p align="center">A clean, lightweight, privacy-respecting floating-text app. 100% native, designed with Material You, zero third-party dependencies.</p>
<p align="center">Made with ❤️ by <a href="https://github.com/lingyicute">lingyicute</a>.</p>
<br>
<p align="center">
  [🇺🇸 English] •
  <a href="README.zh-CN.md">🇨🇳 简体中文</a> •
  <a href="https://github.com/lingyicute/FloatText">🌐 Source Code</a> •
  <a href="https://github.com/lingyicute/FloatText/issues">🐛 Report Bug</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-GPLv3-blue.svg" alt="License: GPLv3">
  <img src="https://img.shields.io/badge/Android-8.0%2B-3DDC84" alt="Android 8.0+">
  <img src="https://img.shields.io/badge/Language-Java%20(native)-blue" alt="Native Java">
  <img src="https://img.shields.io/badge/Dependencies-Zero-brightgreen" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-brightgreen" alt="No Ads No Tracking">
</p>
<br>

## 📖 Introduction

Want to pin a motto, a to-do or a reminder on your screen, but every overlay app breaks the moment you rotate the phone, scrambles after unfolding a foldable, or blocks the buttons underneath?

**FloatText** is built for exactly that. Every text can be set to show in **portrait, landscape or both**, and optionally only on the **small (folded) screen or the large (unfolded) screen**. Positions are remembered **per orientation × screen size**. Add an **app whitelist** and an **Edit / Locked** switch, and your text sits exactly where you want it, while touches pass straight through when you don't. The whole app uses the plain Android framework only (no AndroidX, no Compose, no third-party libraries) and builds its UI in code, so the footprint stays tiny.

<br>

## ✨ Features

- **📱 Strict portrait / landscape separation**
  - Each text: **Both / Portrait only / Landscape only**. Texts that don't belong to the current orientation are removed, not squeezed off-screen.
  - Positions are stored as screen fractions, **separately for portrait and landscape**.

- **📖 Built with foldables in mind**
  - The shortest side decides the class: **< 600 dp = small** (cover display, folded) and **≥ 600 dp = large** (inner display, unfolded, tablets).
  - Each text: **Any screen / Small only / Large only**, with **4 position slots (orientation × screen size)**.
  - A `DisplayListener` reacts to rotation, folding and unfolding and re-lays out live, no service restart.
  - Display cutouts use `layoutInDisplayCutoutMode` so coordinates stay consistent.

- **✋ Edit mode / Locked mode**
  | Mode | Behaviour |
  | --- | --- |
  | **Edit** | Texts get a dashed outline and can be **dragged**; the position is saved on release. The **whitelist is ignored** so you can place texts anywhere. |
  | **Locked** | Texts **can't be dragged** and every touch **passes through** to the app below (`FLAG_NOT_TOUCHABLE`). |

  Switch in the app, or straight from the **notification** without opening anything.

- **✅ App whitelist**
  - When on, texts appear **only in the apps you select** (pick your launcher to show them on the home screen only).
  - The foreground app is detected through `UsageStatsManager` events, polled once per second only while the whitelist is on and paused when the screen is off.
  - Without usage access it **fails closed**: nothing is shown rather than showing everywhere.
  - Uses a `<queries>` launcher intent to list apps, **no** `QUERY_ALL_PACKAGES`.

- **🎨 Material You**
  - Android 12+ uses system **dynamic color** (`system_accent1_*` / `system_neutral*`) and follows your wallpaper; Android 8–11 falls back to the Material 3 baseline palette.
  - Light and dark themes, plus a **themed (monochrome) icon**.
  - Pill buttons, segmented buttons and large rounded cards, all drawn in code.

- **🪶 Tiny & native**
  - Pure Java on the Android framework, an empty `dependencies {}` block, R8 shrinking and resource shrinking in release builds.
  - English and Simplified Chinese UI, following the system language.

- **🔒 100% private, offline, ad-free**
  - The app **declares no `INTERNET` permission**. Data lives in local `SharedPreferences` only.

<br>

## 🚀 How to use

1. Open the app, turn on **Floating text** and grant **Display over other apps** when asked.
2. Tap **Add text**, type something, pick size, color, opacity and the **orientation / screen** it should show on.
3. Switch to **Edit mode** and drag the texts where you like.
   - To place a landscape text, rotate the phone. To place a large-screen text, unfold the device. Drag again, each layout is remembered separately.
4. Switch back to **Locked mode**, and the texts stop intercepting touches.
5. (Optional) Turn on the **App whitelist**, grant **Usage access** and choose the apps.

<br>

## 🔑 Permissions

| Permission | Why | Required |
| --- | --- | --- |
| `SYSTEM_ALERT_WINDOW` | Draw text above other apps | Yes |
| `FOREGROUND_SERVICE` / `…_SPECIAL_USE` | Keep the overlay service alive | Yes |
| `POST_NOTIFICATIONS` | Foreground notification with “Switch mode / Stop” actions | Recommended |
| `PACKAGE_USAGE_STATS` | Whitelist: detect the foreground app | Whitelist only |

<br>

## 🛠️ Build

Requires **Android Studio (Ladybug or newer)**, or JDK 17 + Android SDK 35.

```bash
# Option 1: open this folder in Android Studio and press Run
# Option 2: command line (the Gradle wrapper is included)
./gradlew assembleDebug     # debug APK
./gradlew assembleRelease   # release APK, signed with the default debug key (app/debug.keystore)
```

### Nightly builds

Every push triggers `.github/workflows/nightly.yml`, which builds the release APK, signs it with the default debug key and publishes it as the **`nightly`** pre-release.

<br>

## 🗂️ Project structure

```
.
├── app/src/main/
│   ├── AndroidManifest.xml
│   ├── java/app/lyi/floattext/
│   │   ├── Store.java         # data (SharedPreferences + JSON) & screen classification
│   │   ├── FloatService.java  # foreground service: overlays, drag, whitelist, fold listener
│   │   └── MainActivity.java  # Material You UI (built in code)
│   └── res/                   # dynamic colors, themes, icons, en/zh strings
└── README.md / README.zh-CN.md
```

<br>

## ⚠️ Known limitations

- Some OEM ROMs need extra “overlay / pop-ups in background / autostart / unrestricted battery” permissions for the service to survive.
- Android does not allow overlays above the lock screen or some system-secure screens.
- There is no start-on-boot; turn the switch on once after a reboot.

<br>

## 📄 License

[GPL-3.0](LICENSE)
