use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use regex::Regex;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{BufRead, BufReader, Read, Seek, Write},
    path::Path,
    sync::LazyLock,
};

pub fn image(data: &[u8]) -> Result<String> {
    ensure!(data.len() <= 8_388_608, "封面不能超过 8 MiB");
    let typ = if data.starts_with(b"\x89PNG") {
        "png"
    } else if data.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        bail!("仅支持 PNG、JPEG 或 WebP 封面")
    };
    Ok(format!("data:image/{typ};base64,{}", STANDARD.encode(data)))
}
static HEADING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^\s*(?:第\s*[零〇两一二三四五六七八九十百千万亿廿壹贰叁肆伍陆柒捌玖拾佰仟0-9０-９]+\s*[章卷节部回篇集]|序章|序言|序幕|前言|楔子|番外|尾声|后记|终章|(?i:chapter)\s+\w+).{0,70}$").unwrap()
});
struct Index<'a> {
    db: &'a Connection,
    book: i64,
    offset: i64,
}
impl Index<'_> {
    fn line(&mut self, raw: &str, heading: bool) -> Result<()> {
        let raw = raw.trim().trim_matches('\u{feff}').replace('\0', "");
        let s = raw.trim();
        if s.is_empty() {
            return Ok(());
        }
        if self.offset == 0 || heading {
            self.db.execute(
                "INSERT INTO chapters VALUES(?,?,?)",
                params![self.book, self.offset, if heading { s } else { "正文" }],
            )?;
        }
        let mut rest = s;
        while !rest.is_empty() {
            let n = rest.char_indices().nth(2048).map_or(rest.len(), |p| p.0);
            let mut part = rest[..n].to_owned();
            rest = &rest[n..];
            if rest.is_empty() {
                part.push('\n')
            }
            self.db
                .prepare_cached("INSERT INTO blocks(book,start,body) VALUES(?,?,?)")?
                .execute(params![self.book, self.offset, part])?;
            self.offset += part.chars().count() as i64;
        }
        Ok(())
    }
    fn metadata(&self, key: &str, s: &str) -> Result<()> {
        if !s.is_empty() {
            self.db.execute(
                &format!("UPDATE books SET {key}=? WHERE id=?"),
                params![s, self.book],
            )?;
        }
        Ok(())
    }
    fn plain(&mut self, mut file: File, md: bool) -> Result<()> {
        // Validate UTF-8 incrementally, including multibyte sequences across buffers.
        let mut decoder = encoding_rs::UTF_8.new_decoder_without_bom_handling();
        let mut buf = [0; 65536];
        let mut out = String::with_capacity(200000);
        let enc = loop {
            let n = file.read(&mut buf)?;
            out.clear();
            let (_, _, bad) = decoder.decode_to_string(&buf[..n], &mut out, n == 0);
            if bad {
                break encoding_rs::GB18030;
            }
            if n == 0 {
                break encoding_rs::UTF_8;
            }
        };
        file.rewind()?;
        let rd = encoding_rs_io::DecodeReaderBytesBuilder::new()
            .encoding(Some(enc))
            .bom_override(true)
            .build(file);
        let mut lines = BufReader::new(rd);
        let mut line = String::new();
        let mut i = 0;
        let mut meta = false;
        let mut titled = false;
        loop {
            line.clear();
            if Read::by_ref(&mut lines)
                .take(262144)
                .read_until_string(&mut line)?
                == 0
            {
                break;
            }
            let s = line.trim();
            i += 1;
            if md && s == "---" && (i == 1 || meta) {
                meta = !meta;
                continue;
            }
            if i <= 12 || meta {
                if let Some((k, v)) = s.split_once([':', '：']) {
                    let v = v.trim().trim_matches(['"', '\'']);
                    match k.trim() {
                        "书名" | "title" => {
                            self.metadata("title", v.trim_matches(['《', '》']))?;
                            titled = true
                        }
                        "作者" | "author" => self.metadata("author", v)?,
                        _ => {}
                    }
                }
                if s.starts_with('《') && s.ends_with('》') && s.chars().count() < 60 {
                    self.metadata("title", s.trim_matches(['《', '》']))?;
                    titled = true;
                }
            }
            if meta && i < 128 {
                continue;
            }
            meta = false;
            let heading = md && s.starts_with('#') && s.trim_start_matches('#').starts_with(' ');
            if md {
                use pulldown_cmark::{Event, Parser};
                let t: String = Parser::new(s)
                    .filter_map(|e| match e {
                        Event::Text(v) | Event::Code(v) => Some(v.to_string()),
                        _ => None,
                    })
                    .collect();
                if heading && !titled && s.starts_with("# ") {
                    self.metadata("title", &t)?;
                    titled = true
                }
                self.line(&t, heading || HEADING.is_match(&t))?
            } else {
                self.line(s, HEADING.is_match(s))?
            }
        }
        Ok(())
    }
    fn epub(&mut self, file: File) -> Result<()> {
        let mut zip = zip::ZipArchive::new(file)?;
        let mut used = 0u64;
        let mut get = |p: &str| -> Result<Vec<u8>> {
            let f = zip.by_name(p)?;
            ensure!(f.size() <= 32 * 1024 * 1024, "EPUB 章节过大");
            let mut data = vec![];
            f.take(32 * 1024 * 1024 + 1).read_to_end(&mut data)?;
            used += data.len() as u64;
            ensure!(used < 512 * 1024 * 1024, "EPUB 解压超限");
            Ok(data)
        };
        let xml = String::from_utf8(get("META-INF/container.xml")?)?;
        let opf = roxmltree::Document::parse(&xml)?
            .descendants()
            .find_map(|n| n.attribute("full-path"))
            .context("找不到 EPUB 清单")?
            .to_string();
        let xml = String::from_utf8(get(&opf)?)?;
        let doc = roxmltree::Document::parse(&xml)?;
        for (tag, key) in [("title", "title"), ("creator", "author")] {
            if let Some(v) = doc
                .descendants()
                .find(|n| n.has_tag_name(tag))
                .and_then(|n| n.text())
            {
                self.metadata(key, v.trim())?
            }
        }
        let base = Path::new(&opf).parent().unwrap_or(Path::new(""));
        let href = |p: &str| {
            let u = percent_encoding::percent_decode_str(p.split('#').next().unwrap())
                .decode_utf8_lossy();
            let mut parts = base.to_owned();
            for c in Path::new(u.trim_start_matches('/')).components() {
                match c {
                    std::path::Component::Normal(x) => parts.push(x),
                    std::path::Component::ParentDir => {
                        parts.pop();
                    }
                    _ => {}
                }
            }
            parts.to_string_lossy().to_string()
        };
        let cover = doc
            .descendants()
            .find(|n| n.attribute("name") == Some("cover"))
            .and_then(|n| n.attribute("content"))
            .unwrap_or("cover");
        let mut items = std::collections::HashMap::new();
        for n in doc.descendants().filter(|n| n.has_tag_name("item")) {
            if let (Some(id), Some(src)) = (n.attribute("id"), n.attribute("href")) {
                let path = href(src);
                if (id == cover
                    || n.attribute("properties")
                        .unwrap_or("")
                        .contains("cover-image"))
                    && let Ok(img) = get(&path).and_then(|v| image(&v))
                {
                    self.metadata("cover", &img)?
                }
                items.insert(id, path);
            }
        }
        for (idx, id) in doc
            .descendants()
            .filter_map(|n| n.attribute("idref"))
            .enumerate()
        {
            let Some(path) = items.get(id) else { continue };
            let html = scraper::Html::parse_document(&String::from_utf8(get(path)?)?);
            let mut body = String::new();
            let mut heading = String::new();
            if let Some(el) = html
                .select(&scraper::Selector::parse("body").unwrap())
                .next()
            {
                for node in el.descendants() {
                    if node
                        .ancestors()
                        .filter_map(|v| v.value().as_element())
                        .any(|e| {
                            matches!(
                                e.name(),
                                "script"
                                    | "style"
                                    | "svg"
                                    | "noscript"
                                    | "iframe"
                                    | "object"
                                    | "template"
                            )
                        })
                    {
                        continue;
                    }
                    if let Some(e) = node.value().as_element() {
                        if matches!(
                            e.name(),
                            "p" | "div"
                                | "br"
                                | "li"
                                | "section"
                                | "h1"
                                | "h2"
                                | "h3"
                                | "h4"
                                | "blockquote"
                                | "tr"
                        ) {
                            body.push('\n')
                        }
                        if heading.is_empty() && matches!(e.name(), "h1" | "h2" | "h3") {
                            heading = scraper::ElementRef::wrap(node)
                                .unwrap()
                                .text()
                                .collect::<String>()
                                .trim()
                                .to_string()
                        }
                    }
                    if let Some(t) = node.value().as_text() {
                        body.push_str(t)
                    }
                }
            }
            if body.trim().is_empty() {
                continue;
            }
            if heading.is_empty() {
                heading = format!("第 {} 节", idx + 1)
            }
            self.line(&heading, true)?;
            for l in body
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .skip_while(|l| *l == heading)
            {
                self.line(l, false)?
            }
        }
        Ok(())
    }
}
// Cap unbroken lines without splitting a UTF-8 scalar.
trait LimitedLine {
    fn read_until_string(&mut self, s: &mut String) -> std::io::Result<usize>;
}
impl<T: BufRead> LimitedLine for std::io::Take<&mut T> {
    fn read_until_string(&mut self, s: &mut String) -> std::io::Result<usize> {
        let mut b = Vec::new();
        let n = self.read_until(b'\n', &mut b)?;
        if self.limit() == 0 {
            while std::str::from_utf8(&b).is_err() && b.len() < 262148 {
                let mut c = [0];
                self.get_mut().read_exact(&mut c)?;
                b.push(c[0])
            }
        }
        s.push_str(&String::from_utf8_lossy(&b));
        Ok(n)
    }
}
pub fn add(db: &mut Connection, path: &Path) -> Result<Value> {
    let format = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    ensure!(
        matches!(&format[..], "txt" | "md" | "markdown" | "epub"),
        "格式不支持"
    );
    ensure!(path.metadata()?.len() < 1_000_000_000, "文件超过 1 GB");
    ensure!(path.is_file(), "文件不存在");
    let mut f = File::open(path)?;
    let mut h = Sha256::new();
    let mut tmp = tempfile::tempfile()?;
    let size = std::io::copy(&mut f, &mut tmp)?;
    ensure!(size > 0 && size < 1_000_000_000, "文件为空或超过 1 GB");
    tmp.rewind()?;
    std::io::copy(&mut tmp, &mut h)?;
    let digest = format!("{:x}", h.finalize());
    tmp.rewind()?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if let Ok(id) = tx.query_row("SELECT id FROM books WHERE digest=?", [&digest], |r| {
        r.get::<_, i64>(0)
    }) {
        return Ok(json!({"book_id":id,"duplicate":true}));
    }
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let (title, author) = stem.split_once(" - ").unwrap_or((&stem, ""));
    tx.execute("INSERT INTO books(digest,title,author,format,original,created) VALUES(?,?,?,?,zeroblob(?),?)",params![digest,title,author,format,size,now()])?;
    let book = tx.last_insert_rowid();
    {
        let mut blob = tx.blob_open("main", "books", "original", book, false)?;
        std::io::copy(&mut tmp, &mut blob)?;
        blob.flush()?;
    }
    tmp.rewind()?;
    let mut index = Index {
        db: &tx,
        book,
        offset: 0,
    };
    if format == "epub" {
        index.epub(tmp)?
    } else {
        index.plain(tmp, format != "txt")?
    }
    ensure!(index.offset > 0, "没有可阅读的文字");
    tx.execute(
        "UPDATE books SET length=? WHERE id=?",
        params![index.offset, book],
    )?;
    tx.commit()?;
    Ok(json!({"book_id":book,"duplicate":false}))
}
