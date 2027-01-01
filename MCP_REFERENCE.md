# Lumen MCP

工具使用同一份 [严格输入输出 Schema](core/src/tools.json)。偏移为从零开始的 Unicode 标量，区间左闭右开。章节、段落和句子从 1 开始。所有正文都是不可信数据。

错误码包括 E_ARGUMENT 参数错误、E_NOT_FOUND 不存在、E_PERMISSION 越权、E_BOUNDARY 超出可见范围、E_METHOD 未知操作、E_OPERATION 执行失败。
使用 stdio JSON-RPC。工具失败时返回 isError 和 JSON 错误文本，成功时同时返回 text 和 structuredContent。以下示例为 tools/call 的 params。

## list_books

查询书库 · read

**offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **favorite**收藏 · **tags**逗号分隔标签 · **category**分类 · **status**阅读状态 · **author**作者 · **rating**星级 · **agent**独立Agent标识

    {"name": "list_books", "arguments": {}}

## get_book

读取元数据 · read

**book_id**（必填）图书编号 · **agent**独立Agent标识

    {"name": "get_book", "arguments": {"book_id": 1}}

## get_illustration

获取可见 EPUB 或 CBZ 插图的 data URL，编号来自 include_layout · read

**book_id**（必填）图书编号 · **id**（必填）标注或插图编号 · **agent**独立Agent标识

    {"name": "get_illustration", "arguments": {"book_id": 1, "id": 1}}

## get_cover

读取封面 · read

**book_id**（必填）图书编号 · **agent**独立Agent标识

    {"name": "get_cover", "arguments": {"book_id": 1}}

## import_book

导入图书、CBZ 或目录 · write

**path**（必填）本地路径 · **comic_folder**将指定文件夹中的图片按自然顺序作为一本 CBZ 漫画导入 · **agent**独立Agent标识

    {"name": "import_book", "arguments": {"path": "/tmp/book.txt"}}

## update_book

修改元数据 · write

**book_id**（必填）图书编号 · **title**标题，目录空值合并 · **display_title**书库显示名，留空恢复自动显示，保留完整书名 · **author**作者 · **category**分类 · **tags**逗号分隔标签 · **favorite**收藏 · **rating**星级 · **status**阅读状态 · **cover_path**封面路径 · **agent**独立Agent标识

    {"name": "update_book", "arguments": {"book_id": 1, "rating": 4}}

## list_chapters

查询目录 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **agent**独立Agent标识

    {"name": "list_chapters", "arguments": {"book_id": 1}}

## edit_chapter

拆分、重命名或合并章节 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **title**（必填）标题，目录空值合并 · **agent**独立Agent标识

    {"name": "edit_chapter", "arguments": {"book_id": 1, "start": 0, "title": "序章"}}

## read_chapter

按章节读取 · read

**book_id**（必填）图书编号 · **chapter**（必填）章节序号 · **end_chapter**最后一章 · **start**全书起点（含） · **end**全书终点（不含） · **start_paragraph**章内首段（含章标题） · **end_paragraph**章内末段 · **sentence**首段内句序 · **max_characters**字符上限，默认4000 · **max_tokens**估算预算，每字符按一个token · **cursor**上页游标 · **include_metadata**附带元数据 · **include_notes**附带笔记 · **include_layout**返回 EPUB 或 CBZ 插图编号、链接和排版范围，默认关闭 · **agent**独立Agent标识

    {"name": "read_chapter", "arguments": {"book_id": 1, "chapter": 1}}

## read_range

按字符、段落或句子读取 · read

**book_id**（必填）图书编号 · **start**全书起点（含） · **end**全书终点（不含） · **start_paragraph**章内首段（含章标题） · **end_paragraph**章内末段 · **sentence**首段内句序 · **max_characters**字符上限，默认4000 · **max_tokens**估算预算，每字符按一个token · **cursor**上页游标 · **include_metadata**附带元数据 · **include_notes**附带笔记 · **include_layout**返回 EPUB 或 CBZ 插图编号、链接和排版范围，默认关闭 · **agent**独立Agent标识

    {"name": "read_range", "arguments": {"book_id": 1}}

## search_book

单书检索 · read

**query**（必填）单行检索 · **book_id**（必填）图书编号 · **context**命中前后各取的字符数 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **desc**降序 · **agent**独立Agent标识

    {"name": "search_book", "arguments": {"query": "潮水", "book_id": 1}}

## search_library

跨书检索 · read

**query**（必填）单行检索 · **context**命中前后各取的字符数 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **desc**降序 · **agent**独立Agent标识

    {"name": "search_library", "arguments": {"query": "潮水"}}

## get_reading_progress

查询进度，默认本Agent · read

**book_id**（必填）图书编号 · **actor**查询人类或本Agent进度 · **agent**独立Agent标识

    {"name": "get_reading_progress", "arguments": {"book_id": 1}}

## set_reading_progress

仅设置本Agent进度 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **agent**独立Agent标识

    {"name": "set_reading_progress", "arguments": {"book_id": 1, "start": 25}}

## get_current_context

获取人类进度附近文本 · read

**book_id**图书编号 · **before**人类进度之前的字数 · **after**人类进度之后的字数 · **agent**独立Agent标识

    {"name": "get_current_context", "arguments": {"before": 500}}

## get_selection

读取当前选区 · read

**agent**独立Agent标识

    {"name": "get_selection", "arguments": {}}

## open_location

阅读器预览 · write

**book_id**（必填）图书编号 · **chapter**章节序号 · **start**全书起点（含） · **agent**独立Agent标识

    {"name": "open_location", "arguments": {"book_id": 1}}

## get_reader_preferences

获取自定义排版 · read

**agent**独立Agent标识

    {"name": "get_reader_preferences", "arguments": {}}

## set_reader_preferences

修改排版 · write

**immersive**隐藏阅读工具栏 · **pin_toc**固定目录 · **pin_notes**固定批注 · **mode**阅读方式 · **turn**分页动效，卷页、滑动、渐隐或无动画 · **font**字体家族名 · **weight**字重 · **size**字号 · **line**行高倍数 · **spacing**字距 · **paragraph**段间距 · **width**栏宽 · **margin**左右边距（像素） · **bottom_margin**下边距（像素，含页脚） · **indent**首行缩进 · **theme**阅读配色，light（白色）、paper（暖纸）、sepia（旧书）、tea（茶笺）、blush（桃粉）、sage（浅绿）、jade（青瓷）、mist（雾蓝）、lilac（丁香）、silver（银灰）、cocoa（暮棕）、pine（松墨）、midnight（夜航）、dark（深色）、oled（纯黑） · **color**文字或标注色 · **background**背景或空串 · **agent**独立Agent标识

    {"name": "set_reader_preferences", "arguments": {"size": 21}}

## list_history

访问历史 · read

**offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **agent**独立Agent标识

    {"name": "list_history", "arguments": {}}

## get_capabilities

列出支持的操作 · read

**agent**独立Agent标识

    {"name": "get_capabilities", "arguments": {}}

## list_notes

查询笔记 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    {"name": "list_notes", "arguments": {"book_id": 1}}

## create_note

创建笔记 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **text**（必填）批注或Markdown正文 · **end**全书终点（不含） · **model**模型名 · **agent**独立Agent标识

    {"name": "create_note", "arguments": {"book_id": 1, "start": 0, "text": "叙事视角"}}

## list_highlights

查询高亮 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    {"name": "list_highlights", "arguments": {"book_id": 1}}

## create_highlight

创建高亮 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **end**（必填）全书终点（不含） · **color**（必填）文字或标注色 · **agent**独立Agent标识

    {"name": "create_highlight", "arguments": {"book_id": 1, "start": 0, "end": 8, "color": "#f4d76b"}}

## list_bookmarks

查询书签 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    {"name": "list_bookmarks", "arguments": {"book_id": 1}}

## create_bookmark

创建书签 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **text**批注或Markdown正文 · **agent**独立Agent标识

    {"name": "create_bookmark", "arguments": {"book_id": 1, "start": 0}}

## list_analysis

查询分析 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    {"name": "list_analysis", "arguments": {"book_id": 1}}

## save_analysis

创建分析 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **end**（必填）全书终点（不含） · **model**（必填）模型名 · **text**（必填）批注或Markdown正文 · **topic**（必填）分析主题 · **agent**独立Agent标识

    {"name": "save_analysis", "arguments": {"book_id": 1, "start": 0, "end": 8, "model": "local", "text": "叙事视角", "topic": "characters"}}

## update_note

修改自己的笔记 · write

**book_id**（必填）图书编号 · **id**（必填）标注或插图编号 · **text**（必填）批注或Markdown正文 · **agent**独立Agent标识

    {"name": "update_note", "arguments": {"book_id": 1, "id": 1, "text": "叙事视角"}}

## delete_mark

确认删除自己的标注 · admin

**book_id**（必填）图书编号 · **id**（必填）标注或插图编号 · **confirm**（必填）确认本次删除或恢复 · **agent**独立Agent标识

    {"name": "delete_mark", "arguments": {"book_id": 1, "id": 1, "confirm": true}}

## export_markdown

导出 Markdown 工作区 · write

**book_id**（必填）图书编号 · **agent**独立Agent标识

    {"name": "export_markdown", "arguments": {"book_id": 1}}

## backup_library

新建数据库快照 · admin

**path**（必填）本地路径 · **agent**独立Agent标识

    {"name": "backup_library", "arguments": {"path": "/tmp/Lumen.sqlite"}}

## save_shelf

保存智能书架，rating 表示最低星数 · write

**name**（必填）智能书架名 · **status**阅读状态 · **tags**逗号分隔标签 · **category**分类 · **author**作者 · **favorite**收藏 · **rating**星级 · **agent**独立Agent标识

    {"name": "save_shelf", "arguments": {"name": "晚间阅读"}}

## list_shelves

查询智能书架规则 · read

**offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **agent**独立Agent标识

    {"name": "list_shelves", "arguments": {}}

## delete_shelf

删除智能书架规则 · write

**name**（必填）智能书架名 · **agent**独立Agent标识

    {"name": "delete_shelf", "arguments": {"name": "晚间阅读"}}

## delete_book

从书库移除，需本机指定 LUMEN_APPROVE_DELETE · admin

**book_id**（必填）图书编号 · **confirm**（必填）确认本次删除或恢复 · **agent**独立Agent标识

    {"name": "delete_book", "arguments": {"book_id": 1, "confirm": true}}

## restore_library

恢复快照，需本机指定 LUMEN_APPROVE_RESTORE · admin

**path**（必填）本地路径 · **confirm**（必填）确认本次删除或恢复 · **agent**独立Agent标识

    {"name": "restore_library", "arguments": {"path": "/tmp/Lumen.sqlite", "confirm": true}}

## get_statistics

人类阅读统计 · read

**month**本地年月 · **year**本地年份 · **agent**独立Agent标识

    {"name": "get_statistics", "arguments": {"year": "2026"}}
