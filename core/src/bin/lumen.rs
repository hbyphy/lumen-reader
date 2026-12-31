use lumen_core::protocol::*;
fn main() {
    if let Err(e) = cli() {
        println!("{}", failure(e));
        std::process::exit(2)
    }
}
