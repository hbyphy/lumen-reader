use super::*;
impl Library {
    pub(super) fn search(&self, b: i64, a: &Value) -> Result<Value> {
        let needle = s(a, "query");
        let n = needle.chars().count() as i64;
        ensure!(
            (1..=256).contains(&n) && !needle.contains(['\n', '\0']),
            "请输入单行检索词（1–256 字）"
        );
        let radius = num(a, "context", 50).clamp(0, 500);
        let long = n >= 3;
        let key = if long {
            format!("\"{}\"", needle.replace('"', "\"\""))
        } else {
            needle.to_string()
        };
        let base = if long {
            "SELECT blocks.book,blocks.start,blocks.body FROM ft JOIN blocks ON blocks.id=ft.rowid WHERE ft MATCH ?1"
        } else {
            "SELECT book,start,body FROM blocks WHERE instr(lower(body),lower(?1))>0"
        };
        let sql = format!("{base} AND (?2=0 OR book=?2) ORDER BY book,start");
        let mut q = self.db.prepare(&sql)?;
        let mut rows = q.query(params![key, b])?;
        let mut out = vec![];
        let mut last = 0;
        let mut cap = 0;
        let mut toc = vec![];
        let pattern = regex::RegexBuilder::new(&regex::escape(needle))
            .case_insensitive(true)
            .build()?;
        let offset = num(a, "offset", 0).max(0);
        let limit = num(a, "limit", 30).clamp(1, 500);
        let mut total = 0;
        let backwards = a["desc"] == true;
        let mut tail = std::collections::VecDeque::new();
        while let Some(r) = rows.next()? {
            let id: i64 = r.get(0)?;
            let start: i64 = r.get(1)?;
            if id != last {
                cap = self.limit(id)?;
                toc = self.chapters(id, cap)?;
                last = id
            }
            if start >= cap {
                continue;
            }
            let t: String = r.get(2)?;
            for hit in pattern.find_iter(&t) {
                let x = start + t[..hit.start()].chars().count() as i64;
                if x + n > cap {
                    break;
                }
                total += 1;
                if backwards {
                    tail.push_back((id, x, cap));
                    if tail.len() as i64 > limit + offset {
                        tail.pop_front();
                    }
                    continue;
                }
                if total <= offset || total > offset + limit {
                    continue;
                }
                out.push(self.hit(id, x, n, radius, cap, &toc)?)
            }
        }
        for (id, x, cap) in tail.into_iter().rev().skip(offset as usize) {
            if id != last {
                toc = self.chapters(id, cap)?;
                last = id
            }
            out.push(self.hit(id, x, n, radius, cap, &toc)?)
        }
        Ok(json!({"items":out,"total":total,"has_more":total>offset+limit}))
    }
    fn hit(&self, b: i64, x: i64, n: i64, radius: i64, cap: i64, toc: &[Value]) -> Result<Value> {
        let ch = toc
            .iter()
            .rev()
            .find(|c| num(c, "start", 0) <= x)
            .context("位置不存在")?;
        let from = (x - radius).max(0);
        let to = cap.min(x + n + radius);
        Ok(
            json!({"book_id":b,"chapter":ch["chapter"],"chapter_title":ch["title"],"start":x,"end":x+n,"context_start":from,"content":self.slice(b,from,to)?}),
        )
    }
    pub(super) fn context(&self, a: &Value) -> Result<Value> {
        let cur = self.val("current");
        let b = num(a, "book_id", num(&cur, "book_id", 0));
        ensure!(b > 0, "E_NOT_FOUND: 暂无阅读上下文");
        let cap = self.limit(b)?;
        let pos = self.pos(b, "human")?.min(cap);
        let mut v=self.read(b,cap,&json!({"start":(pos-num(a,"before",500)).max(0),"end":cap.min(pos+num(a,"after",500)),"max_characters":65536}))?;
        v["position"] = json!(pos);
        Ok(v)
    }
    pub(super) fn locate(&self, b: i64, cap: i64, a: &Value) -> Result<i64> {
        let x = if let Some(n) = a["chapter"].as_u64() {
            num(
                self.chapters(b, cap)?
                    .get(n.saturating_sub(1) as usize)
                    .context("E_BOUNDARY: 章节不可见")?,
                "start",
                0,
            )
        } else {
            num(a, "start", 0)
        };
        ensure!(x >= 0 && x < cap, "E_BOUNDARY: 位置不可见");
        Ok(x)
    }
    pub(super) fn paragraphs(
        &self,
        b: i64,
        origin: i64,
        stop: i64,
        x: &mut i64,
        a: &Value,
    ) -> Result<(i64, i64)> {
        if let Some(p) = a["start_paragraph"].as_i64()
            && a.get("cursor").is_none()
        {
            let off:i64=self.db.query_row("SELECT start FROM blocks WHERE book=? AND start>=? AND start<? ORDER BY start LIMIT 1 OFFSET ?",params![b,origin,stop,p-1],|r|r.get(0)).optional()?.context("E_BOUNDARY: 段落不存在")?;
            *x = off;
        }
        if let Some(i) = a["sentence"].as_i64()
            && a.get("cursor").is_none()
        {
            let buf = self.slice(b, *x, (*x + 4096).min(stop))?;
            let p = buf.lines().next().unwrap_or("");
            ensure!(
                i >= 1 && i <= p.split_inclusive(['。', '！', '？', '!', '?', '.']).count() as i64,
                "句子不存在"
            );
            *x += p
                .split_inclusive(['。', '！', '？', '!', '?', '.'])
                .take((i - 1) as usize)
                .map(|s| s.chars().count() as i64)
                .sum::<i64>()
        }
        let number = |z: i64| {
            self.db.query_row(
                "SELECT count(*) FROM blocks WHERE book=? AND start>=? AND start<=?",
                params![b, origin, z],
                |r| r.get::<_, i64>(0),
            )
        };
        Ok((number(*x)?.max(1), number(stop - 1)?))
    }
}
