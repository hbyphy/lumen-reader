fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/ZLibrary.m");
        println!("cargo:rerun-if-changed=src/BookTransfer.h");
        println!("cargo:rerun-if-changed=src/BookTransfer.m");
        println!("cargo:rerun-if-changed=src/Covers.h");
        println!("cargo:rerun-if-changed=src/Covers.m");
        println!("cargo:rustc-link-lib=framework=ImageIO");
        cc::Build::new()
            .file("src/BookTransfer.m")
            .file("src/Covers.m")
            .file("src/ZLibrary.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .flag("-mmacosx-version-min=12.0")
            .compile("lumen_account");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    tauri_build::build()
}
