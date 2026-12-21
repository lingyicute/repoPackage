# 客户端改包工具

### 把官方安装包指向你的私服，一键打包全部定制体验。

专为 **Sky 0.35.6**（build `433304`，Android ARM64）打造。所有脚本在改写前都会核对原包指纹，版本不匹配直接拒改，绝不产出损坏的安装包。

## ✨ 改包功能

- **私服连接与 WSS 联机**：将账号接口与联机房间统一切到你的 `https://live.xxx` 域名，走同域 WSS 443，无需额外端口。
- **纯净登录界面**：仅保留网页登录入口，隐藏其余第三方渠道，支持自定义按钮文字、弹窗标题与登录图标。
- **精简界面与跳过弹窗**：隐藏设置菜单中的新闻、客服、NFC 徽章与社交媒体按钮，跳过首次问答与启动条款弹窗，并解锁过场动画手动跳过。
- **飞行调校与无伤撞击**：悬停双倍升力、滑翔高前向推力（可选扇翼免耗能）；螃蟹与冥龙撞击只倒地不掉光翼、不扣能量。
- **`/tp` 地图传送**：聊天框发送 `/tp` 唤出中英文搜索列表，或直接发 `/tp 地图英文名 入口名` 本地传送（详见[地图表](../../docs/MAPS.md)）。
- **`/dr` 就地换装**：聊天框发送 `/dr` 原地打开衣柜换装，取消不改动任何装扮。
- **歌曲广播**：支持接收控制台发布的 HTTPS 音频与 LRC 歌词，自动压低游戏背景音乐同拍开播。
- **字体、画面与汉化**：内置 [Nebulove · 星念你](https://github.com/lingyicute/Nebulove) 字体、高清启动图/Logo 及校验通过后的汉化文案。

## 🚀 使用 GitHub Actions 自动改包（推荐）

无需在本地折腾 Android SDK 与 NDK，直接在仓库 **Actions** 运行 **Patch client APK (private server)** 即可：

1. 填写官方 APK 所在的 GitHub Release 地址（说明需附带完整包的 `SHA-256: <64位十六进制>`）以及你的服务器域名（如 `https://live.example.com`）。
2. 按需勾选登录定制、图标/Logo 替换、扇翼免耗能与签名开关。
3. 工作流自动完成校验、改包、对齐、签名与分片发布；配置了 `KEYSTORE_*` secrets 时还会同步生成 `rdiff` 增量包与 `updater/info`。

## 🌐 域名要求

- 格式必须为 `https://live.<你的域名>`，**不带端口与路径**（固定使用 HTTPS 443）。
- 主机名（含 `live.`）不超过 **31 个 ASCII 字符**，且配有公共 CA 签发的有效 HTTPS 证书。

## 🔨 本地手动改包

### 环境准备

- **Python 3** 与 `pip install keystone-engine==0.9.2 pyelftools fonttools==4.60.1 pillow`
- **JDK 17**、**Android SDK**（对应平台的 `android.jar` 及 `build-tools` 中的 `d8`、`zipalign`、`apksigner`）与 **`baksmali.jar` / `smali.jar`**（Ubuntu 安装 `apktool` 后自带 `/usr/share/java/` 版本）
- **Android NDK**（arm64 API 26，用于编译 `libradio_gain.so` 与通过 `ROOM_CC` 编译房间桥接层）
- 替换 KTX 贴图时需准备 [etc2comp](https://github.com/google/etc2comp) 的 `EtcTool`

### 1. 准备 DEX、原生库与可选资源

在 `tools/client_patch` 目录下执行：

```bash
# 1. 重组 classes3.dex（注入传送弹窗、歌曲广播、WSS 桥接与可选登录定制）
java -jar /usr/share/java/baksmali.jar disassemble classes3.dex -o smali-out
python3 hide_login_types.py smali-out/com/tgc/sky/SystemAccounts_android.smali \
  --hide Google,GooglePlayGames,Facebook,Apple,Nintendo,Huawei,Sony,Twitch \
  --dialog-title "你的服务器名称" --apply
python3 teleport_picker.py smali-out "$ANDROID_JAR" "$D8" /usr/share/java/baksmali.jar
java -jar /usr/share/java/smali.jar assemble smali-out -o new-classes3.dex

# 2. 编译歌曲广播原生混音桥
"$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android26-clang" \
  -std=c11 -O2 -fPIC -shared -fvisibility=hidden -Wl,-z,max-page-size=16384 \
  -Wl,-z,defs -Wl,-soname,libradio_gain.so -o libradio_gain.so radio_gain.c -ldl

# 3. 校验汉化 resources.arsc（通过后直接传入 --arsc；若仅改登录行文字则用 rename_login_entry.py）
python3 check_arsc_strings.py --arsc ../../assets/resources.arsc \
  --xml ../../assets/TGC-zh-rCN.merged.xml --locale zh-rCN --base extract/resources.arsc

# 4. 重编码登录图标与引擎 Logo（需使用原包对应模板，不可混用）
python3 make_texture_ktx.py --template extract/UiAccountSteamBadge.ktx \
  --png ../../assets/logo.png --etc2comp /path/to/EtcTool --size 512x512 --out new-badge.ktx
python3 make_texture_ktx.py --template extract/UiAccountLocalBadge.ktx \
  --png ../../assets/logo.png --etc2comp /path/to/EtcTool --size 512x512 --out new-local-badge.ktx
python3 make_texture_ktx.py --template extract/UILogo.ktx \
  --png ../../assets/sky.png --etc2comp /path/to/EtcTool --premultiply --size 2048x2048 --out new-uilogo.ktx

# 5. 叠加过场跳过、免条款、免耗能与自定义商店链接
python3 patch_bootloader.py --so extract/libBootloader.so --so-out extract/libBootloader-custom.so \
  --private-ui --free-flight --shop-url https://best.92li.uk
```

### 2. 总装与签名

```bash
export ROOM_CC="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin/clang --target=aarch64-none-elf"
python3 build_private_client.py --apk SkyCotL.apk --out private.apk \
  --host https://live.example.com \
  --dex new-classes3.dex --radio-so libradio_gain.so --arsc ../../assets/resources.arsc \
  --badge-ktx new-badge.ktx --local-badge-ktx new-local-badge.ktx \
  --logo-ktx new-uilogo.ktx --bootloader-so extract/libBootloader-custom.so
```

- 仅支持干净的官方 0.35.6 安装包，不可对已改包产物重复叠加。
- 若 APK 超过 2 GiB，先按 `.github/workflows/patch-client.yml` 中的 `Normalize ZIP layout` 步骤去掉 ZIP64 标记，再使用支持 `-P 16` 的 `zipalign` 与 `apksigner` 完成签名。

## 🧰 脚本与测试

| 脚本 | 用途 |
| --- | --- |
| `build_private_client.py` | 一键总装全部补丁与资源，输出未签名 APK |
| `patch_dex_host.py` | 修改 `classes3.dex` 账号域名并修复 `Starboard` 构造 |
| `patch_bootloader.py` | 原库指纹校验、主机重定向、菜单/碰撞/飞行/条款/商店补丁 |
| `room_http.py` / `room_http.c` / `RoomHttp.java` | WSS 房间与 Avatar 重建信号桥接 |
| `teleport_picker.py` / `TeleportPicker.java` | 生成 `/tp` 与 `/dr` 弹窗选择器并接入输入提交 |
| `private_actions.py` | 跳过首进问答并注入 `/tp` 与 `/dr` 原生分发 |
| `Radio*.java` / `radio_mixer.py` / `radio_gain.c` | 歌曲广播下载、歌词与原生 FMOD 混音衰减 |
| `nebulove.py` | 将内置星念你字体嵌入 Lato 与 Slug 字库 |
| `hide_login_types.py` / `rename_login_entry.py` | 隐藏指定登录方式、定制弹窗标题与入口文案 |
| `check_arsc_strings.py` | 校验汉化 `resources.arsc` 与原包资源 ID 表兼容性 |
| `make_texture_ktx.py` | 使用原包 KTX 模板重编码登录图标与 `UILogo.ktx` |
| `distribution.py` | 写入构建时间戳并生成单跳 `rdiff` 增量包 |

本地验证命令（部分测试需安装 `unicorn`）：

```bash
python3 patch_bootloader.py --verify-so extract/libBootloader.so
python3 check_gameplay.py extract/libBootloader.so
python3 -m unittest test_check_arsc_strings test_radio test_archive test_client_ui test_private_actions
python3 check_room.py /path/to/original/libBootloader.so
```

全部技术实现细节见[客户端修改技术说明](../../docs/CLIENT_PATCH.md)。
