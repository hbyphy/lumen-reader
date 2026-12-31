"""Measured end-to-end TXT smoke test, isolated from the default library."""

import pathlib, subprocess as sp, os, tempfile, time, json, sys

with tempfile.TemporaryDirectory() as d:
    os.environ["LUMEN_HOME"] = d
    book = pathlib.Path(d) / "长篇测试.txt"
    line = "海岛清晨，远处渡轮驶入了雾中。" * 6 + "潮水再次退去。\n"
    with book.open("w") as f:
        for i in range(1, 2001):
            f.write("第%d章 航线\n" % i + line * 55)
        f.write("完结测试标记")

    def call(*args):
        start = time.monotonic()
        r = json.loads(sp.check_output([sys.argv[1], *args, "--json"]))
        print(args[0], round(time.monotonic() - start, 3), "s", flush=True)
        return r

    call("books", "import", book)
    b = call("books", "info", "--book-id", "1")
    assert b["length"] >= 10000000
    print(b["length"], "characters")
    assert call("chapters", "list", "--book-id", "1")["total"] == 2000
    assert len(call("read", "--book-id", "1", "--chapter", "2000")["content"]) == 4000
    assert call("search", "完结测试标记", "--all")["total"] == 1
    assert call("search", "潮水再次", "--all", "--limit", "3")["total"] == 110000
    assert call("stats")["chars"] == 0
