fn main() {
    if std::env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-msvc") {
        embed_llama_runtime();
    }
    tauri_build::build()
}

fn embed_llama_runtime() {
    use std::{env, fs, path::PathBuf};

    println!("cargo:rerun-if-env-changed=VCToolsRedistDir");
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo sets OUT_DIR"));
    let mut dlls = String::from("&[");
    if let Some(redist) = env::var_os("VCToolsRedistDir") {
        let redist = PathBuf::from(redist)
            .join("x64")
            .join("Microsoft.VC143.CRT");
        for name in ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"] {
            let source = redist.join(name);
            println!("cargo:rerun-if-changed={}", source.display());
            fs::copy(&source, out.join(name))
                .unwrap_or_else(|err| panic!("Copying {}: {err}", source.display()));
            dlls.push_str(&format!("({name:?}, include_bytes!({name:?})),"));
        }
    } else {
        println!("cargo:warning=VCToolsRedistDir is unset. Use build-tauri.cmd to bundle the llama.cpp C++ runtime.");
    }
    dlls.push(']');
    fs::write(out.join("llama_runtime.rs"), dlls).expect("write llama.cpp runtime list");
}
