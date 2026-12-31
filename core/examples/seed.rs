use lumen_core::*;
use serde_json::json;
fn main() {
    assert!(
        std::env::var_os("LUMEN_HOME").is_some() && !root().join("library.sqlite").exists(),
        "Use an empty LUMEN_HOME for generated fixtures"
    );
    let mut lib = Library::new(true).unwrap();
    for p in std::env::args().skip(1) {
        println!("{}", lib.call("import_book", &json!({"path":p})).unwrap());
    }
    for b in [2, 4, 6] {
        lib.call(
            "set_reading_progress",
            &json!({"book_id":b,"start":b*459,"visit":true}),
        )
        .unwrap();
    }
}
