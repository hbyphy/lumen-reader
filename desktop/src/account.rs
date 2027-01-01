// The remote page has no Tauri bridge. All navigation targets come from core.
use block2::{Block, RcBlock};
use lumen_core::Library;
use serde_json::{Value, json};
use std::{
    ffi::{CStr, CString, c_char, c_void},
    io::Read,
    sync::mpsc,
};
use tauri::ipc::{Channel, JavaScriptChannelId};

#[allow(improper_ctypes)]
unsafe extern "C" {
    fn lumen_site_request(
        window: *mut c_void,
        payload: *const c_char,
        reply: &Block<dyn Fn(*const c_char)>,
    );
    fn lumen_account_close();
}

fn request(
    window: &tauri::WebviewWindow,
    payload: Value,
    progress: Option<&Channel<Value>>,
) -> Result<Value, String> {
    let body = CString::new(payload.to_string()).map_err(|e| e.to_string())?;
    let (tx, rx) = mpsc::channel::<String>();
    let host = window.clone();
    window
        .run_on_main_thread(move || {
            let Ok(ptr) = host.ns_window() else { return };
            let reply = RcBlock::new(move |p: *const c_char| {
                // SAFETY: native code keeps the UTF-8 string alive for the call.
                let data = unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned();
                let _ = tx.send(data);
            });
            // SAFETY: NSWindow belongs to this main thread. ARC copies the reply
            // block and parses the payload synchronously before this scope ends.
            unsafe { lumen_site_request(ptr, body.as_ptr(), &reply) }
        })
        .map_err(|e| e.to_string())?;
    // This runs on a Tauri blocking worker, never the AppKit event loop.
    // A download can deliver samples before its one terminal response.
    // Other requests (including thumbnails) have independent reply channels.
    let result = loop {
        let data = rx.recv().map_err(|_| "已关闭站点")?;
        let value: Value = serde_json::from_str(&data).map_err(|_| "未能识别站点响应")?;
        if value["phase"] != "downloading" {
            break value;
        }
        if let Some(channel) = progress {
            let _ = channel.send(value);
        }
    };
    if let Some(error) = result["error"].as_str() {
        return Err(error.to_owned());
    }
    Ok(result)
}

pub fn run(window: &tauri::WebviewWindow, lib: &mut Library, args: Value) -> Result<Value, String> {
    let action = args["action"].as_str().unwrap_or_default();
    let download = action == "download";
    let progress: Option<Channel<Value>> = if download {
        args["progress"]
            .as_str()
            .and_then(|id| id.parse::<JavaScriptChannelId>().ok())
            .map(|id| id.channel_on(window.as_ref().clone()))
    } else {
        None
    };
    let mut check = args.clone();
    check["action"] = json!(if download { "detail" } else { "link" });
    if action != "search" {
        check["keyword"] = Value::Null
    } else if args["keyword"]
        .as_str()
        .unwrap_or_default()
        .trim()
        .is_empty()
    {
        return Err("请填写书名或作者".into());
    }
    let target = lib
        .call("source_zlibrary", &check)
        .map_err(|e| e.to_string())?;
    let temp = if download {
        Some(tempfile::tempdir().map_err(|e| e.to_string())?)
    } else {
        None
    };
    let path = temp.as_ref().map(|d| d.path().join("book"));
    let reply = request(
        window,
        json!({
            "action":action, "home":args["site"], "url":target["url"],
            "ephemeral":std::env::var_os("LUMEN_HOME").is_some(),
            "destination":path, "reportProgress":progress.is_some(),
            "coverPage":if action=="cover" {args["url"].as_str().unwrap_or_default()} else {""},
            "script":if matches!(action,"cover"|"status"|"logout") {""} else {include_str!("catalog.js")}
        }),
        progress.as_ref(),
    )?;
    if action == "cover" {
        return Ok(json!({"thumbnail":reply["thumbnail"]}));
    }
    if let Some(path) = path {
        if let Some(channel) = progress {
            let _ = channel.send(json!({"phase":"importing"}));
        }
        let mut data = Vec::new();
        std::fs::File::open(path)
            .and_then(|f| f.take(64 * 1024 * 1024 + 1).read_to_end(&mut data))
            .map_err(|_| "无法读取下载的文件")?;
        return lib
            .import_zlibrary_edition(&args, &data, reply["mime"].as_str().unwrap_or_default())
            .map_err(|e| e.to_string());
    }
    let mut result = if action == "search" {
        lib.call(
            "source_zlibrary",
            &json!({"action":"editions","site":args["site"],"items":reply["items"]}),
        )
        .map_err(|e| e.to_string())?
    } else {
        json!({})
    };
    result["status"] = reply["status"].clone();
    result["persistent"] = reply["persistent"].clone();
    result["recheck"] = reply["recheck"].clone();
    Ok(result)
}

pub fn close(window: &tauri::WebviewWindow) -> Result<(), String> {
    // SAFETY: AppKit view mutations run only on the main thread.
    window
        .run_on_main_thread(|| unsafe { lumen_account_close() })
        .map_err(|e| e.to_string())
}
