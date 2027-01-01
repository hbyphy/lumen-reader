"""Small, reproducible EPUB 3. Its local illustration is a generated PNG test pattern."""

from pathlib import Path
import struct
import math
import zlib
import zipfile


def illustration():
    def chunk(name, body):
        return (
            struct.pack(">I", len(body))
            + name
            + body
            + struct.pack(">I", zlib.crc32(name + body))
        )

    w, h = 720, 276
    pixels = bytearray()
    for y in range(h):
        pixels.append(0)
        for x in range(w):
            rgb = (238, 221, 186)
            if (x - 470) ** 2 + (y - 91) ** 2 < 48**2:
                rgb = (203, 104, 68)
            if y > 143 + 28 * math.sin(x / 99) + 15 * math.cos(x / 33):
                rgb = (125, 156, 143)
            if y > 163 + 36 * math.sin(x / 190) + 12 * math.cos(x / 49):
                rgb = (67, 112, 109)
            if y > 191:
                rgb = (43, 84, 91)
                if y % 9 == 1 and (x + y * 68) % 173 < 97:
                    rgb = (90, 128, 124)
                if y % 5 == 0 and abs(x - 472 + y % 13 - 6) < 44 - (y - 191) // 3:
                    rgb = (236, 176, 117)
            if 125 < y < 181 and abs(x - 152) < (y - 90) / 6:
                rgb = (252, 242, 211)
            if (y == 125 and abs(x - 152) < 16) or (110 < y < 125 and abs(x - 152) < 8):
                rgb = (39, 66, 72)
            if 101 < y <= 110 and abs(x - 152) < y - 100:
                rgb = (184, 82, 58)
            if y > 164 + abs(x - 150) * 0.32 + 3 * math.sin(x / 15):
                rgb = (31, 58, 64)
            pixels.extend(rgb)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(pixels))
        + chunk(b"IEND", b"")
    )


def make(file):
    with zipfile.ZipFile(file, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr(
            "META-INF/container.xml",
            '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
        )
        z.writestr(
            "OPS/book.opf",
            """<package xmlns="http://www.idpf.org/2007/opf">
          <metadata><title>灯塔与潮汐</title><creator>林泊舟</creator></metadata>
          <manifest>
          <item id="a" href="Text/start.xhtml" media-type="application/xhtml+xml"/>
          <item id="b" href="Text/notes%201.xhtml" media-type="application/xhtml+xml"/>
          <item id="c" href="Text/plate.xhtml" media-type="application/xhtml+xml"/>
          <item id="css" href="Styles/chapter.css" media-type="text/css"/>
          <item id="img" href="Images/dusk%20light.png" media-type="image/png"/>
          </manifest><spine><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/></spine></package>""",
        )
        z.writestr(
            "OPS/Styles/chapter.css",
            """@import url(https://invalid.invalid/evil);
            h1.chapter { color: #547064; border-left: .18em solid #284e46;
              padding-left: .5em; font-size: 112%; margin: 0.75em 0 1em;
              background: url(https://invalid.invalid/evil); position: fixed; }
            h1 { color: #000; }""",
        )
        z.writestr("OPS/Images/dusk light.png", illustration())
        z.writestr(
            "OPS/Text/start.xhtml",
            """<html xmlns:epub="http://www.idpf.org/2007/ops"><head>
          <link rel="stylesheet" href="../Styles/chapter.css"/>
          <style>h1 {text-align:center}</style></head><body>
          <h1 class="chapter" style="text-align:left">第一章 暮色航标</h1>
          <p id="source">傍晚六点，岛上最后一班船驶出港湾。远处的<strong>白色灯塔</strong>亮了。<a href="notes%201.xhtml#n1" epub:type="noteref"><sup>〔1〕</sup></a></p>
          <figure><img src="../Images/dusk%20light.png" alt="落日与灯塔"/><figcaption>图一　西海岸的灯塔</figcaption></figure>
          <p>关于光的颜色和闪烁的间隔，详见<a href="notes%201.xhtml#log">航海日志</a>。还可以查阅<a href="https://example.org/chart">在线海图</a>。</p>
          <p>下一节从<a href="#bay">灯塔下的海湾</a>说起。</p>
          <p id="bay">从海湾绕到另一侧，灯光投在栈桥上。</p>
          <script>evil()</script><iframe src="https://invalid.invalid"></iframe>
          <p><a href="javascript:bad()">不可执行</a><a href="file:///tmp/private">本地路径</a><img src="https://invalid.invalid/track.png"/></p>
          </body></html>""",
        )
        z.writestr(
            "OPS/Text/notes 1.xhtml",
            """<html><body><h1>航海手记</h1>
          <hr/><aside id="n1" role="doc-footnote"><p>〔1〕灯塔的闪光间隔可以帮助水手确认航标。<a href="start.xhtml#source">回到正文</a></p></aside>
          <h2 id="log">航海日志</h2><p>凌晨四点，海上起雾。西风，能见度低。</p>
          <p><a href="plate.xhtml">转到图版</a></p></body></html>""",
        )
        z.writestr(
            "OPS/Text/plate.xhtml",
            """<html><body><a href="start.xhtml#source"><svg xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="../Images/dusk%20light.png"/></svg></a></body></html>""",
        )


if __name__ == "__main__":
    import sys

    make(Path(sys.argv[1]))
