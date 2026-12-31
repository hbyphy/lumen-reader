use lumen_core::*;
use serde_json::json;
#[test]
fn reader() {
    let tmp = tempfile::tempdir().unwrap();
    let mut l = Library::at(tmp.path().to_owned(), true).unwrap();
    let path = tmp.path().join("测试.txt");
    let txt = "第一章 见面\n春潮🌊\n第002章\n夏天";
    std::fs::write(&path, txt).unwrap();
    let a = json!({"path":path});
    l.call("import_book", &a).unwrap();
    assert_eq!(l.call("import_book", &a).unwrap()["duplicate"], true);
    let b = json!({"book_id":1,"chapter":1});
    assert_eq!(
        l.call("read_chapter", &b).unwrap()["content"],
        "第一章 见面\n春潮🌊\n"
    );
    assert_eq!(l.call("list_chapters", &b).unwrap()["total"], 2);
    l.call("set_reading_progress", &json!({"book_id":1,"start":7}))
        .unwrap();
    assert_eq!(l.call("get_reading_progress", &b).unwrap()["start"], 7);
    assert_eq!(std::fs::read_to_string(path).unwrap(), txt);
}
#[test]
fn spoiler_and_backup() {
    let tmp = tempfile::tempdir().unwrap();
    let mut human = Library::at(tmp.path().to_owned(), true).unwrap();
    let mut agent = Library::at(tmp.path().to_owned(), false).unwrap();
    let path = tmp.path().join("测试.txt");
    std::fs::write(&path, "第一章\n看见潮水。秘密藏在后面\n第二章 秘密\n彩蛋").unwrap();
    human.call("import_book", &json!({"path":path})).unwrap();
    let b = json!({"book_id":1});
    agent
        .call(
            "save_analysis",
            &json!({"book_id":1,"start":0,"end":3,"model":"test","topic":"timeline","text":"秘密"}),
        )
        .unwrap();
    human
        .call("selection", &json!({"book_id":1,"start":4,"end":14}))
        .unwrap();
    human
        .call("set_reading_progress", &json!({"book_id":1,"start":8}))
        .unwrap();
    human
        .call("update_book", &json!({"book_id":1,"guarded":true}))
        .unwrap();
    assert_eq!(agent.call("list_chapters", &b).unwrap()["total"], 1);
    assert_eq!(agent.call("list_analysis", &b).unwrap()["total"], 0);
    assert!(agent.call("get_selection", &b).is_err());
    assert!(agent.call("export_markdown", &b).is_err());
    assert!(
        agent
            .call("update_book", &json!({"book_id":1,"guarded":false}))
            .is_err()
    );
    for op in [
        "read_range",
        "get_current_context",
        "search_book",
        "search_library",
    ] {
        let r = agent
            .call(op, &json!({"book_id":1,"query":"潮水"}))
            .unwrap();
        assert!(!r.to_string().contains("秘密"), "{r}");
    }
    assert_eq!(
        agent
            .call("search_library", &json!({"query":"秘密"}))
            .unwrap()["total"],
        0
    );
    let a = json!({"path":tmp.path().join("backup.sqlite"),"confirm":true});
    human.call("backup_library", &a).unwrap();
    // Versions before 0.2 have no EPUB layout cache.
    rusqlite::Connection::open(tmp.path().join("backup.sqlite"))
        .unwrap()
        .execute("DROP TABLE epub_parts", [])
        .unwrap();
    human
        .call("update_book", &json!({"book_id":1,"guarded":false}))
        .unwrap();
    assert_eq!(agent.call("list_analysis", &b).unwrap()["total"], 1);
    human.call("restore_library", &a).unwrap();
    assert_eq!(
        human
            .call("read_range", &json!({"book_id":1,"include_layout":true}))
            .unwrap()["layout"],
        json!([])
    );
    assert_eq!(agent.call("list_analysis", &b).unwrap()["total"], 0);
}

#[test]
fn web_links_are_browser_only() {
    use lumen_core::web_url;
    assert_eq!(
        web_url("https://example.org/a#note").as_deref(),
        Some("https://example.org/a#note")
    );
    for invalid in [
        "file:///tmp/book",
        "data:text/html,test",
        "javascript:alert(1)",
        "https://reader@example.org",
        "//example.org",
    ] {
        assert!(web_url(invalid).is_none());
    }
}
