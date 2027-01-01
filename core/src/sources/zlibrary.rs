// The macOS UI uses an isolated WebKit profile. Revalidate untrusted search
// metadata and downloaded bytes in core. The HTTP reader remains stateless.
use super::*;
use scraper::{ElementRef, Html, Selector};
use std::time::Duration;

const SETTINGS: &str = "zlibrary";
const PAGE: usize = 4 * 1024 * 1024;
const BOOK: usize = 64 * 1024 * 1024;

pub(super) fn config(db: &Library) -> Value {
    match db.val(SETTINGS) {
        Value::Null => json!({"site":"https://z-lib.sk","enabled":true}),
        v => match origin(s(&v, "site")) {
            Ok(site) => {
                json!({"site":site.origin().ascii_serialization(),"enabled":v["enabled"]==true})
            }
            Err(_) => json!({"site":"","enabled":false}),
        },
    }
}

fn origin(raw: &str) -> Result<Url> {
    let raw = raw.trim();
    let raw = if raw.contains("://") {
        raw.to_owned()
    } else {
        format!("https://{raw}")
    };
    let u = address(&raw)?;
    let domain = u.domain().unwrap_or_default().trim_end_matches('.');
    ensure!(
        u.scheme() == "https"
            && u.port().is_none()
            && domain.contains('.')
            && !domain.ends_with(".local")
            && !domain.ends_with(".localhost")
            && u.query().is_none()
            && u.fragment().is_none()
            && u.path() == "/"
            && !raw.contains(['@', '\\'])
            && !raw.chars().any(char::is_whitespace),
        "请填写公开的 HTTPS 域名，不含路径、端口或登录信息"
    );
    Ok(u)
}

fn search_url(base: &Url, keyword: &str) -> Result<Url> {
    let q = keyword.trim();
    ensure!(
        !matches!(q, "" | "." | "..") && q.len() <= 512 && !q.chars().any(char::is_control),
        "请填写书名或作者"
    );
    let mut url = base.clone();
    url.path_segments_mut().unwrap().extend(["s", q]);
    Ok(url)
}

fn same_site(base: &Url, href: &str, prefix: &str) -> Option<Url> {
    let u = address(base.join(href).ok()?.as_str()).ok()?;
    let id = u.path().strip_prefix(prefix)?.split('/').next()?;
    // Older catalog links use numbers, current editions use opaque identifiers.
    let valid = (1..=24).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
        || (8..=32).contains(&id.len())
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    (u.origin() == base.origin() && valid).then_some(u)
}

fn select(css: &str) -> Selector {
    Selector::parse(css).expect("static selector")
}
fn clean(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(360)
        .collect()
}
fn field(card: ElementRef, key: &str, selector: &Selector) -> String {
    if let Some(v) = card.attr(key).filter(|v| !v.trim().is_empty()) {
        return clean(v);
    }
    clean(
        &card
            .select(selector)
            .take(8)
            .flat_map(|el| el.text())
            .collect::<Vec<_>>()
            .join(" "),
    )
}

fn results(base: &Url, page: &str) -> Result<Vec<Value>> {
    let doc = Html::parse_document(page);
    let title = select("[slot=title], h3 a, .book-title, a.title");
    let author = select("[slot=author], .authors, a.author");
    let link = select("a[href^='/book/']");
    let mut seen = HashSet::new();
    let mut items = vec![];
    let cards = if doc.select(&select("z-bookcard")).next().is_some() {
        select("z-bookcard")
    } else {
        select(".resItemTable, .book-item")
    };
    let mut count = 0;
    for card in doc.select(&cards).take(160) {
        count += 1;
        let href = card
            .attr("href")
            .or_else(|| card.select(&link).next()?.attr("href"));
        let Some(mut u) = href.and_then(|v| same_site(base, v, "/book/")) else {
            continue;
        };
        u.set_query(None);
        u.set_fragment(None);
        let name = field(card, "title", &title);
        if name.is_empty() || !seen.insert(u.clone()) {
            continue;
        }
        let attr = |key| clean(card.attr(key).unwrap_or_default());
        items.push(json!({"name":name,"author":field(card,"author",&author),"url":u.as_str(),
            "format":attr("extension").to_ascii_uppercase(),"size":attr("filesize"),
            "publisher":attr("publisher"),"year":attr("year"),"language":attr("language"),"isbn":attr("isbn")}));
        if items.len() == 80 {
            break;
        }
    }
    ensure!(
        !items.is_empty()
            || (count == 0
                && doc
                    .select(&select(
                        ".notFound, .no-results, #searchResultBox .empty, .search-result-not-found"
                    ))
                    .next()
                    .is_some()),
        "未能识别搜索结果，站点可能需要登录、验证或已更改页面"
    );
    Ok(items)
}

fn download_link(detail: &Url, page: &str) -> Result<Url> {
    let id = detail.path().split('/').nth(2).context("详情地址无效")?;
    Html::parse_document(page)
        .select(&select("a[href]"))
        .filter_map(|a| same_site(detail, a.attr("href")?, "/dl/"))
        .find(|url| url.path().split('/').nth(2) == Some(id))
        .context("该版本没有可用的站内下载链接")
}

fn save(db: &mut Library, name: &str, format: &str, data: &[u8], header: &str) -> Result<Value> {
    let mime = header
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    match format {
        "EPUB" => ensure!(
            data.starts_with(b"PK\x03\x04"),
            "下载内容不是有效的 EPUB 文件"
        ),
        "TXT" => {
            let start = String::from_utf8_lossy(&data[..data.len().min(1024)]);
            ensure!(
                mime == "text/plain"
                    && !start
                        .trim_start_matches('\u{feff}')
                        .trim_start()
                        .starts_with(['<', '{', '['])
                    && !start.contains('\0'),
                "下载内容不是可导入的纯文本"
            );
        }
        _ => bail!("仅支持直接获取 EPUB 和 TXT"),
    }
    let stem: String = name
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | ':'))
        .take(54)
        .collect();
    let stem = stem.trim_matches([' ', '.']);
    let dir = tempfile::tempdir()?;
    let path = dir.path().join(format!(
        "{}.{}",
        if stem.is_empty() { "图书" } else { stem },
        format.to_lowercase()
    ));
    std::fs::write(&path, data)?;
    db.call("import_book", &json!({"path":path}))
}

fn checked_site(db: &Library, a: &Value) -> Result<Url> {
    let settings = config(db);
    ensure!(
        db.human && settings["enabled"] == true,
        "请先启用 Z-Library"
    );
    ensure!(
        a["site"] == settings["site"],
        "站点已更改，请重新打开在线书库"
    );
    origin(s(&settings, "site"))
}

// A book number identifies an edition on a given site. Do not infer ownership
// just because an unrelated copy in the library has the same title.
fn edition_key(url: &Url) -> String {
    format!(
        "z-edition:{}:{}",
        url.origin().ascii_serialization(),
        url.path().split('/').nth(2).unwrap_or_default()
    )
}

fn editions(db: &Library, base: &Url, rows: &Value) -> Result<Value> {
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    let mut local = db
        .db
        .prepare("SELECT id FROM books WHERE id=? AND digest=?")?;
    let rows = rows.as_array().context("未能识别网站返回的图书")?;
    for row in rows.iter().take(160) {
        let Some(mut u) = same_site(base, s(row, "url"), "/book/") else {
            continue;
        };
        u.set_query(None);
        u.set_fragment(None);
        let key = edition_key(&u);
        let name = clean(s(row, "name"));
        if name.is_empty() || !seen.insert(key.clone()) {
            continue;
        }
        let saved = db.val(&key);
        let id: Option<i64> = if let Some(id) = saved["id"].as_i64() {
            local
                .query_row(params![id, s(&saved, "digest")], |r| r.get(0))
                .optional()?
        } else {
            None
        };
        let mut v = json!({"name":name,"url":u.as_str(),"book_id":id,
           "format":clean(s(row,"format")).to_ascii_uppercase()});
        for field in ["author", "language", "year", "isbn", "publisher", "size"] {
            v[field] = json!(clean(s(row, field)));
        }
        if row["has_cover"] == true {
            v["has_cover"] = json!(true);
        }
        let thumb = s(row, "thumbnail");
        if thumb.len() < 32 * 1024 && thumb.starts_with("data:image/jpeg;base64,/9j/") {
            v["thumbnail"] = json!(thumb);
        }
        items.push(v);
        if items.len() == 80 {
            break;
        }
    }
    ensure!(
        rows.is_empty() || !items.is_empty(),
        "站点返回的图书链接不可用"
    );
    Ok(json!({"items":items}))
}

impl Library {
    /// Native WebKit writes to an app-selected temporary destination only.
    /// This function is not exposed as a path-based IPC command.
    pub fn import_zlibrary_edition(&mut self, a: &Value, data: &[u8], mime: &str) -> Result<Value> {
        let base = checked_site(self, a)?;
        let detail = same_site(&base, s(a, "url"), "/book/").context("无效的图书地址")?;
        ensure!(data.len() <= BOOK, "文件超过 64 MiB");
        let book = save(self, s(a, "name"), s(a, "format"), data, mime)?;
        let id = num(&book, "book_id", 0);
        let digest: String =
            self.db
                .query_row("SELECT digest FROM books WHERE id=?", [id], |row| {
                    row.get(0)
                })?;
        self.put(&edition_key(&detail), &json!({"id":id,"digest":digest}))?;
        Ok(book)
    }
}

pub(super) fn run(db: &mut Library, a: &Value) -> Result<Value> {
    let action = s(a, "action");
    if action == "configure" {
        if a["site"] == "" && a["enabled"] == false {
            return db.put(SETTINGS, &json!({"site":"","enabled":false}));
        }
        let site = origin(s(a, "site"))?.origin().ascii_serialization();
        return db.put(SETTINGS, &json!({"site":site,"enabled":a["enabled"]==true}));
    }
    let base = checked_site(db, a)?;
    match action {
        "editions" => editions(db, &base, &a["items"]),
        "detail" => {
            ensure!(
                matches!(s(a, "format"), "EPUB" | "TXT"),
                "仅支持直接获取 EPUB 和 TXT"
            );
            let mut url = same_site(&base, s(a, "url"), "/book/").context("无效的图书地址")?;
            url.set_query(None);
            url.set_fragment(None);
            Ok(json!({"url":url.as_str()}))
        }
        "link" if s(a, "keyword").trim().is_empty() => Ok(json!({"url":base.as_str()})),
        "search" | "link" => {
            let url = search_url(&base, s(a, "keyword"))?;
            if action == "link" {
                return Ok(json!({"url":url.as_str()}));
            }
            let (_, html) = net::get(url, PAGE, Some(&base))?;
            editions(db, &base, &json!(results(&base, &html)?))
        }
        "download" => {
            let format = s(a, "format");
            ensure!(
                matches!(format, "EPUB" | "TXT"),
                "仅支持直接获取 EPUB 和 TXT"
            );
            let detail = same_site(&base, s(a, "url"), "/book/").context("无效的图书地址")?;
            let (url, page) = net::get(detail.clone(), PAGE, Some(&base))?;
            ensure!(
                url.path()
                    .split('/')
                    .take(3)
                    .eq(detail.path().split('/').take(3)),
                "详情页已跳转，无法确认所选版本"
            );
            let link = download_link(&url, &page)?;
            checked_site(db, a)?;
            let (_, data, header) = net::fetch(link, BOOK, Some(&base), Duration::from_secs(90))?;
            db.import_zlibrary_edition(a, &data, &header)
        }
        _ => bail!("未知的在线书库操作"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    #[test]
    fn explicit_site_and_encoded_queries() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let mut db = Library::at(temp.path().into(), true)?;
        let op = "source_zlibrary";
        let link = json!({"action":"link","site":"https://example.org","keyword":"潮 / a?#%"});
        assert!(
            Library::at(temp.path().into(), false)?
                .call(op, &link)
                .is_err()
        );
        for site in [
            "http://example.org",
            "127.0.0.1",
            "https://[::1]/",
            "localhost",
            "test.local",
            "https://name:pass@example.org",
            "example.org/personal",
            "example.org/?token=x",
            "example.org/#password",
            "example.org:8000",
        ] {
            assert!(origin(site).is_err(), "{site}");
        }
        db.call(
            op,
            &json!({"action":"configure","site":"example.org/","enabled":true}),
        )?;
        let url = db.call(op, &link)?;
        assert_eq!(
            url["url"],
            "https://example.org/s/%E6%BD%AE%20%2F%20a%3F%23%25"
        );
        assert_eq!(
            db.call("source_list", &json!({}))?["zlibrary"]["site"],
            "https://example.org"
        );
        assert!(search_url(&origin("example.org")?, "..").is_err());
        db.call(
            op,
            &json!({"action":"configure","site":"example.org","enabled":false}),
        )?;
        assert!(db.call(op, &link).is_err());
        db.call(
            op,
            &json!({"action":"configure","site":"other.example.org","enabled":true}),
        )?;
        assert!(db.call(op, &link).is_err());
        Ok(())
    }

    #[test]
    fn editions_and_downloads_are_scoped_to_the_book_and_site() -> Result<()> {
        let base = origin("example.org")?;
        let books = results(
            &base,
            r#"<div id="searchResultBox">
        <z-bookcard href="/book/12/abc?tracking=3" extension="epub" year="2021" filesize="2 MB" language="中文" isbn="123">
        <div slot="title">海上 <b>灯塔</b></div><a slot="author">甲</a><span slot="author">乙</span></z-bookcard>
        <z-bookcard href="/book/12/abc" title="duplicate"></z-bookcard>
        <z-bookcard title="海上 灯塔" href="/book/13/def" extension="PDF"></z-bookcard>
        <z-bookcard href="https://other.example.org/book/12/abc" title="remote"></z-bookcard>
        <z-bookcard href="javascript:alert(1)" title="script"></z-bookcard>
        <z-bookcard href="https://name@example.org/book/13" title="credentials"></z-bookcard>
        </div>"#,
        )?;
        assert_eq!(books.len(), 2);
        assert_eq!(books[0]["format"], "EPUB");
        assert_eq!(books[0]["name"], "海上 灯塔");
        assert_eq!(books[0]["author"], "甲 乙");
        assert_eq!(books[0]["url"], "https://example.org/book/12/abc");
        assert_eq!(books[1]["format"], "PDF");
        assert!(results(&base, "<title>Log in</title>").is_err());
        assert!(results(&base, "<p class='no-results'>empty</p>")?.is_empty());
        assert_eq!(
            results(
                &base,
                "<div class='resItemTable'><h3><a href='/book/88/hash'>Title</a></h3></div>"
            )?[0]["name"],
            "Title"
        );
        let detail = base.join("/book/12/abc")?;
        let bad =
            r#"<a href="//other.example.org/dl/12/abc">redirect</a><a href="/dl/55/x">other</a>"#;
        assert!(download_link(&detail, bad).is_err());
        assert_eq!(
            download_link(&detail, &format!("{bad}<a href='/dl/12/file'>file</a>"))?.as_str(),
            "https://example.org/dl/12/file"
        );
        Ok(())
    }

    #[test]
    fn import_uses_the_local_parser_and_deduplicates() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let mut db = Library::at(temp.path().into(), true)?;
        for format in ["TXT", "EPUB"] {
            assert!(save(&mut db, "login", format, b"<html>login</html>", "text/html").is_err());
        }
        assert!(
            save(
                &mut db,
                "bad",
                "EPUB",
                b"PK\x03\x04garbage",
                "application/epub+zip"
            )
            .is_err()
        );
        assert_eq!(db.call("list_books", &json!({}))?["items"], json!([]));
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (path, content) in [
            (
                "META-INF/container.xml",
                "<rootfile full-path='index.opf'/>",
            ),
            (
                "index.opf",
                "<package><title>海上灯塔</title><manifest><item id='a' href='a.html'/></manifest><spine><itemref idref='a'/></spine></package>",
            ),
            ("a.html", "<p>微光照亮了港口。</p>"),
        ] {
            zip.start_file(path, zip::write::SimpleFileOptions::default())?;
            zip.write_all(content.as_bytes())?;
        }
        let bytes = zip.finish()?.into_inner();
        let book = save(&mut db, "../../x", "EPUB", &bytes, "application/epub+zip")?;
        assert_eq!(book["duplicate"], false);
        assert_eq!(
            save(
                &mut db,
                "another",
                "EPUB",
                &bytes,
                "application/octet-stream"
            )?["duplicate"],
            true
        );
        assert_eq!(db.call("get_book", &book)?["title"], "海上灯塔");
        assert_eq!(
            save(
                &mut db,
                "文集",
                "TXT",
                "海风".as_bytes(),
                "text/plain; charset=UTF-8"
            )?["duplicate"],
            false
        );
        assert_eq!(
            db.call("list_books", &json!({}))?["items"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        Ok(())
    }

    #[test]
    fn linked_edition_is_validated_against_the_library() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let mut db = Library::at(dir.path().into(), true)?;
        let site = "https://example.org";
        db.call(
            "source_zlibrary",
            &json!({"action":"configure","site":site,"enabled":true}),
        )?;
        let remote = json!({"site":site,"name":"海港","url":"/book/ab1234xyZo/example?ignored=x","format":"TXT"});
        let rows = json!({"site":site,"action":"editions","items":[remote,remote,{"url":"//other.example.org/book/12","name":"cross-origin"},{"url":"javascript:void(0)","name":"invalid"}]});
        let normalized = db.call("source_zlibrary", &rows)?;
        assert_eq!(normalized["items"].as_array().unwrap().len(), 1);
        assert_eq!(
            normalized["items"][0]["url"],
            "https://example.org/book/ab1234xyZo/example"
        );
        assert!(normalized["items"][0]["book_id"].is_null());
        let book = db.import_zlibrary_edition(&remote, "夜幕下的海港".as_bytes(), "text/plain")?;
        assert_eq!(
            db.call("source_zlibrary", &rows)?["items"][0]["book_id"],
            book["book_id"]
        );
        db.db.execute(
            "DELETE FROM books WHERE id=?",
            params![num(&book, "book_id", 0)],
        )?;
        assert!(db.call("source_zlibrary", &rows)?["items"][0]["book_id"].is_null());
        assert!(
            Library::at(dir.path().into(), false)?
                .import_zlibrary_edition(&remote, b"no", "text/plain")
                .is_err()
        );
        Ok(())
    }
}
