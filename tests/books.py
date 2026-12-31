import sys, pathlib, zipfile

root = pathlib.Path(sys.argv[1])
root.mkdir(exist_ok=True, parents=True)
names = [
    "潮汐来信",
    "山野观测手记",
    "月光的背面",
    "春天的地图",
    "雾中车站",
    "时间的河流",
    "看不见的群岛",
    "小城夜航",
]
authors = ["林泊舟", "顾南风", "程知远", "苏青岚", "许问秋", "宋川", "沈望舒", "陆行之"]
text = """傍晚五点，渡轮靠上北岸。白色的缆绳穿过铁环时，码头上的灯一盏接一盏亮了起来。
我在岛上住的那一年，每天清晨都能听见一声短促的汽笛。雾浓的时候，声音听起来很近，像有人站在窗前，隔着玻璃轻轻地敲门。
“信是从哪里寄来的？”我问。
父亲把信封翻过来，指着一枚褪了色的邮戳。那是一个我从未听过的地名，写在海图最北端的空白里。纸上有细小的盐粒，一碰就掉进木板的缝隙。
窗外，潮水正在退去。先是几块长满青苔的石头，随后是连成一条线的防波堤，再往远处，隐约露出一截生锈的铁轨。
沿着这条路走下去，会走到海的另一边吗？"""
for i, (title, author) in enumerate(zip(names, authors)):
    data = "\n".join(
        h + "\n" + (text + "\n") * 4
        for h in [
            "序章  渡口",
            "第001章  北岸的来信",
            "第三卷 风起",
            "第二章  岛屿",
            "楔子",
            "番外 雨夜",
            "尾声  远方",
        ]
    )
    if i == 2:
        with zipfile.ZipFile(root / (title + ".epub"), "w") as z:
            z.writestr("mimetype", "application/epub+zip")
            z.writestr(
                "META-INF/container.xml",
                '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>',
            )
            z.writestr(
                "OEBPS/book.opf",
                f'<package><metadata><title>{title}</title><creator>{author}</creator></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>',
            )
            z.writestr(
                "OEBPS/a.xhtml",
                f"<html><body><script>evil()</script><h1>第一章 测试</h1><p>{text}</p></body></html>",
            )
    elif i == 1:
        (root / (title + ".md")).write_text(
            f"---\ntitle: {title}\nauthor: {author}\n---\n## 出发\n**晴天**\n"
            + data
            + title
        )
    else:
        (root / (title + " - " + author + ".txt")).write_text(
            data + title, encoding=["utf8", "gbk", "gb18030"][i % 3]
        )
