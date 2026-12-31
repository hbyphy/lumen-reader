use lumen_core::Library;
use serde_json::Value;
#[tauri::command]
async fn run(op: String, args: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut lib = Library::new(true).map_err(|e| e.to_string())?;
        lib.call(&op, &args).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn choose(kind: String) -> Vec<String> {
    let dialog = rfd::AsyncFileDialog::new();
    let files = match kind.as_str() {
        "folder" => dialog.pick_folder().await.map(|f| vec![f]),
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
                .add_filter("图书", &["epub", "txt", "md", "markdown"])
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
    let mut f = font_kit::source::SystemSource::new()
        .all_families()
        .unwrap_or_default();
    f.sort();
    f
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
fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            run,
            choose,
            fonts,
            window_controls,
            open_web
        ])
        .run(tauri::generate_context!())
        .expect("Lumen Reader");
}
