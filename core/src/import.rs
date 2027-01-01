pub(super) mod comic;
pub(super) mod epub;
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

fn image_type(data: &[u8]) -> Result<&'static str> {
    ensure!(data.len() <= 8_388_608, "封面不能超过 8 MiB");
    let typ = if data.starts_with(b"\x89PNG") {
        "png"
    } else if data.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        "webp"
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        "gif"
    } else {
        bail!("仅支持 PNG、JPEG、WebP 或 GIF 图片")
    };
    Ok(typ)
}
pub fn image(data: &[u8]) -> Result<String> {
    let typ = image_type(data)?;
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
        matches!(&format[..], "txt" | "md" | "markdown" | "epub" | "cbz"),
        "格式不支持"
    );
    ensure!(path.metadata()?.len() < 1_000_000_000, "文件超过 1 GB");
    ensure!(path.is_file(), "文件不存在");
    let f = File::open(path)?;
    let mut tmp = tempfile::tempfile()?;
    std::io::copy(&mut f.take(1_000_000_000), &mut tmp)?;
    store(db, path, &format, tmp)
}
fn store(db: &mut Connection, path: &Path, format: &str, mut tmp: File) -> Result<Value> {
    let size = tmp.metadata()?.len();
    let mut h = Sha256::new();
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
    let stem = (if path.is_dir() {
        path.file_name()
    } else {
        path.file_stem()
    })
    .unwrap_or_default()
    .to_string_lossy();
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
    if format == "cbz" {
        comic::parse(&mut index, tmp)?
    } else if format == "epub" {
        epub::parse(&mut index, tmp, false)?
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
