use super::*;
use chrono::{Days, Local, NaiveDate};
impl Library {
    pub(super) fn stats(&self, a: &Value) -> Result<Value> {
        let prefix = if a["month"].is_string() {
            s(a, "month")
        } else {
            s(a, "year")
        };
        ensure!(
            prefix.is_empty()
                || (prefix.len() == 4 && prefix.parse::<u16>().is_ok())
                || (prefix.len() == 7
                    && NaiveDate::parse_from_str(&format!("{prefix}-01"), "%Y-%m-%d").is_ok()),
            "E_ARGUMENT: 请使用 YYYY 或 YYYY-MM"
        );
        let mut q=self.db.prepare("SELECT day,sum(chars),sum(seconds) FROM days WHERE day LIKE ?||'%' GROUP BY day HAVING sum(chars)+sum(seconds)>0 ORDER BY day")?;
        let mut rows = q.query([prefix])?;
        let mut days = vec![];
        let mut chars = 0i64;
        let mut seconds = 0i64;
        while let Some(r) = rows.next()? {
            let day: String = r.get(0)?;
            let count: i64 = r.get(1)?;
            let time: i64 = r.get(2)?;
            chars += count;
            seconds += time;
            days.push(json!({"day":day,"chars":count,"seconds":time,"total_chars":chars,"total_seconds":seconds}));
        }
        let mut streak = 0;
        let mut today = Local::now().date_naive();
        for d in days.iter().rev() {
            let day = NaiveDate::parse_from_str(s(d, "day"), "%Y-%m-%d")?;
            if streak == 0 && day == today - Days::new(1) {
                today = day
            }
            if day != today {
                break;
            }
            streak += 1;
            today = today - Days::new(1);
        }
        let mut q=self.db.prepare("SELECT id FROM books WHERE status='finished' AND strftime('%Y-%m-%d',finished/1000,'unixepoch','localtime') LIKE ?||'%' ORDER BY finished DESC")?;
        let finished = q
            .query_map([prefix], |r| r.get::<_, i64>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut achievements = vec![];
        for (yes, name) in [
            (chars > 0, "开卷有益"),
            (chars >= 10000, "万字足迹"),
            (chars >= 1000000, "百万字旅程"),
            (streak >= 7, "七日相伴"),
            (seconds >= 3600, "静读一小时"),
            (!finished.is_empty(), "读完第一本"),
            (finished.len() >= 10, "十本之约"),
        ] {
            if yes {
                achievements.push(name)
            }
        }
        let current = self.val("current");
        Ok(
            json!({"days":days,"chars":chars,"seconds":seconds,"streak":streak,"finished":finished,"achievements":achievements,"current_book":num(&current,"book_id",0),"position":num(&current,"start",0)}),
        )
    }
}
