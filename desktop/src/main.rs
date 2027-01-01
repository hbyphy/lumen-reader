use lumen_core::Library;
use serde_json::Value;
use tauri::Manager;

#[cfg(target_os = "macos")]
mod account;

// An import is already committed. Return the same row used by the shelf so
// the reader needn't wait for another full snapshot. Enrichment is optional.
fn receipt(lib: &mut Library, mut result: Value) -> Value {
    if let Some(id) = result["book_id"].as_i64()
        && let Ok(book) = lib.call("get_book", &serde_json::json!({"book_id": id}))
    {
        result["book"] = book;
    }
    result
}

#[tauri::command]
async fn run(window: tauri::WebviewWindow, op: String, args: Value) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("请从主窗口操作".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut lib = Library::new(true).map_err(|e| e.to_string())?;
        #[cfg(target_os = "macos")]
        if op == "source_zlibrary"
            && matches!(
                args["action"].as_str(),
                Some("account" | "status" | "verify" | "cover" | "logout" | "search" | "download")
            )
        {
            let download = args["action"] == "download";
            let result = account::run(&window, &mut lib, args)?;
            return Ok(if download {
                receipt(&mut lib, result)
            } else {
                result
            });
        }
        let result = lib.call(&op, &args).map_err(|e| e.to_string())?;
        if op == "import_book" || (op == "source_zlibrary" && args["action"] == "download") {
            return Ok(receipt(&mut lib, result));
        }
        #[cfg(target_os = "macos")]
        if (op == "source_zlibrary" && args["action"] == "configure") || op == "restore_library" {
            account::close(&window)?;
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn choose(kind: String) -> Vec<String> {
    let dialog = rfd::AsyncFileDialog::new();
    let files = match kind.as_str() {
        "folder" => dialog.pick_folder().await.map(|f| vec![f]),
        "source" => dialog.add_filter("书源 JSON", &["json"]).pick_files().await,
        "image" => dialog
            .add_filter("封面", &["png", "jpg", "jpeg", "webp"])
            .pick_file()
            .await
            .map(|f| vec![f]),
        "save" => dialog
            .set_file_name("Lumen.sqlite")
            .save_file()
            .await
            .map(|f| vec![f]),
        "restore" => dialog
            .add_filter("Lumen", &["sqlite"])
            .pick_file()
            .await
            .map(|f| vec![f]),
        _ => {
            dialog
                .add_filter("图书", &["epub", "cbz", "txt", "md", "markdown"])
                .pick_files()
                .await
        }
    };
    files
        .unwrap_or_default()
        .iter()
        .map(|v| v.path().to_string_lossy().into())
        .collect()
}
#[tauri::command]
fn fonts() -> Vec<String> {
    #[cfg(target_os = "macos")]
    let mut f: Vec<String> = core_text::font_collection::get_family_names()
        .iter()
        .map(|family| family.to_string())
        .collect();
    #[cfg(not(target_os = "macos"))]
    let mut f = font_kit::source::SystemSource::new()
        .all_families()
        .unwrap_or_default();
    f.sort();
    f.dedup();
    f
}

// Use descriptors, not opened font files. A single collection (TTC) may
// contain a number of faces whose weights differ from the default face.
#[tauri::command]
fn font_weights(family: String) -> Vec<u16> {
    #[cfg(target_os = "macos")]
    {
        use core_text::{font_collection, font_descriptor::TraitAccessors};
        const STEPS: [f64; 9] = [-0.8, -0.6, -0.23, 0., 0.2, 0.3, 0.4, 0.56, 0.62];
        if let Some(faces) =
            font_collection::create_for_family(&family).and_then(|c| c.get_descriptors())
        {
            let mut weights: Vec<u16> = faces
                .iter()
                .map(|face| {
                    let weight = face.traits().normalized_weight();
                    let idx = STEPS
                        .windows(2)
                        .take_while(|p| weight > (p[0] + p[1]) / 2.)
                        .count();
                    100 * (idx as u16 + 1)
                })
                .collect();
            weights.sort_unstable();
            weights.dedup();
            if !weights.is_empty() {
                return weights;
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = family;
    vec![400]
}
#[tauri::command]
fn window_controls(window: tauri::WebviewWindow, hidden: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSWindow, NSWindowButton as Button};
        let handle = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(ptr) = handle.ns_window() {
                    // Tauri owns the live NSWindow. AppKit view changes run on the main thread.
                    let native = unsafe { &*ptr.cast::<NSWindow>() };
                    for b in [
                        Button::CloseButton,
                        Button::MiniaturizeButton,
                        Button::ZoomButton,
                    ] {
                        if let Some(control) = native.standardWindowButton(b) {
                            control.setHidden(hidden)
                        }
                    }
                }
            })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
#[tauri::command]
fn open_web(url: String) -> Result<(), String> {
    let address = lumen_core::web_url(&url).ok_or("不支持的外部链接")?;
    std::process::Command::new("/usr/bin/open")
        .arg(address)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[cfg(target_os = "macos")]
fn remember_frame(window: &tauri::WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowFrameAutosaveName};

    let Ok(ptr) = window.ns_window() else { return };
    // Keep test and alternate libraries separate from the normal window.
    let mut name = String::from("LumenMain");
    if let Some(home) = std::env::var_os("LUMEN_HOME") {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut hash = DefaultHasher::new();
        home.hash(&mut hash);
        name.push_str(&format!("-{:x}", hash.finish()));
    }
    let key = NSWindowFrameAutosaveName::from_str(&name);
    // SAFETY: setup runs on the main thread and Tauri owns the live window.
    let native = unsafe { &*ptr.cast::<NSWindow>() };
    native.setFrameAutosaveName(&key);
}

fn main() {
    let builder = tauri::Builder::default();
    // Keep local JSON commands off WebKit's fetch queue on macOS. Progress,
    // final responses, cover art and reader calls all use native messages.
    #[cfg(target_os = "macos")]
    let builder = builder.invoke_system(include_str!("native-ipc.js"));
    builder
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "macos")]
                remember_frame(&window);
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            run,
            choose,
            fonts,
            font_weights,
            window_controls,
            open_web
        ])
        .run(tauri::generate_context!())
        .expect("Lumen Reader");
}

#[cfg(all(test, target_os = "macos"))]
#[test]
fn committed_book_is_readable_without_a_shelf_refresh() {
    use serde_json::json;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("sample.txt");
    std::fs::write(&path, "第一章 灯塔\n海边起雾了。").unwrap();
    let mut db = Library::at(dir.path().to_owned(), true).unwrap();
    for duplicate in [false, true] {
        let result = db.call("import_book", &json!({"path":path})).unwrap();
        let saved = receipt(&mut db, result);
        let book = &saved["book"];
        assert_eq!(saved["duplicate"], duplicate);
        assert_eq!(book["book_id"], saved["book_id"]);
        assert_eq!(book["pos"], 0);
        // The first read uses its own connection just like the desktop app.
        let mut reader = Library::at(dir.path().to_owned(), true).unwrap();
        let page = reader
            .call(
                "read_range",
                &json!({"book_id":book["book_id"],"start":book["pos"]}),
            )
            .unwrap();
        assert!(page["content"].as_str().unwrap().contains("海边起雾了"));
    }
}
