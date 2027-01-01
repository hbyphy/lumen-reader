"""Local CBZ, nested folder and image-only EPUB fixtures. No network or extra packages."""

import base64
from pathlib import Path
import struct
import json
import subprocess
import os
import sys
import tempfile
import zipfile
import zlib


def pattern(w, h):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    pixels = bytearray()
    for y in range(h):
        pixels.append(0)
        color = [(25, 63, 76), (200, 123, 89), (40, 115, 128)][(y * 3) // h]
        if y % (h // 3) < 6:
            color = (252, 249, 238)
        pixels.extend(bytes(color) * w)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels))
            + chunk(b"IEND", b""))


def make(root):
    files = root / "海边手记"
    files.mkdir()
    with zipfile.ZipFile(root / "sail.cbz", "w", zipfile.ZIP_DEFLATED) as cbz:
        cbz.writestr("ComicInfo.xml", "<ComicInfo><Title>晚风</Title><Writer>灯塔</Writer></ComicInfo>")
        cbz.writestr("__MACOSX/0.png", b"skip")
        cbz.writestr("._1.png", b"skip")
        for i in [10, 12, 2, 1, 3, 11]:
            path = f"vol1/{i}.PNG"
            data = pattern(920 if i == 10 else 405 + i, 1530 if i == 12 else 640)
            cbz.writestr("./" + path, data)
            (files / path).parent.mkdir(exist_ok=True)
            (files / path).write_bytes(data)
    with zipfile.ZipFile(root / "manga.epub", "w") as epub:
        epub.writestr("mimetype", "application/epub+zip")
        epub.writestr("META-INF/container.xml", '<container><rootfile full-path="OPS/book.opf"/></container>')
        epub.writestr("OPS/book.opf", """<package><metadata><title>海岸线</title></metadata>
        <manifest><item id="b" href="2.png" media-type="image/png"/>
        <item id="c" href="1.png" media-type="image/png"/>
        <item id="a" href="page.xhtml" media-type="application/xhtml+xml"/></manifest>
        <spine page-progression-direction="rtl"><itemref idref="a"/><itemref idref="c"/></spine></package>""")
        epub.writestr("OPS/page.xhtml", '<html><body><img src="2.png"/></body></html>')
        epub.writestr("OPS/1.png", pattern(350, 144))  # Last page shorter than the window
        epub.writestr("OPS/2.png", pattern(351, 500))


def check(bin_path):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        make(root)
        env = dict(os.environ, LUMEN_HOME=str(root / "library"), LUMEN_PERMISSION="write")
        def call(*args):
            return json.loads(subprocess.check_output([bin_path, *args, "--json"], env=env))

        book = call("books", "import", root / "sail.cbz")["book_id"]
        assert call("books", "info", "--book-id", str(book))["title"] == "晚风"
        folder = ("books", "import", root / "海边手记", "--comic-folder")
        other = call(*folder)["book_id"]
        assert call(*folder)["duplicate"]
        epub = call("books", "import", root / "manga.epub")["book_id"]
        for i in (root / "海边手记/vol1").iterdir():
            i.unlink()
        for b in [book, other, epub]:
            args = ["--book-id", str(b)]
            assert call("books", "info", *args)["has_cover"]
            r = call("range", *args, "--include-layout")
            expected = [351, 350] if b == epub else [406, 407, 408, 920, 416, 417]
            pages = r["layout"]
            assert [v["width"] for v in pages] == expected
            url = call("illustration", *args, "--id", str(pages[1]["id"]))["image"]
            assert base64.b64decode(url.split(",")[1]) == pattern(expected[1], 144 if b == epub else 640)
        print("PASS CBZ, nested folder snapshot and duplicates, EPUB spine order and image retrieval")


if __name__ == "__main__":
    if sys.argv[1] == "--check":
        check(sys.argv[2])
    else:
        make(Path(sys.argv[1]))
