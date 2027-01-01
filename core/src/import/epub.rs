//! Convert untrusted EPUB markup to ranges in the same Unicode coordinate system as
//! highlights. Raw HTML, archive paths and scripts never enter the reading WebView.
mod headings;
use super::*;
use ego_tree::iter::Edge;
use scraper::{ElementRef, Html, Selector};
use std::collections::HashMap;
use zip::ZipArchive;

const MIB: u64 = 1024 * 1024;
struct Archive<R> {
    zip: ZipArchive<R>,
    used: u64,
}
impl<R: Read + Seek> Archive<R> {
    fn open(input: R) -> Result<Self> {
        Ok(Self {
            zip: ZipArchive::new(input)?,
            used: 0,
        })
    }
    fn get(&mut self, path: &str, limit: u64) -> Result<Vec<u8>> {
        let f = self.zip.by_name(path)?;
        ensure!(f.size() <= limit && self.used < 512 * MIB, "EPUB 解压超限");
        let mut data = vec![];
        f.take(limit + 1).read_to_end(&mut data)?;
        self.used += data.len() as u64;
        ensure!(
            data.len() as u64 <= limit && self.used <= 512 * MIB,
            "EPUB 解压超限"
        );
        Ok(data)
    }
    fn text(&mut self, path: &str) -> Result<String> {
        Ok(String::from_utf8(self.get(path, 32 * MIB)?)?)
    }
}
fn decode(s: &str) -> Option<String> {
    percent_encoding::percent_decode_str(s)
        .decode_utf8()
        .ok()
        .map(|v| v.into_owned())
}
// Resolve archive names only. No filesystem or network fallback.
fn relative(file: &str, href: &str) -> Option<String> {
    let path = decode(href.split(['#', '?']).next()?.trim())?;
    if path.contains([':', '\\', '\0']) || path.starts_with("//") {
        return None;
    }
    if path.is_empty() {
        return Some(file.to_owned());
    }
    let mut parts: Vec<_> = file.split('/').collect();
    parts.pop();
    if path.starts_with('/') {
        parts.clear()
    }
    for p in path.split('/') {
        match p {
            "" | "." => (),
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(p),
        }
    }
    Some(parts.join("/"))
}

pub fn web_url(raw: &str) -> Option<String> {
    let u = url::Url::parse(raw).ok()?;
    (matches!(u.scheme(), "http" | "https")
        && u.has_host()
        && u.username().is_empty()
        && u.password().is_none()
        && raw.len() <= 4096)
        .then(|| u.into())
}
fn internal(file: &str, href: &str) -> Option<String> {
    let path = relative(file, href)?;
    let id = decode(href.split_once('#').map_or("", |(_, id)| id))?;
    Some(format!("{path}#{id}"))
}

#[derive(Default)]
struct Part {
    start: usize,
    end: usize,
    kind: &'static str,
    destination: String,
    alt: String,
    width: usize,
    height: usize,
}
#[derive(Default)]
struct Section {
    heading: String,
    body: String,
    parts: Vec<Part>,
}
fn block(name: &str) -> bool {
    matches!(
        name,
        "p" | "div" | "br" | "li" | "section" | "h1" | "h2" | "h3" | "h4" | "blockquote" | "tr"
    )
}
fn element_part(el: ElementRef, path: &str) -> Option<Part> {
    let mut part = Part::default();
    part.kind = match el.value().name() {
        "a" => {
            let href = el.attr("href")?.trim();
            if href.is_empty() || href.len() > 4096 {
                return None;
            }
            if let Some(url) = web_url(href) {
                part.destination = url;
                "external"
            } else {
                part.destination = internal(path, href)?;
                let note = el
                    .attr("epub:type")
                    .unwrap_or("")
                    .split_whitespace()
                    .any(|s| s == "noteref")
                    || el.attr("role") == Some("doc-noteref")
                    || el
                        .ancestors()
                        .filter_map(|a| a.value().as_element())
                        .any(|a| a.name() == "sup")
                    || el.child_elements().any(|a| a.value().name() == "sup");
                if note { "note" } else { "link" }
            }
        }
        "b" | "strong" => "strong",
        "em" | "i" => "em",
        "sup" => "sup",
        "sub" => "sub",
        "s" | "del" => "strike",
        "u" => "underline",
        "code" | "kbd" => "code",
        "h2" | "h3" | "h4" | "h5" | "h6" => "subheading",
        "figcaption" => "caption",
        "blockquote" => "quote",
        _ => return None,
    };
    Some(part)
}
fn parse_html(
    path: &str,
    html: &Html,
    legacy: bool,
    mut heading_style: impl FnMut(ElementRef) -> Option<String>,
) -> Section {
    let mut sec = Section::default();
    let Some(body) = html.select(&Selector::parse("body").unwrap()).next() else {
        return sec;
    };
    let mut pending: HashMap<_, Part> = HashMap::new();
    let mut titles = HashMap::new();
    let mut skip = 0;
    let mut svg = 0;
    for edge in body.traverse() {
        let node = match edge {
            Edge::Open(n) | Edge::Close(n) => n,
        };
        let opening = matches!(edge, Edge::Open(_));
        let Some(el) = ElementRef::wrap(node) else {
            if opening
                && skip == 0
                && svg == 0
                && let Some(t) = node.value().as_text()
            {
                sec.body.push_str(t)
            }
            continue;
        };
        let name = el.value().name();
        if matches!(
            name,
            "script" | "style" | "noscript" | "iframe" | "object" | "template"
        ) {
            skip += if opening { 1 } else { -1 };
            continue;
        }
        if skip > 0 {
            continue;
        }
        if name == "svg" {
            svg += if opening { 1 } else { -1 };
        }
        let is_image = name == "img" || (name == "image" && svg > 0);
        if svg > 0 && !is_image {
            continue;
        }
        if !opening {
            if let Some((start, destination)) = titles.remove(&node.id()) {
                let end = sec.body.len();
                if end > start && end - start <= 4096 && !sec.body[start..end].trim().contains('\n')
                {
                    sec.parts.push(Part {
                        start,
                        end,
                        kind: "heading",
                        destination,
                        ..Part::default()
                    });
                }
            }
            if let Some(mut part) = pending.remove(&node.id()) {
                part.end = sec.body.len();
                // v1 had no placeholder for an image-only link.
                if part.end > part.start
                    || (legacy
                        && name == "a"
                        && sec
                            .parts
                            .last()
                            .is_some_and(|i| i.kind == "image" && i.start == part.start))
                {
                    sec.parts.push(part)
                }
            }
            if !legacy
                && matches!(
                    name,
                    "figure"
                        | "figcaption"
                        | "aside"
                        | "blockquote"
                        | "p"
                        | "li"
                        | "div"
                        | "h1"
                        | "h2"
                        | "h3"
                        | "h4"
                        | "tr"
                )
            {
                sec.body.push('\n');
            }
            continue;
        }
        if block(name)
            || (!legacy && matches!(name, "figure" | "figcaption" | "aside" | "h5" | "h6" | "hr"))
        {
            sec.body.push('\n');
        }
        let at = sec.body.len();
        // Point at the following normalized line without adding a character to the book.
        if !legacy {
            let kind = if name == "hr" {
                Some("separator")
            } else {
                [el.attr("epub:type"), el.attr("role")]
                    .into_iter()
                    .flatten()
                    .flat_map(str::split_whitespace)
                    .find_map(|v| match v.strip_prefix("doc-").unwrap_or(v) {
                        "appendix" | "endnotes" | "footnotes" | "rearnotes" => Some("separator"),
                        "footnote" | "endnote" | "rearnote" => Some("endnote"),
                        _ => None,
                    })
            };
            if let Some(kind) = kind {
                sec.parts.push(Part {
                    start: at,
                    end: at,
                    kind,
                    ..Part::default()
                });
            }
        }
        for id in [el.attr("id"), el.attr("name")]
            .into_iter()
            .flatten()
            .filter(|s| !s.is_empty() && s.len() <= 4096)
        {
            sec.parts.push(Part {
                start: at,
                end: at,
                kind: "anchor",
                destination: format!("{path}#{id}"),
                ..Part::default()
            });
        }
        if let Some(style) = heading_style(el) {
            titles.insert(node.id(), (at, style));
        }
        if sec.heading.is_empty() && matches!(name, "h1" | "h2" | "h3") {
            sec.heading = el.text().collect::<String>().trim().to_string();
        }
        if is_image {
            let src = el
                .attr("src")
                .or_else(|| el.attr("href"))
                .or_else(|| el.attr("xlink:href"))
                .or_else(|| {
                    el.value()
                        .attrs()
                        .find(|(k, _)| *k == "href")
                        .map(|(_, v)| v)
                });
            if let Some(dest) = src
                .filter(|s| !s.is_empty())
                .and_then(|s| relative(path, s))
            {
                if !legacy {
                    sec.body.push('\u{fffc}');
                }
                sec.parts.push(Part {
                    start: at,
                    end: sec.body.len(),
                    kind: "image",
                    destination: dest,
                    alt: el
                        .attr("alt")
                        .or_else(|| el.attr("title"))
                        .unwrap_or("")
                        .chars()
                        .take(512)
                        .collect(),
                    ..Part::default()
                });
            }
        } else if let Some(mut p) = element_part(el, path) {
            p.start = at;
            pending.insert(node.id(), p);
        }
    }
    sec
}

// Positions from the parser are byte offsets before whitespace normalization.
// Keep a sparse map per line so tags and annotations survive text trimming.
struct Line {
    first: usize,
    last: usize,
    start: usize,
}
impl Section {
    fn append(&mut self, index: &mut Index, offsets_only: bool, number: usize) -> Result<()> {
        let origin = index.offset as usize;
        if self.heading.is_empty() {
            self.heading = format!("第 {number} 节")
        }
        let mut lines = vec![];
        if !self.body.trim().is_empty() {
            let mut add = |line: &str, heading| -> Result<()> {
                if offsets_only {
                    index.offset += line.chars().count() as i64 + 1;
                } else {
                    index.line(line, heading)?;
                }
                Ok(())
            };
            add(&self.heading, true)?;
            let mut offset = origin + self.heading.chars().count() + 1;
            let mut first = true;
            for s in self.body.lines().map(str::trim).filter(|t| !t.is_empty()) {
                let at = s.as_ptr() as usize - self.body.as_ptr() as usize;
                let title = first && s == self.heading;
                lines.push(Line {
                    first: at,
                    last: at + s.len(),
                    start: if title { origin } else { offset },
                });
                if !title {
                    first = false;
                    add(s, false)?;
                    offset += s.chars().count() + 1;
                }
            }
        }
        let convert = |pos: usize, end: bool| -> usize {
            let n = lines.partition_point(|l| l.last < pos);
            if let Some(l) = lines.get(n) {
                if pos >= l.first {
                    return l.start + self.body[l.first..pos].chars().count();
                }
                if !end || n == 0 {
                    return l.start;
                }
            }
            if n == 0 {
                return origin;
            }
            let l = &lines[n - 1];
            l.start + self.body[l.first..l.last].chars().count()
        };
        for part in &mut self.parts {
            part.start = convert(part.start, false);
            part.end = convert(part.end, true).max(part.start);
        }
        Ok(())
    }
}

pub(super) fn dimensions(bytes: &[u8]) -> Result<(usize, usize)> {
    let size = imagesize::blob_size(bytes)?;
    ensure!(
        size.width > 0 && size.height > 0 && size.width.saturating_mul(size.height) <= 48_000_000,
        "图片尺寸过大"
    );
    Ok((size.width, size.height))
}

pub(super) fn parse<R: Read + Seek>(index: &mut Index, file: R) -> Result<()> {
    index_epub(index, file, Mode::Import)
}
#[derive(PartialEq)]
enum Mode {
    Import,        // New book, build the text and layout together.
    Legacy,        // Before image placeholders, no layout index yet.
    Headings(i64), // Only add heading ranges to an existing layout.
}
fn index_epub<R: Read + Seek>(index: &mut Index, file: R, mode: Mode) -> Result<()> {
    let legacy = mode == Mode::Legacy;
    let mut sheets = headings::Sheets::default();
    let mut zip = Archive::open(file)?;
    let xml = zip.text("META-INF/container.xml")?;
    let opf = roxmltree::Document::parse(&xml)?
        .descendants()
        .find_map(|n| n.attribute("full-path"))
        .context("找不到 EPUB 清单")?
        .to_owned();
    let xml = zip.text(&opf)?;
    let doc = roxmltree::Document::parse(&xml)?;
    if mode == Mode::Import {
        for (tag, key) in [("title", "title"), ("creator", "author")] {
            if let Some(v) = doc
                .descendants()
                .find(|n| n.has_tag_name(tag))
                .and_then(|n| n.text())
            {
                index.metadata(key, v.trim())?
            }
        }
    }
    let cover = doc
        .descendants()
        .find(|n| n.attribute("name") == Some("cover"))
        .and_then(|n| n.attribute("content"))
        .unwrap_or("cover");
    let mut items = HashMap::new();
    let mut raster = std::collections::HashSet::new();
    let mut has_cover = false;
    for n in doc.descendants().filter(|n| n.has_tag_name("item")) {
        if let (Some(id), Some(src)) = (n.attribute("id"), n.attribute("href"))
            && let Some(path) = relative(&opf, src)
        {
            if mode == Mode::Import
                && (id == cover
                    || n.attribute("properties")
                        .unwrap_or("")
                        .contains("cover-image"))
                && let Ok(img) = zip.get(&path, 8 * MIB).and_then(|v| image(&v))
            {
                index.metadata("cover", &img)?;
                has_cover = true;
            }
            if matches!(
                n.attribute("media-type"),
                Some("image/jpeg" | "image/png" | "image/webp" | "image/gif")
            ) {
                raster.insert(id);
            }
            items.insert(id, path);
        }
    }
    let mut parts = Vec::new();
    let mut anchors = HashMap::new();
    let mut text_chars = 0;
    let mut images = 0;
    let rtl = doc.descendants().any(|n| {
        n.has_tag_name("spine") && n.attribute("page-progression-direction") == Some("rtl")
    });
    for (idx, id) in doc
        .descendants()
        .filter_map(|n| n.attribute("idref"))
        .enumerate()
    {
        let Some(path) = items.get(id) else { continue };
        let mut sec = if raster.contains(id) {
            Section {
                body: "\u{fffc}".to_owned(),
                parts: vec![Part {
                    kind: "image",
                    destination: path.clone(),
                    start: 0,
                    end: "\u{fffc}".len(),
                    ..Part::default()
                }],
                ..Section::default()
            }
        } else {
            let html = Html::parse_document(&zip.text(path)?);
            let styles = sheets.document(&mut zip, path, &html);
            parse_html(path, &html, legacy, |el| sheets.heading(el, &styles))
        };
        text_chars += sec
            .body
            .chars()
            .filter(|c| !c.is_whitespace() && *c != '\u{fffc}')
            .count();
        images += sec.parts.iter().filter(|p| p.kind == "image").count();
        anchors.insert(format!("{path}#"), index.offset as usize);
        sec.append(index, mode != Mode::Import, idx + 1)?;
        if matches!(mode, Mode::Headings(_)) {
            sec.parts.retain(|p| p.kind == "heading")
        }
        for p in sec.parts {
            if p.kind == "anchor" {
                anchors.entry(p.destination).or_insert(p.start);
            } else {
                parts.push(p);
            }
        }
        ensure!(parts.len() + anchors.len() < 1_000_000, "EPUB 标记数量过多");
    }
    if let Mode::Headings(len) = mode {
        // Preserve old illustration IDs, annotations, user-edited metadata and text.
        // An older text normalization may disagree, in which case keep its layout.
        if index.offset != len {
            return Ok(());
        }
    }
    let mut stmt=index.db.prepare_cached("INSERT INTO epub_parts(book,start,stop,kind,destination,target,alt,width,height) VALUES(?,?,?,?,?,?,?,?,?)")?;
    let mut sizes = HashMap::new();
    let auto = images > 0 && (text_chars == 0 || (images >= 3 && text_chars <= images * 6));
    let mut first_page = None;
    for mut p in parts {
        let mut target = None;
        if matches!(p.kind, "link" | "note") {
            let Some(&dest) = anchors.get(&p.destination) else {
                continue;
            };
            target = Some(dest.min(index.offset.saturating_sub(1).max(0) as usize));
            p.destination.clear();
        }
        if p.kind == "image" {
            let sz = sizes.entry(p.destination.clone()).or_insert_with(|| {
                zip.get(&p.destination, 8 * MIB)
                    .and_then(|bytes| {
                        let size = dimensions(&bytes)?;
                        image_type(&bytes)?;
                        if auto && !legacy && !has_cover && first_page.is_none() {
                            first_page = Some(image(&bytes)?);
                        }
                        Ok(size)
                    })
                    .ok()
            });
            if let Some((w, h)) = *sz {
                p.width = w;
                p.height = h;
            } else {
                p.kind = "missing";
                p.destination.clear();
            }
            p.start = p.start.min(index.offset.saturating_sub(1).max(0) as usize);
        } else if p.start >= p.end
            && !matches!(p.kind, "separator" | "endnote")
            && !(legacy && matches!(p.kind, "link" | "note" | "external"))
        {
            continue;
        }
        stmt.execute(params![
            index.book,
            p.start,
            p.end,
            p.kind,
            p.destination,
            target,
            p.alt,
            p.width,
            p.height
        ])?;
    }
    if sizes.values().any(Option::is_some) {
        comic::initial(index, auto, rtl)?;
        if let Some(cover) = first_page {
            index.metadata("cover", &cover)?;
        }
    }
    if matches!(mode, Mode::Headings(_)) {
        return Ok(());
    }
    // A sentinel also distinguishes a plain EPUB from an unindexed v1 book.
    index.db.execute(
        "INSERT INTO epub_parts(book,start,stop,kind,destination) VALUES(?,-1,-1,'index','headings-v1')",
        [index.book],
    )?;
    Ok(())
}

pub(crate) fn prepare(db: &Connection, b: i64) -> Result<()> {
    let missing = || -> Result<Option<Mode>> {
        Ok(db.query_row("SELECT books.length,p.id FROM books LEFT JOIN epub_parts p ON books.id=p.book AND p.start=-1 WHERE books.id=?1 AND books.format='epub' AND (p.id IS NULL OR p.destination<>'headings-v1')",[b],|r| {
            let length=r.get(0)?;
            Ok(if r.get::<_,Option<i64>>(1)?.is_some() {Mode::Headings(length)}else{Mode::Legacy})
        }).optional()?)
    };
    if missing()?.is_none() {
        return Ok(());
    }
    let tx = rusqlite::Transaction::new_unchecked(db, rusqlite::TransactionBehavior::Immediate)?;
    if let Some(mode) = missing()? {
        let file = db.blob_open("main", "books", "original", b, true)?;
        let mut index = Index {
            db,
            book: b,
            offset: 0,
        };
        if mode == Mode::Legacy {
            index_epub(&mut index, file, mode)?;
            let len: i64 =
                db.query_row("SELECT length FROM books WHERE id=?", [b], |r| r.get(0))?;
            ensure!(
                index.offset == len,
                "原有 EPUB 文字索引不匹配，保留纯文本阅读"
            );
        } else {
            // Optional enrichment must not take an existing, working layout away.
            if index_epub(&mut index, file, mode).is_err() {
                return Ok(());
            }
            db.execute(
                "UPDATE epub_parts SET destination='headings-v1' WHERE book=? AND start=-1",
                [b],
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}

pub(crate) fn layout(db: &Connection, b: i64, start: i64, end: i64, cap: i64) -> Result<Value> {
    let mut stmt=db.prepare("SELECT id,start,stop,kind,destination,target,alt,width,height FROM epub_parts
        WHERE book=?1 AND start<?3 AND (stop>?2 OR start>=?2) AND stop<=?4 AND (target IS NULL OR target<?4)
        ORDER BY start,id")?;
    let mut out = vec![];
    let mut rows = stmt.query(params![b, start, end, cap])?;
    while let Some(row) = rows.next()? {
        let kind: String = row.get(3)?;
        let mut part = json!({"id":row.get::<_,i64>(0)?,"start":row.get::<_,i64>(1)?,"end":row.get::<_,i64>(2)?,"kind":kind});
        match &*kind {
            "heading" => part["heading"] = serde_json::from_str(&row.get::<_, String>(4)?)?,
            "image" | "missing" => {
                part["alt"] = json!(row.get::<_, String>(6)?);
                part["width"] = json!(row.get::<_, i64>(7)?);
                part["height"] = json!(row.get::<_, i64>(8)?);
            }
            "note" | "link" => part["target"] = json!(row.get::<_, i64>(5)?),
            "external" => part["url"] = json!(row.get::<_, String>(4)?),
            _ => (),
        }
        out.push(part);
    }
    Ok(Value::Array(out))
}
pub(crate) fn illustration(db: &Connection, b: i64, id: i64, cap: i64) -> Result<Value> {
    let path:String=db.query_row("SELECT destination FROM epub_parts WHERE book=? AND id=? AND kind='image' AND start<? AND stop<=?",params![b,id,cap,cap],|r|r.get(0))
        .optional()?.context("E_BOUNDARY: 插图不可见")?;
    let mut zip = Archive::open(db.blob_open("main", "books", "original", b, true)?)?;
    let bytes = zip.get(&path, 8 * MIB)?;
    dimensions(&bytes)?;
    Ok(json!({"image":image(&bytes)?}))
}
