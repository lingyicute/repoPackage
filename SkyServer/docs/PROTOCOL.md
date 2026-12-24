# 通信协议规范

本文档定义当前服务端与当前改包工作流产出的 Sky **0.35.6**（build `433304`）客户端之间的通信约定。

## 目录

1. [传输通道与鉴权](#1-传输通道与鉴权)
2. [账号认证与网页 OAuth](#2-账号认证与网页-oauth)
3. [账号数据与业务接口](#3-账号数据与业务接口)
4. [好友、星盘、邀请与聊天](#4-好友星盘邀请与聊天)
5. [歌曲广播](#5-歌曲广播)
6. [入房、星盘传送与房间连接](#6-入房星盘传送与房间连接)
7. [房间二进制帧格式](#7-房间二进制帧格式)

---

## 1. 传输通道与鉴权

- **统一域名与端口**：全部流量走 `https://<host>:443` 与 `wss://<host>:443`（`<host>` 为客户端写入的账号主机名），仅信任公共 CA 证书，不启用证书固定。
- **三条并发通道**：
  - **HTTPS REST**：账号认证、存档、社交、魔法及广播轮询（`POST /radio/poll`）。
  - **账号 WebSocket（`/account/ws`）**：JSON 文本长连接，推送好友变更、在线状态、邀请回执、礼赠通知与聊天消息。
  - **房间 WebSocket（`/room/ws`）**：二进制分批长连接，承载联机入房、花名册、地图选举与实时状态同步。
- **会话与鉴权头**：
  - **账号 REST**：除公开白名单外，均校验会话令牌（32 位十六进制字符串），依次读取请求头 `x-session-token`、`session`、`Authorization: Bearer <token>` 或 JSON 请求体 `session`。
  - **`/account/ws`**：握手必须携带 `x-user-id`（账号 UUID）与 `x-session-token`，且两者必须匹配同一有效会话；服务端限制单 IP 最多 8 条、全局最多 64 条连接。
  - **`/radio/poll`**：`POST` 请求携带 `X-Radio-Key`（64 位十六进制字符串，为 `SHA-256("radio:" + login_ticket)` 小写 hex）。
  - **`/room/ws`**：原生客户端连接，不允许携带 `Origin` 请求头，禁用 `permessage-deflate`；以首条二进制消息中的 `JoinGame.uuid` 与 32 字节 `sessionToken`（来自入房接口 `sig`）完成鉴权。
- **单帧体积边界**：
  - 客户端缓冲路径单次 HTTP 响应体严格不超过 **409,599 字节**（`0x63fff`）。
  - 服务端 HTTP 请求体上限 **64 KiB**；`/account/ws` 单条发送积压上限 **64 KiB**；`/room/ws` 单条二进制消息上限 **256 KiB**。

---

## 2. 账号认证与网页 OAuth

### 登录入口策略

- 仅允许 `type = "Steam"`（或整数 `12` / 字符串 `"12"`）完成网页登录。
- `POST /account/auth/create` 与 `type = "Local"` 登录均返回 `403 {"result":"invalid"}`。

### 网页 OAuth 流程

1. 客户端 WebView 打开 `GET /account/auth/oauth_signin?type=Steam&token=<pushToken>`，服务端返回登录页 HTML。
2. 表单提交 `POST /account/auth/sky_signin`（`application/x-www-form-urlencoded`：`username`、`password`）；校验通过后 `302` 重定向至 `/account/auth/oauth_redirect?type=Steam&code=<64hex>`（一次性 `code` 有效期 **120 秒**）。
3. 客户端拦截重定向 URL，自行发起 `GET /account/auth/oauth_redirect?type=Steam&code=<64hex>`（仅接受 `GET`，其他方法返回 `405` 且不消耗 `code`），读取 JSON `{"id":"<uuid>","alias":"<name>","token":"<64hex>"}`（一次性登录票有效期 **600 秒**）。
4. 客户端提交 `POST /account/auth/login`（JSON：`type`、`external_credentials.signature = <64hex>`、`device`）。同账号最多同时保留 **4 个**未过期凭据，满额淘汰最早签发项；首个成功登录绑定 `radioKeys`、撤销同账号其它未完成凭据并顶掉旧会话。

### `/account/auth/login` 响应结构

```json
{
  "when_created": 1700000000,
  "previous_anniversary": 0,
  "next_anniversary": 1731536000,
  "authinfo": { "user": "<uuid>", "device": "<uuid>", "key": "<64 hex>" },
  "session": "<32 hex>",
  "resource_list": ["device_capabilities", "userdata", "...共 47 项..."],
  "external_links": [],
  "player_badge_type": -1
}
```

`resource_list` 按顺序固定为以下 47 项：

```text
device_capabilities, userdata, set_friends, set_friend_statues, online_friends,
set_rank, currency, forge_rates, motd, outfit_defs, achievements,
achievement_stats, relationship_defs, questionnaires, event_schedule,
set_world_quests, iap_list, invite_list, unlocks, get_shop, spirit_shops,
collectibles, wing_buffs, gift_messages, set_app_badge_number,
get_consumable_defs, get_consumables, get_buff_defs, get_buffs, get_lootboxes,
checkpoints, generic_shop_defs, external_account_friends, serendipity_matches,
get_star_tag_defs, status_unlocks, free_gifts, get_map_defs, achievement_defs,
achievement_stats_tracking, event_currency_defs, infractions, get_user_profile,
emote_sequences, video_defs, radiance_spawn_defs, messages
```

### 免鉴权公开接口与兜底路由

- **免鉴权端点**：`/healthz`（返回 `200 {"ok":true}`）、`/account/auth/{login,create,oauth_signin,oauth_redirect,sky_signin}`、`/account/get_vars`、`/account/get_motd`、`/account/get_latest_build_version`、`/account/device_capabilities/lookup`。
- **兜底路由**：未单独实现的 `/account/*`、`/service/*`、`/starwatch/*` 端点，末段以 `get` 开头时返回 `{"result":"success","<lastSegment>":[]}`，其余返回 `{"result":"success"}`。

---

## 3. 账号数据与业务接口

### 分页目录

大目录响应支持请求参数 `o`（起始行偏移，默认 `0`）与 `l`（页长，默认并上限 `1000`），并返回全量条数：

| 端点 | 响应字段 |
| --- | --- |
| `POST /account/get_unlocks` | `unlocks: [{ name, ack: true }]`、`unlocks_total_count` |
| `POST /account/get_spirit_shops` | `spirit_shops`、`spirit_shops_version: 433153`、`spirit_shops_total_count` |
| `POST /service/status/api/v1/get_unlocks` | `status_unlocks: [{ name, type, ack, unlocked_at }]`、`status_unlocks_total_count` |

### 存档同步（`POST /account/userdata`）

- 请求：`{ time, version, data }`（`time` / `version` 为 32 位无符号整数；`time > 0` 时 `data` 为不超过 60,000 字符的标准 Base64 UTF-8 JSON，可含末尾 `\0`）。
- 响应：`{ userdata: { time, version, data } }`，JSON 从顶层到嵌套对象按键字典序递归排序，末尾不含 `\0`。
- 服务端策略：新账号初始 `time = when_created`、`version = 3`，预置 `misc.preferredHomeLevel = 1`（遇境 `CandleSpace`）；仅当上行 `time > 0` 且 `time >= stored.time` 时持久化新存档。

### 货币、光翼、服饰与进度

| 端点 | 请求 / 响应约定 |
| --- | --- |
| `/account/get_currency`、`/account/add_currency` | 固定返回 `{"currency":{"candles":9999,"heart":520,"prestige":920}}` |
| `/account/wing_buffs/get` | 固定返回 `{"result":"ok","wing_buffs":[...]}`，含 399 项 `w0..w398`（`collected: true, deposited: false, last_conversion: 0, deposit_id: 0`） |
| `/account/get_outfit` | 未保存过返回 `{"result":"should_sync"}`；已保存返回 `{"result":"ok","set_outfit":{...}}`（标准 10 槽 `outfit` 结构，同星盘/远端装扮） |
| `/account/set_outfit` | 请求 `{ outfit }`（JSON 小于 20,000 字节），按标准 10 槽结构归一化并保存，返回 `{"result":"ok","set_outfit":{...}}`；若可见外观变化则向在线好友推送 `friends_updated` |
| `/account/get_remote_outfit` | 请求 `{ target }`（目标玩家 UUID），返回 `{"get_remote_outfit":{...}}`（标准 10 槽 `outfit` 结构，未保存过或互相拉黑时返回默认装扮，未知账号返回 `404`） |
| `/account/get_rank` | `{"set_rank":{"social":0,"is_shepherd":false,"is_beginner":false}}` |
| `/account/get_checkpoints` | 返回 `DayEnd`（`level_id: 1190972738, level_hash: 0, bst_id: 0, states: [], join_only: false, is_furthest: true`） |
| `/service/status/api/v1/add_unlock` | 请求 `{ name, ack }`，按账号持久化并返回 `{"result":"ok","update_status_unlocks":[...]}` |

### 目录与游戏数据接口

| 端点 | 响应要点 |
| --- | --- |
| `/account/get_shop` | 固定返回 `{"get_shop":[[]]}`（外层必须非空且首元素为数组） |
| `/account/get_collectibles` | 返回 `collectibles` 全量动作/物品列表 |
| `/account/get_account_world_quests` | 返回 `set_world_quests`（`ever_completed: true`） |
| `/account/quest/get_quest_defs` | 返回 `get_quest_defs` |
| `/service/quest/api/v1/get_quest_schedule` | 返回 `quest_schedule` |
| `/service/quest/api/v1/get_player_quests` | 返回 `collected` 数组（其余状态为空） |
| `/service/quest/api/v1/check_for_previous_completion` | 按请求 `quest_names` 返回 `{ results: [{ quest_name, previously_completed, completed_today: false }] }` |
| `/service/quest/api/v1/get_player_quests_by_name` | 按请求 `quest_names` 返回 `{ results: { [id]: quest } }` |
| `/account/trust/get_trust_group_defs` | 返回 `get_trust_group_defs` |
| `/account/trust/get_trust_tier_defs` | 返回先祖与玩家信任等级定义合并列表 |
| `/service/trust/api/v1/get` | 按请求 `npcs` 返回先祖最高信任度，按 `players` 返回好友最高信任等级（`tier: 7, xp: 4600`） |
| `/account/get_forge_rates`、`/account/ack_forge_rate_reset` | 返回 9 项熔炼速率，并按账号持久化 `reset_acknowledged` |
| `/account/get_achievement_stats`、`/account/set_achievement_stats` | 按 `type` 更新并持久化统计数值与时间戳 |
| `/account/get_event_schedule` | 返回 `event_schedule: { server_time, valid_until, base_time: 1587366000, events: [] }` |
| `/account/get_latest_build_version`、`/account/get_vars`、`/account/get_motd`、`/account/get_surveys` | 返回 0.35.6（`433304`）默认配置与实时 `motd_timestamp`；`vars` 中所有值必须为 JSON 字符串（键 ≤ 31 字节、值 ≤ 63 字节） |
| `/account/get_player_info` | 返回 `{"result":"success","user":<uuid>,"id":<uuid>,"alias":<name>}` |
| `/starwatch/auth/api/v1/auth`、`/service/auth/api/v1/token` | 返回占位凭证与 `status: "OK"` |
| `/account/get_level_pickups` | 返回 `{ level, pickups: [], global_pickups: [], pickup_emitters: [] }` |

### 魔法（消耗品与临时效果）

| 端点 | 请求 / 响应约定 |
| --- | --- |
| `/account/consumable/get_consumable_defs` | `{ get_consumable_defs }`（627 项） |
| `/account/buff/get_buff_defs` | `{ get_buff_defs }`（657 项） |
| `/account/consumable/get_consumables1` | `{ get_consumables: [{ consumable_id, quantity: 999, cooldown_until: 0 }] }` |
| `/account/consumable/consume_item1` | 请求 `{ consumable_id }`；返回 `{ consume_item, get_consumables, get_buffs, get_buffs_sign }`（`consume_item` 为 `"success"`、`"invalid_consumable_def"` 或 `"max_buffs"`）。有效且 `buff_id != 0` 时仅写入当前会话自己的临时效果（最多 64 项） |
| `/account/buff/get_buffs1` | `{ get_buffs: [{ buff_id, giver_user_id, active_until, cooldown_until }], get_buffs_sign }` |
| `/account/buff/remove_buff1` | 请求 `{ buff_id }`；返回 `{ result: "success", remove_buff: "success", get_buffs, get_buffs_sign }` |

---

## 4. 好友、星盘、邀请与聊天

### 联系人与星盘

- **好友关系**：好友默认拥有全部 75 项永久玩家能力（`abilities`）与最高信任等级（`level: 7`）。
- **查询接口**：
  - `/account/get_relationship_abilities`：`{ relationship_defs }`（84 项）。
  - `/account/get_friends`：请求可选 `players: [uuid]`，返回 `{ set_friends: [...] | null }`（上限 64 条）。
  - `/account/get_online_friends`：`{ online_friends: [{ friend_id, level_id }] }`。
  - `/account/get_friend_statues`：`{ set_friend_statues: [...], constellation_friend_pages: [...] }`（`max` 上限 150）。
  - `/service/relationship/api/v1/get_friend_statue`：请求 `{ friend_id }`，互相可见时返回 `{ friend_statue: <record> }`。记录中的 `outfit` 包含十个槽位（`body, wing, hair, mask, neck, feet, horn, face, prop, hat`，格式 `{ id, tex, pat, mask, dye }`）、5 格 `toolbelt`、`toolbeltSlot`、`height`、`scale`、`voice`、`attitude`、`seed`、`refreshversion`。
  - `/service/relationship/api/v1/get_all_friend_gist`：`{ result: "success", friends: [{ friend_id, nickname, flags: 0 }] }`。
- **星盘分页与单向设置**：
  - `/service/relationship/api/v1/update_friend_constellation_pages`：请求 `{ pages }`（最多 10 页、每页最多 10 人、`constellation_node_index` 为 `0..255`），成功返回 `{"status":"OK"}`。
  - `/account/set_friend_name`（`{ friend, name }`）、`set_friend_favorite`（`favorite`）、`set_friend_block`（`blocked`）、`set_friend_mute`（`mute`）、`set_friend_warp_blocked`（`warp_blocked`）、`/service/relationship/api/v1/set_friend_soft_delete`（`soft_deleted`）：均返回 `{"result":"success","update_friends":[...],"update_online_friends":[...]}`；`blocked` / `soft_deleted` / `warp_blocked` 变更时会向对方推送 `friends_updated`。
  - `/service/relationship/api/v1/batch_set_friend_soft_delete`：请求 `{ friend_ids, soft_deleted }`。
  - `/service/relationship/api/v1/get_soft_deleted_friend_by_id`：请求 `{ friend_id }`，返回 `{ result: "success", nickname, is_soft_deleted, is_local_soft_deleted }`。
  - `/account/get_blocked_friends`：分页返回 `{ set_blocked_friends: { friends, page_next, page_prev } }`（无拉黑时为空对象 `{}`）。
- **同图加好友与送光**：
  - `/account/give_candle`：请求 `{ recv_user, ability_id }`，`recv_user` 格式为 `<uuid>:<8hex>`；双方均在房间且处于同一地图、`ability_id == 1` 时建立双向好友关系并推送 `friends_updated`。
  - `/service/relationship/api/v1/free_gifts/{get_pending,send,claim}`：`send` 请求 `{ target, gift_type }`（`gift_heart_wax` / `gift_wax`）并向收礼方推送 `gift_message`；`claim` 请求 `{ from_id, gift_id }`。

### 邀请与 12 位短码

- 每个账号最多保留 **8 个**出站邀请槽位（含待接受与已兑换待确认记录）。
- **短码算法**：取 `token_id` 末尾 59 位（UUID 打印序），最高位补 `0`，按每 5 位从高到低查 Crockford Base32 字符表 `0123456789ABCDEFGHJKMNPQRSTVWXYZ` 编码为 12 位字符（支持空格或 `-` 分隔）。
- **接口**：
  - `/account/create_invite`（请求 `{ invite_nickname }`）、`/account/get_invites`、`/account/delete_invite`（请求 `{ token_id }`）。
  - `/account/code/verify`：请求 `{ code }`，匹配成功返回 `{ result: "ok", type: "i", code: "<token_id>" }`。
  - `/account/check_invite` / `/account/accept_invite`：请求 `{ token_id, invite_nickname? }`，`invite_result` 可为 `"success"`、`"not_found"`、`"own_invite"`、`"not_available"`、`"already_friends"`；接受成功向邀请方推送 `accept_invite` 与 `friends_updated`。

### 账号 WebSocket（`wss://<host>/account/ws`）

- 支持 WebSocket Ping/Pong 控制帧；收到 JSON `{"type":"ping"}` 回复 `{"type":"pong"}`。
- 服务端推送 JSON 事件（均含顶层 `type` 字段）：
  - `accept_invite`：`{ type, token_id, friend_id, nickname }`
  - `friends_updated`：`{ type }`
  - `gift_message`：`{ type, gift_type, nickname }`
  - `online`：`{ type, friend_id, level_id, show_alert, nickname }`
  - `offline`：`{ type, friend_id }`
  - `chat`：`{ type, sender_id, msg, ch, sig, result }`

### 聊天（`POST /account/chat/send`）

- 请求：`{ msg, ch, rec, lvl, extra_recipients? }`。
- 校验规则：发送者须已入房；`ch` 须属于 `public`、`private`、`local`、`bench1..12`、`table`、`chat1..8`、`audiencebroadcast`、`loopback`；`msg` 须非空白、不含 `\0`、为合法 UTF-16 且 UTF-8 长度 ≤ **380 字节**。不采信客户端提交的 `lvl`、`rec` 与 `extra_recipients`。
- 响应与投递：成功返回 `{"result":"success","msg_id":"<uuid>"}`（非法返回 `{"result":"invalid"}`）。消息仅通过 `/account/ws` 推送 `{ type: "chat", sender_id, msg, ch, sig: "", result: "success" }`：
  - `loopback`：仅回显给发送者本人。
  - `private`：发送者本人 + 同图且互相可见的好友（排除已静音发送者）。
  - 其余合法频道：发送者本人 + 同图所有互相可见且未静音发送者的玩家（服务端不按座位或距离隔离）。

---

## 5. 歌曲广播

客户端通过 `POST /radio/poll`（请求头 `X-Radio-Key`）与服务端同步单场全房广播状态。一次仅允许一场广播，不排队、不落库。

### 请求与响应格式

- **上行**：`{ "id": "<songUuid 或空串>", "state": "idle | loading | ready | done | failed" }`
- **下行命令**：

| 命令 | JSON 格式 | 触发条件与含义 |
| --- | --- | --- |
| `idle` | `{"cmd":"idle"}` | 当前无广播、用户不在本场听众名单、已汇报 `done` 或本场已取消 |
| `download` | `{"cmd":"download","id":"<uuid>","url":"<https直链>","lrc":"<utf8文本>"}` | 听众尚未持有本场 `id` 且尚未起播；客户端下载（上限 64 MiB）并准备就绪后上报 `ready` |
| `wait` | `{"cmd":"wait","id":"<uuid>"}` | 客户端已 `ready` 或仍在准备中，等待其余在房听众就绪 |
| `play` | `{"cmd":"play","id":"<uuid>","at":<ms>,"now":<ms>}` | 全部在房听众均 `ready`，下发服务端目标起播时间戳 `at`（首次为就绪时刻 `+ 2000 ms`）与当前服务器时间 `now` |

### 状态机规则

- 发布广播时锁定当时在房在线玩家作为听众名单，此后新进房玩家收到 `idle`。
- 听众在房间断线即从本场名单移除；等待阶段（`at` 未确定）超时 **180 秒**，或任意听众在起播前上报 `failed`，整场广播立即取消。
- 客户端使用本地单调时钟与轮询往返中点 `midpoint + (at - now)` 推算起播时刻；起播后超时上限为 **60 分钟**，全部听众上报 `done` 或离房后结束。

---

## 6. 入房、星盘传送与房间连接

### 入房 HTTP 接口

- `/account/find_previous_or_empty`：客户端读取顶层 `uri`、`move_ts`、`signature`、`sig`、`ps_only`、`platform_filter`。
- `/account/join_random_game`、`/account/join_previous_game`、`/account/serendipity/join`、`/account/star/join`：客户端读取 `move_to_game` / `move_to_prev_game`。
- 固定占位地址：`uri = "127.0.0.1:443"`、`public_ip = "127.0.0.1"`、`port = 443`（仅满足客户端反序列化格式要求，实际网络始终连接 `wss://<host>:443/room/ws`）。
- **`sig`**：长度固定 **64 位十六进制字符**，客户端解码为 32 字节作为房间 `JoinGame.sessionToken`。

### 星盘传送（`POST /account/join_friend_game`）

- **请求**：`{ "friend_id": "<uuid>" }`。
- **准入条件**：双方均在房间内、互为可见好友，目标好友 `levelId != 0`、允许加入（`/account/set_joinable` 未关闭）且未对请求者开启 `warp_blocked`。不满足返回 `{"is_joinable":false,"is_dnd":false}`。
- **成功响应**：返回 `is_joinable: true, is_dnd: false`，其中 `move_to_game` 字段覆盖为：
  - `target_id`：**好友 UUID**
  - `level`：好友当前 `levelId`
  - `level_hash`：好友当前 `levelHash`（未知时为 `0`）
  - `client_version`：好友 `JoinGame.clientVersion`
  - `sig`：仍为**请求者本人**的 64 位十六进制房间令牌
- **同址状态补发约定**：由于所有玩家在同一房间连接中，服务端为该请求者建立最多 **9 秒**的短期补发任务：约 **200 ms** 后开始，每 **750 ms** 向请求者单向发送好友最新的 `PlayerStateDelta`（type 3），直至任意一方离房、顶替、换图、换 `key` 或超时，切图完成后的状态由同图同步接管。

### 房间 WebSocket 传输约定（`/room/ws`）

- **单房间容量与顶替**：房间最多 **8 名**玩家（`netId` 在 `1..255` 内轮转分配，`0` 表示无）；同一账号携带有效令牌重连时踢出旧连接并沿用原 `netId`。
- **分批打包（Record Layer）**：
  - 每条 WebSocket 二进制消息包含 1 条或多条完整记录：`[len u16 LE][len 字节帧数据]`，不跨 WebSocket 消息拆包。
  - 单条消息总长 ≤ **256 KiB**，记录数 ≤ **4096**；单条记录长度限制：上行 `6 ≤ len ≤ 0x2120`，下行 `3 ≤ len ≤ 0x2103`（且下行 `payload_len == len - 3`，`id == 0` 非法）。
  - 入房首条上行消息必须仅包含 **1 条**记录且为 `JoinGame`（id 3），此后所有上行记录的 `token` 必须与首帧一致；解码错误或非法消息累计达 **8 次**断开连接。
- **保活与超时**：
  - 全局最多 **32** 条连接，单 IP 最多 **8** 条未入房连接。
  - 服务端每 **5 秒**巡检：未完成入房超过 **5 秒**或入房后超过 **18 秒**未收到客户端 WebSocket `Pong` 即断开；对已入房连接发送 WebSocket `Ping`。
  - 服务端每 **100 ms**巡检：距上次下行二进制写入超过 **700 ms** 时发送 **0 字节**空二进制消息，客户端 IPC 适配层将其转为 2 字节零长记录以刷新原生 18 秒看门狗。
  - 任意方向待发送缓冲超过 **256 KiB** 时立即断开。

---

## 7. 房间二进制帧格式

除非另有说明，多字节整数字段均为**小端序（LE）**；`bool` / `compressed` 位字段按客户端比特流封装并对齐到字节边界。

### 外层帧头与消息 ID

- **客户端 → 服务端**：`[token u32 LE][id u8][sequence u8][payload]`
- **服务端 → 客户端**：`[id u8][payload_len u16 LE][payload]`（`payload_len ≤ 0x2100`）

| `id` | 名称 | 方向 | 说明 |
| --- | --- | --- | --- |
| `0` | `Connect` | 客户端本地 | 客户端适配层本地生成，**服务端禁止下发** |
| `1` | `Disconnect` | C → S | 客户端主动离房通知 |
| `2` | `Kick` | S → C | 踢出通知（保留） |
| `3` | `JoinGame` | C → S | 首条鉴权与入房请求 |
| `4` | `LevelUpdate` | C → S | 客户端切图与连接 `key` 同步 |
| `7` | `PlayerLeft` | S → C | 广播成员离开：`[playerId u8][reason u8]` |
| `8` | `PlayerChangedLevel` | S → C | 广播成员切图：`[playerId u8][levelId u32]` |
| `9` | `MoveGame` | 预留 | 换服迁移请求 |
| `10` | `MoveResult` | C → S | 客户端入房后发送的结果回执 |
| `11` | `CancelMove` | 预留 | 取消迁移 |
| `12` | `NetTimePing` | C → S | 时钟请求：`[requestId u16]` |
| `13` | `NetTimePong` | S → C | 时钟响应：`[requestId u16][serverTime f64][offset f64]` |
| `14` | `GameMsg` | 双向 | 游戏内实时消息与状态快照 |
| `17` | `EnterGame` | S → C | 首次下发完成入房；入房后用于全员花名册同步 |

### 核心外层包结构

- **`JoinGame`（id 3）**：
  - `uuid`（16B） + `sessionUuid`（16B） + `sessionToken`（32B）
  - `move`：`NetAddress`（`4B IPv4 + u16 port`）+ `moveNonce`（`u64`）+ `splitType`（`u8`）+ `playerCount`（`u32`，≤ 7）+ `players`（`playerCount × 16B UUID`）
  - `joinToken`（`u32`）+ `joinState`（`u8`）+ `joinFlags`（`u32`）+ `playerTag`（16B，NUL 结尾 C 字符串，最多 15 字节有效字符，余位补 `\0`）
  - `serverVersion`（`u16`）+ `clientVersion`（`u16`）+ `rpcHash`（`u32`）+ `netVersion`（`6 × u16`）
  - `levelStatus`（`u8`）+ `levelId`（`u32`）+ `levelSummary`（64B）+ `levelMeta`（`u32`）+ `levelHash`（`u32`）+ `levelDataLength`（`u32`，≤ `0x2000`）+ `levelData`
  - `moving`（`bool`）+ `hasTransferAddress`（`bool`）+ `mergeState`（`compressed <= 0xff`）+ `transferAddress`（变长 typed `NetAddress`）+ `transferLevelId`（`u32`，传送目标关卡 ID，服务端不使用）
- **`EnterGame` / 花名册（id 17）**：
  - `[count u8]`（≤ 8）后接 `count` 条固定 **37 字节**记录：`[netId u8][uuid 16B][playerTag 16B][levelId u32]`。
  - `playerTag` 取自该玩家 `JoinGame` 的 `playerTag` 字段（确保第 16 字节为 `\0`）。
- **`LevelUpdate`（id 4）**：
  - `[levelChangeCount u8][netVersion 6×u16][levelStatus u8][levelId u32][levelSummary 64B][trailingState bool]`。
  - 首字节 `levelChangeCount` 即本轮连接的权威 `key`（绕回窗口按有符号差 `< 128` 校验）；切换地图或同图换 `key` 时，服务端清零旧可见状态缓存、重选目标地图房主并向新 `key` 同步当前同图状态。

### `GameMsg` 信封与内层协议（id 14）

- **信封格式**：`[type u8][key u8][senderId u8][innerPayload]`
  - 上行 `senderId` 恒为 `0`；服务端收到与当前 `LevelUpdate.levelChangeCount` 不一致的 `key` 时直接丢弃，未收到首个 `LevelUpdate` 前可从首个 `GameMsg.key` 学习连接 `key`。
  - 下行 `key` 为接收者自己的连接 `key`；下行 `senderId` 仅 `type == 2`（`NetRpc`）时填发送者 `netId`，其余类型填 `0`。接收者尚未确定 `key` 前暂存非快照事件（每玩家队列上限 64）。

| `type` | 名称 | 服务端处理规则 |
| --- | --- | --- |
| `2` | `NetRpc` | 内层为 `[senderNetId u8][RPC 记录…]`（每条记录头 `[classHash u32][flags u8][13bit bounded]`，总长 ≥ 8 字节）；服务端同时将信封 `senderId` 与内层 `payload[0]` 覆写为发送会话的 `netId`，向同图其它玩家转发 |
| `3` | `PlayerStateDelta` | 上行经发送者 `SnapshotReader` 解出裸本机 `PlayerState`（`1..0x4b5` 字节，无记录头）；下行封装为 `[netId u8][length u32 LE][state bytes]`，通过接收者 `SnapshotWriter` 独立下发给同图其它玩家 |
| `4` | `CritterUpdate` | 同图其它玩家原样转发 |
| `8` | `LevelData_Elect` | 地图房主选举关键帧（解码为 `NetLevelData`）；客户端仅在当前地图无房主时可触发首次采纳 |
| `11` | `LevelData_Update` | 仅接收当前地图房主的增量/全量 `NetLevelData`（校验 `message.levelId == source.levelId`），缓存后逐人经 `SnapshotWriter` 转发给同图其它玩家 |
| `14` | `DeltaAck` | 上行携带 2 字节 `[playerAckSeq][levelAckSeq]`，改包客户端另可在末尾附加 1..7 个远端 `netId` 请求 Avatar 状态重建 |
| `15` | `MusicSync` | 同图其它玩家原样转发 |

### `Snapshot` 帧格式（`type 3 / 8 / 11`）

```text
[seq u8][base u8][checksum u8][payload]
```

- 滑动窗口固定 **16 格**，初始化时写入空基帧 `seq = 1, len = 0`。
- `base == 0`：关键帧，`payload` 即原始解码字节。
- `base != 0`：增量帧，`payload` 先按 `0x00 N`（`N ≥ 1`）做零游程解压，再与窗口中 `seq == base` 的帧逐字节异或（超出基帧长度的部分取差分中相同偏移处的字节，解码长度等于差分长度）。
- `checksum`：线上 `payload`（未解压前）的 32 位 FNV-1a 哈希低 8 位（空 `payload` 为 `0xc5`）。
- 服务端对上行完整解码（上限 `0x2100` 字节），下行统一发送 `base = 0` 的独立关键帧并自增接收者各自的发送序号。

### 状态同步、短期恢复与 `DeltaAck` 扩展

- **入场与首次状态补发**：接收者首次取得 `key`、切图或同图换 `key` 时，服务端向其逐人下发当前同图成员的最新状态；某玩家在本轮发出**首份有效本地状态**时，服务端再次遍历同图成员补发，避免双方互相等待首帧。
- **短期恢复窗口**：向在场者下发新成员首帧或向新来者补发在场状态时，服务端在后台 100 ms tick 中按 `400 ms`、`1000 ms`、`2200 ms`（总窗口上限 `5000 ms`）最多额外重发 3 次当前最新关键帧（距上次发送不足 `300 ms` 则由实时帧替代）。
- **`DeltaAck`（`type 14`）重建请求扩展**：
  - 标准长度 2 字节 `[playerAckSeq][levelAckSeq]`；下行不带扩展。
  - 当客户端在已获得非零 `key` 后检测到同图远端 Avatar 被重建，可在下一份非零 `key` 上行 `DeltaAck` 后直接追加最多 **7 个**非零 `netId`（每项 1 字节，无额外长度字段，总长度 `3..9` 字节）。服务端仅针对当前同图、非本人、已有状态的来源立即安排一次同步及上述短期恢复。

### `NetLevelData` 结构（`type 8 / 11` 解码后）

固定 **22 字节头** + 可变长关卡数据（上限 `0x2000` 字节）：

```text
偏移 0  : [electedPlayer u8]
偏移 1  : [levelId u32]
偏移 5  : [authorityVersion u16]
偏移 7  : [hasInitialData bool]（对齐到 1 字节）
偏移 8  : [unknown2 u16]
偏移 10 : [unknown3 u8]
偏移 11 : [levelHash u32]
偏移 15 : [mergeState u8]
偏移 16 : [unknown5 u16]
偏移 18 : [unknown6 u16]
偏移 20 : [dataLength u16]
偏移 22 : [levelData (dataLength bytes)]
```

- 首次入房时，若当前地图尚未缓存初始关卡数据，服务端从房主 `JoinGame` 的 `levelMeta` 低 3 字节写入 `[unknown2 u16][unknown3 u8]`，将 `levelHash`、`mergeState` 与 `levelData` 组装为缓存（`hasInitialData = true`）。
- 仅在房主实际发生变更时递增 `authorityVersion`。
- 下发 `LevelData_Elect`（`type 8`）时按收件人检查：仅当收件人的 `levelHash` 与缓存一致时携带 `hasInitialData = true` 与完整初始数据；`levelHash` 未知（如仅收到 `LevelUpdate` 切图）或不一致时，下发 `hasInitialData = false` 的 22 字节选举头，避免触发客户端关卡校验断线。
