//! WebAssembly bindings. Every function takes and returns JSON strings; the
//! `zamn` npm package wraps them in a typed API.

mod api;
mod js;

use wasm_bindgen::prelude::*;

/// `{ tokens, diagnostics }`
#[wasm_bindgen]
pub fn lex(source: &str) -> String {
    api::lex(source)
}

/// `{ ast, diagnostics }`
#[wasm_bindgen]
pub fn parse(source: &str) -> String {
    api::parse(source)
}

/// `[diagnostic, ...]`
#[wasm_bindgen]
pub fn validate(source: &str) -> String {
    api::validate(source)
}

/// `{ html, segments, diagnostics }`
#[wasm_bindgen(js_name = compileForTooling)]
pub fn compile_for_tooling(source: &str) -> String {
    api::compile_for_tooling(source)
}

/// `{ code, map, diagnostics }`
#[wasm_bindgen]
pub fn compile(source: &str, options: &str) -> String {
    api::compile(source, options).to_string()
}
