// Book sources are inert Legado JSON documents. Keep all unknown fields,
// including rules we cannot run. The UI edits only enabled and membership.
use super::*;
use std::{collections::HashSet, fs::File, io::Read, path::Path};
use url::Url;

mod net;
mod rules;
#[cfg(test)]
mod tests;
mod zlibrary;

const KEY: &str = "book_sources";
const LIMIT: usize = 24 * 1024 * 1024;
const MAX_ITEMS: usize = 10000;

fn address(raw: &str) -> Result<Url> {
    let u = Url::parse(raw.trim()).context("网址格式不正确")?;
    ensure!(
        matches!(u.scheme(), "http" | "https")
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
            && raw.len() <= 8192,
        "仅支持不含账号密码的 HTTP 或 HTTPS 网址"
    );
    Ok(u)
}

fn id(item: &Value) -> &str {
    s(item, "bookSourceUrl").trim().trim_end_matches('/')
}
fn enabled(item: &Value) -> bool {
    !matches!(&item["enabled"], Value::Bool(false))
        && item["enabled"] != 0
        && !matches!(s(item, "enabled"), "false" | "0")
}
fn summary(item: &Value) -> Value {
    let host = address(id(item))
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned));
    json!({"id":id(item),"name":s(item,"bookSourceName").trim(),"host":host,
        "group":s(item,"bookSourceGroup").trim(),"enabled":enabled(item),"reason":rules::unsupported(item)})
}
fn unpack(text: &str) -> Result<Vec<Value>> {
    let mut data: Value = serde_json::from_str(text.trim().trim_start_matches('\u{feff}').trim())
        .map_err(|e| {
        anyhow::anyhow!(
            "JSON 格式错误，请检查第 {} 行第 {} 列",
            e.line(),
            e.column()
        )
    })?;
    if data.is_object() && data.get("bookSourceUrl").is_none() {
        for k in ["bookSources", "sources", "data"] {
            if data[k].is_array() {
                data = data[k].take();
                break;
            }
        }
    }
    let list = match data {
        Value::Array(list) => list,
        Value::Object(_) => vec![data],
        _ => bail!("需要单个书源对象或书源数组"),
    };
    ensure!(!list.is_empty(), "书源列表为空");
    Ok(list)
}
fn valid(v: &Value) -> bool {
    !s(v, "bookSourceName").trim().is_empty()
        && s(v, "bookSourceName").len() <= 2048
        && !id(v).is_empty()
        && id(v).len() <= 8192
}
fn preview(a: &Value, saved: &[Value]) -> Result<Value> {
    let mut raw = Vec::new();
    let mut files_failed = 0;
    let mut warnings = Vec::new();
    if let Some(paths) = a["paths"].as_array() {
        ensure!(
            !paths.is_empty() && paths.len() <= 100,
            "每次请选择 1 到 100 个 JSON 文件"
        );
        let mut remaining = LIMIT;
        for path in paths {
            let path = Path::new(path.as_str().context("文件路径无效")?);
            let mut read = || -> Result<Vec<Value>> {
                ensure!(
                    path.extension()
                        .is_some_and(|x| x.eq_ignore_ascii_case("json"))
                        && path.is_file(),
                    "请选择 JSON 文件"
                );
                let mut bytes = Vec::new();
                File::open(path)?
                    .take((remaining + 1) as u64)
                    .read_to_end(&mut bytes)?;
                ensure!(bytes.len() <= remaining, "所选文件合计超过 24 MB");
                remaining -= bytes.len();
                unpack(&net::decode(&bytes, ""))
            };
            match read() {
                Ok(items) => raw.extend(items),
                Err(e) => {
                    files_failed += 1;
                    if warnings.len() < 3 {
                        warnings.push(format!(
                            "{} · {e}",
                            path.file_name().unwrap_or_default().to_string_lossy()
                        ))
                    }
                }
            }
        }
        ensure!(!raw.is_empty(), "{}", warnings.join("；"));
    } else if !s(a, "url").trim().is_empty() {
        let mut link = s(a, "url").trim().to_string();
        if link.starts_with("legado://") {
            let u = Url::parse(&link)?;
            ensure!(
                u.host_str() == Some("import") && u.path().eq_ignore_ascii_case("/bookSource"),
                "只支持阅读的书源导入链接"
            );
            link = u
                .query_pairs()
                .find(|(key, _)| key == "src")
                .context("书源链接缺少 src")?
                .1
                .to_string();
        }
        let (_, text) = net::get(address(&link)?, LIMIT, None)?;
        raw = unpack(&text)?;
    } else {
        let text = s(a, "text");
        ensure!(text.len() <= LIMIT, "JSON 不能超过 24 MB");
        raw = unpack(text)?;
    }
    ensure!(raw.len() <= MAX_ITEMS, "一次最多导入 10000 条书源");
    let existing: HashSet<_> = saved.iter().map(id).collect();
    let mut seen = HashSet::new();
    let mut items = vec![];
    let (mut invalid, mut duplicates) = (0, 0);
    for v in raw {
        if !valid(&v) {
            invalid += 1;
            continue;
        }
        if !seen.insert(id(&v).to_string()) {
            duplicates += 1;
            continue;
        }
        let mut row = summary(&v);
        row["exists"] = json!(existing.contains(id(&v)));
        row["raw"] = v;
        items.push(row)
    }
    ensure!(
        !items.is_empty(),
        "未找到有效书源。请检查 JSON 是否包含 bookSourceName 和 bookSourceUrl"
    );
    Ok(
        json!({"items":items,"invalid":invalid,"duplicates":duplicates,"files_failed":files_failed,"warnings":warnings}),
    )
}
impl Library {
    pub(super) fn sources(&mut self, op: &str, a: &Value) -> Result<Value> {
        // Parsing files, DNS and HTTP must never hold a SQLite write lock.
        match op {
            "source_zlibrary" => return zlibrary::run(self, a),
            "source_list" | "source_preview" | "source_query" => {
                let data = self.val(KEY);
                let saved = data.as_array().map(Vec::as_slice).unwrap_or_default();
                if op == "source_list" {
                    return Ok(
                        json!({"items":saved.iter().map(summary).collect::<Vec<_>>(), "zlibrary":zlibrary::config(self)}),
                    );
                }
                if op == "source_preview" {
                    return preview(a, saved);
                }
                let source = saved
                    .iter()
                    .find(|v| id(v) == s(a, "id"))
                    .context("书源已移除")?;
                ensure!(enabled(source), "请先启用书源");
                return rules::query(source, a);
            }
            "source_import" | "source_change" => {}
            _ => bail!("未知书源操作"),
        }
        let tx = rusqlite::Transaction::new_unchecked(
            &self.db,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let mut saved = match self.val(KEY) {
            Value::Null => vec![],
            Value::Array(v) => v,
            _ => bail!("书源记录无效"),
        };
        let mut changed = 0;
        if op == "source_import" {
            let entries = a["items"].as_array().context("请选择书源")?;
            ensure!(
                !entries.is_empty() && entries.len() <= MAX_ITEMS,
                "请选择 1 到 10000 条书源"
            );
            let mut index: std::collections::HashMap<_, _> = saved
                .iter()
                .enumerate()
                .map(|(i, v)| (id(v).to_string(), i))
                .collect();
            for v in entries {
                ensure!(valid(v), "书源需要名称和地址");
                if let Some(&i) = index.get(id(v)) {
                    if a["replace"] != true {
                        continue;
                    }
                    let active = enabled(&saved[i]);
                    saved[i] = v.clone();
                    saved[i]["enabled"] = json!(active);
                } else {
                    index.insert(id(v).to_string(), saved.len());
                    saved.push(v.clone());
                }
                changed += 1;
            }
        } else {
            let ids: HashSet<_> = a["ids"]
                .as_array()
                .context("请选择书源")?
                .iter()
                .filter_map(Value::as_str)
                .collect();
            let action = s(a, "action");
            ensure!(
                matches!(action, "remove" | "enable" | "disable"),
                "操作无效"
            );
            saved.retain_mut(|v| {
                if !ids.contains(id(v)) {
                    return true;
                }
                changed += 1;
                if action == "remove" {
                    return false;
                }
                v["enabled"] = json!(action == "enable");
                true
            });
        }
        ensure!(
            saved.len() <= MAX_ITEMS,
            "书源数量超过 10000 条，请先移除不用的书源"
        );
        let encoded = serde_json::to_string(&saved)?;
        ensure!(
            encoded.len() <= 2 * LIMIT,
            "书源总大小超过 48 MB，请减少勾选数量"
        );
        self.db.execute(
            "INSERT OR REPLACE INTO settings VALUES(?,?)",
            params![KEY, encoded],
        )?;
        tx.commit()?;
        Ok(json!({"changed":changed}))
    }
}
