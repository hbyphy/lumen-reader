use anyhow::{Context, Result, bail, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::path::PathBuf;
mod import;
pub use import::epub::web_url;
mod knowledge;
pub mod protocol;
mod query;
mod sources;
mod stats;
fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
fn num(a: &Value, k: &str, d: i64) -> i64 {
    a[k].as_i64().unwrap_or(d)
}
fn s<'a>(a: &'a Value, k: &str) -> &'a str {
    a[k].as_str().unwrap_or("")
}
pub fn root() -> PathBuf {
    std::env::var_os("LUMEN_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| dirs::data_local_dir().unwrap().join("Lumen Reader"))
}
pub struct Library {
    db: Connection,
    human: bool,
    pub actor: String,
}
impl Library {
    pub fn new(human: bool) -> Result<Self> {
        Self::at(root(), human)
    }
    pub fn at(dir: PathBuf, human: bool) -> Result<Self> {
        if !dir.exists() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::DirBuilderExt;
                std::fs::DirBuilder::new()
                    .recursive(true)
                    .mode(0o700)
                    .create(&dir)?;
            }
            #[cfg(not(unix))]
            std::fs::create_dir_all(&dir)?;
        }
        let db = Connection::open(dir.join("library.sqlite"))?;
        db.busy_timeout(std::time::Duration::from_secs(30))?;
        db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;")?;
        if db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 0 {
            db.execute_batch(include_str!("schema.sql"))?
        }
        if !db.table_exists(None, "epub_parts")? {
            db.execute_batch(include_str!("import/layout.sql"))?;
        }
        Ok(Self {
            db,
            human,
            actor: if human {
                "human".into()
            } else {
                "agent:default".into()
            },
        })
    }
    fn val(&self, key: &str) -> Value {
        self.db
            .query_row("SELECT value FROM settings WHERE key=?", [key], |r| {
                r.get::<_, String>(0)
            })
            .ok()
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or(Value::Null)
    }
    fn put(&self, key: &str, v: &Value) -> Result<Value> {
        self.db.execute(
            "INSERT OR REPLACE INTO settings VALUES(?,?)",
            params![key, v.to_string()],
        )?;
        Ok(v.clone())
    }
    fn pos(&self, b: i64, actor: &str) -> Result<i64> {
        Ok(self
            .db
            .query_row(
                "SELECT pos FROM progress WHERE book=? AND actor=?",
                params![b, actor],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0))
    }
    fn limit(&self, b: i64) -> Result<i64> {
        let (len, g): (i64, bool) = self
            .db
            .query_row("SELECT length,guarded FROM books WHERE id=?", [b], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?
            .context("E_NOT_FOUND: 图书不存在")?;
        if !self.human && g {
            self.pos(b, "human")
        } else {
            Ok(len)
        }
    }
    fn chapters(&self, b: i64, max: i64) -> Result<Vec<Value>> {
        let mut q = self
            .db
            .prepare("SELECT start,title FROM chapters WHERE book=? AND start<? ORDER BY start")?;
        let mut out: Vec<Value> = vec![];
        for row in q.query_map(params![b, max], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })? {
            let (start, title) = row?;
            if let Some(p) = out.last_mut() {
                p["end"] = json!(start)
            }
            let title = if !self.human && start + title.chars().count() as i64 > max {
                "…".into()
            } else {
                title
            };
            out.push(json!({"chapter":out.len()+1,"title":title,"start":start,"end":max}))
        }
        Ok(out)
    }
    fn slice(&self, b: i64, start: i64, end: i64) -> Result<String> {
        ensure!(start >= 0 && start <= end, "范围无效");
        let mut q=self.db.prepare_cached("SELECT start,body FROM blocks WHERE book=?1 AND start>=(SELECT max(start) FROM blocks WHERE book=?1 AND start<=?2) AND start<?3 ORDER BY start")?;
        let mut out = String::new();
        let mut rows = q.query(params![b, start, end])?;
        while let Some(r) = rows.next()? {
            let offset: i64 = r.get(0)?;
            let t: String = r.get(1)?;
            let from = offset.max(start);
            out.extend(
                t.chars()
                    .skip((from - offset) as usize)
                    .take((end - from) as usize),
            );
        }
        Ok(out)
    }
    fn books(&self, a: &Value) -> Result<Value> {
        let mut q=self.db.prepare("SELECT id,title,author,format,category,tags,favorite,rating,status,length,guarded,created,coalesce(p.pos,0),coalesce(p.stamp,0),length(cover)>0,coalesce(finished,0),label.value
            FROM books LEFT JOIN progress p ON p.book=id AND p.actor='human'
            LEFT JOIN settings label ON label.key='display_title:'||books.id WHERE (?1=0 OR id=?1) ORDER BY id DESC")?;
        let mut list = vec![];
        let mut rows = q.query([num(a, "book_id", 0)])?;
        while let Some(r) = rows.next()? {
            let n = |i: usize| r.get::<_, i64>(i);
            let t = |i: usize| r.get::<_, String>(i);
            let display_title = r
                .get::<_, Option<String>>(16)?
                .and_then(|v| serde_json::from_str::<String>(&v).ok())
                .unwrap_or_default();
            list.push(json!({
                "book_id":n(0)?, "title":t(1)?, "display_title":display_title,
                "author":t(2)?, "format":t(3)?, "category":t(4)?, "tags":t(5)?,
                "favorite":n(6)?!=0, "rating":n(7)?, "status":t(8)?, "length":n(9)?,
                "guarded":n(10)?!=0, "created":n(11)?, "pos":n(12)?, "recent":n(13)?,
                "has_cover":n(14)?!=0, "finished":n(15)?
            }));
        }
        if let Some(f) = a["favorite"].as_bool() {
            list.retain(|v| v["favorite"] == f)
        }
        for k in ["status", "category", "author", "format"] {
            if !s(a, k).is_empty() {
                list.retain(|v| v[k] == a[k])
            }
        }
        if !s(a, "tags").is_empty() {
            list.retain(|v| {
                s(v, "tags")
                    .split([',', '，'])
                    .any(|x| x.trim() == s(a, "tags"))
            })
        }
        list.retain(|v| num(v, "rating", 0) >= num(a, "rating", 0));
        Ok(page(list, a))
    }
    fn edit(&self, b: i64, a: &Value) -> Result<Value> {
        for k in [
            "title", "author", "category", "tags", "status", "favorite", "rating", "guarded",
        ] {
            if let Some(v) = a.get(k) {
                if k == "guarded" {
                    ensure!(self.human, "E_PERMISSION: 请在阅读器内设置防剧透")
                }
                let v = match k {
                    "rating" => {
                        ensure!((0..=5).contains(&num(a, k, -1)), "评分无效");
                        v.to_string()
                    }
                    "favorite" | "guarded" => {
                        (v.as_bool().context("需要布尔值")? as i32).to_string()
                    }
                    _ => v.as_str().context("需要字符串")?.to_owned(),
                };
                if k == "title" {
                    ensure!(!v.trim().is_empty(), "书名不能为空")
                }
                if k == "status" {
                    ensure!(
                        matches!(v.as_str(), "reading" | "unread" | "finished" | "paused"),
                        "无效状态"
                    );
                    self.db.execute("UPDATE books SET finished=CASE WHEN ?='finished' THEN coalesce(finished,?) ELSE NULL END WHERE id=?",params![v,now(),b])?;
                }
                self.db
                    .execute(&format!("UPDATE books SET {k}=? WHERE id=?"), params![v, b])?;
            }
        }
        // Keep an optional shelf label separate from the bibliographic title.
        // The setting travels with library backups, including on older schemas.
        if let Some(v) = a.get("display_title") {
            let label = v.as_str().context("需要字符串")?.trim();
            let key = format!("display_title:{b}");
            if label.is_empty() {
                self.db.execute("DELETE FROM settings WHERE key=?", [key])?;
            } else {
                self.put(&key, &json!(label))?;
            }
        }
        if let Some(v) = a.get("cover_path") {
            let p = v.as_str().context("需要图片路径")?;
            let img = if p.is_empty() {
                String::new()
            } else {
                ensure!(std::fs::metadata(p)?.len() <= 8388608, "封面太大");
                import::image(&std::fs::read(p)?)?
            };
            self.db
                .execute("UPDATE books SET cover=? WHERE id=?", params![img, b])?;
        }
        self.execute("get_book", &json!({"book_id":b}))
    }
    pub fn call(&mut self, op: &str, a: &Value) -> Result<Value> {
        // Only the desktop UI can explicitly import or contact a book source.
        if op.starts_with("source_") {
            ensure!(self.human, "E_PERMISSION: 请在阅读器内管理书源");
            return self.sources(op, a);
        }
        if matches!(op, "backup_library" | "restore_library") {
            return self.backup(op == "restore_library", a);
        }
        if op == "import_book" {
            let p = PathBuf::from(s(a, "path"));
            ensure!(p.exists(), "E_NOT_FOUND: 路径不存在");
            if a["comic_folder"] == true {
                let res = import::comic::folder(&mut self.db, &p)?;
                self.put("rev", &json!(now()))?;
                return Ok(res);
            }
            if p.is_dir() {
                let mut list = vec![];
                for entry in walkdir::WalkDir::new(&p) {
                    let e = entry?;
                    if !e.file_type().is_file()
                        || !matches!(
                            &*e.path()
                                .extension()
                                .unwrap_or_default()
                                .to_string_lossy()
                                .to_lowercase(),
                            "md" | "markdown" | "epub" | "txt" | "cbz"
                        )
                    {
                        continue;
                    }
                    list.push(
                        import::add(&mut self.db, e.path())
                            .unwrap_or_else(|err| json!({"error":err.to_string(),"path":e.path()})),
                    )
                }
                self.put("rev", &json!(now()))?;
                return Ok(json!({"items":list,"total":list.len()}));
            }
            let res = import::add(&mut self.db, &p)?;
            self.put("rev", &json!(now()))?;
            return Ok(res);
        }
        if (matches!(op, "read_range" | "read_chapter") && a["include_layout"] == true)
            || (op == "get_comic_pages" && self.human)
        {
            import::epub::prepare(&self.db, num(a, "book_id", 0))?;
        }
        let tx = if op.starts_with("get_")
            || op.starts_with("list_")
            || op.starts_with("read_")
            || op.starts_with("search_")
            || matches!(op, "events" | "export_markdown")
        {
            self.db.unchecked_transaction()?
        } else {
            rusqlite::Transaction::new_unchecked(
                &self.db,
                rusqlite::TransactionBehavior::Immediate,
            )?
        };
        let res = self.execute(op, a)?;
        if matches!(
            op,
            "delete_book"
                | "save_shelf"
                | "delete_shelf"
                | "update_book"
                | "edit_chapter"
                | "create_note"
                | "create_highlight"
                | "create_bookmark"
                | "update_note"
                | "delete_mark"
                | "save_analysis"
        ) {
            self.put("rev", &json!(now()))?;
        }
        tx.commit()?;
        Ok(res)
    }
    fn execute(&self, op: &str, a: &Value) -> Result<Value> {
        let b = num(a, "book_id", 0);
        let id = num(a, "id", 0);
        let db = &self.db;
        let max = if b > 0 { self.limit(b)? } else { 0 };
        match op {
            "search_library" | "search_book" => self.search(b, a),
            "get_current_context" => self.context(a),
            "open_location" => {
                let x = self.locate(b, max, a)?;
                self.put("jump", &json!({"book_id":b,"start":x,"stamp":now()}))
            }
            "events" if self.human => Ok(
                json!({"jump":self.val("jump"),"preferences":self.val("prefs"),"rev":self.val("rev")}),
            ),
            "selection" if self.human => self.put("selection", a),
            "get_selection" => {
                let v = self.val("selection");
                let id = num(&v, "book_id", 0);
                let start = num(&v, "start", 0);
                let end = num(&v, "end", 0);
                ensure!(
                    id > 0 && end > start && end <= self.limit(id)? && end - start <= 65536,
                    "E_BOUNDARY: 暂无可见选区"
                );
                Ok(
                    json!({"book_id":id,"start":start,"end":end,"content":self.slice(id,start,end)?}),
                )
            }
            "list_shelves" => {
                let v = self.val("shelves");
                Ok(page(v.as_array().cloned().unwrap_or_default(), a))
            }
            "save_shelf" | "delete_shelf" => {
                let name = s(a, "name");
                ensure!(!name.trim().is_empty(), "E_ARGUMENT: 需要名称");
                let mut list = self.val("shelves").as_array().cloned().unwrap_or_default();
                list.retain(|v| v["name"] != name);
                if op == "save_shelf" {
                    let mut data = a.clone();
                    data.as_object_mut().unwrap().retain(|k, _| {
                        matches!(
                            k.as_str(),
                            "name"
                                | "status"
                                | "rating"
                                | "tags"
                                | "category"
                                | "favorite"
                                | "author"
                        )
                    });
                    list.push(data)
                }
                self.put("shelves", &json!(list))?;
                Ok(json!({"ok":true}))
            }
            "delete_book" => {
                ensure!(
                    a["confirm"] == true
                        && (self.human
                            || std::env::var("LUMEN_APPROVE_DELETE").ok().as_deref()
                                == Some(&b.to_string())),
                    "E_PERMISSION: 删除需在 GUI 确认或设置 LUMEN_APPROVE_DELETE 为图书编号"
                );
                db.execute("DELETE FROM books WHERE id=?", [b])?;
                db.execute(
                    "DELETE FROM settings WHERE key=?",
                    [format!("display_title:{b}")],
                )?;
                db.execute("DELETE FROM settings WHERE key=?", [format!("comic:{b}")])?;
                for k in ["current", "selection", "jump"] {
                    if num(&self.val(k), "book_id", 0) == b {
                        db.execute("DELETE FROM settings WHERE key=?", [k])?;
                    }
                }
                Ok(json!({"ok":true}))
            }
            "list_notes" => self.marks(b, "note", a),
            "list_highlights" => self.marks(b, "highlight", a),
            "list_bookmarks" => self.marks(b, "bookmark", a),
            "list_analysis" => self.marks(b, "analysis", a),
            "create_note" => self.mark(b, "note", a),
            "create_highlight" => self.mark(b, "highlight", a),
            "create_bookmark" => self.mark(b, "bookmark", a),
            "save_analysis" => self.mark(b, "analysis", a),
            "update_note" | "delete_mark" => self.change_mark(b, id, a, op == "delete_mark"),
            "export_markdown" => self.export(b),
            "get_statistics" => self.stats(a),
            "list_books" => self.books(a),
            "get_book" => {
                let v = self.books(&json!({"book_id":b}))?;
                ensure!(b > 0, "缺少 book_id");
                Ok(v["items"][0].clone())
            }
            "get_comic_pages" if self.human => import::comic::pages(self, b),
            "set_comic_view" if self.human => import::comic::set_view(self, b, &a["view"]),
            "get_illustration" => import::epub::illustration(db, b, id, max),
            "get_cover" => Ok(
                json!({"cover":db.query_row("SELECT cover FROM books WHERE id=?",[b],|r|r.get::<_,String>(0))?}),
            ),
            "update_book" => self.edit(b, a),
            "list_chapters" => Ok(page(self.chapters(b, max)?, a)),
            "edit_chapter" => {
                let x = num(a, "start", -1);
                let title = s(a, "title");
                ensure!(
                    x >= 0 && x < max && title.chars().count() <= 200,
                    "无效章节位置"
                );
                if title.trim().is_empty() {
                    ensure!(x > 0, "首章不能合并");
                    db.execute(
                        "DELETE FROM chapters WHERE book=? AND start=?",
                        params![b, x],
                    )?;
                } else {
                    db.execute(
                        "INSERT OR REPLACE INTO chapters VALUES(?,?,?)",
                        params![b, x, title],
                    )?;
                }
                Ok(json!({"ok":true}))
            }
            "read_range" | "read_chapter" => self.read(b, max, a),
            "get_reading_progress" | "set_reading_progress" => {
                let actor = if op == "get_reading_progress" && s(a, "actor") == "human" {
                    "human"
                } else {
                    &self.actor
                };
                if op.starts_with("set") {
                    let x = num(a, "start", -1);
                    ensure!(x >= 0 && x <= max, "E_BOUNDARY: 位置越界");
                    let old = self.pos(b, actor)?;
                    db.execute(
                        "INSERT OR REPLACE INTO progress VALUES(?,?,?,?)",
                        params![b, actor, x, now()],
                    )?;
                    if self.human {
                        db.execute("UPDATE books SET status=CASE WHEN status IN ('unread','paused') THEN 'reading' ELSE status END WHERE id=? AND status IN ('unread','paused')",[b])?;
                        self.put("current", &json!({"book_id":b,"start":x}))?;
                        if a["visit"] == true {
                            db.execute(
                                "INSERT INTO history(book,start,stamp) VALUES(?,?,?)",
                                params![b, x, now()],
                            )?;
                        }
                        let secs = num(a, "seconds", 0).clamp(0, 60);
                        // Store the page and in-page scroll position in the same transaction.
                        // Image placeholders aren't words read.
                        let diff = if let Some(view) = a.get("comic_view") {
                            import::comic::set_view(self, b, view)?;
                            0
                        } else if a["visit"] == true {
                            0
                        } else {
                            (x - old).clamp(0, 4096)
                        };
                        db.execute("INSERT INTO days VALUES(date('now','localtime'),?1,?2,?3) ON CONFLICT(day,book) DO UPDATE SET chars=chars+?2,seconds=seconds+?3",params![b,diff,secs])?;
                    }
                }
                Ok(json!({"book_id":b,"actor":actor,"start":self.pos(b,actor)?.min(max)}))
            }
            "get_library_preferences" if self.human => {
                let mut prefs = self.val("library_prefs");
                let shelf = s(&prefs, "shelf");
                // A category or smart shelf can be removed while the window is closed.
                let missing = if let Some(name) = shelf.strip_prefix("s:") {
                    !self
                        .val("shelves")
                        .as_array()
                        .is_some_and(|items| items.iter().any(|item| item["name"] == name))
                } else if let Some(category) = shelf.strip_prefix("c:") {
                    !db.query_row(
                        "SELECT EXISTS(SELECT 1 FROM books WHERE category=?)",
                        [category],
                        |r| r.get::<_, bool>(0),
                    )?
                } else {
                    false
                };
                if missing {
                    prefs["shelf"] = json!("all");
                }
                Ok(prefs)
            }
            "set_library_preferences" if self.human => self.put("library_prefs", a),
            "get_reader_preferences" => Ok(json!({"preferences":self.val("prefs")})),
            "set_reader_preferences" => {
                let mut prefs = self.val("prefs");
                for (k, v) in a.as_object().context("无效设置")? {
                    prefs[k] = v.clone();
                }
                self.put("prefs", &prefs)?;
                Ok(json!({"preferences":prefs}))
            }
            "list_history" => {
                let mut stmt =
                    db.prepare("SELECT book,start,stamp FROM history ORDER BY id DESC")?;
                let rows=stmt.query_map([],|r|Ok(json!({"book_id":r.get::<_,i64>(0)?,"start":r.get::<_,i64>(1)?,"stamp":r.get::<_,i64>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
                Ok(page(rows, a))
            }
            _ => bail!("E_METHOD: 未知操作 {op}"),
        }
    }
    fn read(&self, b: i64, max: i64, a: &Value) -> Result<Value> {
        let chapters = self.chapters(b, max)?;
        let chapter = num(a, "chapter", 0);
        let mut x = num(a, "start", 0);
        let mut stop = num(a, "end", max).min(max);
        if chapter > 0 {
            let c = chapters
                .get((chapter - 1) as usize)
                .context("E_BOUNDARY: 章节不可见")?;
            let last = num(a, "end_chapter", chapter);
            stop = stop.min(num(
                chapters
                    .get((last - 1) as usize)
                    .context("E_BOUNDARY: 章节不可见")?,
                "end",
                max,
            ));
            x = x.max(num(c, "start", 0));
        }
        if let Some(cur) = a["cursor"].as_str() {
            let (u, v) = cur.split_once('-').context("E_ARGUMENT: 无效游标")?;
            x = u.parse().context("E_ARGUMENT: 无效游标")?;
            stop = stop.min(v.parse().context("E_ARGUMENT: 无效游标")?);
        }
        ensure!(x >= 0 && x <= stop, "E_BOUNDARY: 文本不可见");
        let c = chapters
            .iter()
            .rev()
            .find(|c| num(c, "start", 0) <= x)
            .context("E_BOUNDARY: 暂无可读内容")?;
        let origin = num(c, "start", 0);
        let (p, _) = self.paragraphs(b, origin, stop, &mut x, a)?;
        let count = num(a, "max_characters", 4000)
            .clamp(1, 65536)
            .min(num(a, "max_tokens", 65536).clamp(1, 65536));
        let mut end = (x + count).min(stop);
        if let Some(k) = a["end_paragraph"].as_i64() {
            if let Some(z)=self.db.query_row("SELECT start FROM blocks WHERE book=? AND start>=? ORDER BY start LIMIT 1 OFFSET ?",params![b,origin,k],|r|r.get::<_,i64>(0)).optional()?{end=end.min(z);stop=stop.min(z)}
        }
        let final_origin = chapters
            .iter()
            .rev()
            .find(|v| num(v, "start", 0) < end)
            .map(|v| num(v, "start", 0))
            .unwrap_or(origin);
        let (_, last) = self.paragraphs(b, final_origin, end, &mut x, &json!({}))?;
        let mut v = json!({"start_paragraph":p,"end_paragraph":last});
        if a["include_layout"] == true {
            v["layout"] = import::epub::layout(&self.db, b, x, end, max)?;
        }
        if a["include_metadata"] == true {
            v["metadata"] = self.execute("get_book", &json!({"book_id":b}))?
        }
        if a["include_notes"] == true {
            v["notes"] =
                self.execute("list_notes", &json!({"book_id":b,"start":x,"end":end}))?["items"]
                    .clone()
        }
        v.as_object_mut().unwrap().extend(
 json!({"book_id":b,"chapter":c["chapter"],"chapter_title":c["title"],"start":x,"end":end,"content":self.slice(b,x,end)?,"has_more":end<stop,"next_cursor":(end<stop).then(||format!("{end}-{stop}"))}).as_object().unwrap().clone());
        Ok(v)
    }
}
fn page(mut list: Vec<Value>, a: &Value) -> Value {
    let f = s(a, "filter").to_lowercase();
    if !f.is_empty() {
        list.retain(|v| v.to_string().to_lowercase().contains(&f))
    }
    let k = s(a, "sort");
    if !k.is_empty() {
        list.sort_by(|u, v| match (u[k].as_i64(), v[k].as_i64()) {
            (Some(x), Some(y)) => x.cmp(&y),
            _ => s(u, k).cmp(s(v, k)),
        })
    }
    if a["desc"] == true {
        list.reverse()
    }
    let total = list.len();
    let offset = num(a, "offset", 0).max(0) as usize;
    let limit = num(a, "limit", 100).clamp(1, 50000) as usize;
    let items: Vec<_> = list.into_iter().skip(offset).take(limit).collect();
    json!({"total":total,"items":items,"has_more":offset+limit<total})
}
