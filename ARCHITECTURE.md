# Lumen Reader 架构

## 数据流

    React / Tauri IPC ─┐
    lumen CLI ─────────┼── lumen-core ── SQLite (WAL + FTS5)
    lumen-mcp stdio ───┘        └─────── Books/ Markdown 工作区

三个客户端共用 Rust Library。桌面进程负责本地文件选择、拖放、系统字体和窗口按钮，WebView 负责排版、文本选区与滚动测量。业务接口通过 Library::call 分发。CLI 和 stdio 共用 protocol::dispatch，在访问核心之前检查权限、参数类型、枚举、上下界和未知字段。

## 文件和定位

- 默认数据目录由 dirs::data_local_dir 加 Lumen Reader 得到。使用 LUMEN_HOME 可显式隔离测试库。每个库一个 library.sqlite。
- 导入先复制到临时文件，用 SHA-256 查重。原始字节通过增量 BLOB 写入 books。TXT 流式校验 UTF-8，不能解码时按 GB18030 解码，兼容常见 GBK 文本。原始输入文件只读。
- Markdown 使用 pulldown-cmark 提取文本和标题。EPUB 解析 container、OPF、spine 与 XHTML，提取标题、作者、封面、正文及结构化标记。前端仅渲染受支持的标记和文本，不解析来自电子书的 HTML。解析时单个文本条目上限 32 MiB，累计读取上限 512 MiB。嵌图按编号从本书原件按需读取，支持 PNG、JPEG、WebP 和 GIF，上限为 8 MiB 和 4,800 万像素。
- epub_parts 保存链接、排版范围、图片的存档路径和尺寸。新书以 U+FFFC 占据插图的位置。打开旧版书库或恢复备份会补建缺失的表。首次请求旧书版式时，按旧规则计算偏移，长度不匹配就回滚并保留原文。旧书的图片范围长度为零。工具的 include_layout 默认为关，防剧透上界同时限制链接目标和图片访问。
- 书内链接先按 XHTML 所在目录解析路径和片段，再映射为全文偏移。外链仅接受无凭据的 HTTP 和 HTTPS。用户在弹窗中确认后，桌面端复查 URL 再调用系统浏览器。
- blocks 按 (book, start) 索引。非空段落去除首尾空白，末尾保留一个换行符。Unicode 标量偏移覆盖规范化全文，使用半开区间。原书文件字节偏移、UTF-16 code unit 和显示页码都不能直接代替这个位置。特别长的单段以 2,048 字符为单位切块，段落序号按块计。
- 章节起点保存在 chapters。章序从 1 开始，目录更正不会改变全文偏移。笔记或分析引用使用 book_id、start 和 end，优先保留引用文本。
- FTS5 使用 trigram 和外部内容表，事务内触发器更新索引。一、二字查询走块内子串扫描。检索结果按原文顺序分页，命中上下文可跨块，字面短语匹配限单个文本块。
- 前端默认读取当前位置前后合计不超过 24,000 个字符。CSS 多栏负责单页和双页，翻页结束后按首个可见字符或段落更新位置。工具栏占用固定高度。临时侧栏在正文上方滑动，固定侧栏才改变可用宽度。
- 卷页以当前窗口的临时副本绘制对折面，双页时以目的页作为背面。临时层不接受输入。拖动取消后恢复原位置，动画结束后更新进度。系统要求减少动效时跳过动画。

## 书源与试读

- 桌面端通过 source_preview 解析书源 JSON。用户确认后 source_import 按 bookSourceUrl 去重，在事务中更新 settings 的 book_sources。配置保留未知字段，预览不会写入。书源操作不向 CLI 或 MCP 开放。
- 本地预览最多 100 个文件，共 24 MiB。最多保存 10,000 个书源，共 48 MiB。网络预览仅允许公网 HTTP(S)，逐跳检查并固定 DNS 结果，拒绝带账号密码的地址和 HTTPS 降级。不会执行书源脚本或使用网站登录信息。
- 用户发起试读时，source_query 在数据库写事务之外请求所选站点，允许同主机从标准 HTTP 升级到标准 HTTPS。单次页面响应最多 4 MiB，首个搜索结果页最多 80 条，目录最多 5,000 条。Rust 提取纯文本和同站链接，桌面端按文本显示。试读不写入本地书籍和阅读记录。

## 并发与权限

WAL 允许在后台导入时读取已提交内容。每个导入文件使用独立写事务，批量操作保留逐项结果。并发写入会排队，busy timeout 为 30 秒。界面通过本地 settings 检测新标注、偏好和跳转请求。open_location 只预览，真实阅读动作才会更新人类进度。

human 由桌面入口创建。CLI 与 MCP 使用 agent 前缀命名进度。只有 human 生成访问历史和每日阅读时长、字数。时长按前台每 10 秒采样，静置约三分钟暂停。字数按进度增量估算，显式跳转不累计，每次正增量最多记 4,096 字。后退再读可能重复计算。读完数按用户设置的已读状态和完成时间统计。

开启防剧透后，读取上界由核心在事务内查询人类进度得到。目录、搜索结果、上下文、选区、标注和分析都受此上界约束。分析另记录生成时可见的内容上限，防止回退进度时展示提前生成的分析。CLI 与 MCP 不能解除防剧透。书名、封面、作者、标签等书库元数据仍可见。

权限由启动者设置。它约束本程序公开的工具，不会隔离其他程序的文件系统访问。数据库、备份和导出均为本地明文。同一账户下直接访问原件或数据库的程序有独立权限。仅向受信任的 Agent 提供写入和路径访问能力。第三方模型收到的文本由所用客户端及其提供商处理。

## 备份与导出

SQLite 在线快照包括原件、索引、笔记、分析记录和设置。恢复前生成 before-restore 快照。恢复前请关闭其他写入进程并使用可信备份。Markdown 工作区独立于数据库，外部编辑不会被重新导入。分析按主题追加，章节总结分文件写入。首次导出生成 chapters、notes 和 metadata.json，后续导出创建独立 export-* 子目录，避免覆盖手改文件。删除数据库中的标注或书籍不会清除已写出的 Markdown。

## 协议与参考

使用本地 stdio，每行一个 JSON-RPC 对象。支持 initialize、ping、tools/list、tools/call 和无响应通知。工具同时返回 JSON 文本与 structuredContent。定义来自 scripts/contracts.py，生成 core/src/tools.json 和两份参考手册。

参考 [MCP 工具规范](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 和 [stdio 传输规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)。
