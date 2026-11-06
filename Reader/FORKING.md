# Fork 重利用指南

> 想把此项目拿走自用？太好了！开源就是为了让你这么干的。这篇指南为你讲清一切。

## 30 秒结论

- **纯自用**：拷走 `index.html` + `fonts/`，改掉默认数据源 `BASE`，备好一站静态数据目录，HTTP 打开即可。无需构建、无后端。
- **改版后公开部署**：请遵守 AGPL，向远程使用者显著提供修改版源代码获取方式（例如放出你的 fork 仓库链接）。
- **若保留我的 Nebulove 字体，则只能非商业使用**：它是单独授权的字体，只允许在本项目或其 fork 里内嵌非商业使用；商用或拿去别的项目，请删除/替换它或先联系我取得授权。

---

## 1. 你拿走的是什么

| 路径 | 是什么 |
|---|---|
| `index.html` | 单文件阅读器本体（HTML/CSS/JS 内联，约 1171 行，无第三方 JS 依赖、无构建步骤） |
| `fonts/` | 四种阅读字体切片（woff2 + 各自 `manifest.json` 与 `LICENSE.txt`），运行时从阅读器同源路径下载并缓存 |
| `scripts/build-fonts.mjs` | 重新生成 `fonts/` 的脚本（Node，从 npm 包取思源/霞鹜、从我的发布仓库原样取 Nebulove） |
| `LICENSE` | GNU AGPL-3.0 |

注意区分：默认书本数据不在本仓库中，而是在
[lingyicute/Bookshelf](https://github.com/lingyicute/Bookshelf)，线上经 CDN 挂在默认数据源
`https://bookdata.92li.uk`。阅读器本体与数据是分开的两层，替换数据不需要动阅读器代码
（除了改默认 `BASE`，见下）。

---

## 2. 数据契约：喂给阅读器的数据长什么样

### 2.1 数据入口 `BASE`

```js
const BASE = (new URLSearchParams(location.search).get('base')
  || 'https://bookdata.92li.uk').replace(/\/+$/, '');
```

- 默认读我的数据站；用 `?base=https://你的数据站` 可临时覆盖，尾部斜杠会自动去掉。
- **自用第一步就是改掉它**：把默认值换成你的数据目录。

### 2.2 书架清单 `list.json`

`GET {BASE}/list.json`，顶层可为 `{"books":[...]}` 或直接一个数组。最小可用样例：

```json
{
  "books": [
    {
      "title": "测试书",
      "authors": "作者",
      "dir": "测试书 - 作者",
      "cover": "cover.jpg",
      "description": "一句话简介",
      "chapters": [
        { "file": "01.第一章.md", "title": "第一章" },
        { "file": "02.第二章.txt" }
      ]
    }
  ]
}
```

字段说明（代码 `normBook` / `listOf`，`index.html:493` 起，兼容别名）：

| 字段 | 必填 | 说明与兜底 |
|---|---|---|
| `title` | （事实上）必填 | 书名；也可用别名 `name`；都没有时显示「未命名」 |
| `authors` | 否 | 字符串，或字符串数组（以 ` / ` 拼接）；别名 `author`；缺省显示「佚名」，详情页与搜索都读它 |
| `dir` | （事实上）必填 | 书在数据站下的目录名（相对 `BASE` 的一段路径）；别名 `path`；缺省拼 `${title} - ${authors}`。**进度、缓存、路由都以 `dir` 为键，改名等于另起一本** |
| `cover` | 否 | 相对书目录的文件名（如 `cover.jpg`）或以 `http(s)://` 开头的绝对地址；缺失或加载失败时依次兜底 `cover.jpg` / `.jpeg` / `.png` / `.webp`；全失败显示书名首字占位封面 |
| `description` | 否 | 简介；别名 `desc`、`summary` |
| `chapters` | 否 | 章节数组，元素为文件名（`"01.池塘.md"`）或 `{file, title}` 对象，`title` 缺省时从文件名推导 |

### 2.3 章节目录：三种来源，一条优先级

`loadChapters`（`index.html:535`）按序尝试，成功即停：

1. 该书在 `list.json` 里内嵌的 `chapters`；
2. `GET {BASE}/{dir}/chapters.json`，依次再试 `index.json`、`toc.json`——
   每个可为数组或 `{"chapters":[...]}`，非空才算数；
3. `GET {BASE}/{dir}/`：返回 HTML 时，扫页面 `href="*.md|markdown|txt"` 的文件名
   （静态目录页的兜底兼容）；
4. 浏览器本地缓存 `bs.ch.<dir>`（离线兜底）。

之后只保留扩展名 `.md` / `.markdown` / `.txt` 且有 `file` 的条目。

**文件名约定**（`parseChapterName` / `buildChapters`）：

- `01.池塘.md`、`02-信纸.md`、`3 雨夜.txt` 这类数字开头：数字即章号
  （`num`），其余部分是标题（如 `池塘`）；显式 `title` 字段优先；
- **仅当全部章节都以数字开头时**才按数字序排序，否则保持清单原顺序——
  所以推荐统一加数字前缀；
- 正文首行若是 `# 一级标题` 且前面没有正文，它会被当作章节标题展示，
  不再重复出现在正文开头。

### 2.4 章节正文：`.md` / `.txt`，轻量 Markdown 子集

`GET {BASE}/{dir}/{file}` 按文本读取（请存 UTF-8），用内置轻量渲染器
（`index.html:603`）处理。`.txt` 与 `.md` 走同一路径，
纯文本小说可直接放。

支持：段落分段、`#` 标题（正文里封顶 h4）、`>` 引用、`---` 分隔线、
`**粗体**`、`*斜体*`、`~~删除线~~`、`` `行内代码` ``、
`![alt](src)` 图片、`[文字](https://…)` 链接。HTML 源码会被转义，不执行。

不支持：列表、表格、代码围栏等完整 Markdown 扩展（会变普通段落）。

> 重点：**不支持 EPUB / PDF / MOBI / DOCX。**
> 想读这类书，请先在本地切成「一章一文件」的 `.md`/`.txt`，
> 再放进书目录并写进 `list.json`。

正文图片说明：`http(s)` 与 `data:image` 可直接引用；相对路径按**书目录**
解析（不是章节所在子目录）；指向 `lingyicute/Bookshelf` 的 GitHub/raw 链接
会被自动改写为 `BASE` 地址，正文里照常贴仓库链接亦可。

### 2.5 图片与字体资源是另一路

- 封面取色（跟随封面换主题色）需数据站允许跨域读图，失败则静默忽略，不影响阅读；
- 字体不走 `BASE`，走**阅读器页面同目录** `fonts/{字体目录}/`，
  先读该目录的 `manifest.json`：`{id, name, family, size, files:[{f, s, r?}]}`，
  再按清单下载 woff2 切片并按 `r`（unicode-range）注册。
  只部署 `index.html` 不带 `fonts/` 时字体会失败并回落到系统字体，不影响看书。
  要换字体或重新子集化，跑 `node scripts/build-fonts.mjs`（它会清掉并重建 `fonts/`）。

### 2.6 接口一览

```text
GET {BASE}/list.json
GET {BASE}/{dir}/chapters.json | index.json | toc.json   （可选，目录来源 2）
GET {BASE}/{dir}/                                       （可选，目录来源 3，HTML 列表页）
GET {BASE}/{dir}/{章节文件.md|.markdown|.txt}
GET {BASE}/{dir}/{cover.jpg|.jpeg|.png|.webp}           （或 list.json 里 cover 指定的地址）
GET {页面同源}/fonts/{字体目录}/manifest.json + *.woff2
```

开发小抄：阅读进度与设置只存本机，键名是 `bs.settings`、`bs.progress`
（`{[dir]: {ch, y, t, total}}`）、`bs.list`、`bs.ch.<dir>`，字体缓存是
Cache Storage 的 `reader-fonts-v1`。路由是 Hash：`#/` 书架、
`#/b/<dir>` 详情、`#/r/<dir>/<章索引（0 起）>` 阅读页。改键名或改 `dir` 规则，
老读者的进度会“断档”，改之前请三思。

---

## 3. 部署方式

### 方式 A（推荐）：同源单站，零跨域

```text
你的站点/
├── index.html        # 已改好默认 BASE，例如 './data'
├── fonts/            # 连同各 LICENSE.txt 与 manifest.json 一起拷
└── data/
    ├── list.json
    └── 书名 - 作者/
        ├── cover.jpg
        ├── 01.第一章.md
        └── 02.第二章.txt
```

任意静态空间（对象存储、Pages、普通 nginx 等）丢上去，`http(s)` 打开；
若 `BASE` 留空字符串，请求会变成根路径 `/list.json`，只适合数据就在站点根的情况。
双击 `file://` 打开浏览器会限制 `fetch` 字体与数据，请勿用此方式自测。

### 方式 B：数据与阅读器分站

书籍单独放一个静态数据站，阅读器用 `?base=https://数据站` 打开（或改默认值）。
此时数据站必须对阅读器域名返回 CORS 头（至少 `Access-Control-Allow-Origin`），
否则 `list.json`、章节文本、封面取色都会被浏览器拦下。同源（方式 A）则无此问题。

### 自动生成 `list.json`（可选）

数据仓库 [Bookshelf](https://github.com/lingyicute/Bookshelf) 的
`scripts/build-list.mjs` 已实现一版：扫描「`书名 - 作者/`」目录、按中文数字序整理
`.md/.markdown/.txt`、自动识别 `cover.*`、解析数字前缀为标题，
并保留旧 `list.json` 里的手写字段（如 `description`）；其 GitHub Actions
在每次推送后自动重跑并回提 `list.json`。自建数据仓时可照抄思路，
也可按第 2 节契约自己写生成器——阅读器不关心 `list.json` 是谁生成的。

---

## 4. 许可

### 代码：GNU AGPL-3.0

`LICENSE` 全文 + README 声明。常见场景对照：

| 场景 | 义务要点 |
|---|---|
| 本机自用、不分发 | 基本无额外义务；保留 `LICENSE` 与来源声明是好习惯 |
| 公开部署**未修改**版 | 保留版权/许可证通知，附 `LICENSE` |
| 公开部署**修改**版（网络服务） | AGPL §13：在界面显著位置提供获取修改版源代码的机会（如放出你的 fork 链接），且整包仍以 AGPL 发布 |
| 分发拷贝（传给别人一份） | §4/§5/§6：保留通知、修改处留痕并注明日期、提供对应源代码、不再附加额外限制 |
| 商用售卖拷贝 | AGPL 本身允许收费分发与收费支持，但仍须履行上述开源义务；且不得用它绕过下条 Nebulove 的限制 |

### 字体：三 OFL + 一特殊授权

| 字体 | 协议 | 重利用要点 |
|---|---|---|
| 思源黑体 Noto Sans SC | SIL OFL 1.1 | 可嵌可商用；再分发须带版权与许可证文本；改版须改名；不得单独售卖字体 |
| 思源宋体 Noto Serif SC | SIL OFL 1.1 | 同上 |
| 霞鹜文楷 LXGW WenKai Screen | SIL OFL 1.1 | 同上 |
| **Nebulove · 星念你** | **Project Embedding Permission v1.0（非商业）** | 见下条单独说明 |

**Nebulove**（`fonts/nebulove/LICENSE.txt`，© 2026 lingyicute）：

- 只允许作为**本项目或其 fork/修改版的内嵌部分**非商业使用（个人、教育、研究、非营利）；
- 禁止单独分发字体、用于无关项目、以及一切商业使用（含付费访问、付费托管、广告/赞助变现的部署）；
- 须保留指向 [github.com/lingyicute/Nebulove](https://github.com/lingyicute/Nebulove)
  或 [nebulove.92li.uk](https://nebulove.92li.uk) 的来源引用与原声明；
- 若对 Nebulove 做子集化，源仓库须保留实施子集化所用的脚本；
- 商业使用或移植到其他项目：先取得书面许可，或删掉 `fonts/nebulove/`
  及设置中 Nebulove 选项——其余代码的 AGPL 授权不受影响。

### 书籍内容：不在授权范围

阅读器 AGPL 只覆盖代码，不覆盖你放上去的小说与封面。

---

## 5. 发布你的 fork 前检查清单

- [ ] 保留 `LICENSE`、各字体 `LICENSE.txt`、`index.html` 顶部注释；
- [ ] 修改处留痕并注明日期；若已改版公开部署，界面显著位置放源码获取链接；
- [ ] 默认 `BASE` 已换成自己的数据站（或准备固定用 `?base=`），
      并确认异源时数据站 CORS 可用；
- [ ] Nebulove：非商业 fork 保留则来源引用齐全；商用/他用则已删除或获授权；
- [ ] `fonts/` 三件套齐全（`manifest.json` 与 woff2 一致），或明确接受回落系统字体；
- [ ] `list.json` 可达、章节文件为 UTF-8、各书 `dir` 稳定不改名；
- [ ] 用 `http(s)` 实测一遍：书架 → 详情 → 阅读 → 续读恢复进度。

## 6. 常见坑

- **打开还是默认的书**：没改 `BASE`，或站点有旧缓存。改相对数据目录时注意
  页面实际路径（`./data` 是相对页面位置，不是站点根）。
- **跨域读不到数据**：阅读器与数据站不同源时，数据站要给 `Access-Control-Allow-Origin`；
  封面取色失败通常也是它，但只影响取色、不影响看书。
- **章节乱序**：只有全部以数字开头才自动按数字序排序；混着非数字文件时按清单顺序。
- **中文文本乱码**：多半是 GBK 编码的 `.txt`，转成 UTF-8 再放。
- **改了 `dir` 后进度没了**：进度按 `dir` 存本地，数据目录改名即新书。
- **正文少了第一行标题**：开篇 `# 一级标题` 被当作章节标题用了，属预期行为。

---

如果遇到问题，欢迎来提 issue 或 PR！📚
