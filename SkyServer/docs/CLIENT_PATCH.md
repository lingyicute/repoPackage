# 客户端修改技术说明

本文档记录本项目在 `tools/client_patch/` 与 `.github/workflows/patch-client.yml` 中维护的全部客户端修改技术细节，面向官方 **Sky 0.35.6**（build `433304`，Android ARM64）样本。

---

## 1. 整体改包管线

总装入口为 `tools/client_patch/build_private_client.py`，CI 工作流由 `.github/workflows/patch-client.yml` 编排：

1. **输入与预检**：校验源 APK 的 SHA-256、主机名格式（`https://live.<domain>`，主机名 ≤ 31 ASCII 字符且无端口/路径），并通过 `patch_bootloader.py --verify-so` 与 `check_gameplay.py` 校验 `libBootloader.so` 指令与字符串指纹。
2. **DEX 重组**：反编译 `classes3.dex`，执行可选登录隐藏与弹窗标题替换（`hide_login_types.py`），编译并注入传送选择器、歌曲广播与 WSS 房间桥接类（`teleport_picker.py`），再回编 `classes3.dex`。
3. **资源准备**：校验并采用汉化 `assets/resources.arsc`（`check_arsc_strings.py`）或原地修改登录入口文字（`rename_login_entry.py`）；用官方 KTX 模板重新编码徽标与加载 Logo（`make_texture_ktx.py`）；预处理 Android 启动画面 PNG；编译 `libradio_gain.so`（`radio_gain.c`）。
4. **总装与二进制补丁**：`build_private_client.py` 校验并修改 `classes3.dex` 主机与 `Starboard`、烘焙 Slug/Lato 字体（`nebulove.py`）、依次对 `libBootloader.so` 叠加 `/tp`/`/dr`/跳过问答（`private_actions.py`）、WSS 房间与 Avatar 重建适配（`room_http.py`）、域名重定向/菜单精简/战斗与飞行调整（`patch_bootloader.py`），最后按页对齐写入输出 APK。
5. **校验、去 ZIP64 与签名**：用 `dexdump -f` 执行 ART 校验及 smali 锚点核对；消除 Python `zipfile` 在 > 2 GiB 时产生的 ZIP64 结构（`Normalize ZIP layout`）；执行 `zipalign -P 16`、`apksigner` 签名与按 2046 MiB 分片，并由 `distribution.py` / `updater-info.yml` 生成单跳 `rdiff` 增量包与清单。

---

## 2. 主机重定向与 `Starboard` 修复

### `classes3.dex` 域名替换（`patch_dex_host.py`）

- **约束检查**：`BuildConfig.SKY_SERVER_HOSTNAME` 在 DEX 字符串池中位于 `"live"` 与 `"liveAppstore"` 之间，原长 33 字节。新主机名必须为纯 ASCII 主机名（允许字母、数字、`.`、`-`、`_`），长度 ≤ 33 字节，且字典序必须严格落在两相邻项之间（例如 `live.<domain>` 或 `live-<name>.<domain>`）。
- **字符串数据重排**：ART 的 `DexFileVerifier` 按紧邻顺序解析 `string_data_item`，不允许在槽位内补 `\0` 留空。脚本原地写入 `[uleb128 len][host][\0]` 后，将后续所有连续字符串数据前移 `delta` 字节、尾部补零，同步更新所有后移项的 `string_ids` 偏移，并重算 DEX 头部的 SHA-1 签名与 Adler-32 校验和。
- **`Starboard.getStarboardOrigin` 修复**：匹配完整方法字节码并验证 `"radiance"`、`"."`、`"starboard"`、`"https://"` 四个常量索引，将删除 `"radiance"` 并插入 `"starboard"` 的整段指令覆写为 `NOP`（保持方法体长度、调试偏移与 DEX map 不变），保留 `new StringBuilder(host)` 与插入 `"https://"` 的逻辑，避免无 `"radiance"` 的域名触发越界异常。

### `libBootloader.so` 硬编码 URL 覆写（`patch_bootloader.py`）

- 校验 4 处 `ADRP+ADD` 重定向指令（`0xf29cec`、`0xf2a7a8`、`0xf90168`、`0x1ed8f84`）与字符串唯一性后，在原 NUL 结尾槽位内覆写并补 `\0`（不可超出原槽位长度）：
  - `skynet` → `<origin>/`
  - `support` → `<origin>/admin/players/player/%2$s/change/`（原格式化调用 `0x239fd68` 传入 `env, player_id` 两参，故使用 `%2$s` 位置参数跳过未用的 `env`）
  - `otp_create` → `<origin>/starwatch/auth/api/v1/otp/create`
  - `otp_revoke` → `<origin>/starwatch/auth/api/v1/otp/revoke`
  - `--shop-url`（可选）→ 覆写 `0x5212a7` 处的 78 字节 ThatSkyShop 模板槽位。
- 校验两处 `AccountServerClient` WebSocket 主机拼接区间（`[0xf29ca0, 0xf29cf4)`、`[0xf2a75c, 0xf2a7b0)`）的 SHA-256 指纹后，将其中插入 `".ws"` 的两处 `BL 0xd139c0`（`0xf29cd8`、`0xf2a794`）改为 `NOP`（`0xd503201f`），使 `/account/ws` 与 REST 共用同一 `<host>`，不再访问 `live.ws.<domain>`。

---

## 3. WSS 房间传输与远端 Avatar 重建适配

由 `room_http.py`、`room_http.c` 与 `RoomHttp.java` 共同实现，在不新增 ELF 段或独立 `.so` 的前提下替换原生 ENet 传输层。

### Java 层 IPC 与 WSS 桥接（`RoomHttp.java`）

- **启动与同进程校验**：`teleport_picker.py` 在 `GameActivity.onResume()` 注入 `RoomHttp.start()`，在 Android 抽象 Unix 命名空间监听 `r%010d`（自身 PID）。接受连接后通过 `LocalSocket.getPeerCredentials().getPid()` 与原生侧 `SO_PEERCRED` 双向核对对端 PID 等于当前进程，名称不作为凭证。
- **WSS 客户端**：复用 `classes3.dex` 内置 `okhttp3.OkHttpClient`（编译期通过 `teleport_picker.py` 的 `room_stubs` 提供签名，不重复打入 OkHttp/Okio），禁用重定向、禁用失败重连、配置 `pingInterval = 6s`、`connectTimeout = 5s`、`readTimeout = 10s`，固定连接 `wss://<BuildConfig.SKY_SERVER_HOSTNAME>:443/room/ws`。
- **分批与流控**：`upload` 线程首帧读取并发送单条 `JoinGame`，随后在有待读数据时合批打包（单条上限 `256 KiB` / `4096` 条）；若 `ws.queueSize() + batch.size() > 256 KiB` 则关闭 IPC。`onMessage(WebSocket, ByteString)` 校验下行批长与每条长度（`3..0x2103`），零字节保活帧在 IPC 转为 2 字节 `0x0000`；异常时直接关闭 IPC，不重放或回退 ENet。
- **联机探测与网络状态悬浮窗（`NetHealth.java`）**：`onOpen` 且首条 `JoinGame` 入队后，每 `1000 ms` 发送一条文本探测帧 `p:<seq>`，`onMessage(WebSocket, String)` 收到回显计算往返延迟并维护 60 秒滑动窗口（超时 `2000 ms` 或异常断线判丢包）；`RoomHttp` 建连失败（`onFailure`）及发送队列异常也会以 `failed = true` 通知 `NetHealth`。`NetHealth` 同时通过 `ConnectivityManager.registerDefaultNetworkCallback` 与 `getActiveNetwork` 检查感知系统完全断网，并在断网或房间连接未恢复时显示红色 `延迟: 离线/断开   丢包: 100%`；自动模式（`MODE_AUTO`）具备 10 秒防抖保持（一旦显示则至少保持 10 秒，到期且网络恢复后隐藏）。悬浮窗复用 `RadioLyrics` 的左上方半透明胶囊样式并共享纵向容器置于歌词下方，双方共用 `NetHealth.typeface` 加载并缓存 `font/lato_regular`（`Nebulove.ttf`）；按延迟（`<500` 绿、`500..750` 黄、`>750` 红）与丢包（`0%` 绿、`1..3%` 黄、`>3%` 红）着色。

### 原生层 ENet 槽位替换与统计 ABI（`room_http.c` / `room_http.py`）

- **编译与重定位**：`room_http.c` 使用 `clang --target=aarch64-none-elf -Oz -ffreestanding -ffixed-x18 -fno-stack-protector -fno-pic` 编译为纯 `.text` 目标文件；`room_http.py` 校验相关函数与 PLT 的 SHA-256 指纹后，将其直接链接入原 ENet service 空位 `[0x2b14a14, 0x2b15a14)`，解析既有 `.rela.plt` 符号与 `packet_create`（`0x2b12024`）/ `packet_destroy`（`0x2b11fb8`），并改写 11 处调用点（`0x1abe9c0`、`0x1abe9f8`、`0x1abeec0`、`0x1abeed8`、`0x1abef0c`、`0x1abefec`、`0x1abeff8`、`0x1abf038`、`0x1abf2a8`、`0x1abf348`、`0x1abf804`；`0x1abea10`/`0x1abea24` 置 `NOP`）。
- **`Host` / `Peer` 统计 ABI 兼容**：`Host` 结构严格保留偏移 `0x38`（`peers`）、`0x40`（`peerCount = 1`）、`0x50`（`serviceTime`）、`0x2b20`（`connectedPeers`）与 `0x2c00`（内嵌 `Peer`，`state` 在 `+0x48` 随状态设为 `0/1/5`），使原生主线程统计断言（`0x1add2dc`）无需修改即可通过。
- **连接保活与防重入**：`room_service` 将 IPC 零长记录视为保活并刷新 `h->last` / `h->peer.lastReceive`（18 秒超时）；拒绝 `id == 0` 或 `le16(rx) != size - 3` 的非法下行包。

### 远端 Avatar 重建信号（`avatar_bridge` + `room_avatar_reset`）

- `room_http.py` 在 `0x11f4b88`（远端 Avatar 初始化分支）植入 `BL avatar_bridge`：重做原 `ldrb w8, [x22, #16]`，当且仅当 `Avatar+47280 == 0` 时保存 `x0/x30`，传 `(player, world)` 调用 `room_avatar_reset`，随后恢复 `x0` 返回继续执行原初始化。
- `room_avatar_reset` 沿指针链 `world+456 → net+40 → manager+16 → connection+24 → Host` 定位活动房间连接，在 `Host.resets[7]` 去重缓存最多 7 个非零 `netId`。
- `room_send` 在发送非零 `key` 的 11 字节原版 `DeltaAck`（`b[4] == 14 && b[6] == 14 && b[7] != 0`）时，将已缓存的 `resets` 追加到报文末尾并清零 `reset_count`。

---

## 4. 登录入口定制

### 隐藏第三方入口与弹窗标题（`hide_login_types.py`）

- 在 `SystemAccounts_android.<init>` 删除指定登录类型的 `Hashtable.put` 注册块。
- 重写 `SystemAccounts_android.InitializeCredentials(I)V`：当 `GetSystemAccount(type)` 返回 `null` 时，构造 `SystemAccountClientInfo` 并将 `accountType` 设为对应枚举、`state` 设为 `kSystemAccountClientState_NotAvailable`，调用 `UpdateClientInfo` 将原生槽位状态置为 `6`，使原生 UI 循环跳过该按钮。
- `--dialog-title` 替换 `accounts/OAuth.smali` 中的 `const-string v2, "%s Sign In"`（转义 `%` 为 `%%` 以兼容 `String.format`）。

### 原地改写登录行文本（`rename_login_entry.py`）

- 当未替换全量汉化 `resources.arsc` 时执行：在 `resources.arsc` 全局字符串池（UTF-8、`styleCount = 0`）定位目标条目（如 `account_select_type_steam`）在各语言配置下的槽位，以空格补齐原字节长度原地覆写（超出原槽位字节数的语言自动跳过并报告）。

---

## 5. 设置菜单精简与流程/战斗/飞行调整

均位于 `tools/client_patch/patch_bootloader.py`（全数在改写前对目标区间做 SHA-256 指纹校验）：

| 修改项 | 参数/常量 | 技术实现 |
| --- | --- | --- |
| 隐藏设置菜单项 | `SETTINGS_SKIPS`（默认随 `--host` 开启） | 将 `0x1fe56b4`（NFC）、`0x1fe5b78`（社交）、`0x1fe4b24`（新闻）、`0x1fe626c`（客服）改为无条件 `B`，直接跳过条目分配与注册 |
| 跳过首次条款 | `--private-ui` (`no_startup_tos`) | 将 `0xeadb80` 改为 `b.ne 0xeadbbc`（`e1010054`），版本不一致时直接跳过弹窗与同意写入 |
| 解锁过场跳过 | `--private-ui` (`timeline_*`) | `0x2496adc` 改为 `mov w19, #1; b 0x2496b1c`，`0x24936f4` 改为 `b 0x2493714`，保留非循环校验与原 `onSkip` 清理流程 |
| 螃蟹免伤害 | `HIT_SKIPS`（默认随 `--host` 开启） | `0x15a2bd8 → 0x15a2da8`、`0x15a2e18 → 0x15a2e80`，跳过扣能与掉翼分支，保留击飞施力与 `LandRoll` |
| 冥龙免伤害 | `KRILL_ENTRY` / `KRILL_ROLL`（默认随 `--host` 开启） | `0x15e8468 → 0x15e852c` 保留方向归一化，在 `0x15e8560..0x15e85bc` 复用 `[SP+0x40, SP+0x50)` 调用 `0x126e29c`、`LandRoll`（`0x12c5bec`）与模式 `7`（`0x12c6770`）后跳 `0x15e8688` |
| 扇翼升力调校 | `BOOST_WORDS`（默认随 `--host` 开启） | `0x233a7e8` 与 `0x233a988` 跳往零填充空洞 `0x2bfce00` / `0x2bfce20` 检查滑翔标志：非滑翔取 `lift=39, thrust=20`；滑翔取 `lift=3, thrust=30` |
| 扇翼免耗能 | `--free-flight` | 校验 `0x233eea0` 邻近指令后将其 `BL 0x122bc64` 改为 `NOP`（`0xd503201f`），保留起飞能量门槛（`>= 0.3`）与淋雨/潜水耗能 |
| 登录资源加速 | `fast_login`（默认随 `--host` 开启） | `0xe36a08` 跳至 `0x2bfce60` 同帧跨过已就绪项并预取最多 8 项待同步资源；`0xf29ef4`、`0xf29f6c`、`0xf29f8c` 及 `0xf2a1dc → 0x2bfce40` 在单请求完成或推进 `tail` 后同帧回跳 `0xf29da4` 立即派发下一请求 |

---

## 6. 聊天本地指令、弹窗选择器与就地衣柜

### Java 层命令路由（`ChatCommands.java` / `TeleportPicker.java`）

- 从 `docs/MAPS.md` 解析地图与入口生成 `TeleportMaps.java`，同 `ChatCommands.java`、`NetHealth.java`、`TeleportPicker.java`、`RoomHttp.java`、`Radio*.java` 经 `javac --release 8` 与 `d8 --min-api 26` 编译后反汇编合并至 `smali-out/com/tgc/sky/ui/`（不打入编译用 `GameActivity` 与 `BuildConfig` 桩）。
- 在 `TextField.submitText(TextView)` 将 `GameActivity.onKeyboardCompleteNative` 替换为 `TeleportPicker.submit` → `ChatCommands.submit(GameActivity, String, boolean)`，统一在 Java 层过滤并处理全部 `/` 命令：
  - `"/tp"` / `"/dr"`：弹出 `TeleportPicker` 原生暗色搜索列表框；点选后提交内部动作指令 `\u0001tp <Map> <Entrance>` / `\u0001dr <Slot>`，取消以 `("", false, true)` 关闭；
  - `"/tp <Map> <Entrance>"`：在 Java 层核对 `TeleportMaps` 地图名存在性与入口字符 `[A-Za-z0-9_]{1,64}`，合法时转为 `\u0001tp ...` 提交原生层执行，非法参数直接静默关闭；
  - `"/dr 0|1|2|3|8"`：在 Java 层校验槽位后转为 `\u0001dr <Slot>` 提交原生层，其余 `/dr` 参数静默关闭；
  - `"/health on"` / `"/health off"` / `"/health auto"`：纯 Java 层控制 `NetHealth` 网络状态悬浮窗常开、常关或重置保持计时并恢复默认自动阈值显示；
  - 其余未知 `/` 命令以及裸 `\u0001` 输入均直接在 Java 层静默关闭，不再传入原生聊天链路。

### 原生执行桥接（`private_actions.py`）

- **腾出代码空洞**：将 `NewToSky` 状态 14（`0xe35cd0`）直接跳至 `0xe38348` 并简化结尾直达 `0xe38954`，跳过首次进图问答弹窗，保留 `ShowMOTD` 与状态 15 写入，腾出 `[0xe35cd4, 0xe36044)` 供最小化原生动作桥接与混音钩子使用（不再占用 `0x2bfcd00` 空洞，也不再在 `.so` 内嵌地图哈希表）。
- **内部动作执行（`0x14cb3c8`）**：
  - 匹配 `\x01tp <Map> <Entrance>` 时拆分地图名与入口名，构造白光传送目标（`0` 转为空串）跳至 `0x14cb494`；
  - 匹配 `\x01dr <Slot>` 时校验 `[x19+0x18] → [+0x740] → [+0x48]` 衣柜管理器与菜单状态（编号 `< 0x3b`、`+0x469 == 255`、当前未激活），构造配置结构体（`showAllPurchased = 1`、主槽位 `0/1/2/3/8`、允许子页）调 `0x1bf88a0` 与 `0x19f5514`，走静默退出 `0x14cb49c`；
  - 首字节为 `/` 或 `\x01` 的兜底非法输入跳 `0x14cb49c` 静默丢弃；其余普通聊天执行被替换的原 `BL 0xf2f070` 并返回 `0x14cb3cc`.

---

## 7. 歌曲广播与原生 FMOD 混音

- **Java 控制与播放（`Radio.java`、`RadioIO.java`、`RadioLyrics.java`）**：
  - `teleport_picker.py` 在 `OAuth.OnAccountSuccess` 注入 `Radio.login(idToken)` 计算 `SHA-256("radio:" + idToken)`；在 `GameActivity.onResume` / `onPause` 注入前后台生命周期回调。
  - 独立单线程池 `CONTROL` 轮询 `POST /radio/poll`（超时 6s/12s，15s 失联判 `failed`）；`MEDIA` 线程通过 `HttpsURLConnection`（禁止非 HTTPS、限制 4 跳重定向、上限 64 MiB、不转发 `X-Radio-Key`）下载至私有缓存并交 `MediaPlayer.prepareAsync()` 后立即删除临时文件。
  - 通过单调时钟 `SystemClock.elapsedRealtime()` 与半 RTT 中点对齐起播时间 `start = midpoint + (at - now)`，在 `start - 800ms` 至 `start` 之间用 `ValueAnimator` 将衰减量平滑升至 `1.0`（结束或停止时 900 ms 淡出回 `0`）；晚于 `start + 80ms` 时自动 `seekTo`；`RadioLyrics` 解析标准及多标签/偏移 LRC 并在屏幕左上以 `NetHealth.typeface`（`Nebulove`）悬浮显示：存在有效歌词时显示 `"♫ <歌词>"`，无歌词、空白间奏行或尚未到达首句时机时显示 `"♫ 广播中"`。
- **原生 FMOD 混音钩子（`radio_mixer.py`、`radio_gain.c`）**：
  - `radio_mixer.py` 验证 `0xdf5944..0xdf5b58` 与末尾 RW `PT_LOAD` 段（原 `p_vaddr + p_memsz == 0x384aa50`）后，将 `p_memsz` 扩 4 字节（内核自动零初始化为 `0.0f`），在 `/tp` 表尾 `0xe36014` 写入混音钩子并修改 `0xdf5b50` 的 `BL` 指向该处：仅当通道名前 4 字节为 `"Musi"`（`0x6973754d`）时执行 `s0 *= (1.0 - duck)`，再尾跳回原 `VCA::setVolume` PLT（`0x2ce2500`）。
  - `radio_gain.c` 由 Android NDK（ARM64 API 26，`16 KiB` 页对齐）编译为 `lib/arm64-v8a/libradio_gain.so`，`Java_com_tgc_sky_ui_Radio_duck` 通过 `dl_iterate_phdr` 校验 `libBootloader.so` 新 `p_memsz == 0x384aa54` 后原子写入衰减浮点值。

---

## 8. 字体、贴图、启动画面与汉化资源

- **星念你字体嵌入（`nebulove.py`）**：
  - 校验 `assets/nebulove/Nebulove.ttf` SHA-256 后，直接替换 `res/font/lato_{regular,light,italic,light_italic}.ttf`（悬浮窗与弹窗选择器均通过 `lato_regular` 引用该字体；内置字库不含 `♫` 等音乐符号，显示时由 Android 系统字体自动回退）。
  - 重烘焙 7 个 Slug v7 字库（`Latin`、`Latin-Bold`、`Chinese-Uni-1..4`、`Chinese-Remaining`）：保留原字形 ID 与无对应/无轮廓字形；中文与符号在原横向步进内等比居中缩放，ASCII 字母与数字改用 Nebulove 原生横向步进与比例，并将主轮廓同步写入 `Latin`/`Latin-Bold` 的描边表、清零对应左字形 `+0x64` 字偶调整索引字段（不破坏共享字偶数组）。
- **KTX 贴图重建（`make_texture_ktx.py`）**：
  - 保留原包 KTX1 220 字节头（含色彩空间 `0x9278` / `0x9279` 与 Kram 元数据），以 Lanczos / 双线性等比居中至目标尺寸后调用 `EtcTool` 编码：Steam 与 Local 登录徽标使用各自模板输出 `512×512`，`UILogo.ktx` 使用 `--premultiply` 输出 `2048×2048`。
- **启动图与汉化 `resources.arsc`**：
  - 工作流将 `assets/drawable-nodpi-v4/{logo,logotext}.png`（若源为 JPEG 则先按 EXIF 转正并转为 RGBA PNG）替换 `res/drawable-nodpi-v4/*`。
  - `check_arsc_strings.py` 解析 `assets/resources.arsc` 与 `assets/TGC-zh-rCN.merged.xml`，核对 `zh-CN` 全量条目（含 Android 转义还原与资源引用一致性）及相对于源 APK `resources.arsc` 的包 ID / 资源 ID 表完全一致后整体替换。
