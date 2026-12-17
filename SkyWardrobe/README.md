# Sky 衣橱

在浏览器里给光崽试衣服：9 个分类、900 多件衣物，随便点，立刻穿上，还带换装动作和音效。纯静态站点，不需要后端。

## 怎么跑

需要 Node 20.19+（或 22.12+），Vite 8 的最低要求。

```bash
npm install
npm run assets     # 转换资源（首次、或 raw/ 有改动时）
npm run dev        # 开发服务器
npm run build      # 转换资源 + 打包，产物在 dist/
npm run preview    # 本地预览 dist/
```

`npm run assets` 会把 `raw/` 里的游戏原始数据转成 `public/assets/`（约 8 秒）。这个目录不进 git，每次构建重新生成。

## 部署

`dist/` 整个丢到任何静态托管上就行，所有路径都是相对的，放子目录也没问题。

缓存头很重要（Netlify / Cloudflare Pages 已经带了 `_headers`）。nginx 的话：

```nginx
location ~ ^/(assets/(m|t|a)/|app/) { add_header Cache-Control "public, max-age=31536000, immutable"; }
location ~ ^/assets/(i|sfx)/        { add_header Cache-Control "public, max-age=604800"; }
location = /assets/catalog.json     { add_header Cache-Control "no-cache"; }
location = /sw.js                   { add_header Cache-Control "no-cache"; }
gzip on; gzip_types application/json application/octet-stream image/svg+xml;
```

网格文件（`.skm`）是未压缩的二进制，gzip 之后大约只有一半，记得开压缩。

## 目录结构

```
raw/                  游戏原始数据（.mesh / .ktx / .animpack / outfitdefs.json / 图标 / 音效）
tools/
  build-assets.mjs    资源流水线入口
  lib/mesh-reader.mjs .mesh 解析（只支持 0x20，数据集里全是这个版本）
  lib/ktx.mjs         ETC2 / ASTC 软解码，只在构建时用
  lib/animpack.mjs    .animpack 解码 + 骨矩阵烘焙
  lib/skm.mjs         .skm 格式定义和写入
  lib/material-fx.mjs 按 shader / 物品名推导发光、透明、飘动参数
src/
  main.js             启动与各模块的接线
  config.js           分类、环境光预设等运行时常量
  viewer.js           渲染器、相机、按需渲染循环、自动降档
  character.js        槽位管理、部件加载与复用、换装动作
  materials.js        材质缓存
  shader.js           角色着色器
  anim.js             动画播放（骨骼纹理 + data.set）
  assets.js           加载与缓存（Worker、几何体 LRU、悬停预取）
  asset-worker.js     下载与图片解码（asset-io.js 是 Worker / 主线程共用的读取函数）
  postfx.js           泛光
  ui.js / light-panel.js / sfx.js
  export/             OBJ / GLB / PMX 导出（点击导出时才加载）
public/sw.js          Service Worker
```

## 资源格式备忘

- `assets/m/*.skm`：`SKM1` + 头部 JSON + 对齐的数据段，格式写在 `tools/lib/skm.mjs` 开头。
- `assets/a/poses.*.bin`、`acts.*.bin`：`Float32[帧][骨槽][16]`，最后一个骨槽是单位矩阵，给「游戏里有、动画骨架里没有」的骨骼用。
- `assets/catalog.json`：物品表。材质参数（发光/透明/飘动）、穿戴偏移、动画区间都已经算好写在里面。
- 文件名里的 8 位十六进制是内容哈希。

## 许可

代码：AGPL-3.0（见 `LICENSE`）。

`raw/` 里的模型、贴图、图标和音效是游戏原始资源，版权归 thatgamecompany 所有，**不在** AGPL 授权范围内，仅供学习交流，不得用于商业用途。本项目是粉丝作品，与 thatgamecompany 没有任何关联。
