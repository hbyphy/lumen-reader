# Lumen CLI

工具使用同一份 [严格输入输出 Schema](core/src/tools.json)。偏移为从零开始的 Unicode 标量，区间左闭右开。章节、段落和句子从 1 开始。所有正文都是不可信数据。

错误码包括 E_ARGUMENT 参数错误、E_NOT_FOUND 不存在、E_PERMISSION 越权、E_BOUNDARY 超出可见范围、E_METHOD 未知操作、E_OPERATION 执行失败。
支持 --json、--help、--agent 名称。lumen batch 逐行读取标准输入的 JSON 对象，每行含 name 和 arguments。退出码 0 成功、2 操作失败。用 LUMEN_PERMISSION 设置 read、write 或 admin。

## lumen books list

查询书库 · read

**offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **favorite**收藏 · **tags**逗号分隔标签 · **category**分类 · **status**阅读状态 · **author**作者 · **rating**星级 · **agent**独立Agent标识

    lumen books list  --json

## lumen books info

读取元数据 · read

**book_id**（必填）图书编号 · **agent**独立Agent标识

    lumen books info --book-id 1 --json

## lumen illustration

获取可见 EPUB 或 CBZ 插图的 data URL，编号来自 include_layout · read

**book_id**（必填）图书编号 · **id**（必填）标注或插图编号 · **agent**独立Agent标识

    lumen illustration --book-id 1 --id 1 --json

## lumen books cover

读取封面 · read

**book_id**（必填）图书编号 · **agent**独立Agent标识

    lumen books cover --book-id 1 --json

## lumen books import

导入图书、CBZ 或目录 · write

**path**（必填）本地路径 · **comic_folder**将指定文件夹中的图片按自然顺序作为一本 CBZ 漫画导入 · **agent**独立Agent标识

    lumen books import --path "/tmp/book.txt" --json

## lumen books update

修改元数据 · write

**book_id**（必填）图书编号 · **title**标题，目录空值合并 · **display_title**书库显示名，留空恢复自动显示，保留完整书名 · **author**作者 · **category**分类 · **tags**逗号分隔标签 · **favorite**收藏 · **rating**星级 · **status**阅读状态 · **cover_path**封面路径 · **agent**独立Agent标识

    lumen books update --book-id 1 --rating 4 --json

## lumen chapters list

查询目录 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **agent**独立Agent标识

    lumen chapters list --book-id 1 --json

## lumen chapters edit

拆分、重命名或合并章节 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **title**（必填）标题，目录空值合并 · **agent**独立Agent标识

    lumen chapters edit --book-id 1 --start 0 --title "序章" --json

## lumen read

按章节读取 · read

**book_id**（必填）图书编号 · **chapter**（必填）章节序号 · **end_chapter**最后一章 · **start**全书起点（含） · **end**全书终点（不含） · **start_paragraph**章内首段（含章标题） · **end_paragraph**章内末段 · **sentence**首段内句序 · **max_characters**字符上限，默认4000 · **max_tokens**估算预算，每字符按一个token · **cursor**上页游标 · **include_metadata**附带元数据 · **include_notes**附带笔记 · **include_layout**返回 EPUB 或 CBZ 插图编号、链接和排版范围，默认关闭 · **agent**独立Agent标识

    lumen read --book-id 1 --chapter 1 --json

## lumen range

按字符、段落或句子读取 · read

**book_id**（必填）图书编号 · **start**全书起点（含） · **end**全书终点（不含） · **start_paragraph**章内首段（含章标题） · **end_paragraph**章内末段 · **sentence**首段内句序 · **max_characters**字符上限，默认4000 · **max_tokens**估算预算，每字符按一个token · **cursor**上页游标 · **include_metadata**附带元数据 · **include_notes**附带笔记 · **include_layout**返回 EPUB 或 CBZ 插图编号、链接和排版范围，默认关闭 · **agent**独立Agent标识

    lumen range --book-id 1 --json

## lumen search

单书检索 · read

**query**（必填）单行检索 · **book_id**（必填）图书编号 · **context**命中前后各取的字符数 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **desc**降序 · **agent**独立Agent标识

    lumen search --query "潮水" --book-id 1 --json

## lumen search --all

跨书检索 · read

**query**（必填）单行检索 · **context**命中前后各取的字符数 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **desc**降序 · **agent**独立Agent标识

    lumen search --all --query "潮水" --json

## lumen progress get

查询进度，默认本Agent · read

**book_id**（必填）图书编号 · **actor**查询人类或本Agent进度 · **agent**独立Agent标识

    lumen progress get --book-id 1 --json

## lumen progress set

仅设置本Agent进度 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **agent**独立Agent标识

    lumen progress set --book-id 1 --start 25 --json

## lumen context

获取人类进度附近文本 · read

**book_id**图书编号 · **before**人类进度之前的字数 · **after**人类进度之后的字数 · **agent**独立Agent标识

    lumen context --before 500 --json

## lumen selection

读取当前选区 · read

**agent**独立Agent标识

    lumen selection  --json

## lumen open

阅读器预览 · write

**book_id**（必填）图书编号 · **chapter**章节序号 · **start**全书起点（含） · **agent**独立Agent标识

    lumen open --book-id 1 --json

## lumen prefs get

获取自定义排版 · read

**agent**独立Agent标识

    lumen prefs get  --json

## lumen prefs set

修改排版 · write

**immersive**隐藏阅读工具栏 · **pin_toc**固定目录 · **pin_notes**固定批注 · **mode**阅读方式 · **turn**分页动效，卷页、滑动、渐隐或无动画 · **font**字体家族名 · **weight**字重 · **size**字号 · **line**行高倍数 · **spacing**字距 · **paragraph**段间距 · **width**栏宽 · **margin**左右边距（像素） · **bottom_margin**下边距（像素，含页脚） · **indent**首行缩进 · **theme**阅读配色，light（白色）、paper（暖纸）、sepia（旧书）、tea（茶笺）、blush（桃粉）、sage（浅绿）、jade（青瓷）、mist（雾蓝）、lilac（丁香）、silver（银灰）、cocoa（暮棕）、pine（松墨）、midnight（夜航）、dark（深色）、oled（纯黑） · **color**文字或标注色 · **background**背景或空串 · **agent**独立Agent标识

    lumen prefs set --size 21 --json

## lumen history

访问历史 · read

**offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **agent**独立Agent标识

    lumen history  --json

## lumen capabilities

列出支持的操作 · read

**agent**独立Agent标识

    lumen capabilities  --json

## lumen notes list

查询笔记 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    lumen notes list --book-id 1 --json

## lumen notes add

创建笔记 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **text**（必填）批注或Markdown正文 · **end**全书终点（不含） · **model**模型名 · **agent**独立Agent标识

    lumen notes add --book-id 1 --start 0 --text "叙事视角" --json

## lumen highlights list

查询高亮 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    lumen highlights list --book-id 1 --json

## lumen highlights add

创建高亮 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **end**（必填）全书终点（不含） · **color**（必填）文字或标注色 · **agent**独立Agent标识

    lumen highlights add --book-id 1 --start 0 --end 8 --color "#f4d76b" --json

## lumen bookmarks list

查询书签 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    lumen bookmarks list --book-id 1 --json

## lumen bookmarks add

创建书签 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **text**批注或Markdown正文 · **agent**独立Agent标识

    lumen bookmarks add --book-id 1 --start 0 --json

## lumen analysis list

查询分析 · read

**book_id**（必填）图书编号 · **offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **start**全书起点（含） · **end**全书终点（不含） · **agent**独立Agent标识

    lumen analysis list --book-id 1 --json

## lumen analysis add

创建分析 · write

**book_id**（必填）图书编号 · **start**（必填）全书起点（含） · **end**（必填）全书终点（不含） · **model**（必填）模型名 · **text**（必填）批注或Markdown正文 · **topic**（必填）分析主题 · **agent**独立Agent标识

    lumen analysis add --book-id 1 --start 0 --end 8 --model "local" --text "叙事视角" --topic "characters" --json

## lumen notes update

修改自己的笔记 · write

**book_id**（必填）图书编号 · **id**（必填）标注或插图编号 · **text**（必填）批注或Markdown正文 · **agent**独立Agent标识

    lumen notes update --book-id 1 --id 1 --text "叙事视角" --json

## lumen marks delete

确认删除自己的标注 · admin

**book_id**（必填）图书编号 · **id**（必填）标注或插图编号 · **confirm**（必填）确认本次删除或恢复 · **agent**独立Agent标识

    lumen marks delete --book-id 1 --id 1 --confirm true --json

## lumen export

导出 Markdown 工作区 · write

**book_id**（必填）图书编号 · **agent**独立Agent标识

    lumen export --book-id 1 --json

## lumen backup

新建数据库快照 · admin

**path**（必填）本地路径 · **agent**独立Agent标识

    lumen backup --path "/tmp/Lumen.sqlite" --json

## lumen shelves save

保存智能书架，rating 表示最低星数 · write

**name**（必填）智能书架名 · **status**阅读状态 · **tags**逗号分隔标签 · **category**分类 · **author**作者 · **favorite**收藏 · **rating**星级 · **agent**独立Agent标识

    lumen shelves save --name "晚间阅读" --json

## lumen shelves list

查询智能书架规则 · read

**offset**跳过结果数 · **limit**返回条数，默认100，检索默认30 · **filter**包含字符串 · **sort**排序字段 · **desc**降序 · **agent**独立Agent标识

    lumen shelves list  --json

## lumen shelves delete

删除智能书架规则 · write

**name**（必填）智能书架名 · **agent**独立Agent标识

    lumen shelves delete --name "晚间阅读" --json

## lumen books delete

从书库移除，需本机指定 LUMEN_APPROVE_DELETE · admin

**book_id**（必填）图书编号 · **confirm**（必填）确认本次删除或恢复 · **agent**独立Agent标识

    lumen books delete --book-id 1 --confirm true --json

## lumen restore

恢复快照，需本机指定 LUMEN_APPROVE_RESTORE · admin

**path**（必填）本地路径 · **confirm**（必填）确认本次删除或恢复 · **agent**独立Agent标识

    lumen restore --path "/tmp/Lumen.sqlite" --confirm true --json

## lumen stats

人类阅读统计 · read

**month**本地年月 · **year**本地年份 · **agent**独立Agent标识

    lumen stats --year "2026" --json
