# 🧰 在线工具箱

一个**纯前端、零广告、无追踪**的在线工具网站，直接部署在 GitHub Pages 上。

所有计算都在浏览器本地完成 —— 图片和 JSON 数据不会上传到任何服务器。

> 按 `Ctrl` / `⌘` + `K` 打开**命令面板**，可搜索并跳转到任意工具。

![首页](test/shots/01-home.png)

## 🏠 首页导航

首页不只是把工具堆成一列，而是提供三种找工具的方式：

- **搜索框**：输入关键字即时过滤，支持工具名、描述、关键词与分类名（命中后自动切回「全部」，保证搜索覆盖所有工具）
- **分类筛选**：16 个工具按 **文本与数据 / 图片处理 / 音视频 / 开发调试 / 设计与安全** 五类分组，每个分类按钮带工具数量
- **常用入口**：顶部一行快捷 chip，直达高频工具（JSON、图片压缩、格式转换、时间格式化、文本对比、正则）

工具清单集中在 `assets/js/tools.js` 一处维护，首页分组、搜索和命令面板共用同一份数据，不会出现"首页有但命令面板搜不到"的情况。

## 🧭 顶部导航

导航栏不再平铺 16 个入口，只保留 4 个高频工具（JSON 格式化、图片压缩、时间格式化、正则测试）和「关于」，其余工具收进 **「更多」下拉菜单**，按分类分组展示：

- 菜单内容在页面加载时构建一次，切换只是显隐，不会重复渲染
- 点击外部 / `Esc` 关闭，菜单内支持 `↑` `↓` 移动焦点、`Enter` 打开
- 当前所在工具会在菜单内高亮（`#` 路由变化时同步）
- 移动端（≤720px）下拉菜单在抽屉内平铺展开，不做浮层

## ✨ 功能

| 工具 | 说明 |
|------|------|
| 📋 [JSON 格式化](index.html#/json) | 格式化 / 压缩 / 校验，错误定位到行列，树形视图，路径查询（如 `$.a.b[0].c`），统计与类型分布 |
| 🗜️ [图片压缩](index.html#/image) | 批量压缩，输出 WebP / JPEG / PNG，可指定目标体积（自动二分调质）与最大尺寸 |
| 🔄 [格式转换](index.html#/convert) | PNG ⇄ WebP ⇄ JPEG 互转，保留透明通道，转换前后体积对比 |
| 🎞️ [GIF 制作](index.html#/gif) | 多张图片合成动画 GIF，自研 GIF89a 编码器，可调帧延时、颜色数与尺寸压缩体积 |
| 🕒 [时间格式化](index.html#/datetime) | 时间转 UTC / ISO 8601 / RFC / Unix 时间戳，多时区对照，自定义格式串，时间差计算 |
| 🔍 [文本差异对比](index.html#/diff) | 两段文本并排 / Unified Diff 对比，字符级高亮，忽略空白，导出 `.diff` |
| 🔐 [密码生成器](index.html#/password) | 本地生成高强度密码，可控字符集与长度，熵值与破解时间估算，弱口令检测，批量生成 |
| 🎨 [颜色工具](index.html#/color) | HEX / RGB / HSL / CMYK 互转，明度阶梯与配色方案，WCAG 对比度检查 |
| 🔗 [URL 解析](index.html#/url) | URL 结构拆解（协议 / 主机 / 路径 / 锚点 / 认证信息），查询参数表可编辑并即时重拼，编码类型自动识别 |
| 📊 [CSV ⇄ JSON](index.html#/csv) | 表格数据互转，自动识别分隔符，类型自动推断（数字 / 布尔 / null），可下载 |
| 🔣 [编码转换](index.html#/encode) | Base64 / Base64 URL-safe / URL 百分号 / 十六进制 / HTML 实体互转，输入自动识别编码类型 |
| 🎯 [正则测试台](index.html#/regex) | 实时匹配高亮，捕获组列表，10 个常用模板，表达式逐段拆解，生成示例文本 |
| 🧽 [图片去水印](index.html#/watermark) | 框选水印区域后自动补片重建（多分辨率 patch match），可自动检测候选区域 |
| 🔡 [图片 ⇄ Base64](index.html#/image-base64) | 图片转 Base64 / Data URL / CSS / HTML 片段，或把 Base64 还原成图片，类型自动识别 |
| 🎵 [音频格式转换](index.html#/audio) | MP3 / WAV / OGG / FLAC / AAC 互转，可重采样、改单双声道；WAV / FLAC 由自研编码器写出，MP3 / AAC 由按需加载的 ffmpeg.wasm 引擎完成 |
| 📄 [Office 转 PDF](index.html#/office-doc) | Word / Excel / PowerPoint 转 PDF，保留标题层级、表格、列表、配色与中文；导出后文字可选可搜索，全程本地解析 |

### JSON 格式化

- 缩进可选：2 空格 / 4 空格 / Tab / 不缩进
- 错误提示定位到**具体行列**并用 `^` 标出出错位置，报错信息为中文
- **树形视图**：语法高亮，点击箭头展开 / 折叠
- **路径查询**：`$.user.roles[1]`、`$.a.b.c` 形式直接取值
- 统计面板：体积、字符数、行数、键数量、数组 / 对象数、最大深度、根类型
- 类型分布：字符串 / 数字 / 布尔 / null / 对象 / 数组 各有多少个
- 快捷键 `Ctrl` / `Cmd` + `Enter` 格式化

### 图片压缩

- **批量**处理，支持拖拽多文件
- 输出格式：WebP（推荐）/ JPEG / PNG
- **目标体积**模式：设定每张图的 KB 上限，自动二分搜索质量参数逼近目标
- **最大宽高**限制：超出时等比缩小（不会放大小图）
- 逐张显示压缩前后体积与节省百分比，可单独或批量下载

实测：1400×1000 的 PNG **3.37 MB → 132 KB（省 96%）**，画质 MAE 4.11。

### 格式转换

- PNG → WebP、WebP → PNG、JPEG → WebP 等互转
- 批量处理，转换前后并排预览 + 体积对比
- PNG 保留透明通道（alpha 精确保留）

### GIF 制作

把多张图片合成一段动画 GIF，**完全在浏览器里完成**。

> 浏览器原生只能编码静态位图，动画 GIF 必须自己写字节 ——
> 所以这里实现了一个完整的 GIF89a 编码器（无任何第三方依赖）。

- **多图合成**：拖拽上传多张图片，可拖动排序，也可按名称排序 / 反向排序，顺序即播放顺序
- **帧延时**：50 / 100 / 200 / 500 / 1000 ms 或自定义，单位毫秒
- **压缩手段**（可组合）：
  - **颜色数**：256 → 16 色，体积可降到 1/3 左右（渐变丰富的图会看出色带）
  - **输出尺寸**：等比缩放，缩小尺寸是最有效的压缩方式
  - **帧间差分**：只编码与上一帧不同的矩形区域，显著减少数据量
- **尺寸不一致时**：等比缩放并留白（可自定义背景色），或拉伸铺满
- **循环次数**：无限 / 1 / 2 / 3 / 5 次
- 结果可直接预览动画并下载

编码器内部包含：中位切分（median cut）颜色量化、GIF 变长码 LZW 压缩、
帧间差分与矩形裁剪、Netscape 2.0 循环扩展块。

### 时间格式化

- **输入任意时间**：ISO 字符串、`2026-11-24 15:45:04`、`2026/11/24`、Unix 秒 / 毫秒时间戳
- **常用格式一键复制**：ISO 8601（本地 & UTC）、RFC 7231 / HTTP、RFC 2822、中文可读日期、紧凑格式、Unix 时间戳（秒 / 毫秒）
- **多时区对照**：内置 14 个常用时区（UTC、上海、东京、伦敦、纽约……），显示各自 UTC 偏移与当地时间，夏令时标记 `DST`
- **自定义格式串**：`yyyy-MM-dd HH:mm:ss`、`yyyyMMddHHmmss`、`EEE, dd MMM yyyy HH:mm:ss` 等，支持 `Z` / `ZZ` 时区偏移、`X` / `x` 时间戳
- **时区自由切换**：时区下拉框可选任意 IANA 时区（`Intl.supportedValuesOf`），可搜索添加
- **时间差计算**：两个时间相差多少天 / 小时 / 分钟 / 秒
- **实时更新**：打开即显示当前时间，每秒刷新

### 文本差异对比

对比两段文本，找出行级与字符级差异 —— 纯前端实现的 LCS 差异算法。

- **并排视图**：左右两栏同步滚动，删除行标红、新增行标绿，右侧行号独立
- **字符级高亮**：修改过的行内部再逐字符标出差异（可关闭）
- **Unified Diff**：生成标准 `@@ -a,b +c,d @@` 补丁格式，可直接复制或下载 `.diff` 文件
- **忽略空白**：勾选后忽略行首尾空格与空行差异
- **统计面板**：新增 / 删除 / 修改 / 未变行数
- 一键**交换两边**、载入示例、清空

### 密码生成器

在浏览器里生成高强度密码 —— 密码不会离开你的设备。

- 使用 `crypto.getRandomValues` + **拒绝采样**，无取模偏差
- 字符集可控：小写 / 大写 / 数字 / 符号，可排除易混淆字符（`Il1O0o`）
- 长度 4–128，滑块与数字框双向同步
- **自定义字符集**：填写后**取代**内置符号集（可含中文等非 ASCII 字符）
- **每类字符至少各一个**（可关闭）
- **熵值与破解时间估算**：按 10¹¹ 次/秒 的离线爆破速度折算
- **弱口令检测**：识别重复串、连续序列（如 `123`）、常见弱口令片段、键盘走位
- **批量生成**并导出表格

### 颜色工具

- **多格式互转**：HEX / RGB / HSL / CMYK 一键复制（也支持 `#rgb`、`#rgba`、`rgb()`、`rgba()`、`hsl()`、`hsla()` 输入）
- **明度阶梯**：生成 9 档明度梯度，保持同一色相
- **配色方案**：类似色、互补色、三分色
- **WCAG 对比度检查**：前景 / 背景色对比度，AA / AAA 是否通过（区分普通与大号文本）
- 实时预览与**随机颜色 / 随机色板**生成

### URL 解析

把一个 URL 拆开看清楚里面到底有什么 —— 全程在浏览器里完成。

- **结构拆解**：协议、用户名 / 密码、主机名、端口、路径、查询串、锚点、origin
- **参数表**：每个查询参数一行，含编码前后的键值对照；**改任意一格，URL 立即重拼**
- **反向生成**：从协议 / 主机 / 路径 / 参数表拼出 URL
- **编码自动识别**：识别 Base64、URL 百分号编码、HTML 实体等并直接解码
- 兼容相对路径、IPv6 字面量（`[::1]`）、重复键、无值键

### CSV ⇄ JSON

- **双向转换**：CSV → JSON 与 JSON → CSV 两个标签页
- **分隔符自动识别**：逗号 / 制表符 / 分号 / 竖线，也能手动指定
- **表头模式**：第一行作为字段名；关闭时自动生成 `column1`、`column2`…
- **类型推断**：数字、布尔、`null` 自动识别，可关闭保持全部为字符串
- 引号转义、字段内换行、`""` 双写转义均正确处理
- 结果可复制或直接下载 `.json` / `.csv`

### 编码转换

- 支持 **Base64**、**Base64 URL-safe**、**URL 百分号编码**、**URL 编码（空格转 +）**、**十六进制**、**HTML 实体**
- 输入时**自动识别**编码类型并给出置信度，识别失败则按当前类型编码
- 十六进制与 Base64 输入非法时报中文错误，不抛异常
- 完整支持 UTF-8 与 Emoji（代理对）往返

### 正则测试台

- **实时匹配**：修改表达式立即重跑，匹配数量、耗时、正则长度实时统计
- **捕获组列表**：每个匹配的完整文本、各捕获组内容与起始位置
- **修饰符开关**：`g` `i` `m` `s` `u` `y` 一键切换
- **10 个常用模板**：邮箱、URL、手机号、IPv4、日期、十六进制颜色、空白、重复单词、中文、HTML 标签
- **表达式拆解**：把正则逐段翻译成人话（分组、量词、字符类、锚点、转义…）
- **生成示例文本**：按表达式造一条能匹配的样例串

### 图片去水印

框选图片上的水印区域，用周围的像素把它"抹掉"。

- **五种修复方式**：
  - **自动补片（默认，照片首选）**：把选区当成一个"洞"，在整张图里自动搜索与选区四周最相似的区域，把那块**真实画面**搬过来。纹理、边缘、渐变全都接得上，不会糊成一块色块
  - **边界扩散填充**：从选区边缘的真实像素逐层向内扩散，保留原来的明暗过渡，适合纯色或渐变背景
  - **邻域均值**：用周围的平均色填满，只在背景完全是纯色时用
  - **邻域中位数**：用周围像素的中位数填满，能压掉噪点，但细节会被抹平
  - **手动补片**：自己指定取样偏移，从别处搬一块过来
- **大图也不卡**：自动补片采用多分辨率搜索（先在缩略图上粗找，再逐层放大精修），3000×3000 的图约 0.1 秒
- **自动检测**：扫描与背景差异明显的连通区域，按"颜色统一性 × 密度"打分排序，给出候选水印框
- **框选**：在预览图上拖拽选择区域（鼠标 / 触摸都支持），`Esc` 清除
- **前后对比**：原图与结果并排，统计被修改的像素数与本次修复方式
- 结果可导出 PNG / JPEG / WebP

> 所有像素运算都在 `Canvas` 里完成，图片不会上传到任何服务器。

### 图片 ⇄ Base64

把图片转成可以直接贴进代码里的字符串，或者把字符串还原成图片。

- **图片 → Base64**：批量拖入图片，输出形式可选
  - 完整 Data URL：`data:image/png;base64,....`（可直接用于 `src`）
  - 纯 Base64：不含前缀的裸字符串
  - CSS 片段：`background-image: url("data:...")` 
  - HTML 片段：`<img src="data:..." alt="...">`
- **Base64 → 图片**：粘贴字符串即可还原成图片并预览
  - 同时接受完整 Data URL 和纯 Base64，换行与空格自动忽略
  - 兼容 URL-safe 变体（`-` / `_`），缺省 padding 也能补齐
  - 文件类型按**文件头魔数**识别（PNG / JPEG / GIF / WebP / BMP / AVIF / TIFF / ICO / SVG），不依赖字符串里的 MIME 声明
- 结果可一键复制，或导出成 `.txt` / 图片文件

> 全部在本机完成，图片不会上传。

### 音频格式转换

把 MP3 / WAV / OGG / FLAC 等音频互相转换，顺带调整采样率与声道数。

- **输出格式**：WAV、FLAC、MP3、AAC / M4A、OGG、WebM 音频
- **重采样**：8 kHz ~ 48 kHz 任选（保持原样亦可），降采样能明显减小体积
- **声道处理**：保持原样 / 转单声道 / 转立体声，多声道输入会先下混为双声道
- **自研编码器**：WAV（16-bit PCM）与 FLAC（无压缩子集）由页面自带的纯 JS 编码器直接写出，不依赖浏览器
- **压缩格式**：OGG / WebM 借助浏览器内置 `MediaRecorder` 重编码；MP3 / AAC 则由内置的 `ffmpeg.wasm` 引擎完成
- **按需加载引擎**：`ffmpeg.wasm` 核心约 31 MB（gzip 后约 10 MB），只有当你要输出 MP3 / AAC 时才点按钮下载，不影响其他功能的首屏速度
- **批量处理**：可一次拖入多个文件，逐个显示时长、采样率、声道与体积变化（↓ / ↑ 百分比）

> 解码用浏览器内置的 `Web Audio API`（`decodeAudioData`），音频数据不会离开本机。
> `ffmpeg.wasm` 同样完全在浏览器里跑，音频既不上传也不经过任何服务器。
>
> 提示：部分浏览器的 `decodeAudioData` 不接受 FLAC 输入，但 FLAC 输出文件本身是标准格式，可直接用播放器打开。
> 「保持原样」采样率时，浏览器会按自身默认采样率（Chrome 为 48 kHz）重采样后输出。
>
> 关于 Opus：当前随附的 `ffmpeg.wasm` 单线程内核在调用 `libopus` 编码器时会触发 wasm 内存越界，
> 因此暂不提供 Opus 输出。OGG（Vorbis）与 WebM（Opus）已可满足大部分场景。

> 提示：浏览器的 `MediaRecorder` 只在音频上下文处于「运行中」时才会真正产出数据。
> 如果你直接调用转换接口而没有先点击页面，录音可能得到空音频 —— 页面上的「开始转换」按钮
> 本身就是一次用户手势，会自动解锁，无需额外操作。

### 📄 Office 转 PDF

把 Word / Excel / PowerPoint 导出成 PDF —— **文件不会上传到任何服务器**。

> 浏览器原生只能打印网页，没法直接读 `.docx`。所以这里从零实现了
> 一条完整链路：**自研 ZIP 解包 + DEFLATE 解压 + XML 解析 → 还原文档结构 → 排版成 HTML → 浏览器原生打印成 PDF**。

- **支持格式**：`.docx` / `.xlsx` / `.pptx`（以及 `.docm` / `.xlsm` / `.pptm`）
- **Word**：标题层级、段落对齐、缩进、加粗 / 斜体 / 下划线 / 删除线、上下标、文字颜色与高亮、字号字体、有序 / 无序列表（自动编号）、表格（合并单元格、边框、底色）、内嵌图片
- **Excel**：多工作表、工作表名、表头行、列宽行高、合并单元格、单元格对齐、数字格式（日期 / 百分比 / 千分位 / 货币 / 负数括号）
- **PowerPoint**：逐页排版、标题与正文占位符、文本框、项目符号列表、图片、形状填充与描边；继承版式与母版的几何位置
- **PDF 是「矢量文本」**：导出后文字可以选中、可以搜索、可以复制，不是截图 —— 中日韩文字也不会乱码
- **页面设置**：Word 按文档自身的纸张尺寸与页边距；Excel 横向；PowerPoint 按幻灯片宽高比自动选横向 / 纵向
- **预览 + 导出**：先在页面内预览排版效果，确认无误再点「导出 PDF」

> **为什么不用 jsPDF / html2canvas？**
> jsPDF 内置的 14 种标准字体只覆盖 ASCII，中文必须额外嵌入几 MB 的字体文件；
> html2canvas 走的是位图截图，导出的 PDF 是图片，文字既不能选也不能搜。
> 浏览器原生打印天然输出矢量文本，零依赖、零体积，中文交给系统字体即可。
>
> **提示**：旧版二进制格式（`.doc` / `.xls` / `.ppt`）暂不支持，请先在 Office 或 WPS / LibreOffice 里另存为新版格式。

### ⌨️ 命令面板

按 `Ctrl` / `⌘` + `K` 打开，快速跳转到任意工具。

- 输入关键字即时过滤，匹配工具名与描述
- `↑` `↓` 或 `Tab` 切换，`Enter` 打开，`Esc` 关闭
- 桌面端与移动端都可用（导航栏右侧也有按钮）

## 🚀 部署到 GitHub Pages

本项目是**纯静态文件，没有构建步骤**。

### 方式一：GitHub Actions 自动部署（推荐）

仓库已附带 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)，推送即自动部署。

启用步骤：

1. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
2. 直接 push 触发 workflow，或在 **Actions** 面板手动运行 `Deploy to GitHub Pages`。

工作流会把 `index.html`、`assets/`、`.nojekyll`（以及 `CNAME`，若存在）收集到
`_site/` 再发布 —— 不会把 `node_modules/` 和测试代码带上去。

工作流分为两个 job：`build` 负责收集文件并上传 `github-pages` 产物，
`deploy` 通过 `needs: build` 依赖它并执行发布。

> **为什么必须拆成两个 job**：`actions/deploy-pages` 是通过 artifact 元数据接口
> 按「当前 workflow run」查找名为 `github-pages` 的产物的。上传与部署写在同一个
> job 时，刚上传的产物可能还没对该接口可见，部署就会失败并报
> `No artifacts named "github-pages" were found for this workflow run`。
> 拆开并用 `needs:` 建立依赖后，部署开始时产物已经可见 ——
> 这也是 GitHub 官方 Pages 模板的做法。
>
> `npm run test:actions` 会校验这个结构，避免以后改动时不小心改回单 job。

站点地址为 `https://<你的用户名>.github.io/<仓库名>/`。

### 方式二：直接从分支部署

1. **Settings → Pages → Build and deployment → Source** 选 `Deploy from a branch`，
   分支 `main`，目录 `/ (root)`。
2. 保存后等待一两分钟即可。

> 仓库根目录下的 `.nojekyll` 会让 GitHub Pages 跳过 Jekyll 处理，
> 确保 `assets/` 目录原样发布。

### 自定义域名

在 **Settings → Pages → Custom domain** 填入域名，
并在域名服务商处添加指向 `<用户名>.github.io` 的 CNAME 记录。
也可以在仓库根目录放一个 `CNAME` 文件记录域名（部署时会一并带上）。

## 💻 本地预览

任意静态服务器都可以：

```bash
npm start          # npx serve . -l 8080
# 或
npm run serve      # python -m http.server 8080
```

然后打开 `http://localhost:8080`。

> 直接双击 `index.html` 用 `file://` 打开也能用，但建议用静态服务器以获得一致的浏览器行为。

## 🧪 测试

```bash
npm install        # 安装测试依赖（jsdom / sharp）
npm test           # 全部测试
```

| 命令 | 说明 |
|------|------|
| `npm run test:dom` | 518 项 DOM 集成测试 —— 在 jsdom 中加载真实页面并驱动真实代码 |
| `npm run test:encode` | 18 项真实编解码测试 —— 用 sharp 生成/校验真实 PNG/WebP/JPEG 字节 |
| `npm run test:gif` | 47 项 GIF 编码测试 —— 用 sharp（libgif）校验自研 GIF89a 编码器输出的真实字节 |
| `npm run test:audio` | 55 项音频核心字节级测试 —— 自研 WAV / FLAC 编码器输出真实字节校验 |
| `npm run test:office` | 53 项 Office 转 PDF 测试 —— ZIP / DEFLATE / XML 解码与三种文档的解析、排版、渲染、MCP 接口 |
| `npm run test:mcp` | 51 项 MCP 协议测试 —— 真实 Client↔Server 握手后逐个调用 27 个工具 |
| `npm run test:browser` | 71 项真实浏览器测试 —— 需要先启动无头 Edge（见下） |
| `npm run test:actions` | 校验 workflow 用到的 GitHub Action 均不依赖 Node.js 20，并检查 build/deploy 是否拆成了两个 job |
| `npm run shots` | 截图各页面到 `test/shots/` |

> `test:actions` 会拉取每个 action 的 `action.yml` 读取 `runs.using` 字段，
> 对 composite 动作还会递归检查其内部依赖。GitHub 已于 2025-09-19 弃用
> Actions runner 上的 Node.js 20，用它可以在升级 action 版本时避免遗漏。

浏览器测试需要一个开启调试端口的 Edge：

```powershell
$d = Join-Path $env:TEMP "cdp"
Start-Process "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" `
  -ArgumentList "--headless=new","--remote-debugging-port=9350","--user-data-dir=$d",`
                "--no-first-run","--disable-gpu","--no-sandbox","about:blank" -WindowStyle Hidden
$env:CDP_PORT = 9350
npm run test:browser
```

## 🤖 MCP 服务器（让 AI 直接调用）

本站同时是一个 **MCP（Model Context Protocol）服务器** —— 27 个工具可以直接被 AI 调用，
不用 AI 自己再写一遍 Base64 编码、CSV 解析、GIF 编码、时区换算、Office 文档解析。

**核心逻辑零复制**：MCP 服务器直接加载网站自己的 `assets/js/*-core.js`，
网站改了 AI 拿到的行为同步就变。

```bash
npm install
npm run mcp        # 启动 stdio 服务器
```

客户端配置：

```json
{
  "mcpServers": {
    "online-tools": {
      "command": "node",
      "args": ["C:/你的路径/onlineTools/mcp/server.js"]
    }
  }
}
```

| 工具 | 说明 |
|------|------|
| `json_format` / `json_query` | JSON 校验、格式化、统计、路径取值 |
| `csv_to_json` / `json_to_csv` | CSV ⇄ JSON |
| `encode` / `decode` / `detect_encoding` | Base64 / URL / Hex / HTML 实体 |
| `url_parse` / `url_build` | URL 拆解与拼装 |
| `datetime_convert` / `datetime_diff` | 时间格式化、时区换算、时间差 |
| `diff_text` | 文本差异对比 + Unified Diff |
| `regex_test` / `regex_explain` | 正则匹配与表达式拆解 |
| `color_convert` / `color_contrast` / `color_palette` | 颜色互转、WCAG 对比度、配色方案 |
| `password_generate` / `password_check` | 密码生成与弱口令检测 |
| `image_convert` / `image_compress` / `image_gif` / `image_watermark` | 图片转换、压缩、GIF 合成、去水印 |
| `image_to_base64` / `base64_to_image` | 图片 ⇄ Base64 / Data URL 互转 |
| `office_inspect` / `office_to_html` | 读取 Word / Excel / PowerPoint 内容摘要，或渲染成可打印 HTML |

不接客户端也能直接试：

```bash
npm run mcp:inspect -- color_convert '{"color":"#ff8800"}'
```

📖 详见 [`mcp/README.md`](mcp/README.md)。

## 📁 项目结构

```
.
├── index.html                    页面骨架
├── .nojekyll                     让 GitHub Pages 跳过 Jekyll
├── .github/workflows/deploy.yml  GitHub Actions 自动部署
├── assets/
│   ├── css/style.css             全部样式（深色主题）
│   └── js/
│       ├── util.js               通用工具函数（字节格式化、下载、剪贴板等）
│       ├── tools.js              工具注册表（唯一数据源：分类 / 关键词 / 搜索）
│       ├── nav-menu.js           顶部导航「更多」下拉菜单（按分类列出工具）
│       ├── home.js               首页（分类导航 + 搜索 + 常用入口）
│       ├── about.js              关于页
│       ├── json.js               JSON 格式化工具
│       ├── image-core.js         图片处理核心（Canvas 编码 / 目标体积二分）
│       ├── image.js              图片压缩工具
│       ├── image-base64-core.js  图片 ⇄ Base64 核心（魔数嗅探 / Base64 编解码 / Data URL）
│       ├── image-base64.js       图片 ⇄ Base64 工具
│       ├── convert.js            格式转换工具
│       ├── gif-core.js           GIF89a 编码核心（量化 / LZW / 帧间差分）
│       ├── gif.js                GIF 制作工具
│       ├── datetime-core.js      时间格式化核心（解析 / 时区换算 / 格式串）
│       ├── datetime.js           时间格式化工具
│       ├── diff-core.js          文本差异核心（LCS 行级 / 字符级 / Unified Diff）
│       ├── diff.js               文本差异对比工具
│       ├── password-core.js      密码生成核心（拒绝采样 / 熵值 / 弱模式检测）
│       ├── password.js           密码生成器
│       ├── color-core.js         颜色转换核心（格式互转 / WCAG / 配色方案）
│       ├── color.js              颜色工具
│       ├── url-core.js           URL 解析核心（结构拆解 / 参数表 / 编码识别）
│       ├── url.js                URL 解析工具
│       ├── csv-core.js           CSV ⇄ JSON 转换核心（分隔符识别 / 类型推断）
│       ├── csv.js                CSV ⇄ JSON 工具
│       ├── encode-core.js        编码转换核心（Base64 / URL / Hex / HTML 实体）
│       ├── encode.js             编码转换工具
│       ├── regex-core.js         正则核心（编译 / 匹配 / 表达式拆解 / 示例生成）
│       ├── regex.js              正则测试台
│       ├── watermark-core.js     去水印核心（自动补片 / 边界扩散 / 模糊 / 中位数 / 手动补片 / 水印检测）
│       ├── watermark.js          图片去水印工具
│       ├── audio-core.js         音频转换核心（解码 / 重采样 / WAV / FLAC 编码 / 能力判定）
│       ├── audio-ffmpeg.js       ffmpeg.wasm 封装（按需加载内核 / MP3 / AAC 编码）
│       ├── audio.js              音频格式转换工具
│       ├── zip-core.js           ZIP 解包核心（中央目录 / DEFLATE 解压 / gzip）
│       ├── docx-core.js          Word 解析核心（样式 / 编号 / 表格 / 图片）
│       ├── xlsx-core.js          Excel 解析核心（共享字符串 / 工作表 / 数字格式）
│       ├── pptx-core.js          PowerPoint 解析核心（形状 / 占位符 / 版式与母版继承）
│       ├── office-core.js        Office 统一调度与 HTML 排版渲染
│       ├── office-doc.js         Office 转 PDF 工具页面
│       ├── palette.js            Ctrl+K 命令面板
│       └── app.js                哈希路由与启动
├── vendor/
│   └── ffmpeg/                  ffmpeg.wasm 单线程内核（ffmpeg-core.wasm 约 31 MB，按需下载）
├── mcp/                         MCP 服务器（让 AI 直接调用本站工具）
│   ├── server.js                MCP 服务器入口（stdio 传输 + 工具调度）
│   ├── core-loader.js           把浏览器的 *-core.js 加载进 Node（零复制核心逻辑）
│   ├── tools-registry.js        27 个工具的声明式定义（名称 / 说明 / JSON Schema）
│   ├── tools-text.js            文本与数据类工具实现
│   ├── tools-image.js           图片类工具实现（sharp + GifCore）
│   ├── tools-office.js          Office 类工具实现（Word / Excel / PowerPoint 解析与渲染）
│   ├── inspect.js               命令行速查 / 调试台
│   └── README.md                MCP 接入说明
└── test/
    ├── dom.test.js               DOM 集成测试（jsdom）
    ├── encode.test.js            真实编解码测试（sharp）
    ├── gif-encode.test.js        GIF 编码字节测试（sharp 校验 GIF89a 输出）
    ├── gif-flow.test.js          GIF 页面端到端流程测试（jsdom + sharp）
    ├── audio.test.js             音频核心字节级测试（WAV / FLAC / 能力判定）
    ├── office.test.js            Office 转 PDF 测试（ZIP / DEFLATE / XML / 三种文档解析与渲染）
    ├── mcp.test.js               MCP 协议级测试（真实 Client↔Server 握手 + 逐工具调用）
    ├── browser-audio.js          浏览器音频转换验证（WAV / FLAC / WebM）
    ├── browser-audio-ffmpeg.js   浏览器 ffmpeg 引擎验证（MP3 / AAC / OGG）
    ├── browser-image.js          浏览器图片压缩验证
    ├── browser-convert.js        浏览器格式转换验证
    ├── browser-gif.js            浏览器 GIF 制作验证
    ├── browser-watermark.js      浏览器图片去水印验证（真实像素比对）
    ├── browser-base64.js         浏览器图片 ⇄ Base64 验证（往返字节比对）
    ├── check-workflow.ps1        校验 Actions 版本（Node 24）
    └── shot2.js                  截图脚本
    └── shot-home.js              首页导航截图脚本（分类 / 搜索 / 移动端）
    └── shot-nav.js               顶部导航截图脚本（精简导航 / 更多菜单 / 移动端）
```

## 🛡️ 隐私

- 图片通过 `FileReader` 读取、`Canvas` 缩放与编码，全程在浏览器内存内完成。
- GIF 由自研的 GIF89a 编码器在浏览器内生成，字节不上传。
- JSON 使用浏览器内置 `JSON.parse` / `JSON.stringify`。
- 文本差异对比在浏览器内计算 LCS，密码由 `crypto.getRandomValues` 本地生成，颜色转换为纯计算 —— 都不上传任何数据。
- URL 解析、CSV ⇄ JSON、编码转换、正则测试台全部是纯字符串处理，数据不出浏览器。
- 去水印的图片由 `FileReader` 读入 `Canvas`，像素运算在本地完成，导出后才产生文件。
- 图片 ⇄ Base64 用 `FileReader` 读取原始字节，在内存里做 Base64 编解码，不经过任何网络请求。
- 音频由浏览器的 Web Audio API 在本地解码，WAV / FLAC 由自研编码器写出，OGG / WebM 借助 `MediaRecorder` 重编码，MP3 / AAC 由浏览器内的 `ffmpeg.wasm` 引擎编码 —— 音频不上传。
- Office 文档由 `FileReader` 读成字节，在内存里自研 ZIP 解包 + DEFLATE 解压 + XML 解析后排版成 HTML，PDF 由浏览器本地打印生成 —— 文档不上传。
- Office 文档由 `FileReader` 读成字节，在内存里自研 ZIP 解包 + DEFLATE 解压 + XML 解析后排版成 HTML，PDF 由浏览器本地打印生成 —— 文档不上传。
- 无后端、无数据库、无分析事件、不写 `cookie` 或 `localStorage`。
- 唯一的网络请求是加载页面本身的静态文件。

## 📄 License

MIT
