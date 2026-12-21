# 调试代理

### 透明转发并记录官方服务器流量，抓包对照一行搞定。

代替 `server.js` 挂在 TCP `29133`，将客户端发出的 HTTP 与 WebSocket 请求原样转发到官方服务器并记录为 JSON Lines 日志。零第三方依赖，只需要 **Node.js 22+**。

```text
手机客户端 ──443──▶ 反代 / Tunnel ──▶ 本代理 :29133 ──TLS 443──▶ 官方服务器
                                            │
                                            └─▶ logs/debug-proxy.jsonl + 控制台
```

## 🚀 快速开始

```bash
# 1. 先停掉 server.js（两者共用 29133 端口）
# 2. 启动调试代理（默认对令牌与密码脱敏）
npm run proxy

# 如需记录完整明文请求与响应：
DEBUG_PROXY_REDACT=0 npm run proxy
```

实时查看日志：

```bash
tail -f logs/debug-proxy.jsonl | jq -c .
```

抓包结束后关闭代理，重新运行 `npm start` 即可切回私服。

## ⚙️ 配置

全部通过环境变量设置：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SKY_PORT` | `29133` | 监听端口 |
| `SKY_TLS_CERT`、`SKY_TLS_KEY` | 无 | 证书和私钥路径；设置后直接提供 HTTPS |
| `DEBUG_PROXY_BIND` | `127.0.0.1` | 监听地址；需从其他机器直连时设为 `0.0.0.0` |
| `DEBUG_PROXY_UPSTREAM` | `https://live.radiance.thatgamecompany.com` | 上游目标地址 |
| `DEBUG_PROXY_LOG` | `logs/debug-proxy.jsonl` | 日志输出路径；设为 `off` 时仅打印到控制台 |
| `DEBUG_PROXY_BODY_MAX` | `262144` | 单条 body 最多记录字节数（上限 32 MiB） |
| `DEBUG_PROXY_VERBOSE` | 关闭 | 设为 `1` 时在控制台打印完整请求/响应头与 body |
| `DEBUG_PROXY_REDACT` | 开启 | 默认把字符串、密码、令牌、Cookie 等脱敏为 `<redacted>`；设为 `0` 记录明文 |
| `DEBUG_PROXY_INSECURE` | 关闭 | 设为 `1` 时跳过上游证书校验（仅用于自签名测试环境） |

## 🔍 代理行为与常用检索

- **自动改写路由头**：将 `Host` 与 TLS SNI 改写为上游域名，剔除反代/CDN 附加头，并把响应头中的 `Location`、`Set-Cookie` 域名改回客户端访问域名。
- **WebSocket 透传**：移除 `Sec-WebSocket-Extensions` 避免压缩干扰，升级后双向原样记录并转发。
- **自动解压正文**：记录日志时自动解压 gzip / deflate / br（文本存 `text`，二进制存 `base64`）。

常用 `jq` 排查命令：

```bash
# 列出所有 HTTP 请求摘要
jq -r 'select(.type=="http") | "\(.id)\t\(.method)\t\(.url)\t\(.status)\t\(.ms)ms"' logs/debug-proxy.jsonl

# 查看指定接口的请求与响应 JSON（需开启 DEBUG_PROXY_REDACT=0）
jq 'select(.type=="http" and (.url|startswith("/account/auth/login"))) | {req: (.req.text|fromjson?), res: (.res.text|fromjson?)}' logs/debug-proxy.jsonl

# 过滤出错或非 HTTP 连接
jq -c 'select(.error or (.type=="tcp_unparsed"))' logs/debug-proxy.jsonl
```

## ⚠️ 注意事项

- 代理本身无认证保护，抓包完成后请及时停止。
- 开启 `DEBUG_PROXY_REDACT=0` 后日志包含明文密码、会话令牌与设备密钥，切勿公开分享（`logs/` 已列入 `.gitignore`）。
