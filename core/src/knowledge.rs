use super::*;
use std::{fs, io::Write, path::Path};
impl Library {
    pub(super) fn marks(&self, b: i64, kind: &str, a: &Value) -> Result<Value> {
        let mut max = self.limit(b)?;
        if kind == "analysis"
            && self.human
            && self
                .db
                .query_row("SELECT guarded FROM books WHERE id=?", [b], |r| {
                    r.get::<_, bool>(0)
                })?
        {
            max = self.pos(b, "human")?;
        }
        let mut q=self.db.prepare("SELECT id,start,stop,text,color,actor,stamp,model,scope,kind FROM marks WHERE book=?1 AND (kind=?2 OR ?2='') AND stop<=?3 AND (scope<=?3 OR ?4) AND start<?5 AND stop>=?6 ORDER BY start,id")?;
        let mut rows = q.query(params![
            b,
            kind,
            max,
            self.human && kind != "analysis",
            num(a, "end", max + 1),
            num(a, "start", 0)
        ])?;
        let mut list = vec![];
        while let Some(r) = rows.next()? {
            let n = |i| r.get::<_, i64>(i);
            let t = |i| r.get::<_, String>(i);
            let (x, y) = (n(1)?, n(2)?);
            list.push(json!({"book_id":b,"id":n(0)?,"kind":t(9)?,"start":x,"end":y,"text":t(3)?,"color":t(4)?,"actor":t(5)?,"stamp":n(6)?,"model":t(7)?,"scope":n(8)?,"quote":self.slice(b,x,y.min(x+512))?}))
        }
        Ok(page(list, a))
    }
    pub(super) fn mark(&self, b: i64, kind: &str, a: &Value) -> Result<Value> {
        let max = self.limit(b)?;
        let x = num(a, "start", -1);
        let y = num(a, "end", x);
        ensure!(
            0 <= x && x <= y && y <= max && (kind != "highlight" || x < y),
            "E_BOUNDARY: 位置不可见"
        );
        let topic = if kind == "analysis" {
            s(a, "topic")
        } else {
            s(a, "color")
        };
        ensure!(
            kind != "analysis" || !s(a, "model").trim().is_empty(),
            "E_ARGUMENT: 请提供模型名"
        );
        ensure!(s(a, "text").len() <= 262144, "E_ARGUMENT: 笔记太长");
        let stamp = now();
        let scope = if kind == "analysis" || (!self.human && kind == "note") {
            max
        } else {
            y
        };
        self.db.execute("INSERT INTO marks(book,kind,start,stop,text,color,actor,stamp,model,scope) VALUES(?,?,?,?,?,?,?,?,?,?)",params![b,kind,x,y,s(a,"text"),topic,self.actor,stamp,s(a,"model"),scope])?;
        let id = self.db.last_insert_rowid();
        if kind == "analysis" {
            ensure!(
                topic.chars().all(|c| c.is_ascii_lowercase() || c == '-') && !topic.is_empty(),
                "无效主题"
            );
            let root = self.workspace(b)?.join("analysis");
            let folder = root.join("chapter-summaries");
            fs::create_dir_all(&folder)?;
            let dest = if topic == "chapter-summaries" {
                folder.join(format!("{x:010}-{id}.md"))
            } else {
                root.join(format!("{topic}.md"))
            };
            let mut file = fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(dest)?;
            writeln!(
                file,
                "\n## {} · {}\n\n- Model {} / {}\n- Source book {} [{}..{}) · #{}\n\n{}",
                topic,
                chrono::Utc::now().to_rfc3339(),
                s(a, "model"),
                self.actor,
                b,
                x,
                y,
                id,
                s(a, "text")
            )?;
        }
        Ok(json!({"id":id,"book_id":b}))
    }
    pub(super) fn change_mark(&self, b: i64, id: i64, a: &Value, remove: bool) -> Result<Value> {
        let cap = self.limit(b)?;
        let n = if remove {
            ensure!(a["confirm"] == true, "E_PERMISSION: 请确认删除");
            self.db.execute(
                "DELETE FROM marks WHERE book=? AND id=? AND scope<=? AND (actor=? OR ?)",
                params![b, id, cap, self.actor, self.human],
            )?
        } else {
            self.db.execute("UPDATE marks SET text=?1,stamp=?2,scope=CASE WHEN ?7 THEN scope ELSE ?5 END WHERE book=?3 AND id=?4 AND kind='note' AND scope<=?5 AND (actor=?6 OR ?7)",params![s(a,"text"),now(),b,id,cap,self.actor,self.human])?
        };
        ensure!(n == 1, "E_PERMISSION: 无法操作此标注");
        Ok(json!({"ok":true}))
    }
    fn workspace(&self, b: i64) -> Result<PathBuf> {
        let digest: String =
            self.db
                .query_row("SELECT digest FROM books WHERE id=?", [b], |r| r.get(0))?;
        let p = Path::new(self.db.path().unwrap())
            .parent()
            .unwrap()
            .join("Books")
            .join(format!("{b}-{}", &digest[..12]));
        for d in [
            "original",
            "notes",
            "chapters",
            "analysis/chapter-summaries",
        ] {
            fs::create_dir_all(p.join(d))?
        }
        Ok(p)
    }
    pub(super) fn export(&self, b: i64) -> Result<Value> {
        let cap = self.limit(b)?;
        let meta = self.execute("get_book", &json!({"book_id":b}))?;
        ensure!(
            self.human || meta["guarded"] != true,
            "E_BOUNDARY: 防剧透时禁止导出完整工作区"
        );
        let p = self.workspace(b)?;
        let file = p
            .join("original")
            .join(format!("book.{}", s(&meta, "format")));
        if !file.exists() {
            let mut blob = self.db.blob_open("main", "books", "original", b, true)?;
            let mut out = fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(file)?;
            std::io::copy(&mut blob, &mut out)?;
        }
        let tmp = tempfile::Builder::new().prefix("export-").tempdir_in(&p)?;
        let sub = tmp.path().to_owned();
        fs::create_dir(sub.join("chapters"))?;
        fs::create_dir(sub.join("notes"))?;
        fs::write(sub.join("metadata.json"), serde_json::to_vec_pretty(&meta)?)?;
        for c in self.chapters(b, cap)? {
            let mut f = fs::File::create(
                sub.join("chapters")
                    .join(format!("{:05}.md", num(&c, "chapter", 0))),
            )?;
            let mut x = num(&c, "start", 0);
            let end = num(&c, "end", cap);
            writeln!(
                f,
                "# {}\n\n<!-- book={b} start={x} end={end} -->\n",
                s(&c, "title")
            )?;
            while x < end {
                let y = end.min(x + 32768);
                write!(f, "{}", self.slice(b, x, y)?.replace('\n', "\n\n"))?;
                x = y
            }
        }
        let mut f = fs::File::create(sub.join("notes/annotations.md"))?;
        let mut offset = 0;
        loop {
            let group = self.marks(b, "", &json!({"limit":1000,"offset":offset}))?;
            for m in group["items"].as_array().unwrap() {
                if m["kind"] == "analysis" {
                    continue;
                }
                writeln!(
                    f,
                    "## {} · {} [{}..{}) · {}\n\n> {}\n\n{}\n",
                    s(m, "kind"),
                    s(m, "actor"),
                    m["start"],
                    m["end"],
                    m["stamp"],
                    s(m, "quote").replace('\n', "\n> "),
                    s(m, "text")
                )?;
            }
            offset += 1000;
            if group["has_more"] != true {
                break;
            }
        }
        let mut dest = p.clone();
        if p.join("metadata.json").exists() {
            dest = tmp.keep()
        } else {
            for d in ["chapters", "notes"] {
                if fs::read_dir(p.join(d))?.next().is_some() {
                    dest = tmp.keep();
                    break;
                }
            }
            if dest == p {
                for d in ["chapters", "notes", "metadata.json"] {
                    fs::rename(sub.join(d), p.join(d))?
                }
            }
        }
        Ok(json!({"path":dest,"workspace":p}))
    }
    pub(super) fn backup(&mut self, restore: bool, a: &Value) -> Result<Value> {
        let p = Path::new(s(a, "path"));
        if restore {
            ensure!(
                a["confirm"] == true
                    && (self.human
                        || std::env::var_os("LUMEN_APPROVE_RESTORE").as_deref()
                            == Some(p.as_os_str())),
                "E_PERMISSION: 恢复需要本机确认或 LUMEN_APPROVE_RESTORE 路径"
            );
            let c = Connection::open_with_flags(p, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            ensure!(
                c.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? == "ok",
                "备份损坏"
            );
            c.prepare("SELECT original,digest FROM books")?;
            ensure!(
                c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 1,
                "不支持的备份版本"
            );
            ensure!(
                fs::canonicalize(p)? != fs::canonicalize(self.db.path().unwrap())?,
                "不能从当前书库恢复"
            );
            let safety = Path::new(self.db.path().unwrap())
                .with_file_name(format!("before-restore-{}.sqlite", now()));
            self.db.backup("main", safety, None)?;
            self.db
                .restore("main", p, None::<fn(rusqlite::backup::Progress)>)?;
            self.db.execute_batch(include_str!("import/layout.sql"))?;
        } else {
            ensure!(
                self.human
                    || !self.db.query_row(
                        "SELECT EXISTS(SELECT 1 FROM books WHERE guarded)",
                        [],
                        |r| r.get::<_, bool>(0)
                    )?,
                "E_BOUNDARY: 含防剧透书籍，需在 GUI 备份"
            );
            fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(p)?;
            self.db.backup("main", p, None)?;
        }
        Ok(json!({"ok":true}))
    }
}
