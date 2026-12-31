fn main() {
    lumen_core::protocol::serve(
        true,
        &std::env::var("LUMEN_PERMISSION").unwrap_or("read".into()),
    );
}
