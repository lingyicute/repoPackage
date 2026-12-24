# Sky 好友私服 · Made with ❤️

### 拉上三五好友，把整个天空王国搬回家。

一个专为好友小圈子打造的 **Sky: Children of the Light 0.35.6**（build `433304`）兼容服务器。单个 Node.js 进程、一个 JSON 存档文件，无需配置数据库，开箱即用。

> 非官方项目，与 thatgamecompany 无关，不含游戏本体数据。自备官方安装包，并用 [`tools/client_patch`](tools/client_patch/README.md) 改包指向你的服务器即可开始。

## ✨ 特性

- **🎓 满进度老号开局**
  - 跳过新手引导，直接以遇境（`CandleSpace`）为家，全地图与传送门默认开启。
  - 全先祖、满级动作、全兑换树、季节向导任务与全套服饰全部解锁；蜡烛 `9999`、爱心 `520`、升华蜡烛 `920`、光翼 `399`，全魔法固定 `999` 个。
- **🕊️ 畅快飞行与无伤探索**
  - 悬停扇翼双倍垂直升力，滑翔扇翼强化前向推力，支持可选扇翼免耗能。
  - 被螃蟹或冥龙撞击只触发倒地动画，不扣能量、不掉光翼。
- **🧭 聊天直达全图与就地换装**
  - 聊天框单独发送 `/tp`，打开支持中英文搜索的[地图选择器](docs/MAPS.md)，一键传送到任意地图与入口；或直接输入 `/tp 地图英文名 入口名`。
  - 聊天框单独发送 `/dr`，原地打开衣柜换装，不用回遇境。
- **📻 全房同步听歌**
  - 控制台粘贴 MP3 直链与可选 LRC 歌词即可发布广播，自动压低游戏背景音乐，所有在线玩家下载就绪后同拍起播。
- **🎨 字体与精细图标**
  - 界面与聊天内嵌 [Nebulove · 星念你](https://github.com/lingyicute/Nebulove) 字体，重绘高分辨率启动图与登录图标。
- **🛡️ 邀请制网页控制台**
  - 自带 `/admin` 管理后台：创建玩家账号、改密码、管理好友、发布广播，以及管理玩家装扮、自定义身高与体型。只允许控制台创建的账号网页登录，拒绝游客注册与陌生人撞库。
- **🌐 WebSocket（WSS）联机**
  - Sky 原有的 UDP ENet 联机通信已被完整改造成 WSS，账号、控制台与联机房间共用同一个 **HTTPS 443** 域名。
  - 再也不必困扰公网 IP 或 UDP QoS 限流 —— 一个 Cloudflare Tunnel 即可 8 位好友同房畅玩。

## 🚀 快速开始

需要 **Node.js 22+**。客户端与服务端必须配套使用，请用 GitHub Actions 工作流打包客户端。

```bash
npm install
SKY_ADMIN_PASSWORD=至少十位的管理密码 npm start
```

1. 打开 `https://你的账号域名/admin`，用户名任意，密码填 `SKY_ADMIN_PASSWORD`。
2. 在后台创建玩家账号（用户名 3–32 位，密码 8–128 位）；好友关系可在后台直接配对，也可进游戏后用邀请码或递蜡烛互加。
3. 玩家打开改包后的客户端，点击网页登录入口输入账号密码即可进服。

运行测试套件（包含账号接口与真实 WebSocket 联机测试）：

```bash
npm test
```

## ⚙️ 配置与部署

所有配置均通过环境变量传入：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SKY_PORT` | `29133` | 账号、控制台与房间共用的 HTTP(S) 端口 |
| `SKY_ADMIN_PASSWORD` | 每次启动随机生成并打印 | `/admin` 控制台密码，至少 10 位 |
| `SKY_DATA` | `./data/data.json` | 账号与好友数据文件路径（含签名密钥与密码哈希，注意保密） |
| `SKY_SECRET` | 首次启动随机生成 | 数据文件签名密钥 |
| `SKY_TLS_CERT`、`SKY_TLS_KEY` | 无 | TLS 证书与私钥路径；设置后直接以 HTTPS 监听 |
| `SKY_TRUST_PROXY` | 关闭 | 设为 `1` 时从 `X-Forwarded-For` 末尾读取真实客户端 IP 用于登录限流（仅在服务只能经由代理访问时才能开启，否则该请求头可被伪造） |

健康检查接口：`GET /healthz`。

### 部署要点

- **必须提供 HTTPS 443**：客户端固定访问 443 端口且仅信任公共 CA 签发的证书。建议置于反向代理或 Cloudflare Tunnel 之后转发到 `127.0.0.1:29133`（或直接配置 `SKY_TLS_CERT` / `SKY_TLS_KEY` 并监听 443）。不要在公网使用明文 HTTP，控制台和玩家密码都会泄露。
- **使用 GitHub Actions 托管开服**：运行 **Sky server** 工作流，配置 `CLOUDFLARE_TUNNEL_TOKEN`（或 `secret1`）与 `SKY_ADMIN_PASSWORD`，并将你的域名指向 `http://127.0.0.1:29133`。存档用 `SKY_ADMIN_PASSWORD` 加密保存为 Artifact，下次开服自动恢复。
- **反向代理配置**：将账号、控制台、`/account/ws` 与 `/room/ws` 全部指向同一个 Node.js 进程；WebSocket 路由勿缓存、勿重试、勿修改请求头（需转发 `X-Forwarded-For`、`x-user-id`、`x-session-token`、`X-Radio-Key`）。

```nginx
location = /room/ws {
    proxy_pass http://127.0.0.1:29133;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 20s;
    proxy_next_upstream off;
    proxy_cache off;
}
```

## 🔒 安全机制

- **邀请制准入**：游戏内关闭注册与本地游客登录，所有账号均由管理员在控制台创建。
- **防爆破锁定**：控制台连续输错 10 次密码锁定该 IP 15 分钟；玩家登录同一「用户名 + IP」连续输错 5 次或同 IP 累计输错 30 次均锁定 15 分钟。
- **实时凭证吊销**：改密码或删除账号会立即踢出在线房间连接并作废所有会话与入房令牌。

## ❤️ 好友与 📻 歌曲广播

- **好友系统**：控制台配对、星盘邀请码与地图内递蜡烛互通，好友默认解锁全部 75 项永久互动能力与最高信任等级。
- **歌曲广播**：进入 `/admin` → **歌曲广播**，填入所有玩家可直接访问的 HTTPS 音频直链（推荐 MP3，最大 64 MiB）与可选 UTF-8 `.lrc` 歌词（最大 48 KiB）即可发布。
  - 发布时锁定当前在线玩家，全部准备就绪后统一起播；开播前自动淡出背景音乐，结束或点击「停止」后自动恢复，不会影响玩家的本地音量设置。

## 🔄 更新游戏资源

游戏版本更新后，从新版安装包解出 `assets/Data/Resources/` 并重建解锁表与装备槽索引：

```bash
# 在包含 OutfitDefs.json 与 Constellations.json 的目录生成基础解锁表（需补回末尾 10 个内置名）
node -e "const r=f=>require('./'+f);require('fs').writeFileSync('unlocks.json',JSON.stringify([...new Set([...r('OutfitDefs.json').map(o=>o.name),...r('Constellations.json').map(o=>o.item_name)])]))"

# 在仓库根目录重建装备槽索引
node tools/re/outfit-slots.js /path/to/OutfitDefs.json > assets/outfit-slots.json
```

## 📚 文档

- [客户端改包指南](tools/client_patch/README.md)：一键工作流与本地打包说明
- [聊天传送地图表](docs/MAPS.md)：`/tp` 命令与完整地图/入口目录
- [调试代理](tools/debug_proxy/README.md)：转发并记录官方服务器通信（`npm run proxy`）
- [通信协议规范](docs/PROTOCOL.md)：服务端与改包客户端之间的完整通信约定
- [客户端修改技术说明](docs/CLIENT_PATCH.md)：本项目维护的所有客户端修改实现细节
- [官方客户端逆向分析](docs/CLIENT.md)：官方 0.35.6 客户端样本的逆向观察与偏移索引

## 📄 许可

客户端嵌入的 [Nebulove · 星念你](https://github.com/lingyicute/Nebulove) © 2026 lingyicute，按[字体专用许可](assets/nebulove/LICENSE)仅限符合条件的项目非商业集成，不可独立分发。

其余代码均以 [AGPL-3.0](LICENSE) 协议许可。
