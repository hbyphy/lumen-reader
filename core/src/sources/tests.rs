use super::*;
#[test]
fn imports_are_explicit_and_survive_restore() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let file = temp.path().join("demo.json");
    let b = temp.path().join("save.sqlite");
    let mut db = Library::at(temp.path().into(), true)?;
    let a = json!({"bookSourceName":"试读","bookSourceUrl":"https://example.org/","bookSourceGroup":"样例","enabled":false,"extra":"保留"});
    let mut update = a.clone();
    update["bookSourceName"] = json!("改名");
    update["bookSourceUrl"] = json!("https://example.org");
    let js = json!({"bookSourceName":"脚本","bookSourceUrl":"https://example.com","searchUrl":"@js:throw 0"});
    std::fs::write(
        &file,
        format!("\u{feff}{}", json!([a,update,js,{"wrong":1}])),
    )?;
    let show = db.call("source_preview", &json!({"paths":[file]}))?;
    assert_eq!(show["duplicates"], 1);
    assert_eq!(show["invalid"], 1);
    assert!(show["items"][1]["reason"].is_string());
    assert_eq!(show["items"][0]["raw"], a);
    assert_eq!(db.call("source_list", &json!({}))?["items"], json!([]));
    assert_eq!(
        db.call("source_import", &json!({"items":[a,js]}))?["changed"],
        2
    );
    let show = db.call("source_preview", &json!({"text":update.to_string()}))?;
    assert_eq!(show["items"][0]["exists"], true);
    assert_eq!(
        db.call("source_import", &json!({"items":[update]}))?["changed"],
        0
    );
    update["enabled"] = json!(true);
    assert_eq!(
        db.call("source_import", &json!({"items":[update],"replace":true}))?["changed"],
        1
    );
    let saved = db.call("source_list", &json!({}))?;
    assert_eq!(saved["items"][0]["enabled"], false);
    assert_eq!(saved["items"][0]["name"], "改名");
    assert!(
        db.call(
            "source_query",
            &json!({"id":id(&js),"action":"search","keyword":"林"})
        )
        .is_err()
    );
    db.call("backup_library", &json!({"path":b}))?;
    db.call("source_change", &json!({"ids":[id(&a)],"action":"enable"}))?;
    assert_eq!(
        db.call("source_list", &json!({}))?["items"][0]["enabled"],
        true
    );
    db.call(
        "source_change",
        &json!({"ids":[id(&a),id(&js)],"action":"remove"}),
    )?;
    assert_eq!(db.call("source_list", &json!({}))?["items"], json!([]));
    db.call("restore_library", &json!({"path":b,"confirm":true}))?;
    assert_eq!(db.call("source_list", &json!({}))?, saved);
    assert!(
        Library::at(temp.path().into(), false)?
            .call("source_list", &json!({}))
            .is_err()
    );
    Ok(())
}
#[test]
fn private_and_malformed_sources() -> Result<()> {
    for ip in [
        "10.1.1.1",
        "127.0.0.1",
        "169.254.169.254",
        "::1",
        "fc00::1",
        "::ffff:192.168.1.1",
    ] {
        assert!(!net::public_ip(ip.parse()?));
    }
    for url in [
        "file:///etc",
        "data:text/plain,hello",
        "https://user:secret@example.org",
    ] {
        assert!(address(url).is_err())
    }
    for text in ["[]", "{}", "foo", "[null]"] {
        assert!(preview(&json!({"text":text}), &[]).is_err())
    }
    let fixture =
        json!({"sources":[{"bookSourceName":"潮汐","bookSourceUrl":"https://example.org"}]});
    let bytes = encoding_rs::GBK.encode(&fixture.to_string()).0.into_owned();
    assert_eq!(
        unpack(&net::decode(&bytes, ""))?[0]["bookSourceName"],
        "潮汐"
    );
    Ok(())
}
