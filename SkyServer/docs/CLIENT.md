# 官方客户端逆向分析

本文档记录对官方 **Sky 0.35.6**（build `433304`，Android ARM64）客户端样本的逆向分析结果，仅包含样本自身的偏移量、数据结构与原生逻辑分析。

---

## 1. 样本信息、地址约定与分析工具

- **APK 样本**：`SkyCotL-run3.apk`（0.35.6 / build `433304`；双卷顺序合并 SHA-256：`3db811f8ae99f1aea5083b49baa13132734db03e73c6228f77c60a9ad9cca47f`）。
- **原生库**：`lib/arm64-v8a/libBootloader.so`，ELF Build ID `c99f212c6e493ddd`。
- **地址约定**：除注明文件偏移外，下文地址均为 `libBootloader.so` 的 ELF 虚拟地址（VA）。可执行 `PT_LOAD` 段（`p_vaddr = 0xd12000`, `p_offset = 0xd0e000`）满足 `文件偏移 = VA - 0x4000`。
- **可信度标记**：
  - **【已证实】**：直接在样本的代码、字符串、反汇编或资源数据中核对确认。
  - **【推断】**：基于静态分析得出，未经运行时实测验证。
- **静态分析脚本**：`tools/re/xref.py`（字符串引用与函数定位）与 `tools/re/disasm.py`（带字符串注释的 ARM64 反汇编），依赖 `capstone`、`pyelftools`、`numpy`。
- **原生解析器定位规律【已证实】**：
  - 大量 JSON 解析器（如好友解析 `0x1ab7e54`）对短键名按长度分支并用 `MOV` / `MOVK` 拼接小端常量进行 `CMP` / `CCMP` 比较，直接搜索 `.rodata` 会遗漏这些键名，需结合完整函数反汇编识别。
  - 在 ELF `.rela.dyn` 查找端点 URL getter 的重定位条目时，同一虚表紧随其后的两槽通常为请求序列化器与响应解析器；但相邻虚表不可混用（如 `create_invite` 虚表三槽为 `0xef7dc8 / 0xef72f4 / 0xef83d0`，紧邻 getter 的 `0xef7de0` 不属于该虚表）。

---

## 2. Java 层架构、域名、OAuth 与输入路径

### DEX 分布与服务器主机名【已证实】

- `classes1.dex` 与 `classes2.dex` 不含 `com/tgc/sky` 类，业务代码集中在 `classes3.dex`（`com/tgc/sky` 共 385 个类）。
- 账号主机写死于 `BuildConfig.SKY_SERVER_HOSTNAME = "live.radiance.thatgamecompany.com"`（在 `classes3.dex` 字符串池中排序位于 `"live"` 与 `"liveAppstore"` 之间，长 33 字节）。REST 与网页登录 URL 直接由该字段拼接并固定走 `https://<host>:443`；原生层通过 JNI 读取该字段后，会另外在首个 `.` 处插入 `.ws`（生成 `live.ws.<domain>`）作为 `/account/ws` 连接主机。
- **`OAuth.StartFlow` / `OAuth$5.shouldOverrideUrlLoading` / `OAuth.OnAccountSuccess`**：
  - `OAuth.StartFlow` 使用 WebView 打开 `https://<host>/account/auth/oauth_signin?type=<Type>&token=<推送token>`（类型字符串由 `systemAccountTypeToString` 映射为 `Steam`、`Apple`、`Nintendo`、`Huawei`、`Sony`、`Twitch`、`Facebook`、`Google` 等）。
  - 导航 URL 以 `https://<host>/account/auth/oauth_redirect` 开头时，客户端拦截导航并使用 `HttpURLConnection` **自行额外 GET 一次该地址**，按 JSON 解析 `id`、`alias`、`token`（缺任一字段即判登录失败），WebView 本身不展示该 JSON。
  - `OAuth.OnAccountSuccess(String, String, String, String)` 将第 3 个参数（`idToken`）经 `OAuth$4.val$idToken` 写入 `SystemAccountClientInfo.signature`。

### `Starboard.getStarboardOrigin` 域名改写【已证实】

- 位于 `classes3.dex`，逻辑为对 `BuildConfig.SKY_SERVER_HOSTNAME` 先查找并删除 `"radiance"`，再在第一个 `.` 之后插入 `"starboard"`，最后拼接 `"https://"` 前缀。
- 当主机名不含 `"radiance"` 时，`indexOf("radiance")` 返回 `-1`，随后的 `StringBuilder.delete(-1, 7)` 触发 `StringIndexOutOfBoundsException` 崩溃。

### TLS 证书固定检查【已证实】

- **Java 层**：仅使用 `okhttp3` 默认空 `CertificatePinner`，无自定义 `TrustManager` 或 `HostnameVerifier`；`AndroidManifest.xml` 无 `networkSecurityConfig` 与 `usesCleartextTraffic`。`classes3.dex` 已内置 `okhttp3.OkHttpClient`（`newWebSocket`、`OkHttpClient$Builder`）、`okhttp3.Request`、`okhttp3.WebSocket`（`send`、`queueSize`、`cancel`）、`okhttp3.WebSocketListener`、`okio.ByteString`。
- **原生层**：字符串表无 `sha256/` 公钥指纹，亦无内嵌 PEM（`BEGIN CERTIFICATE` 出现 0 次）；`X509_verify_cert` 等符号来自静态链接的 OpenSSL。
- **结论**：客户端未实施证书固定，公共 CA 签发的有效证书即可通过校验。

### Activity 生命周期与聊天输入链【已证实】

- `GameActivity` 继承 `TGCNativeActivity`，后者继承 `android.app.Activity`。
- `SystemUI_android.ShowTextField(String, String, int, int, boolean)` 将末尾布尔参数传给 `ui.TextField.showTextFieldWithPromptAsync`，写入 `m_isCallbackTextfield`。
- 在 `TextField.submitText(TextView)` 中，编辑器动作 `0` 或 `4` 触发文本提交：读取 `getText().toString()` 后调用 `GameActivity.onKeyboardCompleteNative(text, callback, callback)`，随后清空输入框并置位 `m_submitted`；未提交直接关闭时传入 `("", callback, true)`。
- 原生 JNI 入口 `0xd279ec` 检查含 NUL 的 UTF-8 长度不超过 512 字节：回调模式走 `0xd29974`，普通提交走 `0xd28ac0`，关闭走 `0xd26f28`。

### 字体资源、清单配置与权限【已证实】

- `AndroidManifest.xml` 声明包名为 `com.tgc.sky.android`、`minSdkVersion = 26`（Android 8.0），并已包含 `android.permission.INTERNET` 与 `android.permission.ACCESS_NETWORK_STATE`。
- `resources.arsc`（包 `0x7f`）与 `com.tgc.sky.R$font` 定义了 5 个字体资源：`lato`（`0x7f090000` → `res/font/lato.xml`）、`lato_italic`（`0x7f090001`）、`lato_light`（`0x7f090002`）、`lato_light_italic`（`0x7f090003`）、`lato_regular`（`0x7f090004` → `res/font/lato_regular.ttf`）。
- `com.tgc.sky.ui.text.Markup.GetTypefaceWithFallback` 与 `DefaultFont` 在富文本渲染时显式读取 `R$font.lato*` 并叠加 `assets/fonts/{notosans_sc_regular,notosans_kr_regular,kinuta_marumaru}.data` 回退；普通 `android.widget.TextView` 若未调用 `setTypeface`，会直接使用系统默认字体而不会自动套用 `lato_regular`。

---

## 3. 原生硬编码地址、设置菜单与玩法逻辑（`libBootloader.so`）

### 硬编码模板与周边商店槽位【已证实】

- 四处不经由 Java `SKY_SERVER_HOSTNAME` 拼接的官方 URL 模板位于紧凑的只读字符串池中（相邻字符串间无空闲填充字节）：
  - `skynet`：`http://skynet.radiance.thatgamecompany.com/`，引用 `0x1ed8f84`。
  - `support`：`http://%s.support.radiance.thatgamecompany.com/admin/players/player/%s/change/`，格式化调用点 `0x239fd68`（`snprintf(buf, 0x100, fmt, env, player_id)`）。
  - `otp_create`：`https://%s.radiance.thatgamecompany.com/starwatch/auth/api/v1/otp/create`。
  - `otp_revoke`：`https://%s.radiance.thatgamecompany.com/starwatch/auth/api/v1/otp/revoke`。
- 通用主机拼接模板引用：`https://%s`（引用 `0xf29cec`、`0xf2a7a8`）、`https://%s/account/ws`（引用 `0xf90168`）。两处 `AccountServerClient` 主机初始化函数（`0xf29c7c`、`0xf2a6d4`）在将账号主机写入 `+0x30` 后，都会按首个 `.` 拆分并在 `+0xb0` 经 `0xd139c0`（`strlcat`）插入 `".ws"`（`0x4c8399`，调用点 `0xf29cd8` 与 `0xf2a794`），随后 `0x1ad52cc → 0xf90018` 将 `+0xb0` 填入 `https://%s/account/ws`。
- 周边商店模板位于 `0x5212a7`（78 字节）：`https://www.thatskyshop.com/%s?utm_source=game&utm_campaign=game&utm_medium=%s`，引用 `0x25ce7f0`、`0x25ce948`、`0x25cf44c` 经 `0x2ae3de0` 格式化后打开；相关字符串有 `OpenThatSkyShopBST`（`0x4b01d3` → `0x25ceedc`）、`system_thatskyshop_00`（`0x49ba17` → `0x25cebcc`）、`UiMenuThatSkyShop`（`0x59d2d5` → `0x1888e2c`）。

### 设置菜单构造【已证实】

菜单项在原生代码内逐项分配、注册（`BL 0xe673b8`）并清理，仅清空 `resources.arsc` 文案不会消除按钮（`system_button_starboard` 对应新闻、`system_button_inbox` 对应信箱、`system_button_support` 对应客服、`system_button_merch` 在 `0x1fe59ec`）：

| 菜单项 | 键名引用（`ADRP+ADD`） | 条件分支 VA | 分支落点 VA | 备注 |
| --- | --- | --- | --- | --- |
| NFC 徽章（`system_button_star`） | `0x1fe57d8` | `0x1fe56b4` | `0x1fe5908` | 原 `TBZ` 跳转 |
| 社交媒体（`system_button_social`） | `0x1fe5c8c` | `0x1fe5b78` | `0x1fe5dbc` | 原 `TBNZ` 跳转 |
| 新闻（`system_button_starboard`） | `0x1fe4c38` | `0x1fe4b24` | `0x1fe4d68` | 原 `TBZ` 跳转 |
| 客服支持（`system_button_support`） | `0x1fe6144`（问题反馈） | `0x1fe626c` | `0x1fe6460` | 跳至后续 AR 相机检查；另有引用 `0xe47b04` |

### 首次进图问答、过场跳过与启动条款【已证实】

- **`NewToSky` 状态 14**：跳转表位于 `0x5c5c38`（相对基址 `0xe355bc`，第 14 项指向 `0xe35cd0`）；`0xe35cd0..0xe36044` 构造问答界面，`0xe38348..0xe38954` 执行平台查询、`ShowMOTD`、写入偏好 17 及切换至状态 15。
- **过场动画手动跳过**：
  - `0x249262c` 对活动时间轴调用 `0x2496ab0`，返回值在 `0x24926e4` 决定是否显示跳过按钮（`0x2496adc` 起判断非循环、时长 ≥ 5 秒、`skippable` 或调试覆盖及状态解锁；`0x24923b0` 一段为调试日志）。
  - 点击跳过后在 `0x2493464` 再次校验 `skippable`，`0x24936f4` 为标志检查，正常跳过执行块始于 `0x2493714`。
- **启动条款弹窗（TOS）**：`0xf5c800` 将 `latest_build_version.tos.version` 写入 `+0x64`；`0xeadb4c` 读取并与本地初始值 `-1` 比较，在 `0xeadb80` 不等时进入 `0xeadc18` 弹窗并调 `0x28cfc94` 写回同意状态，跳过段后正常继续于 `0xeadbbc`。

### 螃蟹与冥龙碰撞伤害【已证实】

- **共用伤害分发**：`CrabDamage`（`0x122d3a4`）与 `DarkCreatureDamage`（`0x122d3b8`）在 `0x122da38` / `0x122da48` 返回原因 `14`、`15`。共用函数 `0x1228a38` 通过 `0x1228b08..0x1228b5c` 将光翼从 `+0x108` 移至待掉落 `+0x10c`，同时承担扣能、`+0xb1` 与方向处理。
- **螃蟹命中**：`0x15a2bd8` 起包含负能量分支（`0x15a2c20`、`0x15a2d20` 调 `0x1230410`）与 `0x15a2d88`，汇合于 `0x15a2da8`；`0x15a2e18` 后为低能量分支 `0x15a2e54`，汇合于 `0x15a2e80`；`0x15a2ea0` / `0x15a2ed4` 执行击飞施力并播放 `LandRoll` / `LandRollB`（`0x5adf59` 处为 `"LandRoll\0"`）。
- **冥龙命中**：函数入口 `0x15e7c8c`，本机玩家在 `X21`，`[SP+0x40, SP+0x50)` 为伤害临时向量。`0x15e8468` 后包含设能量（`0x15e85a4`）、掉翼（`0x15e8608`）、受伤（`0x15e8620`）与 `WingbuffDrop` 音效；`0x15e852c` 保留 `[X19+0x160]` 方向向量归一化，最终退出至 `0x15e8688`。施力函数位于 `0x126e29c`，动画播放与模式设置位于 `0x12c5bec`、`0x12c6770`。

### 扇翼升力与能量消耗【已证实】

- **滑翔标志与系数**：`0x230f5c0` 紧跟 `+0x1324 > 0` 检查。`BoostLift` 路径 `[0x233a340, 0x233a9a4)` 在 `0x233a340` 读取 `[x23+0x1324]` 至 `s9`，在 `0x233a94c` 重读至 `s0`（后半段 `w26` 在 `0x233a6a0` 已复用）。`0x233a7e8..0x233a818` 计算升力系数写 `+0x90/+0x94`（原包固定 `19.5`），`0x233d1a8..0x233d1c8` 插值累加到垂直速度；`0x233a6c4` 归一化方向写 `+0xb0`，`0x233a988..0x233a9a0` 写前向推力终值 `+0xa0`（原包固定 `20.0`）。`0x2bfce00` 起为段末零填充空洞。
- **能量消耗**：`0x233a110`、`0x233a130` 传 `w1=1` 与力度指针 `x2` 调用 `0x233ece0`（覆盖 `BoostLiftBroom`、`BoostLiftOrbit`、`BoostLift`）。该函数校验剩余能量 `>= 0.3` 后，于 `0x233ee9c` 传入原因 `0x34`（`StepMechanicsConsumeEnergy`，经 `0x122d698 → 0x122dc98` 映射），并在 `0x233eea0` 调用 `0x122bc64` 将消耗累加到能量对象 `+0x38`（`0x233ef10` 另有独立固定用量调用）。雨淋（`RainDrain`）与潜水（`DiveDrain`）走独立原因，不经 `0x233ece0`。

### 原生 FMOD 混音与本地聊天/衣柜入口【已证实】

- **FMOD 用户混音**：`assets/Data/Audio/Fmod/fmodandroid/MasterBankGold.strings.bank` 包含 `vca:/Instrument`、`Master`、`Music`、`SFX`、`Video`，其中 `vca:/Music` GUID 为 `c2144d57-9724-42c9-959b-16e6b0766de8`。
  - `0xdf5908..0xdf5b68` 遍历用户混音通道（`x27` 索引，`x20` 步长 96，指向不含 `vca:/` 前缀的通道名，`[x20-8]` 为缓存 VCA，`0xdf5afc` 调 `System::getVCAByID`，`[x20-32]` 为浮点音量平方值）；`0xdf5b50` 调用 PLT `0x2ce2500`（`VCA::setVolume`，GOT `0x2e93168`）；`0xdfd1b4` 为 `Bus::setVolume`。
  - 最后一个可读写（`PF_R | PF_W`）`PT_LOAD` 段原始内存末地址（`p_vaddr + p_memsz`）为 `0x384aa50`。
- **原生房间统计回调与网络校时【已证实】**：
  - `0x1add2dc` 采样活动 `Host`（`+0x38` peers、`+0x40` peerCount、`+0x2b20` connectedPeers）与主 `Peer`（`+0x48` state == 5）中的 `Peer+0xd8`（`uint32` `roundTripTime`，毫秒）及 `Peer+0x94`（`uint32` `packetLoss`，按 `2^-16` 即 `0x37800000` 缩放为浮点）。
  - `0x1ae8a00` 发送 `NetTimePing`（`PacketId = 12`）并向 `"net time"` 统计上报大小（`0x1add790` / `0x1ae5f80`）。
- **本地聊天命令入口与衣柜菜单**：
  - 本地发送函数 `0x14cb3c8` 中：`x19` 为聊天管理器，`x20` 为事件上下文，`x22+0xe8` 为本地发送队列文本，`x21` 在提交路径中作为暂存寄存器；`0x14cb3c8` 原指令为 `BL 0xf2f070`（取事件类型，返回至 `0x14cb3cc`），成功发送出口 `0x14cb494`（将 `x20` 作为待启动事件），静默丢弃出口 `0x14cb49c`。
  - 原生传送构建：`0x14aacf0`、`0x1752e30`、`0x1752e04` 与字符串赋值 `0xe0e108`/`0xe234d4` 可构造白光传送目标（`x19+0x18 → +0x528 → +0x6280` 写入目标入口名）。
  - 衣柜菜单：`0x1bfab28` 注册 `OutfitSelect`，`0x1c12ec8` 注册 `OutfitShopMenu`；`0x1abdc24..0x1abde88` 注册槽位，`0x1c0a730` 多页过滤将 Feet(5) 归 Body(0)、Horn(6)/Hat(9) 归 Hair(2)、Neck(4)/Face(7) 归 Mask(3)、Wing(1) 与 Prop(8) 单列。
  - 管理器链路：`[x19+0x18] → [+0x740] → [+0x48]` 取衣柜对象（`x21`）；`0x1bf88a0` 从来源结构体读 `+0x28` 短字符串、`+0x50/+0x51`（`showAllPurchased` 等标志）、`+0x54`（主槽位）与 `+0x80` 配置菜单；`0x1c0eeac..0x1c0eed4` 在 `+0x48` 或 `+0x50` 非零时查询已拥有物品；`0x19f5514` 读菜单 `+0x10/+0x18` 调 `0x19f4c48` 打开界面（校验编号 `< 0x3b`、注册表 `+0x270`、当前菜单 `+0x269`、切换状态 `+0x469 == 255`）。`0x2bfcd00..0x2bfcdff` 在原样本中为全零填充区。

---

## 4. 登录系统原生实现与 JNI 同步【已证实】

### `SystemAccounts` 单例与 9 个账号槽位

- 原生 `SystemAccounts` 单例由 `0xd2ce4c` 构造，全局指针位于 `0x30f9868`，虚表位于 `0x2ce96d0`。构造时内嵌 9 个 Android 账号槽位，起始结构为 `[+0] 类型 ordinal`、`[+4] 状态（SystemAccountClientState ordinal）`，状态全部初始化为 `0`（`Initializing`）：

| 账号类型 | 槽位偏移 | 类型 ordinal |
| --- | --- | --- |
| Google | `+0x28` | 3 |
| GooglePlayGames | `+0xb10` | 4 |
| Facebook | `+0x15f8` | 6 |
| Apple | `+0x20e0` | 7 |
| Nintendo | `+0x2bc8` | 9 |
| Huawei | `+0x36b0` | 10 |
| Sony | `+0x4198` | 11 |
| Steam | `+0x4c80` | 12 |
| Twitch | `+0x5768` | 13 |

- 虚表 `+0x38`（`0xd2c608`）仅对上述 9 个 ordinal 返回有效槽位指针，`0`（Local）、`1/2`、`5`、`8` 均返回 `0`；虚表 `+0x30`（`0xd168dc`）仅判断槽位是否存在。

### 登录后资源同步与 HTTP 串行管线【已证实】

- **登录状态机（`NewToSky`）与 `resource_list` 分流**：
  - 主状态机跳转表位于 `0x5c5c38`（相对基址 `0xe355bc`，共 36 项，状态值存 `[x20 + 0x14b4]`）。`/account/auth/login` 与 `/account/auth/create` 响应解析后调用 `0xe34180`（`"Received a list of %d account resources"`），经 `0xf495d8` 将资源名映射为枚举字节，再调资源虚表 `+0xc0` 分为两组写入 `+0x14d7`（计数 `+0x1510`）与 `+0x1514`（计数 `+0x154c`），总数存 `+0x1550`，资源对象指针数组位于 `[x20 + 0x12b0]`。
  - 状态 `0x1a`（`26`，入口 `0xe369e8`）在 `0xe36a08..0xe36a80` 按 `[x20 + 0xa20]` 逐一检查**单个**资源：若 `!isValid`（`0xf14178`）且 `[res + 0xc] == 0` 则跳 `0xe38738` 记录 `"Syncing login resource %s"` 并调 `0xf14c8c` 发起请求后**当帧结束**；后续帧轮询 `0xf14178` 或 `[res + 0xc] == 8`，完成后仅将 `[x20 + 0xa20]` 加 1 即跳 `0xe387ec -> 0xe38954` 退出本帧，下一资源须待下一帧才发起；全部完成后于 `0xe38820` 记录 `"Initial account sync complete"` 并切入状态 `0x1b`。
- **`AccountServerClient` 单槽驱动与 `HttpClient` 单工作线程**：
  - `AccountServerClient` 拥有 16 槽环形队列（`+0x2e0` head、`+0x2e4` tail，满 15 项时 `0xf28fb8` 返回 `0` 丢弃），但活动 HTTP 句柄仅单个 `[x21 + 0x368]`；`AccountServerClient::Update`（`0xf29d48`）每帧仅推进 `tail` 处单个请求的一次状态跳变（`state 2 -> 3` 调 `0xf2b164` 入队 `HttpClient` 后立即返回；`state 3 -> 8` 调 `0xf2a7e4` 解析并推进 `tail` 后再次返回，不会同帧派发 `tail+1`）。
  - `HttpClient`（`0x2a2c888`）拥有 8 槽环形缓冲（`+0x1e8`/`+0x1ec`，步长 `0x70aa8`），但仅启动单个 `"HttpsClient Worker"` 线程（`0x2a2c908` → `0x2a2a398`）；`HttpClient::Update`（`0x2a2c228`）每帧对 `tail` 解析 DNS 后唤醒工作线程，工作线程每完成 1 次请求即关闭 SSL 与 Socket（`0x2a2b494..0x2a2b4a8`），无连接复用。

### Java ↔ 原生状态同步与 `Local` 按钮特例

- `0xd2d588` 经 JNI 对上述 9 个 ordinal 逐一调用 `SystemAccounts_android.InitializeCredentials(int)`；已注册账号经 `GetClientInfo()` → `UpdateClientInfo()` → JNI `OnSystemAccount`（`0xd2c878`）将 `state.ordinal()` 写入槽位 `[+4]`。
- `SystemAccountClientState` ordinal：`0` Initializing、`1` SigningOut、`2` SignedOut、`3` NeedsToShowUI、`4` SigningIn、`5` SignedIn、`6` NotAvailable、`7` RegionNotAvailable、`8` Error。
- 账号选择 UI 构建函数 `0xe38f6c` 循环 `0..13`，仅当槽位存在且 `(state & ~1) != 6`（非 `NotAvailable` / `RegionNotAvailable`）时生成按钮；若 Java 侧未注册却不上报 `NotAvailable`，原生槽位保持 `0`（`Initializing`），按钮仍会渲染。
- 循环结束后，函数通过虚表 `+0x28`（`0xd16ed0`，恒返回 `14`）在分支 `0xe39454..0xe394bc` 无条件追加 `Local` 按钮：取 `account_select_type_local` 与 `0x2e8d3c8` 指向的 `UiAccountLocalBadge`（Steam 分支在 `0xe3906c` 取 `0x2e8d380` `UiAccountSteamBadge`），以 `Aspect = 1.0` 调用 `0x2741960`（纹理注册自 `0x1873430` 起，`UiAccountLocalBadge` 引用 `0x187b38c`，`UiAccountSteamBadge` 引用 `0x187b47c`）。

---

## 5. HTTP 客户端限制与账号资源解析【已证实】

### `HttpClient` 缓冲上限（`0x63fff` / 409,599 字节）

- `0x2adca78` 为线程虚调用；`0x2a2ab7c` 调 `0x2a2e048`，`0x2a2e17c` 将数据片段交给 `0x2a2e9c0` 累加。
- `0x2a2acd8`、`0x2a2ace4` 构造 `w2 = 0x63fff`，经 `0x2a2ace8` 初始化由 `0x2a2ee10` 写入 `+2612` 作为容量上限。
- `0x2a2e9d8..0x2a2ea0c` 比较剩余容量（`+2612` 减 `+2608`）与追加长度；当无流式写出指针（`+2624 == 0`）且空间不足时跳至 `0x2a2ea94`，最终在 `0x2a2ecc4` 调用 `abort()`（`SIGABRT`）。单次 2048 字节分片读取不会重置累计量。

### `get_shop` 空指针闪退

- 解析函数 `0x1ea33c8`（vtable `0x2dede08 + 0xc8` 槽 `0x2deded0`，名称注册 `0x1ea32c4` 位于 `0x2dede28`）校验 JSON 类型 `1` 与动作 `"get_shop"`（`0x1ea34d4..0x1ea3540`）后，**未检查外层数组 `count`（`ArrayData+8`）** 即直接解引用首元素：
  - `0x1ea3544 ldr x8,[x20,#8]` → `0x1ea3548 ldr x8,[x8]` → `0x1ea354c ldr w9,[x8]`
- 外层为空 `[]` 时读取空指针崩溃；外层首元素为内层空数组 `[]` 时，`0x1ea355c ldr w8,[x25,#8]` → `0x1ea3560 cbz w8,#0x1ea3748` 安全返回 `1`。静态扫描全部 41 个资源解析器，仅 `get_shop` 存在此缺陷（如 `spirit_shops` 解析 `0x20a109c → 0xf148f8 → 0x20a42a0` 在 `0x20a42c4/d4` 校验了 `count`）。

### `/account/userdata` 解析与时间回写

- 虚表 `0x2d162a0`：slot 0 路径 `0xf1c318`、slot 8 请求序列化 `0xf1ca20`、slot 0x38 响应处理 `0xf1b8f4`。
- `0xf1ca20` 读取 `[resource+0x178]`（`time`）与 `[resource+0xbd80]`（`version`）按 `%u` 写入，并对 JSON 缓冲做 Base64 编码（上行解码末尾带 `\0`）。
- `0xf1b8f4` 用 `atoi`（PLT `0x2ce2bf0`）解析服务端 `time` / `version` 后与 `[resource+0x178]`（初始 `0`）比较：
  - `local_time >= server_time`：打印 `"Userdata is latest"` 并忽略 `data`；若 `local_time == 0` 且存在回调对象，则调 `0x2addb3c` 填入当前 Unix 秒并经 `0xea4f0c` 将当前空缓冲落盘，随后反向上行覆盖服务端。
  - `server_time > local_time`：打印 `"Recovered userdata from server"`，写入 `+0x178` / `+0xbd80`，调 `0x29e754c`/`0x29e72f4` 解码 `data` 至 `[resource+0x17c]`（长度写 `[resource+0xbd7c]` 并补 `\0`，解码上限 `w0 >> 10 < 0x2f` 约 120 KB），触发 `"account recover"` 回调落盘，计算 FNV-1a 存 `[resource+0xbdc8]` 并清零变更标志 `[resource+0xbdb8]`。
- 家关卡初始化 `0x11c4444` 先清零 `preferredHomeLevel`（`[playerdata+0x80]+0x5c`），仅在 userdata 缓冲长度非零时解析读回。

### 入房 HTTP 回调、`sig` 缓冲与聊天/魔法解析

- **入房回调**：`/account/find_previous_or_empty` 回调 `0x1ad65c4` 读取顶层 `/uri`（`0x2ad92bc` 解析 `host:port`）、`/move_ts`、`/sig`、`/platform_filter`；通用入房对象解析器 `0x17e7798` 读取 `target_id`、`players[]`、`public_ip`（IP 字面量）、`port`、`client_version`、`level`、`level_hash`、`client_changelist`、`event_id`、`sig`、`move_ts`、`platform_filter`。
- **`sig` 缓冲区**：`0x17e7ab4` 后先 `strcpy` 再经 `0x1acef28` 调用 `sscanf(s, "%2hhx"×32, …)` 解析为 32 字节，目标栈缓冲区仅清零前 16 字节，故输入必须提供完整 64 个十六进制字符。
- **远程配置（`/account/get_vars`）**：
  - 虚表 `0x2d1c120` 对应路径 `0xf601a0`、响应解析 `0xf5ac00`：遍历 `vars` 对象时通过 `0xf5acbc..0xf5acc4`（`cmp w10, #2; b.ne`）**仅读取 JSON 字符串值**，数值、布尔等非字符串条目会被直接跳过；键截断上限 31 字节、值截断上限 63 字节，完成后调 `0xf41f58` 按键名经 `0xf5a66c` 读取（数值/开关项匹配 `"true"` 得 `1`，其余交 `atoi` `0x2ce2bf0`，缺省写 `0`）。
  - `push_notifications_enabled` 在 `0xf4297c..0xf429d0` 读入 `+0x2b4`；`chat_server_enabled` 在 `0xf429d4..0xf42a28` 读入 `+0x2b8`；`story_space_reroute_override` 在 `0xf42660` 作为字符串读入（默认空串）。
- **聊天上行与 WS 下行**：
  - `chat_server_enabled`（`+0x2b8`）在 `0x14d2e08` 为零则跳过入队；`push_notifications_enabled`（`+0x2b4`）在 `/account/ws` 消费循环 `0xf8fc84` 为零则直接清空收包队列而不调用 `0x183c32c`。队列步长 `0x17f`（`0x14d2e38..ea8`），`0xd142d8` 复制上限 `0x17d`（含 NUL，即正文最多 380 字节）。`0x14c0948` 单独写入频道 25（`loopback`）。
  - `0x14cb3c8` 查频道表 `0x2d60188` 经 `0xf30448 → 0xf62a20` 构建请求；虚表 `0x2d1d148/150/158` 对应 `0xf5df98`（`/account/chat/send`）、`0xf41790`（写 `msg/ch/rec/lvl`，特定 `local` 条件附 `extra_recipients`）、`0xf52fb0`（读 `result`、`msg_id`，经 `0xf53254` 解析为 16 字节 UUID 用于 `0xf306a4..0xf30760`）。
  - `/account/ws` 分派器 `0x183c70c` 匹配 `type=chat`，读取 `sender_id`、`msg`、`sig`、`ch`、`result`（`0x14b1474` 映射频道，仅发送者为本机时对比 `"denied"`），经 `0x183c93c → 0x183bc50 → 0x183bd5c → 0x14b0878 → 0x14bfb68`（`AddChatMessage`）上屏；`0x14bfd58` 处理 `loopback`；`0x14c0204..1c` 在 `sig` 为空时跳过验签分支。
- **魔法资源解析**：
  - 消耗品定义 `0xe8ae18` 起（`id` 与允许为 0 的 `buff_id` 分开），`0xe88b60` 上限 640 项。
  - `get_consumables` 在 `0xe8c748` 上限 640 项，元素步长 24（`0xe8c2f0`：`+0x00 consumable_id` 64 位、`+0x08 cooldown_until` 64 位、`+0x10 quantity` 32 位）；`0xe8c918` 为相邻 `lootbox_result` 分支（读 `count`）。
  - `consume_item1` 引用 `0xe8f4ac`：`0xe8a88c` 写 `consumable_id`、`consumable_count`、`receiver_uuid`；`0xe8ba30` 读 `consume_item` 并按 `0x2e9a720`（`0xe8c404`）匹配 `success`、`insufficient_consumables`、`already_buffed`、`max_buffs`、`buff_on_cooldown`、`consumable_on_cooldown`、`atomicity_failure`、`invalid_consumable_def`；`0xe89c44` 分派 `get_buffs`、`placeable_data`、`get_consumables`。
  - 效果定义 `0x120b128` 上限 1024 项（单项 `0x1208c04`，`0x120bdac..df4` 将 `duration` 乘 60 加当前秒数）；`get_buffs` `0x1202608`/`0x1202618` 全量覆盖上限 64 项、步长 64（`0x12082d0` 读 `+0x00 giver_user_id` 16B UUID、`+0x10 buff_id`、`+0x20 active_until`、`+0x28 cooldown_until`）；`remove_buff1` 请求 `0x1206d0c` 写 `buff_id`/`giver`，响应 `0x1208a3c` 读 `result`/`remove_buff`/`get_buffs`。

---

## 6. 游戏数据、进度判定、光翼与社交结构【已证实】

### 32 位 FNV-1a 哈希与解锁表

- 常量 `basis = 0x811c9dc5`、`prime = 0x01000193`（逐字节先异或后乘）。
- **物品解锁**：`0x1ab8db0` 读 `name` 后调 `0x1aba850` 算 FNV-1a ID 并读 `ack`；`get_unlocks` 解析 `0xf1761c` 支持 `unlocks`、`unlocks_version`、`unlocks_total_count`、`upgrades`、`dyeCount`、`delete_unlocks`。`Constellations.json` 全部 449 项 `unlockid` 与 `FNV-1a(item_name)` 一致，另有 10 个客户端内置名（`CharSkyKid_`、`CharSkyKid_Prop_`、`CharSkyKid_Mask_Simple_Att` 等）。
- **地图 ID 与 RPC 类哈希**：`0x1ad2330` 对区分大小写地图名算 FNV-1a，`0x1ad2398` 查表（如 `DayEnd` → `1190972738`）；`OfferCandleRpc` 类哈希 `0x20d9b9b3` 亦在运行期由 FNV-1a 算出。

### 状态解锁、门户进度、家关卡与过场时间轴

- **状态解锁**：`0xe47708` 查询两张按名索引表；`0x1ba2ba0` 引用全部 6 个 `XXDepositingQueued*` 与 `MainStreet`、`LearnedResume`、`DayStatueForm` 等。
- **领域传送门进度（`0x14d49c4`）**：由高到低匹配，命中任一同组名即返回对应阶段（当前关卡 progression 为 `0xb` 时跳过）：
  - `StormStatueForm` / `XXDepositingQueuednight` → `10`（Orbit）
  - `NightStatueForm` / `XXDepositingQueueddusk` → `8`（Night）
  - `DuskStatueForm` / `XXDepositingQueuedsunset` → `7`（Dusk）
  - `SunsetStatueForm` / `XXDepositingQueuedrain` → `6`（Sunset）
  - `RainStatueForm` / `XXDepositingQueuedprairie` → `5`（Rain）
  - `DayStatueForm` / `XXDepositingQueueddawn` → `4`（Day）
  - 默认 → `2`（Dawn）
- **家关卡选择**：
  - `0x11c7290` 映射表 `0x2fdf790`：`0 none`、`1 CandleSpace`、`2 MainStreet`、`3 MainStreet_Apartment`、`4 AustinPlayground`、`5 Nest_Shell`、`6 Nest_Night_ValleyHouse`、`7 Nest_Night_GO_Town`。
  - `0x14d8204`（被 `0x1b86058` 等调用）与 `0x14db3ac` 先调 Lua `GetHomeLevel()`；当 `preferredHomeLevel < 1` 且已解锁 `OnboardedInMainstreet` 时返回 `MainStreet`。
- **Onboarding 分支（`0x14d4288`）**：`0x14df23c`（`DayStatueForm` + `OnboardedInStorySpace`）为真进 `MainStreet_StorySpace`，否则若 `FinishedIntro` 已解锁则结束引导，否则进 `MainStreetFlyingIntro`。
- **晨岛回家按钮与最远检查点**：`0x1f06c4c` → `0x1f06d14` → `0x14d3a7c` 要求 `0xe72888` 返回非空最远检查点（由 `0xe72774` / `0x1aba138` 解析 `checkpoints` 中 `is_furthest == true` 项），随后由 `0x14ddf6c` / `0x14da568` 按 `0x14d8e34` 顺序与 `GetTutorialStartLevel` 比较。
- **过场时间轴**：`first_loaded_%s`（`0x14dc61c`）仅作到访标记；时间轴状态键由 `0x2494ee0` 拼接为 `timeline:<小写地图名>:<十进制编号>`，非循环结束路径 `0x24942d4 → 0x2494334 → 0x2494dd4` 查 `0xe47708` 并排队写入。APK `assets/Data/Levels/*/Objects.level.bin`（117 份）中 26 个目录共含 72 个 `ap06unlock_*_claimFx`，可按小端 u32 反查对应任务演出编号。

### 光翼与 `AccountWingBuffsResource` 内存结构

- 玩家光翼数不读取服饰 `wing_count` 或 `get_map_defs`（`wing_count` 仅作 `challenge_limit_wing_count` 后缀存于字符串表）。
- `/account/wing_buffs/get` 入口 `0xf18104`（getter `0xf18f04`）上限 `0x200`（512）项，元素 `0x30` 字节（`0x1ab79a8`：`+0x00 name` 0x20B、`+0x20 collected`、`+0x21 deposited`、`+0x24 last_conversion`、`+0x28 deposit_id`），经 `0xf166b4` 按名排序插入。
- `AccountWingBuffsResource`（大小 `0x6188`，位于 `account+0x790`，构造 `0xe4a234`，vtable `0x2d16020`）：`+0x178` 列表基址、`+0x6178` 总数、`+0x617c` `"s_"` 前缀数（birthbuffs）、`+0x6180` 状态 1（`collected && !deposited`）数、`+0x6184` 状态 2（`deposited`）数；`0xf18f1c` 按名返回 `0 / 1 / 2`；`0xf14178` 判有效依赖 `[obj+0x16c] != 0`（由 `0xf1427c` 调 `vtable+0xe0` `0xe56008` 递增，时间戳存 `+0x170`）。
- 同步函数 `0x11c6424` 要求 `account+0x790`、`/account/get_achievement_stats`（`account+0x6a0`、`0x2d05d30`、`0xe68cfc`）均有效且 `[world/player+0x2b0]+0x13c0 != 0`，将三计数写入 `player+0x16da2 / +0x16da4 / +0x16da6`，查 15 级阈值表 `0x5c9100`（`[1,2,5,10,20,35,55,75,100,120,150,200,250,300,400]`）计算等级并写 `player+0x16d70+0x638` 等字段。
- 读取函数 `0x11c38f0`（24 处调用，含 `0x1cbff60`、`0x121b824`）：`+0x16daa != 0` 返回 `min(+0x16da8, +0x16da6)`，否则返回 `+0x16da4`；自动写入 `0x11c4b14` 写 `+0x16da4`（`+0x16daa` 在 `0x204920c` 清零）。
- `get_map_defs`（`0xf06d98`，上限 512，存 `account+0x1a0`，步长 `0x68`）仅对 `type == "wing_buff"` 按 `l_%s_%u` 建索引于 `account+0x178`（`0xf071c8`/`0xf072c0`），供 `0x26f4994` 统计地图完成度。

### 货币、收藏品、任务与社交/邀请

- **货币**：序列化 `0x15cae28`，反序列化 `0x15cbd20` / `0x15ccde0`，映射表 `0x3003108` 共 `0x4c` 项（`1=candles`、`3=heart`、`18=prestige`、`19=prestige_wax` 等），钱包偏移：`candles +0x00`、`heart +0x14`、`prestige +0x5c`、`prestige_wax +0x60`。
- **收藏品与任务**：`get_collectibles` `0x1517d18`（上限 256，解析 `0x1ab6d2c`）；`get_account_world_quests` `0xf18a00`（解析 `0x1ab76e8`）；玩家任务 `0x1d49364 → 0x1d496f8`、`0x1d49810`/`0x1d49cac` 均调 `0x1d60bb4` 解析完整任务对象（`0x1d4c788` 按小写状态比较）。
- **好友、星盘穿搭与单查**：
  - 完整好友解析 `0x1ab7e54`（26 字段）：`abilities` 与 `hints` 分别经 `0x1ab8310..0x1ab861c` 解析存 `+84` 与 `+600`，计数 `+596` 与 `+1112`，**各上限 128**。
  - `get_friends`（`0xeba7c0`/`0xebaa30` 上限 64 → `0xebac28`）；`get_friend_statues`（上限 150 → `0xeb82bc`）；单查 `/service/relationship/api/v1/get_friend_statue`（虚表 `0x2d0d890/898/8a0` → `0xeb94c0` / `0xeb87a0` / `0xeb5dc8`，读单对象 `friend_statue` 存独立缓存并通知 `0x26264e8`；`0xebea10` 先查单查缓存再查步长 1280 列表，第四参数为 0 时跳过 `+1262` 软删）。
  - 服饰 JSON 解析与序列化：`/account/get_outfit`（虚表 `0x2d1e728` → `0xf58300` / `0xf4192c`，在 `0xf41b98` 读 `set_outfit`）、`/account/get_remote_outfit`（虚表 `0x2d40038` → `0x12a04e0` / `0x12a0f70` 写 `target` / `0x1292610` 读 JSON 对象 `get_remote_outfit`）及星盘 `outfit`（`0x1ab81c0`）共用 `0x1abc0bc`；按表 `0x302e2f8` 顺序读 10 槽 `body, wing, hair, mask, neck, feet, horn, face, prop, hat`（`id` `%u` `0x18d5b44`、`tex, pat, mask, dye`）及 `toolbelt, toolbeltSlot, height, scale, voice, attitude, seed, refreshversion`（不读 `wing_count`；缺省预置 `height` `+0x78` 与 `scale` `+0x74` 为 `1.0f`）。`/account/set_outfit`（虚表 `0x2d1e660` → `0xf58488` / `0xf56d3c → 0x1abacf8` / `0xf4a4dc`）响应仅校验 `result` 与可选 `placeable_data.name`。
  - 本机装扮同步与身高体型：本机同步对象 `Account+0x830`（构造 `0x0e46b60 → 0x1295ed8`，初始 `state=1, version=0`，重置 `0x129ee68`）由 `0x129ffc4`（`0x0e35620 / 0x0e36974 / 0x0e369f4`）驱动处理 `/account/get_outfit`：收到 `result == "ok"`（`0x12a0148`）时将 `set_outfit` 拷入 `+0x08` 并递增 `+0x04`（`version`），`OutfitComponent::update`（`0x129a0a8..0x129a0b4`）检测到 `+0x2238 != version` 即经 `0x129a3b4 → 0x12975ac` 全量应用 10 槽、工具栏与身高体型，并置 `+0x2234 = 0xb`、`+0x2238 = version`；收到 `"should_sync"`（`0x12a01c8`）时仅置 `state = 0`（不递增 `version`），保留本地新号初始化结果（`0x129dfc0` / `0x129ec5c`）并在 `0x129c968 → 0x129c9f0`（`0x1ab96dc` 比对）发现与 `+0x08` 不一致时置 `state = 2` 上行 `/account/set_outfit`。`0x12975ac`（`0x12977ec..0x1297930`）与 `0x129a308..0x129a510` 读取 `height`（`Outfit+0x78 → +0x20b0`）并夹紧至 `[-3.0, +3.0]`、读取 `scale`（`Outfit+0x74 → +0x20b4`）并夹紧至 `[-5.0, +3.0]`（`*(int16*)(*(OutfitComponent+0x8)+0x10a4c) < 0` 时上限放宽至 `20000.0`）；新号随机生成 `0x129ec5c`（MWC PRNG，由 `0x12972a4` / `0x129e44c` 调用）生成 `height = 0.5 × sign(u) × u⁶ ∈ [-0.5, +0.5]`、`scale = 0.1 × sign(u) × u⁶ ∈ [-0.1, +0.1]`，二者均以 `0` 为中性基准（`1.0×`）。其中 `height` **越大越高、越小越矮**：重塑事件 `ResizeConsumableEvent`（`0xe89560 / 0xe89f38..0xe89fec`）比较 `new_height` 与原值，增大触发 `consumable_resize_tall/taller`、减小触发 `consumable_resize_short/shorter` 并经 `0x1297bbc` 夹紧写入 `+0x20b0`；矮人面具 `ChibiFormBuff`（`0x17d6d94` 置 `+0x2458 = 2`）在 `0x129a604..0x129a618` 将临时身高 `HeightImm`（`+0x20b8`）强制置为 `-3.0`；骨骼缩放 `0x1024a18`（由 `0x12c0804` 传入 `height`）按 `height × 0.18` 调整躯干/四肢比例（`0x2e9f688`：`height > 0` 用 `(0.25, 1.0, 0.1)`、`height <= 0` 用 `(0.5, 0.5, 0.05)`）并对 `M_hip` Y 轴乘 `sqrt(1 + 0.18 × height)`，`0x1c2e838` 按 `(height + 3) / 6` 在 `[0.4, 1.2]` 线性插值。`scale` 表示**角色整体等比缩放偏移量**，按 `1 + 0.18 × scale` 作用于根变换（`0x12c07ec → 0x101b1b0`）与碰撞体尺寸（`0x121a870` 按 `0.70 × (1 + 0.18 × scale)`），常规夹紧区间 `[-5.0, +3.0]` 对应 `0.10×..1.54×`；临时缩放 `ScaleImm`（`+0x20bc`）由变大/缩小类魔法写入（如 `0x1ba5dc0` 置 `-4.0`、`AlicePortalShrink` `0x15b30dc` 同时置 `ScaleImm/HeightImm` 为 `-3.0`、`0x17d590c` 置 `-2.0`）。`0x12c69a8` / `0x12c72a4` 将二者合成为总缩放 `(1 + 0.18 × height) × (1 + 0.18 × scale)` 写入 `CharacterModel+0x40`。
  - 远端实时建模与服务端装扮校验：远端 `Avatar` 渲染门控 `0x12ee580` 要求 `0x11dcc60` 返回真（`CharacterModel+0x52cc == Avatar.levelId == localAvatar.levelId`，前者由 `0x12b67d0` 清零并在收到首份同图 `PlayerState` 后于 `0x12b3f90` 写入）。可见后 `OutfitComponent::update`（`0x129a038 → 0x129cae8 → 0x129e568`）经 `0x1294f58 → 0x1293f1c` 分配并初始化 `RemoteOutfitEntry`（`+0x78..+0x9c` 填入 `0x1be4fb0` 的 10 个默认物品，置 `OutfitComponent+0x44 = 1`、`+0x48 = entry`）；随后每当 `PlayerState` 装扮与已校验项环（`+0x18`）或声音/站姿/身高缩放（容差 `0.02`）不一致时（`0x12932cc`），经 `0x1297bf0` 触发 `GetRemoteOutfitEvent`（虚表 `0x2d40070`：`0x1293e40` / `0x1294608`）请求 `/account/get_remote_outfit`。HTTP 200 完成回调 `0x1294608 → 0x1296bf8` 将响应体 `req+0x70` 整段覆写至 `entry+0x78`；若响应中 `get_remote_outfit` 缺失或非 JSON 对象（如空数组 `[]`），`0x12927fc` 跳过解析导致 `entry+0x78` 被清零，`0x1295f2c` 对 10 槽全返回 `0`，`AvatarRenderModule`（`0x12ef028 → 0x129eaf8 → 0x129e994`）清空含 `body` 在内的全部网格槽使模型消失。
  - 星盘建模路径：`0x17efe54` / `0x25fd0fc` 查星盘记录后经 `0x17f0a28` / `0x2608030` 进入 `0x125c864 → 0x12975ac`，`0x1297638` 逐槽调 `0x1beaa94` 校验物品是否存在且 `type` 与槽号一致（如 `CharSkyKid_Mask_ElderDawn` 的 `type` 为 `face`），不符则走空槽分支 `0x129767c`；`0x125c914` 调 `0x12c69a8` 按 `(1 + 0.18 × a) × (1 + 0.18 × b)` 合成缩放（`0` 为中性偏移）。
  - 刷新与设置：`0xeb6048..94` 注册 `set_friend_statues / update_friend_statues / update_friends / constellation_friend_pages`；`friends_updated` 经 `0x183dba0 → 0xe2ddc0` 分别对 `+1752`（星盘）与 `+1744`（好友）调 `0xf14c8c`。`update_friend_constellation_pages` `0xeb7eec` 写 10 页、每页上限 10（`0x1ab55e4`）、响应核对大写 `"OK"`（`0xeb9658`）。
  - 单向设置地址：`set_friend_name` `0xf56014`、`favorite` `0xf4be04`、`mute` `0xf5ee40`、`block` `0xf571a4`、`warp_blocked` `0xf62a78`、`soft_delete` `0xf41f0c`、批量软删 `0xf5b7ec`、单查软删 `0xf61214`/`0xf60484`、黑名单分页 `0xeb7248`/`0xebe444`；`give_candle` `0xf5f608`（`recv_user` 经 `0x2a3a21c → 0x2ae55d4` 拼 `UUID:8hex`）；`free_gifts` `0xeb3498` / `0xeb43c4` / `0xee3414`；`player_trust` `0x2532c98` / `0x2533674`。
- **邀请与 12 位短码**：
  - `create_invite` `0x1ab61c0`；`0xef8908` 上限 **8 个** 64 字节槽；邀请菜单 `0x26db3d8` 轮询记录 `+48` 处好友 UUID。
  - 短码编码：`0x26d6aa4` 传类型 `1` 给 `0xe73b90`，按 `0x2ae4dc4` 字节序取 UUID 字节 8 低 3 位与字节 9..15 拼成 59 位（类型 `1` 最高位清零），查表 `0123456789ABCDEFGHJKMNPQRSTVWXYZ` 输出 `4-4-4`。`/account/code/verify` 虚表 `0xe7893c / 0xe7859c / 0xe75410` 校验 `"ok"`（`0xe73d58`）、`"i"`→`1`（`0xe73a5c`）、解析完整 UUID（`0xe756d8`）。`check_invite` `0xef7c1c/0xef8b10`、`accept_invite` `0xef7b54/0xef7de0`、`delete_invite` `0xef89b8/0xef740c`、失败 UI `0x26dc890`。
  - `/account/ws` 连接与分派：`0xf90128..6c` 写 `x-user-id`/`x-session-token`/`x-new-session`；`0xf8fc10 → 0x2b06060` 周期发送 WebSocket Ping 控制帧（opcode 9）；`0xf8fc84` 校验 `push_notifications_enabled`（`+0x2b4`）非零后经 `0xf8fcc0..dc → 0x183c32c` 分派 `accept_invite`（`0x183d4e8 → 0xef7a8c`）、`friends_updated`（`0x183de68 → 0x183dba0`）、`gift_message`（`0x183d2d4`）、`online`（`0x183c4d8`）、`offline`（`0x183cef4`）；`online_friends` 解析 `0x1ab78a4`；`join_friend_game` `0xf52940`/`0xf5e89c`。

---

## 7. 贴图、字体与本地化资源结构

### KTX1 贴图与加载路径【已证实】

- **启动画面与引擎 Logo**：Java 启动页 `res/layout/tgc_logo.xml` 引用 `res/drawable-nodpi-v4/{logo,logotext}.png`；引擎内加载图位于 `assets/Data/Images/Bin/ETC2/UILogo.ktx`（无独立 PNG）。
- **KTX1 模板格式**：三张核心贴图均为 220 字节头（magic `\xabKTX 11\xbb\r\n\x1a\n`，`kvBytes=152`，`KramChannels="Alb.ra,Alb.ga,Alb.ba,Alb.a"`、`KramAddress="Rep,Rep,X"`、`KramFilter="Lin,Lin,X"`），但像素格式不可混用：

| 文件 | 模板尺寸 | `glInternalFormat` | `glBaseInternalFormat` | `imageSize` / 总字节 | Kram 元数据 |
| --- | --- | --- | --- | --- | --- |
| `UILogo.ktx` | 512×512 | `0x9278`（`GL_COMPRESSED_RGBA8_ETC2_EAC`） | `0x1908`（`GL_RGBA`） | 262,144 / 262,364 | `KramVulkanFormat=151, KramMetalFormat=178` |
| `UiAccountSteamBadge.ktx` | 64×64 | `0x9279`（`GL_COMPRESSED_SRGB8_ALPHA8_ETC2_EAC`） | `0x8c42`（`GL_SRGB_ALPHA`） | 4,096 / 4,316 | `KramVulkanFormat=152, KramMetalFormat=179` |
| `UiAccountLocalBadge.ktx` | 256×257 | `0x9279`（`GL_COMPRESSED_SRGB8_ALPHA8_ETC2_EAC`） | `0x8c42`（`GL_SRGB_ALPHA`） | 66,560 / 66,780 | 同 Steam 徽标 |

- **UILogo 边缘特征**：原包存在 62 个 `3312924924924924 3030300200000000` 块（EAC alpha≈50、ETC2 灰度 51，透明底黑、主体白），半透明白按预乘存储。
- **原生 KTX 解析与渲染**：`0x2a30390` 从头 `+0x24/+0x28` 读宽高以 `strh` 存纹理对象 `+0x158/+0x15a`（16 位无符号），`0x2a31fdc` 上传，**无 2 次幂、4 倍数或 2048 上限校验**。路径拼接 `0x2a2fd64` 使用 `Data/Images/Bin/%s/%s`。`0x1873430` 注册 `UILogo`（`0x4cc7e7`），`0x1834fc0` 初始化 `ShowHUDTimed`/`ShowHUDInWorld`；登录行构造 `0x2741960` 调 `0x2458ec4`（`0x2741e84..ea0`）将徽标节点 `Aspect` 设为 `1.0`。

### `resources.arsc` 文案结构与共享槽位【已证实】

- **主库位置**：`resources.arsc`（包 `com.tgc.sky.android`，ID `0x7f`，21 个类型）全局 UTF-8 字符串池（`flags=0x100`、`styleCount=0`，130,825 条，8,761,892 字节）承载全量游戏文案；`DEX` 硬编码仅限 `TGCBootActivity` 不兼容提示、`SystemUI_android`/`TgcMessagingService` 通知渠道、`OAuth` `"%s Sign In"`、`QRCodeReaderTextureView` 异常；652 个编译 XML 中仅 `res/layout/custom_dialog.xml` 含 `" Ok "`；`libBootloader.so` 仅存 1,941 个键名经 JNI 调 `LocalizationManager`（`GetStringIdentifier`、`LocalizeString`、`GetStringForLocale`、`SetLocalizedTextWithArgsImpl`）。
- **`string` 类型统计**：11,423 个键、16 个配置共 149,435 条引用（default `11,423`、`zh-CN` `10,310` 等，`in` 与 `id` 两套印尼语并存）。`account_select_type_local` 的 `zh-CN` 为 `<b>使用本地帐户登录</b>`（31 字节 / 15 UTF-16 单元，`<b>` 为普通文本标记）。
- **槽位共享陷阱**：149,435 条引用仅落在 **128,917 个**池槽位上，其中 **15,125 个**槽位被多条引用共享（5,153 跨键、9,972 同键多语言），共涉及 35,643 条引用；直接按槽位原地修改会连带改动共享该槽位的其他键/语言。文本内含 `<b>`、`<1>..</1>`..`<8>..</8>`、`<hinticon/>`、`<candle/>`、`<heart/>`、`%s`、`%1$s`、`{{1}}` 等标记与占位符。

### Slug v7 字体引擎结构【已证实】

- `assets/Data/Resources/FontDefs.lua` 表明游戏内本地化文本由烘焙的 Slug v7（`assets/Data/Fonts/Bin/*.slug`）渲染，而非 `res/font/lato_*.ttf`。
- **文件头（小端）**：魔数 `guls\0\x07\0\0fnt\0`，`+0x20`/`+0x38` 纹理格式魔数 `0x484c4634` / `0x31365532`，`+0x24`/`+0x3c` 纹理宽固定 `4096`，`+0x28`/`+0x40` 曲线/分带纹理高，`+0x34`/`+0x4c` 曲线/分带纹理绝对偏移；`+0x58` 页数（上界不含，对齐字节可能误读为页 0），`+0x5c`/`+0x60`/`+0x68` 相对 `0x50` 的页表（`uint16`，`0xffff` 缺页）、索引表（每页 256 个 `uint32` 字形号）、字形记录表（每条 128 字节：`+0x10` 分带 XY、`+0x14` XY 带数、`+0x48` 横向步进、`+0x64` 低 20 位字偶起始/高 12 位字偶计数）偏移。
- **双表与字偶调整**：`Latin` 与 `Latin-Bold`（各 2508 条）在 `+0x6c` 处存在相对 `0x50` 的第二描边表（`0x545c0`，包围盒外扩约 0.1 em 对应 `outline=0.1`；5 个中文字库 `+0x6c == 0`），且 `+0x88` 相对 `0x50` 指向 `<If` 字偶数组（分别含 103,114 与 104,790 项，区间共享）。
- **曲线与分带纹理**：曲线占相邻两个 RGBA16F texel（`P0, P1, P2`）；分带为 RG16UI，先横带后竖带，记录各射线带引用的曲线坐标。

---

## 8. 原生网络层、ENet 边界与房间同步逻辑【已证实】

### 传输层收发、双分发器与 `Connect` 来源

- **收发与缓冲**：ENet 堆含 `enet` / `g_EnetHeap`；接收解码 `0x1aca8cc` / `0x1abf2cc` / `0x1acc604`（接收缓冲 `0x2100`，`0x1abf36c` 要求包长 `< 0x2121`）；发送 `0x1abf150`（`token` 在连接 `+0x21a4`，`sequence` 在 `+0x1`）；外层消息名表 `0x5df8d8`。
- **双分发器**：
  - 入房前（pending）`0x1acab38`：仅处理 `0 / 1 / 2 / 17`。`id 0`（Connect）处理器 `0x1aca1ac` 校验 `[conn+0x30] == 2`，组建 `JoinGame`（`0x1ac9700`）并置状态为 `3`（`0x1aca24c`）；若在收到 `EnterGame` 前再次分发 `id 0`，`0x1aca1e4..e8` 状态检查失败跳 `0x1aca268` → `0x1aca464` 调用 `abort()`。入房前 `id 17` 为 `0x1ac6994`（EnterGame）。
  - 入房后（active）`0x1acae34`：处理 `1 / 2 / 7 / 8 / 9 / 11 / 17 / 31`（`0 / 5` 打印 `"Active server Unknown message"`）；入房后 `id 17` 为 `0x1ac9a6c`（花名册）。
- **`Connect` 本地生成**：`0x1abf2cc` 将 `id`、`len` 输出指针存 `x21`、`x20`；`0x1abf348` 轮询事件，事件类型 1 在 `0x1abf438` 判定后于 `0x1abf6a4..b8` 直接返回 `id = 0, len = 0`（不来自网络数据包）。

### ENet `Host` / `Peer` ABI 与主线程统计断言

- **对象边界**：连接 `+0x18` 为 `host`，`+0x20` 为 `peer`，`+0x28/+0x29` 为已连接/连接中；`0x1abe9c0` 建 `host`，`0x1abe9f8` 建连；地址构造 `0x2b171f4`（IPv4）/ `0x2b16f00`（IPv6），`peer` 地址始于 `+0x24`；发送链路 `0x1abf294`（`0x2b12024` 建包）→ `0x1abf2a8` → `0x1abf038`（flush）；轮询 `0x1abf348`（事件 `+0` 类型 1/2/3、`+0x14` 原因、`+0x18` 包指针，包 `+0x10` 数据、`+0x18` 长度，`0x2b11fb8` 释放）；销毁 `0x1abf804` / `0x1abef0c` / `0x1abeff8`。原 ENet service 区位于 `[0x2b14a14, 0x2b15a14)`。
- **统计断言（`0x1add2dc`）**：经 `[x1+0x28] → [+0x10] → [+0x18]` 取 `host`（写回调至 `+0x2b10/+0x2b18`），`0x1add324..350` 校验 64 位 `[host+0x40] == 1`（否则 `0x1add590 → 0x1add684` `abort()`，日志 `->peerCount == 1`）；`0x1add354..36c` 取 `[host+0x38]`（首 `peer`）并读 `[peer+0x48]`（u32 状态），为 `5` 时要求 `[host+0x2b20] == 1`（否则 `0x1add688`）并读 `[peer+0xd8]`。
- **活跃时间阈值**：`0x1abf82c` 读 `host+80` 与 `peer+124` 毫秒差，`0x1ac77ec..804` 取双连接较小值，`0x1ae0384..c4` 按玩家数 `> 1` 选 `1500 ms` 否则 `3000 ms` 比较。

### 外层包、`GameMsg` 与 `Snapshot` 原生编解码

- **外层包编解码**：
  - `JoinGame`：序列化 `0x1acb524`、组装 `0x1ac9700`；`Move` 构造 `0x1acb88c`（`sig` 在 `+0x98`）、序列化 `0x1ace178`；`NetVersion` `0x1aeba48`。
  - `JoinGame` 身份与关卡字段：`0x1ac98c0..d4` 经 `0xd142d8` 将本机 `player+21`（16B C 串）写 `JoinGame+232`（`0x1acb58c..98`），反向 `0x1ac6c70 → 0x1adbb7c` 从花名册写回 `player+21`；`0x1ac98e8..9918` 将 `0x2e8dc30 → 0x5df892`（值 `5131`）写 `JoinGame+0xfa`（`0x1acb59c..b0`）；`0x1ac9930..4c` 拷贝 `player+23600`（32B 状态至 `+268`）；`0x1ac9914..50` 从 `0x1ad0914` 拷贝的关卡临时区（`关卡+12` 起 8208 字节）取 `+2`（1B）与 `+4`（u32 `levelHash`）写 `JoinGame+352/+356`（`0x1acb5f4..608` 写于 64B `summary` 后）。
  - `JoinGame` 尾部传送状态【已证实】：`0x1ac98bc..d0` 将 `conn+0x12c` 写入 `JoinGame+0x219c`（序列化器 `0x1acb524` 的末位 `u32`），它与 `transferAddress`（`conn+0x118`）同属移动状态，断线复位路径 `0x1ac86b8` 将来源字段清零。`0x1ac9890..a0` 将它与本机玩家 `+0x5c40` 比较以设置 `moving`（`+0x216b`）；`+0x5c40` 是关卡 ID（`PlayerChangedLevel` 处理器 `0x1aca72c..34` 将包内 `levelId` 写入该处）。因此末位字段是传送目标关卡 ID，不是移动结果码。
  - `EnterGame` / 花名册（`0x1acd638`）：内存结构体步长 `0x28`，线上 37 字节（`UUID = player+5`、`playerTag = player+0x15`）；`NetPlayerBarn` 添加上限 8 人（`0x1adb9dc` `cmp w8, #8`）；收到 `EnterGame` 清除 `[conn+0x1f8]`。
  - `netId` 取值范围【已证实】：花名册项 `player+0` 为本机递增 ID，`player+4` 为线上 `netId`（`u8`）。序列化器 `0x1ace8c0` 写出时经 `0x1ad8fb0`、读入时经 `0x1ada14c` 线性查找互转；`0` 表示无玩家，其余值不限于 `1..8`，上限只约束花名册人数。
  - `LevelUpdate` `0x1ace088`（`0x1aca4b4 → 0x1abef84` 递增非零连接计数器写 `0x1ace0a4`，`0x1abf6a8` 清零）、`PlayerChangedLevel` `0x1aca690`、`PlayerLeft` `0x1ac95bc`、`NetTimePong` `0x1ae631c`（首 `f64` 存 `channel+0x10`，两 `f64` 之和存 `+0x18`）。
- **`GameMsg` 与 `Snapshot`**：
  - 信封发送 `0x1ae79f8`（`key` 取连接首字节 `0x1ae7a30`）、接收 `0x1ae76f8 → 0x1ae797c` 调 `0x1acf030` 校验 `key`（`0x1ae798c..998`）；另有 `0x1ae6a70..78 → 0x1ad0570` 检查关卡 `+8229` 低位（`0x1ad5da0` 置位、`0x1ad5e04` 清除后 `0x1ad5fb4 → 0x1ac7914` 发 `LevelUpdate`）。
  - 内层表 `0x5df960`（`0x1acc878`），接收 switch `0x1ae6a14` 处理 `2 / 3 / 4 / 8 / 9 / 11 / 14 / 15 / 17`。
  - `Snapshot` 窗口（`0x2ab12e0` 接收、`0x2ab1c18` 解码、`0x2ab1d8c` 确认、`0x2ab0ae0` 初始化）：16 格步长 `0x2108`（`seq +0x2118`、`len +0x211c`、`data +0x2120`），`0x2ab0ae0` 首槽初始化 `seq=1, len=0`（玩家写窗口 `0x1ae7820..28` 容量 10）。
  - 差分解码（`0x2ab12e0` 内）：先复制基帧，再按 `min(差分长, 基帧长)` 异或（`0x2ab1714..d0`）；差分更长时，从差分的基帧长偏移处复制尾部到相同偏移（`0x2ab17d4..f0`）；结果长度取差分长度（`0x2ab17f4`）。
- **`NetLevelData` 与原因 33 断线**：序列化 `0x1accdf8`、`mergeState` `0x1ad3150`。接收 `type 8`（`0x1ae6e24..80`）在 `hasInitialData != 0` 时调 `0x1ad0644` 比较消息 `+16`（线上偏移 11）与本机关卡 `+16`，不等则跳 `0x1ae727c` 以 `w1=33` 调 `0x1ac7c50 → 0x1abee84` 主动断开（`0x1ad05ac` / `0x1ad0a24` 清理选举时不清除关卡 `+16`）。
- **`PlayerStateDelta`、`NetRpc` 与 `Avatar` 重建边界**：
  - 上行 `0x1ae7d30` 调 `0x1cbdcf8` 仅写裸状态（`< 0x4b6`）；下行 `0x1ae6b48..bf4` 循环读 `netId`（`0x1ace8c0`）与 `u32 length`；`0x1ae6c80..d0` 找不到玩家或 Avatar 时打印 `"received bad playerId"` 并退出整帧；`0x1ae75f0..7620` 发送 `DeltaAck`（`type 14`）直接读末槽序号，早于建模执行。
  - `NetRpc` 发送 `0x1ae9dc8..e64` 先写 `netId` 再写记录（`0x1abc56c` + `0x29eaa2c` 13 位有界整数），信封写 `[2, key, 0]`；接收 `0x1ae6f64..fc0 → 0x1ae241c` 将信封 `+2` 拷贝至事件元数据 `+8`（`0x1ae265c..704`），`SocialAcceptOfferRpc`（`0x1dd9cf0`/`0x1dcdc84`）、`FriendSyncRpc`（`0x17e8fc8`/`0x17e8ce8`）、`SyncAndUpdateFriendStatesRpc`（`0xf3a764`/`0xf3cd10`）均调用 `0x1ae2928` 核对元数据 `+8` 与事件目标一致。
  - Avatar 创建与重同步：`0x1ac9e04` / `0x1aca708` 写远端 `player+23616`（地图）；`0x11f0848 → 0x11e4414` 在缺失槽或 `Avatar+47268 != player+23616` 时调 `0x11f4a60`；`0x11f4b78..bf0` 仅当 `Avatar+47280 != 0` 时调用 `0x1cc0b00` 应用 `player+48` 状态（为 0 则调 `0x1cc2760` 清空缓冲，`0x11f4b88` 为远端初始化读取 `+47280` 处，`x0` 为玩家指针、`[x0+4]` 为 `netId`、`x20` 为 `world`，指针链 `world+456 → net+40 → manager+16 → connection+24 → Host`）；`0x1cc0b78 → 0x1cc172c` 仅在同图（`+47268` 一致）时更新 `+47300`。
- **星盘传送原生链**：`0xf52940`/`0xf5ea10..b54` 解析 `move_to_game` 至 `+0x70`、`is_dnd`/`is_joinable` 至 `+0x300/+0x301`；`0x1f07428..0x1f08260` 校验地址、关卡许可与 `client_version`（`0x17e7a40` 写 `+0xa8` 与 `0x5df892` 比较）；`0x17e77cc → 0x17e6308` 存 `target_id` 至管理器 `+0x35b8`；同址时进入状态 2（`0x17e63b0..4e8`，超时 10 秒 `0x17e74f0`）；`0x1ae6d4c → 0x17e5d24` 等待收到的 `PlayerStateDelta` 匹配目标 UUID、检查点对象（`Avatar+0x80 → +0x16c38`）及花名册（`0x1adb71c`、`player+0x5c40`）后写入状态 3 并调用 `0x14d418c → 0x14d5b0c`（`Resuming checkpoint`）。
