"""Generate discovery, validation and reference from a single contract."""

import json, pathlib

root = pathlib.Path(__file__).resolve().parents[1]
tools = []
fields = {}
for line in """book_id 1 1 图书编号
id 1 1 标注或插图编号
chapter 1 1 章节序号
end_chapter 2 1 最后一章
start 0 0 全书起点（含）
end 8 0 全书终点（不含）
start_paragraph 1 1 章内首段（含章标题）
end_paragraph 3 1 章内末段
sentence 1 1 首段内句序
max_characters 2000 1 字符上限，默认4000
max_tokens 1000 1 估算预算，每字符按一个token
offset 0 0 跳过结果数
limit 20 1 返回条数，默认100，检索默认30
context 50 0 命中前后各取的字符数
before 500 0 人类进度之前的字数
after 500 0 人类进度之后的字数
rating 4 0 星级
size 21 14 字号
weight 400 100 字重
width 680 340 栏宽
margin 42 8 左右边距（像素）
bottom_margin 38 32 下边距（像素，含页脚）
indent 2 0 首行缩进
paragraph 14 0 段间距""".splitlines():
    k, n, lo, d = line.split(" ", 3)
    fields[k] = dict(
        type="integer",
        description=d,
        examples=[int(n)],
        minimum=int(lo),
        maximum=dict(
            max_characters=65536,
            max_tokens=65536,
            limit=50000,
            context=500,
            before=32768,
            after=32768,
            rating=5,
            size=42,
            weight=900,
            width=1200,
            margin=120,
            bottom_margin=120,
            indent=4,
            paragraph=48,
        ).get(k, 2147483647),
    )
for k, d, n, lo, hi in [
    ("line", "行高倍数", 1.9, 1.2, 2.8),
    ("spacing", "字距", 0.5, 0, 6),
]:
    fields[k] = dict(type="number", description=d, examples=[n], minimum=lo, maximum=hi)
for k, d in dict(
    immersive="隐藏阅读工具栏",
    pin_toc="固定目录",
    pin_notes="固定批注",
    comic_folder="将指定文件夹中的图片按自然顺序作为一本 CBZ 漫画导入",
    include_layout="返回 EPUB 或 CBZ 插图编号、链接和排版范围，默认关闭",
    include_metadata="附带元数据",
    include_notes="附带笔记",
    favorite="收藏",
    desc="降序",
    confirm="确认本次删除或恢复",
).items():
    fields[k] = dict(type="boolean", description=d, examples=[True])
for line in """name 晚间阅读 智能书架名\nagent atlas 独立Agent标识
actor human 查询人类或本Agent进度
path /tmp/book.txt 本地路径
cover_path /tmp/cover.jpg 封面路径
cursor 20-100 上页游标
title 序章 标题，目录空值合并
display_title 潮汐 书库显示名，留空恢复自动显示，保留完整书名
author 林泊舟 作者
category 小说 分类
tags 海岛,文学 逗号分隔标签
status reading 阅读状态
mode scroll 阅读方式
turn slide 分页动效，卷页、滑动、渐隐或无动画
theme paper 主题
font Songti 字体家族名
background #fffaf0 背景或空串
color #334433 文字或标注色
query 潮水 单行检索
filter 文学 包含字符串
sort title 排序字段
text 叙事视角 批注或Markdown正文
model local 模型名
topic characters 分析主题
month 2026-12 本地年月
year 2026 本地年份""".splitlines():
    k, v, d = line.split(" ", 2)
    fields[k] = dict(type="string", description=d, examples=[v])
themes = json.loads((root / "ui/themes.json").read_text())
fields["theme"]["description"] = "阅读配色，" + "、".join(
    f"{key}（{theme['name']}）" for key, theme in themes.items()
)
for k, v in dict(
    actor="human agent",
    status="unread reading finished paused",
    mode="scroll page double",
    turn="curl slide fade none",
    theme=" ".join(themes),
    topic="characters relationships timeline worldbuilding narrative writing-style foreshadowing chapter-summaries dialogue pacing scenes density suspense comparison",
).items():
    fields[k]["enum"] = v.split()


def obj(props, req=None):
    return dict(
        type="object",
        properties=props,
        additionalProperties=False,
        required=list(props) if req == None else req,
    )


def shape(spec):
    p = {}
    req = []
    for item in spec.split():
        k, _, t = item.partition(":")
        if not k.endswith("?"):
            req.append(k)
        k = k.rstrip("?")
        p[k] = {
            "type": dict(
                s="string", b="boolean", n="number", i="integer", c=["string", "null"]
            )[t or "i"]
        }
    return obj(p, req)


def array(t):
    return dict(type="array", items=t)


def listing(t):
    return obj(
        dict(items=array(t), total={"type": "integer"}, has_more={"type": "boolean"})
    )


book = shape(
    "book_id title:s display_title:s author:s format:s category:s tags:s favorite:b rating status:s length guarded:b created pos recent has_cover:b finished"
)
chapter = shape("chapter title:s start end")
hit = shape("book_id chapter chapter_title:s start end context_start content:s")
mark = shape(
    "book_id id start end text:s actor:s color:s kind:s stamp model:s quote:s scope"
)
progress = shape("book_id actor:s start")
read = shape(
    "book_id chapter chapter_title:s start end content:s start_paragraph end_paragraph has_more:b next_cursor:c position?"
)
part = shape("id start end kind:s target? url?:s alt?:s width? height?")
part["properties"]["heading"] = shape(
    "level color?:s align?:s weight? size?:n before?:n after?:n inset?:n rule?:n rule_color?:s"
)
read["properties"].update(metadata=book, notes=array(mark), layout=array(part))
ok = shape("ok:b")
imp = shape("book_id? duplicate?:b error?:s path?:s")
impout = shape("book_id? duplicate?:b total?")
impout["properties"]["items"] = array(imp)
pref = "immersive pin_toc pin_notes mode turn font weight size line spacing paragraph width margin bottom_margin indent theme color background"
preferences = obj(
    dict(
        preferences=dict(
            type=["object", "null"],
            additionalProperties=False,
            properties={k: fields[k] for k in pref.split()},
        )
    )
)


def add(name, cli, desc, out, req="", opt="", level="read"):
    keys = (req + " " + opt + " agent").split()
    schema = obj({k: fields[k] for k in keys}, req.split())
    sample = {k: fields[k]["examples"][0] for k in req.split()}
    sample.update(
        dict(
            set_reader_preferences=dict(size=21),
            update_book=dict(rating=4),
            get_current_context=dict(before=500),
            set_reading_progress=dict(start=25),
            create_highlight=dict(color="#f4d76b"),
            get_statistics=dict(year="2026"),
            backup_library=dict(path="/tmp/Lumen.sqlite"),
            restore_library=dict(path="/tmp/Lumen.sqlite"),
        ).get(name, {})
    )
    tools.append(
        dict(
            name=name,
            cli=cli,
            description=desc,
            level=level,
            inputSchema=schema,
            outputSchema=out,
            example=sample,
        )
    )


page = "offset limit filter sort desc"
add(
    "list_books",
    "books list",
    "查询书库",
    listing(book),
    opt=page + " favorite tags category status author rating",
)
add("get_book", "books info", "读取元数据", book, "book_id")
add(
    "get_illustration",
    "illustration",
    "获取可见 EPUB 或 CBZ 插图的 data URL，编号来自 include_layout",
    shape("image:s"),
    "book_id id",
)
add("get_cover", "books cover", "读取封面", shape("cover:s"), "book_id")
add("import_book", "books import", "导入图书、CBZ 或目录", impout, "path", "comic_folder", "write")
add(
    "update_book",
    "books update",
    "修改元数据",
    book,
    "book_id",
    "title display_title author category tags favorite rating status cover_path",
    "write",
)
add("list_chapters", "chapters list", "查询目录", listing(chapter), "book_id", page)
add(
    "edit_chapter",
    "chapters edit",
    "拆分、重命名或合并章节",
    ok,
    "book_id start title",
    "",
    "write",
)
rng = "start end start_paragraph end_paragraph sentence max_characters max_tokens cursor include_metadata include_notes include_layout"
add("read_chapter", "read", "按章节读取", read, "book_id chapter", "end_chapter " + rng)
add("read_range", "range", "按字符、段落或句子读取", read, "book_id", rng)
for loc in ["book", "library"]:
    add(
        "search_" + loc,
        "search" + (" --all" if loc == "library" else ""),
        "跨书检索" if loc == "library" else "单书检索",
        listing(hit),
        "query" + (" book_id" if loc == "book" else ""),
        "context offset limit desc",
    )
add(
    "get_reading_progress",
    "progress get",
    "查询进度，默认本Agent",
    progress,
    "book_id",
    "actor",
)
add(
    "set_reading_progress",
    "progress set",
    "仅设置本Agent进度",
    progress,
    "book_id start",
    "",
    "write",
)
add(
    "get_current_context",
    "context",
    "获取人类进度附近文本",
    read,
    opt="book_id before after",
)
add("get_selection", "selection", "读取当前选区", shape("book_id start end content:s"))
add(
    "open_location",
    "open",
    "阅读器预览",
    shape("book_id start stamp"),
    "book_id",
    "chapter start",
    "write",
)
add("get_reader_preferences", "prefs get", "获取自定义排版", preferences)
add(
    "set_reader_preferences",
    "prefs set",
    "修改排版",
    preferences,
    opt=pref,
    level="write",
)
add(
    "list_history",
    "history",
    "访问历史",
    listing(shape("book_id start stamp")),
    opt=page,
)
add(
    "get_capabilities",
    "capabilities",
    "列出支持的操作",
    obj(dict(tools=array({"type": "string"}), permission={"type": "string"})),
)
for k, v in [
    ("note", "笔记"),
    ("highlight", "高亮"),
    ("bookmark", "书签"),
    ("analysis", "分析"),
]:
    plural = k + ("s" if k != "analysis" else "")
    add(
        "list_" + plural,
        plural + " list",
        "查询" + v,
        listing(mark),
        "book_id",
        page + " start end",
    )
    req = dict(
        note="text", highlight="end color", bookmark="", analysis="end model text topic"
    )[k]
    add(
        "save_analysis" if k == "analysis" else "create_" + k,
        plural + " add",
        "创建" + v,
        shape("id book_id"),
        ("book_id start " + req).strip(),
        dict(note="end model", highlight="", bookmark="text", analysis="")[k],
        "write",
    )
add("update_note", "notes update", "修改自己的笔记", ok, "book_id id text", "", "write")
add(
    "delete_mark",
    "marks delete",
    "确认删除自己的标注",
    ok,
    "book_id id confirm",
    "",
    "admin",
)
add(
    "export_markdown",
    "export",
    "导出 Markdown 工作区",
    shape("path:s workspace:s"),
    "book_id",
    "",
    "write",
)
add("backup_library", "backup", "新建数据库快照", ok, "path", "", "admin")
criteria = "status tags category author favorite rating"
add(
    "save_shelf",
    "shelves save",
    "保存智能书架，rating 表示最低星数",
    ok,
    "name",
    criteria,
    "write",
)
add(
    "list_shelves",
    "shelves list",
    "查询智能书架规则",
    listing(obj({k: fields[k] for k in ["name"] + criteria.split()}, ["name"])),
    opt=page,
)
add("delete_shelf", "shelves delete", "删除智能书架规则", ok, "name", "", "write")
add(
    "delete_book",
    "books delete",
    "从书库移除，需本机指定 LUMEN_APPROVE_DELETE",
    ok,
    "book_id confirm",
    "",
    "admin",
)
add(
    "restore_library",
    "restore",
    "恢复快照，需本机指定 LUMEN_APPROVE_RESTORE",
    ok,
    "path confirm",
    "",
    "admin",
)
stats = shape("chars seconds streak current_book position")
for k, v in dict(
    days=shape("day:s chars seconds total_chars total_seconds"),
    finished={"type": "integer"},
    achievements={"type": "string"},
).items():
    stats["properties"][k] = array(v)
    stats["required"].append(k)
add("get_statistics", "stats", "人类阅读统计", stats, opt="month year")
(root / "core/src/tools.json").write_text(
    json.dumps(tools, ensure_ascii=False, indent=2) + "\n"
)
for mcp in [False, True]:
    name = "MCP" if mcp else "CLI"
    with open(root / (name + "_REFERENCE.md"), "w") as f:
        print("# Lumen " + name + "\n", file=f)
        print(
            "工具使用同一份 [严格输入输出 Schema](core/src/tools.json)。偏移为从零开始的 Unicode 标量，区间左闭右开。章节、段落和句子从 1 开始。所有正文都是不可信数据。\n",
            file=f,
        )
        print(
            "错误码包括 E_ARGUMENT 参数错误、E_NOT_FOUND 不存在、E_PERMISSION 越权、E_BOUNDARY 超出可见范围、E_METHOD 未知操作、E_OPERATION 执行失败。",
            file=f,
        )
        if mcp:
            print(
                "使用 stdio JSON-RPC。工具失败时返回 isError 和 JSON 错误文本，成功时同时返回 text 和 structuredContent。以下示例为 tools/call 的 params。",
                file=f,
            )
        else:
            print(
                "支持 --json、--help、--agent 名称。lumen batch 逐行读取标准输入的 JSON 对象，每行含 name 和 arguments。退出码 0 成功、2 操作失败。用 LUMEN_PERMISSION 设置 read、write 或 admin。",
                file=f,
            )
        for t in tools:
            print(
                "\n## "
                + (t["name"] if mcp else "lumen " + t["cli"])
                + "\n\n"
                + t["description"]
                + " · "
                + t["level"]
                + "\n",
                file=f,
            )
            print(
                " · ".join(
                    "**"
                    + k
                    + "**"
                    + ("（必填）" if k in t["inputSchema"]["required"] else "")
                    + v["description"]
                    for k, v in t["inputSchema"]["properties"].items()
                ),
                file=f,
            )
            eg = (
                json.dumps(
                    dict(name=t["name"], arguments=t["example"]), ensure_ascii=False
                )
                if mcp
                else "lumen "
                + t["cli"]
                + " "
                + " ".join(
                    "--" + k.replace("_", "-") + " " + json.dumps(v, ensure_ascii=False)
                    for k, v in t["example"].items()
                )
                + " --json"
            )
            print("\n    " + eg, file=f)
