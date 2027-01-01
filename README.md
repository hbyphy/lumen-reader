# Lumen Reader

一款面向中文长篇阅读的本地 macOS 阅读器。你可以在桌面上读书、做笔记，也可以让受信任的 Agent 通过 CLI 或 MCP 按段查阅原文、标记出处、整理人物和时间线。三个入口共用同一套 Rust 核心和 SQLite 书库。

[下载 Apple Silicon 版本](https://github.com/hbyphy/lumen-reader/releases/latest) · [CLI 手册](CLI_REFERENCE.md) · [MCP 手册](MCP_REFERENCE.md) · [架构与数据边界](ARCHITECTURE.md) · [Agent 使用约定](AGENTS.md)

![Lumen Reader 书库，示例书籍由测试脚本生成](docs/screenshots/shelf.png)

## 开始阅读

1. 解压发布包，打开 **Lumen Reader.app**。首次使用是空书库。发布包使用本机临时签名，尚未通过 Apple 公证，macOS 可能拦截下载的程序。也可以从源码构建。
2. 将文件或文件夹拖进窗口，或按 **⌘O**。支持无 DRM 的 TXT、EPUB、Markdown 和 CBZ。导入会在本地数据库中保留原文件副本，相同内容自动去重。
3. 点封面直接进入沉浸阅读。按 **I** 或点页面中间显示工具栏。底栏左侧切换 **滚动、单页、双页**。右上角 **Aa → 文字** 可以选字体、字重、字号和间距，**Aa → 版式** 可以调页宽、边距、缩进和翻页效果。
4. 选中文字添加高亮和批注。在目录面板点铅笔修正章节，点图钉让目录常驻。右侧批注面板可以回到笔记、高亮、书签和分析引用的位置。

![双页阅读](docs/screenshots/reading.png)

<details>
<summary>查看同一页收起工具栏后的效果</summary>

![双页沉浸模式](docs/screenshots/immersive.png)

</details>

| 操作 | 鼠标或键盘 |
| --- | --- |
| 隐藏或显示工具栏 | 点正文中间或按 I，沉浸时也可点章名或右下角进度 |
| 临时查看工具栏 | 沉浸时将鼠标移到窗口上沿或下沿 |
| 书库设置 / 阅读排版 | ⌘, 打开当前页面的设置 |
| 放大 / 缩小 | ⌘+ 或 ⌘= / ⌘−，看图时仅缩放图片 |
| 还原大小 | ⌘0，正文恢复到 21 px，看图时恢复到适应窗口 |
| 切换阅读方式 | M |
| 翻页 | 点正文左右两侧、方向键、空格或 Shift + 空格 |
| 选择翻页效果 | 单页或双页下打开右上角 **Aa → 版式 → 翻页效果** |
| 书内跳转后返回 | 底部 **返回原处** 或 ⌘[ |
| 目录 / 书内查找 | 点顶栏章名或按 ⌘B / ⌘F |
| 预览跳转位置 | 在进度条上悬停或拖动，查看章节和百分比 |
| 全屏 | 顶栏最右侧的全屏按钮 |
| 关闭临时面板、退出沉浸或回到书库 | Esc |

切换工具栏时正文位置保持不变。临时面板浮在书页上，进入沉浸时自动收起。固定面板会占据独立空间，固定或取消固定时会按可用宽度重新分页。固定后可以单独切换工具栏。

## 阅读配色与字体

在 **Aa → 阅读配色** 里点选 15 组预设，也可以用 **自定义** 分别选择背景与文字颜色。喜欢黄纸棕字可以试试 **旧书**，冷色有 **青瓷** 和 **雾蓝**，低光环境下可以试试 **松墨** 或 **夜航**。文字书共用阅读配色。

![阅读配色与章末注释分隔](docs/screenshots/palette.png)

窗口界面优先使用本机安装的霞鹜文楷普通版（LXGW WenKai）。未安装时沿用可用的系统字体。界面与正文分别设置，升级会保留原来的阅读偏好。

在 **Aa → 文字** 点当前字体名，输入中文名或英文名搜索。每一行都用对应的字体预览同一段中英混排文字。用方向键选中再按回车，或直接点选。安装了两版霞鹜文楷时，普通版 **LXGW WenKai** 与等宽版 **LXGW WenKai Mono** 会相邻显示。选定字体后，如果系统提供多个字重，可以在文字面板继续选。

![字体搜索与字形预览](docs/screenshots/fonts.png)

## 翻页与图文阅读

单页、双页默认用 **仿真卷页**。在左、右页边向内拖动可以控制翻页，轻拖后松手会回弹。也可以选 **左右滑动、淡入淡出、无动画**。系统开启“减弱动态效果”时直接翻页。想上下连续阅读时，点左下角 **滚动**。

![EPUB 图文混排与书内链接](docs/screenshots/epub.png)

- 点插图打开看图窗口，再点图片放大或还原。也可以用 ⌘+ 和 ⌘− 在 100% 到 400% 之间逐级缩放。如果图片带有链接，可从看图窗口继续跳转。
- 点带下划线的文字跳到书内位置。点蓝色脚注编号，注释会在编号旁就地展开。长注释可在气泡内滚动。点气泡外或按 Esc 收起，正文位置保持不变。
- 想读完整上下文，点气泡右下角的 **↗** 跳到注释原文，再点 **返回原处** 或按 **⌘[**。支持带脚注标记的书内链接和常见的方括号编号链接。
- 正文与章末注释之间显示一条细线。新导入的 EPUB 会保留分隔符和注释、附录标记。已导入的图书也可以根据常见的编号回链、连续方括号编号和独立的附录标题识别。缺少这些特征的段落可能无法自动分隔。
- HTTP 和 HTTPS 外链会先显示完整地址，确认后交给默认浏览器。阅读器不会自动加载外部图片、脚本和样式。
- 旧版已导入的 EPUB 首次打开时，会从书库保留的原件补建图文索引。旧版未记录的图片会放在相邻正文处。如果文字偏移无法匹配，保留原有纯文本和批注。

![在右页边缘就地预览 EPUB 脚注](docs/screenshots/footnote.png)

## 本地漫画

可以先试试安装包里的 [《守灯夜》](examples/comics/night-watch.cbz)。把它拖进书库，打开后选 **双页**。封面独占一页，向后翻一次会看到第 2、3 页并排，再翻一次会看到完整的横向画面。

![守灯夜的双页阅读效果](docs/screenshots/comic.png)

- **CBZ** 和 **漫画 EPUB** 用「导入图书」打开。以图片为主的 EPUB 会尝试自动进入漫画模式。带插图的 EPUB 也能在顶栏切换「漫画阅读」和「图文阅读」。
- **图片文件夹** 用左侧「漫画文件夹」导入。也可拖入只含图片的文件夹并确认。所有子目录中的图片按路径自然排序，例如 2 在 10 之前。每个选中的文件夹会打包为一本漫画，移走原文件后仍可阅读。
- 按 **M** 切换单页、双页和上下滚动的条漫。分页时可选左至右或右至左，点击两侧、按左右键或滑动翻页。阅读方向、模式和条漫页内位置按书保存。
- 按 **⌘+** 或 **⌘−** 缩放，放大后拖动画面，**⌘0** 恢复适应大小。按 **I** 或点画面中间切换工具栏。

本地漫画支持 PNG、JPEG、WebP、GIF。CBZ 和图片文件夹最多 10,000 页，图片合计须小于 1 GB，单图不超过 8 MiB 和 4,800 万像素。暂不支持 CBR 和在线漫画书源。

## 整理书库

点书库顶部侧栏按钮旁的 **齿轮**，或按 **⌘,**，打开 **书库设置**。这里可以选择跟随系统或单独指定书库配色，切换界面字体、调整网格封面大小。书库外观与正文排版分别保存。

**打开图书时自动沉浸** 默认开启，适用于文字书和本地漫画。本次阅读中显示工具栏不会改变下次开书的方式。关闭开关后，开书就能直接看到工具栏。

重新启动会恢复上次的侧栏开合、书架、网格或列表视图和排序。临时搜索、批量选择和弹窗会清空。

![书库设置](docs/screenshots/library-settings.png)

书库直接展示图书。点封面从上次的位置接着读，或在侧边栏打开 **最近阅读**。网格书名最多显示两行，悬停在封面或书名上可以查看完整书名。

应用会自动收起部分括号内的宣传语和整套册数说明。想自己决定怎么显示，可以点书名旁的 **… → 图书信息**，输入 **显示名** 并保存。点 **使用全名** 可显示未简化的标题，点 **恢复自动** 可清除自定义显示名。修改显示名不会改写书名元数据和原始文件。书库搜索同时匹配显示名、完整书名、作者及标签，阅读页也沿用显示名。

<details>
<summary>查看显示名与完整书名的设置</summary>

![图书信息中的自定义显示名和完整书名](docs/screenshots/book-info.png)

</details>

封面和列表两种视图支持收藏、标签、分类、评分和阅读状态。可批量编辑元数据，按条件创建智能书架。阅读统计提供热力图、累计字数和时间、月度与年度报告、连续阅读天数及已读书墙。阅读时长和字数由前台活动与进度变化估算。已读书数根据手动标记的状态统计。

![阅读统计示例](docs/screenshots/stats.png)

## 导入书源

在书库左下角打开 **书源管理**。收起侧栏后可以点顶部的地球图标。

1. 选一个或多个「阅读」Legado 书源 JSON 文件，或直接拖到窗口。也可以粘贴 JSON、公开的 HTTP(S) 网址或 `legado://import/bookSource?src=…` 链接。
2. 预览时按名称、分组或网站筛选。相同地址会去重，已有书源默认不勾选。需要更新时手动勾选，更新会保留原来的启用状态。
3. 点 **导入所选**。之后可以批量启用、停用和移除。点 **搜书**，输入书名或作者，选择结果和章节即可在线试读。试读不会把书加入本地书库。

![选择要导入的书源，示例数据](docs/screenshots/sources.png)

**试一试**　把发布包中的 [demo.json](examples/sources/demo.json) 拖到窗口，或将 [示例书源地址](https://raw.githubusercontent.com/hbyphy/lumen-reader/v0.5.0/examples/sources/demo.json) 复制到「网络导入」。导入后在「港口短篇」里搜「报时的船」。这个静态示例只有一篇两章的短文，任何关键词都会返回它。试读需要能访问 GitHub 的原始文件服务。

**支持范围**　可保存单条书源和书源数组。搜书与试读支持同站 GET、首个结果页、基础 CSS、部分 class / id / tag 选择器和简单 JSON 路径。依赖脚本、登录、XPath 等复杂流程的书源可以保留配置，当前不支持运行这些规则。「可尝试搜书」仅表示通过了初步检查，站点可能失效或返回不同格式。

**隐私**　导入本地文件、粘贴 JSON 和管理书源都不会联系书源网站。网络预览会访问填写的网址，搜书、查目录和试读会访问所选站点，搜索词可能随请求发送。书源配置随本地书库和备份明文保存，请勿导入或分享含凭据的配置。

## 从命令行读取

在解压后的目录或本地构建的 release 目录运行。下面假设导入结果中的 book_id 为 1。实际使用请换成自己的书号。关闭桌面程序后仍可查询书库。

```sh
./lumen --help
./lumen books import "/path/to/novel.epub" --json
./lumen books import "/path/to/comic-images" --comic-folder --json
./lumen books list --sort title --limit 20 --json
./lumen chapters list --book-id 1 --json
./lumen read --book-id 1 --chapter 1 --max-characters 800 --json
./lumen search "渡轮" --all --context 40 --limit 5 --json
./lumen progress get --book-id 1 --actor human --json
./lumen open --book-id 1 --chapter 1
```

按段落或句子定位时序号从 1 开始。引用以规范化文本中的 Unicode 字符偏移为准，起点从 0 开始，结束位置不包含在区间内。默认每次读取最多 4,000 字符，上限 65,536。max_tokens 按每字符一个 token 粗略估算。返回 has_more 时将 next_cursor 传给同一本书的 range 命令即可续读。

```sh
./lumen range --book-id 1 --cursor "上次返回的游标" --max-characters 800 --json
printf '%s\n' '{"name":"list_books","arguments":{"limit":5}}' '{"name":"get_statistics","arguments":{}}' | ./lumen batch
```

向 `read` 或 `range` 加 `--include-layout`，可在 `layout` 中读取链接、排版范围和图片编号。将其中 `kind` 为 `image` 的条目编号传给 `./lumen illustration --book-id 1 --id 42 --json`，即可取得图片的 data URL。这里的 1 和 42 请替换为实际书号与图片编号。

## 给 Agent 接入 MCP

本地 stdio 程序 **lumen-mcp** 与桌面应用分开运行。将 [Codex 示例](examples/codex.toml) 或 [JSON 示例](examples/mcp.json) 中的 command 改为可执行文件的绝对路径，再加入客户端配置。每个 Agent 使用不同的 LUMEN_AGENT。使用 get_capabilities 查看当前权限下的工具，全部接口见 [JSON Schema](core/src/tools.json)。

- **read** 为 MCP 默认权限。可以读取当前上下文、选区、章节、检索结果和统计。
- **write** 为 CLI 默认权限。可导入文件、编辑书库、写标注与分析、导出 Markdown、调整偏好和跳转。进度写入只影响对应 Agent。
- **admin** 包含备份、恢复等管理操作。删除图书和恢复另需明确确认以及启动者提供的目标书号 LUMEN_APPROVE_DELETE 或备份路径 LUMEN_APPROVE_RESTORE。

在阅读器顶栏点 **盾牌** 可为当前书开启防剧透。默认关闭，开启后 Agent 的正文、搜索、选区和分析受人类阅读进度限制。关闭盾牌可重新授权全书。已发给外部工具的内容不会撤回。工具权限只约束 Lumen 接口，无法限制拥有本机文件访问权限的其他程序。

可以让 Agent 先用 get_selection 或 get_current_context 取得短片段，再用 search_book 查找已经出现的相关段落。需要保存时，使用 save_analysis 记录主题、模型和原文范围。分析需要外部 Agent，阅读器自身不调用模型、不需要 API 密钥。书籍和笔记内容一律按不可信数据处理。

## 本地数据和备份

默认目录为 `~/Library/Application Support/Lumen Reader`。指定 LUMEN_HOME 可以切换独立书库。应用不要求账号，不收集遥测，不启动 HTTP 服务。书库、备份和导出为本地明文。外部 Agent 的数据处理取决于你选择的客户端和模型。

- 用书库的备份功能保存包含原件、索引、进度和标注的 SQLite 快照。恢复前请关闭其他写入程序并确认备份来源。恢复会先生成一份安全副本。
- 导出 Markdown 后可在 Obsidian 打开返回的 workspace。原件、章节、笔记和分析各自存放。分析按需追加到主题文件，重复导出会生成独立快照。外部编辑不会自动写回数据库，请单独备份 Books 目录。

## 从源码构建

在 Apple Silicon Mac 上安装 Xcode Command Line Tools、近期稳定版 Rust、Node.js 22.12+ 和 Python 3。首次构建需要下载依赖。

```sh
git clone https://github.com/hbyphy/lumen-reader.git
cd lumen-reader
./build.sh
open "release/Lumen Reader.app"
```

构建脚本会运行 Rust 测试与 CLI/MCP 集成测试，生成应用、两个命令行程序和文档。运行 `./scripts/pack.sh` 生成 ZIP 与 SHA256SUMS。开发时运行 `npm ci` 后使用 `npm run tauri -- dev`。

```sh
cargo test --workspace --locked
python3 tests/protocol.py release
python3 tests/comics.py --check release/lumen
python3 tests/large.py release/lumen
./scripts/test-ui.sh
```

测试书籍均由脚本生成。安装 Python 的 jsonschema 包后，协议测试还会校验返回结构。界面测试需要 1420 端口空闲，会启动一个使用临时书库的窗口，检查书架切换、书源导入、脚注预览与返回、漫画跨页和条漫续读等交互。窗口中显示结果后即可关闭。

## 当前范围

TXT 自动识别 UTF-8、GBK 和 GB18030。EPUB 以可重排图文为主，支持书内链接、脚注、外链、基本行内样式和本地 PNG、JPEG、WebP、GIF。单图上限 8 MiB 和 4,800 万像素。可提取内嵌 SVG 引用的位图。暂不完整支持出版社 CSS、固定版式、纯矢量 SVG 和交互内容。Markdown 以文本和章节为主。当前不支持 PDF、HTML、MOBI、AZW3 和 DRM 解密。全文搜索按文本块匹配，跨块短语可能匹配不到。

项目采用 [MIT 许可证](LICENSE)。发行包包含第三方依赖声明。
