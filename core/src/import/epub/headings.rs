//! Reduce local heading styles to a few bounded numbers and colors. No CSS,
//! selector, archive name or resource reference is sent to the reader.
use super::*;
use cssparser::{
    AtRuleParser, ParseError, Parser, ParserInput, ParserState, QualifiedRuleParser,
    StyleSheetParser,
};
use std::rc::Rc;

type Rule = (Selector, usize, Rc<str>);
struct Sheet;
impl<'i> AtRuleParser<'i> for Sheet {
    type Prelude = ();
    type AtRule = Vec<Rule>;
    type Error = ();
}
fn source<'i>(p: &mut Parser<'i, '_>) -> &'i str {
    let start = p.position();
    while p.next().is_ok() {}
    p.slice_from(start).trim()
}
impl<'i> QualifiedRuleParser<'i> for Sheet {
    type Prelude = &'i str;
    type QualifiedRule = Vec<Rule>;
    type Error = ();
    fn parse_prelude<'t>(
        &mut self,
        p: &mut Parser<'i, 't>,
    ) -> Result<Self::Prelude, ParseError<'i, ()>> {
        Ok(source(p))
    }
    fn parse_block<'t>(
        &mut self,
        list: Self::Prelude,
        _: &ParserState,
        p: &mut Parser<'i, 't>,
    ) -> Result<Vec<Rule>, ParseError<'i, ()>> {
        let body = source(p);
        if body.len() > 4096 {
            return Ok(vec![]);
        }
        let body: Rc<str> = body.into();
        Ok(list
            .split(',')
            .take(64)
            .filter_map(|raw| {
                let s = raw.trim();
                if s.len() > 160
                    || !s
                        .chars()
                        .all(|c| c.is_alphanumeric() || ".#-_> *".contains(c))
                {
                    return None;
                }
                let tags = s
                    .split([' ', '>'])
                    .filter(|v| v.starts_with(char::is_alphabetic))
                    .count();
                let rank = s.matches('#').count() * 65536 + s.matches('.').count() * 256 + tags;
                Some((Selector::parse(s).ok()?, rank, body.clone()))
            })
            .collect())
    }
}

#[derive(Default)]
pub(super) struct Sheets {
    cache: HashMap<String, Rc<Vec<Rule>>>,
    used: usize,
    matches: usize,
    matched_bytes: usize,
}
fn rules(text: &str) -> Rc<Vec<Rule>> {
    let mut input = ParserInput::new(text.trim_start_matches('\u{feff}'));
    let mut parser = Parser::new(&mut input);
    Rc::new(
        StyleSheetParser::new(&mut parser, &mut Sheet)
            .flatten()
            .flatten()
            .take(2048)
            .collect(),
    )
}
impl Sheets {
    pub(super) fn document<R: Read + Seek>(
        &mut self,
        zip: &mut Archive<R>,
        path: &str,
        html: &Html,
    ) -> Vec<Rc<Vec<Rule>>> {
        let mut out = vec![];
        for el in html
            .select(&Selector::parse("link,style").unwrap())
            .take(32)
        {
            if self.used >= 4 * 1024 * 1024
                || el
                    .attr("media")
                    .is_some_and(|m| m.eq_ignore_ascii_case("print"))
            {
                continue;
            }
            if el.value().name() == "style" {
                let css = el.inner_html();
                self.used += css.len();
                if css.len() <= 512 * 1024 {
                    out.push(rules(&css))
                }
            } else if el
                .attr("rel")
                .is_some_and(|rel| rel.eq_ignore_ascii_case("stylesheet"))
                && let Some(key) = el.attr("href").and_then(|s| relative(path, s))
            {
                if let Some(saved) = self.cache.get(&key) {
                    out.push(saved.clone());
                    continue;
                }
                if self.cache.len() >= 128 {
                    continue;
                }
                if let Ok(bytes) = zip.get(&key, 512 * 1024) {
                    self.used += bytes.len();
                    let sheet = rules(&String::from_utf8_lossy(&bytes));
                    self.cache.insert(key, sheet.clone());
                    out.push(sheet)
                }
            }
        }
        out
    }
    pub(super) fn heading(&mut self, el: ElementRef, sheets: &[Rc<Vec<Rule>>]) -> Option<String> {
        let level = match el.value().name() {
            "h1" => 1,
            "h2" => 2,
            "h3" => 3,
            "h4" => 4,
            "h5" => 5,
            "h6" => 6,
            "p" | "div"
                if el.attr("role") == Some("heading")
                    || el.attr("epub:type") == Some("title")
                    || el.value().classes().any(|c| {
                        matches!(
                            c.to_ascii_lowercase().as_str(),
                            "title"
                                | "chapter-title"
                                | "chaptertitle"
                                | "chapter_title"
                                | "subtitle"
                                | "section-title"
                                | "h1"
                                | "h2"
                                | "h3"
                        )
                    }) =>
            {
                2
            }
            _ => return None,
        };
        let mut style = json!({"level":level});
        self.cascade(&mut style, el, sheets);
        // Some publishers put all the title text inside a styled span.
        // Never extend a style from one fragment to the rest of a heading.
        let mut children = el
            .children()
            .filter(|n| !n.value().as_text().is_some_and(|t| t.trim().is_empty()));
        if let Some(child) = children.next().and_then(ElementRef::wrap)
            && children.next().is_none()
            && matches!(child.value().name(), "span" | "a" | "strong" | "b")
        {
            self.cascade(&mut style, child, sheets);
        }
        Some(style.to_string())
    }
    fn cascade(&mut self, style: &mut Value, el: ElementRef, sheets: &[Rc<Vec<Rule>>]) {
        let mut matched = vec![];
        for rule in sheets.iter().flat_map(|sheet| sheet.iter()) {
            if self.matches >= 2_000_000 || self.matched_bytes >= 16 * 1024 * 1024 {
                break;
            }
            self.matches += 1;
            if rule.0.matches(&el) {
                self.matched_bytes += rule.2.len();
                matched.push(rule)
            }
        }
        matched.sort_by_key(|r| r.1);
        for (_, _, block) in matched {
            apply(style, block)
        }
        if let Some(inline) = el.attr("style").filter(|s| s.len() <= 4096) {
            apply(style, inline)
        }
    }
}

fn em(text: &str) -> Option<f64> {
    if text == "0" {
        return Some(0.);
    }
    for (unit, scale) in [
        ("rem", 1.),
        ("em", 1.),
        ("%", 100.),
        ("px", 16.),
        ("pt", 12.),
    ] {
        if let Some(n) = text.strip_suffix(unit) {
            let n = n.parse::<f64>().ok()? / scale;
            return (n.is_finite() && n >= 0.).then_some(n);
        }
    }
    None
}
fn color(v: &str) -> Option<String> {
    if let Some(hex) = v.strip_prefix('#')
        && hex.bytes().all(|b| b.is_ascii_hexdigit())
    {
        if hex.len() == 6 {
            return Some(v.to_owned());
        }
        if hex.len() == 3 {
            return Some(format!(
                "#{}",
                hex.chars().flat_map(|c| [c, c]).collect::<String>()
            ));
        }
    }
    let rgb = v.strip_prefix("rgb(")?.strip_suffix(')')?;
    let [r, g, b]: [u8; 3] = rgb
        .split(',')
        .map(|c| c.trim().parse().ok())
        .collect::<Option<Vec<_>>>()?
        .try_into()
        .ok()?;
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}
fn apply(style: &mut Value, css: &str) {
    // Strictly accept recognized literals only. Ignore resource references.
    static COMMENTS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)/\*.*?\*/").unwrap());
    let css = COMMENTS.replace_all(css, " ");
    for decl in css.split(';') {
        let Some((key, raw)) = decl.split_once(':') else {
            continue;
        };
        let raw = raw.trim().to_ascii_lowercase();
        let v = raw.trim_end_matches("!important").trim();
        let key = key.trim().to_ascii_lowercase();
        match key.as_str() {
            "color" => {
                if let Some(c) = color(v) {
                    style["color"] = json!(c)
                }
            }
            "text-align" if matches!(v, "center" | "left" | "right" | "start" | "end") => {
                style["align"] = json!(v)
            }
            "font-weight" => match v {
                "bold" | "bolder" => style["weight"] = json!(700),
                "normal" => style["weight"] = json!(400),
                _ => {
                    if let Ok(n @ 100..=900) = v.parse::<u16>() {
                        style["weight"] = json!(n)
                    }
                }
            },
            "font-size" => {
                if let Some(n) = em(v) {
                    style["size"] = json!(n.clamp(1., 2.))
                }
            }
            "margin" | "margin-block" => {
                let tokens: Vec<_> = v.split_whitespace().collect();
                if let Some(n) = tokens.first().and_then(|s| em(s)) {
                    style["before"] = json!(n.min(3.));
                    let bottom = if key == "margin-block" { 1 } else { 2 };
                    style["after"] =
                        json!(tokens.get(bottom).and_then(|s| em(s)).unwrap_or(n).min(3.));
                }
            }
            "margin-top" | "margin-block-start" => {
                if let Some(n) = em(v) {
                    style["before"] = json!(n.min(3.))
                }
            }
            "margin-bottom" | "margin-block-end" => {
                if let Some(n) = em(v) {
                    style["after"] = json!(n.min(3.))
                }
            }
            "padding-left" | "padding-inline-start" => {
                if let Some(n) = em(v) {
                    style["inset"] = json!(n.min(2.))
                }
            }
            "padding" => {
                let tokens: Vec<_> = v.split_whitespace().collect();
                if let Some(n) = tokens
                    .get(3)
                    .or(tokens.get(1))
                    .or(tokens.first())
                    .and_then(|s| em(s))
                {
                    style["inset"] = json!(n.min(2.))
                }
            }
            "border-left"
            | "border-inline-start"
            | "border-left-width"
            | "border-left-color"
            | "border-left-style" => {
                let compact = v.replace(", ", ",");
                for t in compact.split_whitespace() {
                    if t == "none" {
                        style["rule"] = json!(0.)
                    } else if let Some(n) = em(t) {
                        style["rule"] = json!(n.min(0.32))
                    } else if let Some(c) = color(t) {
                        style["rule_color"] = json!(c)
                    } else if t == "solid" && style["rule"].is_null() {
                        style["rule"] = json!(0.12)
                    }
                }
            }
            _ => (),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn style_nested_title_and_discard_untrusted_values() {
        let html = Html::parse_document(r#"<h3 class="chapter"><span>港口</span></h3>"#);
        let el = html.select(&Selector::parse("h3").unwrap()).next().unwrap();
        let sheets = [rules(
            r#"
          .chapter { /* edge */ border-left: 4px solid #abc; padding-left: 40em; text-align:center }
          h3 span { font-size: 115%; color: rgb(84, 112, 100); background: url(https://invalid.invalid); }
          * { display: none; font-size: -4em; position: absolute; }
        "#,
        )];
        let style = Sheets::default().heading(el, &sheets).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&style).unwrap(),
            json!({"level":3,"rule":0.25,"rule_color":"#aabbcc","inset":2.0,"align":"center","size":1.15,"color":"#547064"})
        );
    }
}
