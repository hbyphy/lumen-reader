// Deliberately small, non-executable subset of Legado's text rules.
use super::*;
use ego_tree::iter::Edge;
use scraper::{ElementRef, Html, Selector};

const FIELDS: [(&str, &str); 7] = [
    ("ruleSearch", "bookList"),
    ("ruleSearch", "name"),
    ("ruleSearch", "bookUrl"),
    ("ruleToc", "chapterList"),
    ("ruleToc", "chapterName"),
    ("ruleToc", "chapterUrl"),
    ("ruleContent", "content"),
];
fn rule<'a>(source: &'a Value, group: &str, key: &str) -> &'a str {
    s(&source[group], key).trim()
}
fn template(source: &Value, keyword: &str) -> Result<Url> {
    let base = address(id(source))?;
    let encoded: String = url::form_urlencoded::byte_serialize(keyword.as_bytes()).collect();
    let template = s(source, "searchUrl")
        .trim()
        .replace("{{key}}", &encoded)
        .replace("{{page}}", "1");
    ensure!(
        !template.contains(['{', '}', '<', '>']) && !template.starts_with('@'),
        "需要动态搜索规则"
    );
    let u = base.join(&template)?;
    ensure!(net::allowed(&base, &u), "搜索地址跨站");
    address(u.as_str())
}
pub(super) fn unsupported(v: &Value) -> Option<&'static str> {
    if !matches!(v["bookSourceType"], Value::Null)
        && v["bookSourceType"] != 0
        && v["bookSourceType"] != "0"
    {
        return Some("非文字书源");
    }
    if address(id(v)).is_err() {
        return Some("非标准站点地址");
    }
    if s(v, "searchUrl").trim().is_empty() {
        return Some("缺少搜索地址");
    }
    if !s(v, "loginUrl").is_empty() {
        return Some("含登录流程");
    }
    if !s(v, "jsLib").is_empty() || template(v, "test").is_err() {
        return Some("动态请求或跨站搜索");
    }
    for (group, key) in FIELDS.into_iter().chain([("ruleBookInfo", "tocUrl")]) {
        let expr = rule(v, group, key);
        if expr.is_empty() && group != "ruleBookInfo" {
            return Some("缺少文字阅读规则");
        }
        if expr.len() > 2048
            || [
                "@js:",
                "<js",
                "javascript:",
                "{{",
                "##",
                "||",
                "&&",
                "@put",
                "@get",
                "//",
                "@xpath:",
                "@webview",
            ]
            .iter()
            .any(|x| expr.to_ascii_lowercase().contains(x))
        {
            return Some("需要脚本、XPath 或复杂规则");
        }
    }
    None
}

fn json_at<'a>(mut item: &'a Value, path: &str) -> Option<&'a Value> {
    for key in path
        .trim_start_matches("@json:")
        .trim_start_matches('$')
        .split(['.', '[', ']'])
        .filter(|s| !s.is_empty() && *s != "*")
    {
        item = if item.is_array() {
            item.get(key.parse::<usize>().ok()?)?
        } else {
            item.get(key)?
        };
    }
    Some(item)
}
fn value_text(v: &Value) -> String {
    match v {
        Value::String(t) => t.trim().to_string(),
        Value::Number(n) => n.to_string(),
        Value::Array(v) => v
            .iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}
fn selector(step: &str) -> Result<(Selector, Option<usize>)> {
    let mut css = step.to_owned();
    let mut index = None;
    if ["class.", "tag.", "id."]
        .iter()
        .any(|p| step.starts_with(p))
    {
        if let Some((rest, num)) = step.rsplit_once('.')
            && let Ok(n) = num.parse::<usize>()
        {
            css = rest.to_string();
            index = Some(n)
        }
        css = css
            .replacen("class.", ".", 1)
            .replacen("tag.", "", 1)
            .replacen("id.", "#", 1);
    }
    Ok((
        Selector::parse(&css).map_err(|_| anyhow::anyhow!("不支持此选择器，请检查书源规则"))?,
        index,
    ))
}
fn select<'a>(root: ElementRef<'a>, rule: &str, limit: usize) -> Result<Vec<ElementRef<'a>>> {
    let mut nodes = vec![root];
    for step in rule
        .trim_start_matches("@css:")
        .split('@')
        .filter(|p| !p.is_empty())
    {
        let (query, index) = selector(step.trim())?;
        let mut next = vec![];
        for el in nodes {
            let mut found = el.select(&query);
            if let Some(i) = index {
                next.extend(found.nth(i))
            } else {
                next.extend(found.take(limit - next.len()))
            }
            if next.len() >= limit {
                break;
            }
        }
        nodes = next;
    }
    Ok(nodes)
}
fn field(root: ElementRef, expression: &str, content: bool) -> Result<String> {
    let expr = expression.trim_start_matches("@css:");
    let (path, attr) = expr.rsplit_once('@').unwrap_or_else(|| match expr {
        "text" | "html" | "ownText" | "href" | "src" | "title" => ("", expr),
        _ => (expr, "text"),
    });
    let mut text = String::new();
    for node in select(root, path, if content { 10000 } else { 1 })? {
        match attr {
            "html" | "all" | "text" | "textNodes" | "ownText" => {
                let mut hidden = 0;
                for edge in node.traverse() {
                    let (child, opening) = match edge {
                        Edge::Open(n) => (n, true),
                        Edge::Close(n) => (n, false),
                    };
                    if let Some(el) = child.value().as_element() {
                        if matches!(el.name(), "script" | "style" | "noscript" | "template") {
                            if opening { hidden += 1 } else { hidden -= 1 }
                        }
                        if content && hidden == 0 && matches!(el.name(), "br" | "p" | "div" | "li")
                        {
                            text.push('\n');
                        }
                    } else if opening
                        && hidden == 0
                        && (attr != "ownText" || child.parent() == Some(*node))
                        && let Some(t) = child.value().as_text()
                    {
                        text.push_str(t);
                    }
                }
                if content {
                    text.push('\n')
                }
            }
            _ => text.push_str(node.attr(attr).unwrap_or("")),
        }
        ensure!(text.len() <= 2_000_000, "单章内容过长");
    }
    Ok(text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(if content { "\n" } else { " " }))
}
fn link(base: &Url, path: &str) -> Option<Url> {
    if path.is_empty() || path.starts_with('#') {
        return None;
    }
    let url = base.join(path).ok()?;
    (net::allowed(base, &url) && address(url.as_str()).is_ok()).then_some(url)
}
fn extract(text: &str, path: &str, body: bool) -> Result<String> {
    if text.trim_start().starts_with(['{', '[']) {
        let value = serde_json::from_str(text).context("网站未返回有效 JSON")?;
        Ok(json_at(&value, path).map(value_text).unwrap_or_default())
    } else {
        let doc = Html::parse_document(text);
        field(doc.root_element(), path, body)
    }
}
fn rows(source: &Value, base: &Url, text: &str, search: bool) -> Result<Vec<Value>> {
    let (group, list, label, url, limit) = if search {
        ("ruleSearch", "bookList", "name", "bookUrl", 80)
    } else {
        ("ruleToc", "chapterList", "chapterName", "chapterUrl", 5000)
    };
    let list = rule(source, group, list);
    let mut result = vec![];
    let mut add = |get: &dyn Fn(&str) -> Result<String>| -> Result<()> {
        let name = get(rule(source, group, label))?;
        let Some(u) = link(base, &get(rule(source, group, url))?) else {
            return Ok(());
        };
        if name.is_empty() {
            return Ok(());
        }
        let author = rule(source, group, "author");
        let author = if search && !author.is_empty() {
            get(author).unwrap_or_default()
        } else {
            String::new()
        };
        result.push(json!({"name":name.chars().take(200).collect::<String>(),"url":u.as_str(),"author":author.chars().take(120).collect::<String>()}));
        Ok(())
    };
    if text.trim_start().starts_with(['{', '[']) {
        let data = serde_json::from_str(text).context("网站未返回有效 JSON")?;
        if let Some(items) = json_at(&data, list).and_then(Value::as_array) {
            for item in items.iter().take(limit) {
                add(&|key| Ok(json_at(item, key).map(value_text).unwrap_or_default()))?
            }
        }
    } else {
        let doc = Html::parse_document(text);
        for element in select(doc.root_element(), list, limit)? {
            add(&|key| field(element, key, false))?
        }
    }
    Ok(result)
}
pub(super) fn query(source: &Value, a: &Value) -> Result<Value> {
    if let Some(reason) = unsupported(source) {
        bail!("仅保存 · {reason}")
    }
    let base = address(id(source))?;
    let action = s(a, "action");
    let url = match action {
        "search" => {
            let q = s(a, "keyword").trim();
            ensure!(!q.is_empty() && q.len() <= 512, "请填写书名或作者");
            template(source, q)?
        }
        "toc" | "chapter" => address(s(a, "url"))?,
        _ => bail!("无效的查询"),
    };
    let (mut page, mut text) = net::get(url, 4 * 1024 * 1024, Some(&base))?;
    if action == "chapter" {
        let content = extract(&text, rule(source, "ruleContent", "content"), true)?;
        ensure!(!content.is_empty(), "未能提取正文，请检查书源规则");
        return Ok(json!({"content":content}));
    }
    let toc = rule(source, "ruleBookInfo", "tocUrl");
    if action == "toc" && !toc.is_empty() {
        let path = extract(&text, toc, false)?;
        if let Some(u) = link(&page, &path)
            && u != page
        {
            (page, text) = net::get(u, 4 * 1024 * 1024, Some(&base))?;
        }
    }
    Ok(json!({"items":rows(source,&page,&text,action=="search")?}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn html_pipeline() -> Result<()> {
        let source = json!({"bookSourceName":"灯塔","bookSourceUrl":"https://example.org","searchUrl":"/s?q={{key}}&p={{page}}",
            "ruleSearch":{"bookList":"class.entry","name":"tag.a.0@text","bookUrl":"a@href","author":"@css:.writer@text"},
            "ruleToc":{"chapterList":"#chapters a","chapterName":"text","chapterUrl":"href"},
            "ruleContent":{"content":"id.chapter@html"}});
        assert_eq!(unsupported(&source), None);
        let base = template(&source, "海 & 潮")?;
        assert_eq!(base.query_pairs().next().unwrap().1, "海 & 潮");
        let hits = rows(
            &source,
            &base,
            "<div class=entry><a href='/b/1'>海</a><span class=writer>小舟</span></div><div class=entry><a href='https://other.org/'>跨站</a></div>",
            true,
        )?;
        assert_eq!(
            hits,
            vec![json!({"name":"海","url":"https://example.org/b/1","author":"小舟"})]
        );
        let chapters = rows(
            &source,
            &address(s(&hits[0], "url"))?,
            "<ul id=chapters><li><a href='p1'>第一章</a></li></ul>",
            false,
        )?;
        assert_eq!(chapters[0]["url"], "https://example.org/b/p1");
        assert_eq!(
            extract(
                "<div id=chapter><p>海风</p><script>noise</script>潮汐<br>落日</div>",
                rule(&source, "ruleContent", "content"),
                true
            )?,
            "海风\n潮汐\n落日"
        );
        Ok(())
    }
    #[test]
    fn json_pipeline() -> Result<()> {
        let source =
            json!({"ruleSearch":{"bookList":"$.data.list[*]","bookUrl":"$.url","name":"$.title"}});
        let base = address("https://example.org/")?;
        let results = rows(
            &source,
            &base,
            r#"{"data":{"list":[{"title":"海岛","url":"./book"}]}}"#,
            true,
        )?;
        assert_eq!(results[0]["url"], "https://example.org/book");
        assert_eq!(
            extract(r#"{"lines":["甲","乙"]}"#, "$.lines", true)?,
            "甲\n乙"
        );
        Ok(())
    }
}
