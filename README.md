# Lumen Reader

一款面向中文长篇阅读的本地 macOS 阅读器。你可以在桌面上读书、做笔记，也可以让受信任的 Agent 通过 CLI 或 MCP 按段查阅原文、标记出处、整理人物和时间线。三个入口共用同一套 Rust 核心和 SQLite 书库。

[下载 Apple Silicon 版本](https://github.com/hbyphy/lumen-reader/releases/latest) · [CLI 手册](CLI_REFERENCE.md) · [MCP 手册](MCP_REFERENCE.md) · [架构与数据边界](ARCHITECTURE.md) · [Agent 使用约定](AGENTS.md)

![Lumen Reader 书库，示例书籍由测试脚本生成](docs/screenshots/shelf.png)

## 开始阅读

1. 解压发布包，打开 **Lumen Reader.app**。首次使用是空书库。发布包使用本机临时签名，尚未通过 Apple 公证，macOS 可能拦截下载的程序。也可以从源码构建。
2. 将文件或文件夹拖进窗口，或按 **⌘O**。支持无 DRM 的 TXT、EPUB、Markdown。导入会在本地数据库中保留原文件副本，相同内容自动去重。
3. 打开一本书。底栏左侧切换 **滚动、单页、双页**。右上角 **T** 可以选系统字体、字号、间距、缩进、版心、边距和纸张颜色。安装霞鹜文楷后可以在字体列表里选用。
4. 选中文字添加高亮和批注。在目录面板点铅笔修正章节，点图钉让目录常驻。右侧批注面板可以回到笔记、高亮、书签和分析引用的位置。

![双页阅读](docs/screenshots/reading.png)

<details>
<summary>查看同一页收起工具栏后的效果</summary>

![双页沉浸模式](docs/screenshots/immersive.png)

</details>

| 操作 | 鼠标或键盘 |
| --- | --- |
| 隐藏或显示工具栏 | 点正文中间或按 I，沉浸时也可点章名或右下角进度 |
| 切换阅读方式 | M |
| 翻页 | 点正文左右两侧、方向键、空格或 Shift + 空格 |
| 目录 / 书内查找 | ⌘B / ⌘F |
| 全屏 | 顶栏最右侧的全屏按钮 |
| 关闭临时面板、退出沉浸或回到书库 | Esc |

切换工具栏时正文位置保持不变。临时面板浮在书页上，进入沉浸时自动收起。固定面板会占据独立空间，固定或取消固定时会按可用宽度重新分页。固定后可以单独切换工具栏。

## 整理书库

封面和列表两种视图支持收藏、标签、分类、评分和阅读状态。可批量编辑元数据，按条件创建智能书架。阅读统计提供热力图、累计字数和时间、月度与年度报告、连续阅读天数及已读书墙。阅读时长和字数由前台活动与进度变化估算。已读书数根据手动标记的状态统计。

![阅读统计示例](docs/screenshots/stats.png)

## 从命令行读取

在解压后的目录或本地构建的 release 目录运行。下面假设导入结果中的 book_id 为 1。实际使用请换成自己的书号。关闭桌面程序后仍可查询书库。

```sh
./lumen --help
./lumen books import "/path/to/novel.epub" --json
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
python3 tests/large.py release/lumen
./scripts/test-ui.sh
```

测试书籍均由脚本生成。安装 Python 的 jsonschema 包后，协议测试还会校验返回结构。界面测试需要 1420 端口空闲，会启动一个使用临时书库的窗口，自动切换阅读方式和侧栏，窗口中显示结果后即可关闭。

## 当前范围

TXT 自动识别 UTF-8、GBK 和 GB18030。EPUB 和 Markdown 以文本、章节为主，暂不保留复杂版面、正文插图和交互内容。不执行 EPUB 脚本，不加载远程资源。当前不支持 PDF、HTML、MOBI、AZW3 和 DRM 解密。全文搜索按文本块匹配，跨块短语可能匹配不到。

项目采用 [MIT 许可证](LICENSE)。发行包包含第三方依赖声明。
