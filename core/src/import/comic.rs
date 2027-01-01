// CBZ pages share the EPUB image index and its visibility checks. We never
// extract archive paths to disk or keep references to a user's photo folders.
use super::*;
use std::cmp::Ordering;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const MAX_PAGES: usize = 10000;
const MAX_IMAGE: u64 = 8 * 1024 * 1024;
const MAX_TOTAL: u64 = 1_000_000_000;

fn visible(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && name != "__MACOSX"
}
fn raster(name: &str) -> bool {
    matches!(
        name.rsplit_once('.')
            .map(|x| x.1.to_ascii_lowercase())
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "webp" | "gif")
    )
}
// Compare arbitrarily long digit runs by significant length, then by bytes.
fn numeric(mut a: &[u8], mut b: &[u8]) -> Ordering {
    while !a.is_empty() && !b.is_empty() {
        if a[0].is_ascii_digit() && b[0].is_ascii_digit() {
            let (x, rest_a) = a.split_at(a.iter().take_while(|d| d.is_ascii_digit()).count());
            let (y, rest_b) = b.split_at(b.iter().take_while(|d| d.is_ascii_digit()).count());
            let x = &x[x.iter().take_while(|&&d| d == b'0').count()..];
            let y = &y[y.iter().take_while(|&&d| d == b'0').count()..];
            let cmp = x.len().cmp(&y.len()).then_with(|| x.cmp(y));
            if !cmp.is_eq() {
                return cmp;
            }
            (a, b) = (rest_a, rest_b);
        } else {
            let cmp = a[0].to_ascii_lowercase().cmp(&b[0].to_ascii_lowercase());
            if !cmp.is_eq() {
                return cmp;
            }
            (a, b) = (&a[1..], &b[1..]);
        }
    }
    a.len().cmp(&b.len())
}
fn natural(a: &str, b: &str) -> Ordering {
    numeric(a.as_bytes(), b.as_bytes()).then_with(|| a.cmp(b))
}
pub(crate) fn folder(db: &mut Connection, path: &Path) -> Result<Value> {
    ensure!(path.is_dir() && !path.is_symlink(), "请选择漫画图片文件夹");
    let mut entries = vec![];
    for item in walkdir::WalkDir::new(path)
        .min_depth(1)
        .into_iter()
        .filter_entry(|e| visible(&e.file_name().to_string_lossy()))
    {
        let entry = item?;
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry
            .path()
            .strip_prefix(path)?
            .to_string_lossy()
            .into_owned();
        if !raster(&name) {
            continue;
        }
        ensure!(entries.len() < MAX_PAGES, "漫画最多支持 10000 页");
        entries.push((name, entry.into_path()));
    }
    ensure!(
        !entries.is_empty(),
        "文件夹里没有 PNG、JPEG、WebP 或 GIF 图片"
    );
    entries.sort_by(|a, b| natural(&a.0, &b.0));
    let mut zip = ZipWriter::new(tempfile::tempfile()?);
    let mut total = 0;
    for (name, src) in entries {
        let size = src.metadata()?.len();
        ensure!(size <= MAX_IMAGE, "单张图片超过 8 MiB · {name}");
        total += size;
        ensure!(total < MAX_TOTAL, "漫画文件夹总大小超过 1 GB");
        zip.start_file(
            name,
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
        )?;
        let copied = std::io::copy(&mut File::open(src)?.take(size + 1), &mut zip)?;
        ensure!(copied == size, "图片在导入时发生变化，请重试");
    }
    store(db, path, "cbz", zip.finish()?)
}
pub(super) fn parse(index: &mut Index, file: File) -> Result<()> {
    let mut archive = ZipArchive::new(file)?;
    let mut entries = vec![];
    for name in archive.file_names() {
        if raster(name)
            && name
                .split(['/', '\\'])
                .all(|part| part == "." || visible(part))
        {
            ensure!(entries.len() < MAX_PAGES, "漫画最多支持 10000 页");
            entries.push(name.to_string());
        }
    }
    ensure!(!entries.is_empty(), "CBZ 中没有可读图片");
    entries.sort_by(|a, b| {
        natural(a.trim_start_matches("./"), b.trim_start_matches("./")).then_with(|| a.cmp(b))
    });
    if let Ok(meta) = archive.by_name("ComicInfo.xml") {
        let mut xml = String::new();
        if meta.take(256 * 1024).read_to_string(&mut xml).is_ok()
            && let Ok(doc) = roxmltree::Document::parse(&xml)
        {
            for (field, key) in [("Title", "title"), ("Writer", "author"), ("Manga", "rtl")] {
                if let Some(v) = doc
                    .descendants()
                    .find(|n| n.has_tag_name(field))
                    .and_then(|n| n.text())
                {
                    if key == "rtl" {
                        if v.trim().eq_ignore_ascii_case("YesAndRightToLeft") {
                            initial(index, true, true)?;
                        }
                    } else {
                        index.metadata(key, v.trim())?;
                    }
                }
            }
        }
    }
    let mut total = 0;
    let mut found = false;
    for path in entries {
        let mut bytes = vec![];
        let f = archive.by_name(&path)?;
        ensure!(f.size() <= MAX_IMAGE, "单页超过 8 MiB · {path}");
        f.take(MAX_IMAGE + 1).read_to_end(&mut bytes)?;
        total += bytes.len() as u64;
        ensure!(
            total < MAX_TOTAL && bytes.len() as u64 <= MAX_IMAGE,
            "漫画解压大小超限"
        );
        let info = image_type(&bytes).and_then(|_| epub::dimensions(&bytes));
        let (kind, w, h) = if let Ok((w, h)) = info {
            if !found {
                index.metadata("cover", &image(&bytes)?)?;
            }
            found = true;
            ("image", w, h)
        } else {
            ("missing", 0, 0)
        };
        let pos = index.offset;
        index.line("\u{fffc}", false)?;
        index.db.execute("INSERT INTO epub_parts(book,start,stop,kind,destination,width,height) VALUES(?,?,?,?,?,?,?)",
            params![index.book,pos,pos+1,kind,path,w,h])?;
    }
    ensure!(found, "未找到可用图片，请检查格式或图片尺寸");
    Ok(())
}
pub(super) fn initial(index: &Index, auto: bool, rtl: bool) -> Result<()> {
    index.db.execute(
        "INSERT OR IGNORE INTO settings VALUES(?,?)",
        params![
            format!("comic:{}", index.book),
            json!({"enabled":auto,"rtl":rtl}).to_string()
        ],
    )?;
    Ok(())
}
pub(crate) fn set_view(lib: &Library, b: i64, value: &Value) -> Result<Value> {
    ensure!(b > 0, "无效的图书编号");
    let view = value.as_object().context("无效的漫画设置")?;
    let key = format!("comic:{b}");
    let mut stored = lib.val(&key);
    for k in ["enabled", "rtl", "mode", "offset", "fraction"] {
        if let Some(v) = view.get(k) {
            stored[k] = v.clone();
        }
    }
    lib.put(&key, &stored)
}
pub(crate) fn pages(lib: &Library, b: i64) -> Result<Value> {
    let (format, len): (String, i64) =
        lib.db
            .query_row("SELECT format,length FROM books WHERE id=?", [b], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
    let mut stmt = lib.db.prepare(
        "SELECT id,start,width,height,kind FROM epub_parts
         WHERE book=? AND kind IN ('image','missing') ORDER BY start,id LIMIT ?",
    )?;
    let pages = stmt
        .query_map(params![b, MAX_PAGES + 1], |r| {
            Ok(json!({
                "id": r.get::<_,i64>(0)?,
                "start": r.get::<_,i64>(1)?,
                "width": r.get::<_,i64>(2)?,
                "height": r.get::<_,i64>(3)?,
                "missing": r.get::<_,String>(4)? == "missing"
            }))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(pages.len() <= MAX_PAGES, "漫画最多支持 10000 页");
    let view = lib.val(&format!("comic:{b}"));
    // Existing EPUBs may predate automatic detection. Synthetic headings
    // and image placeholders take about eight scalar positions per page.
    let enabled = format == "cbz"
        || view["enabled"]
            .as_bool()
            .unwrap_or(pages.len() >= 2 && len <= pages.len() as i64 * 10);
    Ok(json!({"pages":pages,"view":view,"enabled":enabled}))
}
