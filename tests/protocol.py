"""Exercise real binaries through their public interfaces against generated books."""

import tempfile, json, subprocess as sp, pathlib, os, sys, sqlite3

build = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "target/debug").resolve()
tmp = tempfile.TemporaryDirectory()
root = pathlib.Path(tmp.name)
os.environ.update(LUMEN_HOME=str(root), LUMEN_PERMISSION="write")
sp.run([sys.executable, "tests/books.py", root / "books"], check=True)


def cli(*args):
    return json.loads(sp.check_output([build / "lumen", *args, "--json"]))


assert cli("books", "import", root / "books")["total"] == 8
books = cli("books", "list")["items"]
assert len(books) == 8
proc = sp.Popen([build / "lumen-mcp"], stdin=sp.PIPE, stdout=sp.PIPE, text=True)


def rpc(method, params={}):
    proc.stdin.write(
        json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)) + "\n"
    )
    proc.stdin.flush()
    return json.loads(proc.stdout.readline())["result"]


assert rpc("initialize", dict(protocolVersion="2025-11-25"))["capabilities"] == {
    "tools": {}
}
tools = {t["name"]: t for t in rpc("tools/list")["tools"]}


def call(name, **args):
    r = rpc("tools/call", dict(name=name, arguments=args))
    assert not r["isError"], r
    data = r["structuredContent"]
    try:
        import jsonschema

        jsonschema.validate(data, tools[name]["outputSchema"])
    except ImportError:
        pass
    return data


for b in books:
    id = b["book_id"]
    assert call("get_book", book_id=id) == b
    r = call("read_chapter", book_id=id, chapter=1, include_metadata=True)
    assert "evil" not in r["content"] and "�" not in r["content"]
    assert b["author"] and b["title"]
    if b["format"] == "txt":
        assert call("list_chapters", book_id=id)["total"] == 7
# The v1 fixture has identical text coordinates. Remove the optional cache
# and exercise the lazy legacy path through a fresh CLI connection.
legacy = next(b["book_id"] for b in books if b["format"] == "epub")
plain = call("read_range", book_id=legacy)
with sqlite3.connect(root / "library.sqlite") as db:
    db.execute("DROP TABLE epub_parts")
rebuilt = cli("range", "--book-id", str(legacy), "--include-layout")
assert rebuilt["content"] == plain["content"]
with sqlite3.connect(root / "library.sqlite") as db:
    assert db.execute(
        "SELECT count(*) FROM epub_parts WHERE book=? AND start=-1", (legacy,)
    ).fetchone() == (1,)
id = next(b["book_id"] for b in books if b["format"] == "txt")
p = dict(book_id=id)
r = call("read_chapter", **p, chapter=1, max_characters=5)
assert (
    call("read_range", **p, cursor=r["next_cursor"])["content"]
    == call("read_chapter", **p, chapter=1)["content"][5:]
)
assert (
    call("read_chapter", **p, chapter=1, start_paragraph=2, sentence=2, max_tokens=2)[
        "content"
    ]
    == "白色"
)
assert call("search_book", **p, query="潮水")["total"] > 0
assert call("search_library", query="潮水正在", limit=2) == cli(
    "search", "潮水正在", "--all", "--limit", "2"
)
call("set_reading_progress", **p, agent="A", start=25)
assert call("get_reading_progress", **p, agent="A")["start"] == 25
assert call("get_reading_progress", **p, agent="B")["start"] == 0
assert call("get_reading_progress", **p, actor="human")["start"] == 0
assert rpc("tools/call", dict(name="read_range", arguments=dict(**p, bad_field=True)))[
    "isError"
]
assert rpc(
    "tools/call", dict(name="set_reading_progress", arguments=dict(**p, start=-1))
)["isError"]
nid = call("create_note", **p, start=2, end=7, text="测试")["id"]
call("update_note", **p, id=nid, text="更新")
call("create_highlight", **p, start=2, end=7, color="#f4d76b")
call("create_bookmark", **p, start=1)
call(
    "save_analysis", **p, start=1, end=7, topic="timeline", text="第一章", model="test"
)
assert (
    call("read_chapter", **p, chapter=1, include_notes=True)["notes"][0]["text"]
    == "更新"
)
for kind in ["notes", "highlights", "bookmarks", "analysis"]:
    assert call("list_" + kind, **p)["total"] == 1
workspace = pathlib.Path(call("export_markdown", **p)["workspace"])
assert (workspace / "analysis/timeline.md").is_file()
assert (workspace / "original/book.txt").read_bytes() in [
    f.read_bytes() for f in (root / "books").glob("*.txt")
]
call("get_reader_preferences")
assert (
    call("set_reader_preferences", mode="double", size=19, weight=500)["preferences"][
        "weight"
    ]
    == 500
)
assert cli("prefs", "set", "--weight", "400")["preferences"]["weight"] == 400
assert call("get_statistics")["days"] == []
# A second fixture exercises binary data and typed links without embedding XHTML.
from illustrated import make

make(root / "sample.epub")
sample = call("import_book", path=str(root / "sample.epub"))["book_id"]
source = dict(book_id=sample)
rich = call("read_range", **source, include_layout=True)
assert rich == cli("range", "--book-id", str(sample), "--include-layout")
assert "layout" not in call("read_range", **source)
assert "evil" not in str(rich) and "javascript:" not in str(rich)
titles = [p for p in rich["layout"] if p["kind"] == "heading"]
assert titles[0]["start"] == 0
assert titles[0]["heading"] == dict(
    level=1, color="#547064", rule=0.18, rule_color="#284e46", inset=0.5,
    size=1.12, before=0.75, after=1.0, align="left",
)
assert titles[-1]["heading"]["level"] == 2
# Simulate an existing layout. Only the heading hints should be added.
with sqlite3.connect(root / "library.sqlite") as db:
    db.execute("DELETE FROM epub_parts WHERE book=? AND kind='heading'", (sample,))
    db.execute("UPDATE epub_parts SET destination='' WHERE book=? AND start=-1", (sample,))
upgraded = call("read_range", **source, include_layout=True)
assert upgraded["content"] == rich["content"]
assert [p for p in upgraded["layout"] if p["kind"] != "heading"] == [
    p for p in rich["layout"] if p["kind"] != "heading"
]
assert [p["heading"] for p in upgraded["layout"] if p["kind"] == "heading"] == [
    p["heading"] for p in titles
]
assert cli("range", "--book-id", str(sample), "--include-layout") == upgraded
assert call("set_reader_preferences", bottom_margin=34)["preferences"]["bottom_margin"] == 34
assert rpc("tools/call", dict(name="set_reader_preferences", arguments={"bottom_margin": 2}))["isError"]
links = [p for p in rich["layout"] if p["kind"] == "link"]
assert len(links) == 5 and rich["content"][links[0]["target"] :].startswith("航海日志")
assert rich["content"][links[1]["target"] :].startswith("从海湾绕到")
footnote = next(p for p in rich["layout"] if p["kind"] == "note")
assert rich["content"][footnote["target"] :].startswith("〔1〕灯塔")
for kind in ["separator", "endnote"]:
    boundary = next(p for p in rich["layout"] if p["kind"] == kind)
    assert boundary["start"] == boundary["end"] == footnote["target"]
external = [p["url"] for p in rich["layout"] if p["kind"] == "external"]
assert external == ["https://example.org/chart"]
images = [p for p in rich["layout"] if p["kind"] == "image"]
assert len(images) == 2 and all(i["width"] == 720 for i in images)
assert links[-1]["start"] == images[-1]["start"]
for image in images:
    assert call("get_illustration", **source, id=image["id"])["image"].startswith(
        "data:image/png;base64,"
    )
for style in ("curl", "slide", "fade", "none"):
    assert call("set_reader_preferences", turn=style)["preferences"]["turn"] == style
themes = json.loads(pathlib.Path("ui/themes.json").read_text())
for theme in themes:
    assert call("set_reader_preferences", theme=theme)["preferences"]["theme"] == theme
assert rpc(
    "tools/call", dict(name="set_reader_preferences", arguments=dict(turn="bad"))
)["isError"]
with sqlite3.connect(root / "library.sqlite") as db:
    db.execute("UPDATE books SET guarded=1 WHERE id=?", (sample,))
    db.execute(
        "INSERT INTO progress VALUES(?, 'human',?,0)", (sample, images[0]["start"])
    )
safe = call("read_range", **source, include_layout=True)
assert not any(
    p["kind"] in ("image", "link", "note", "external") for p in safe["layout"]
)
assert rpc(
    "tools/call",
    dict(name="get_illustration", arguments=dict(**source, id=images[0]["id"])),
)["isError"]
with sqlite3.connect(root / "library.sqlite") as db:
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("DELETE FROM books WHERE id=?", (sample,))
proc.stdin.close()
assert proc.wait() == 0
# Only explicit local approval may remove a book.
args = [build / "lumen", "books", "delete", "--book-id", str(id), "--confirm", "--json"]
os.environ["LUMEN_PERMISSION"] = "read"


def reject(argv):
    r = sp.run(argv, capture_output=True)
    assert r.returncode == 2 and json.loads(r.stdout)["error"]["code"] == "E_PERMISSION"


reject(args)
reject([build / "lumen", "prefs", "set", "--immersive", "true"])
os.environ["LUMEN_PERMISSION"] = "admin"
os.environ.pop("LUMEN_APPROVE_DELETE", None)
reject(args)
assert cli("shelves", "save", "--name", "小说", "--status", "unread")["ok"]
assert cli("shelves", "list")["items"][0]["status"] == "unread"
original = cli("books", "info", "--book-id", str(id))
assert original["display_title"] == ""


def set_label(name):
    return cli("books", "update", "--book-id", str(id), "--display-title", name)


named = set_label("  夜航  ")
assert named == {**original, "display_title": "夜航"}
assert cli("books", "info", "--book-id", str(id)) == named
assert cli("backup", "--path", root / "snapshot.sqlite")["ok"]
os.environ["LUMEN_APPROVE_DELETE"] = str(id)
assert json.loads(sp.check_output(args))["ok"]
assert cli("books", "list")["total"] == 7
with sqlite3.connect(root / "library.sqlite") as db:
    assert not db.execute(
        "SELECT 1 FROM settings WHERE key=?", (f"display_title:{id}",)
    ).fetchone()
os.environ["LUMEN_APPROVE_RESTORE"] = str(root / "snapshot.sqlite")
assert cli("restore", "--path", root / "snapshot.sqlite", "--confirm")["ok"]
assert cli("books", "list")["total"] == 8
assert cli("books", "info", "--book-id", str(id)) == named
assert set_label("") == original
print("PASS", len(tools), "available tools, 9 books, CLI and MCP")
