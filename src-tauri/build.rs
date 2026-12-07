fn main() {
    if std::env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-msvc") {
        embed_llama_runtime();
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_vision_ocr();
    }
    tauri_build::build()
}

fn build_vision_ocr() {
    use std::{env, path::PathBuf, process::Command};

    let source = "src/engines/vision_ocr.swift";
    println!("cargo:rerun-if-changed={source}");
    let arch = env::var("CARGO_CFG_TARGET_ARCH").expect("Cargo sets the target architecture");
    let arch = if arch == "aarch64" { "arm64" } else { arch.as_str() };
    let target = format!("{arch}-apple-macosx13.0");
    let helper = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo sets OUT_DIR")).join("vision-ocr");
    let status = Command::new("xcrun")
        .args(["--sdk", "macosx", "swiftc", "-O", "-target", &target, source, "-o"])
        .arg(&helper)
        .status()
        .expect("run the macOS Swift compiler");
    assert!(status.success(), "compile the macOS Vision OCR helper");
}

fn embed_llama_runtime() {
    use std::{env, fs, path::PathBuf};

    println!("cargo:rerun-if-env-changed=VCToolsRedistDir");
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo sets OUT_DIR"));
    let mut dlls = String::from("&[");
    if let Some(redist) = env::var_os("VCToolsRedistDir") {
        let x64_dir = PathBuf::from(redist).join("x64");
        let mut candidates: Vec<PathBuf> = fs::read_dir(&x64_dir)
            .ok()
            .into_iter()
            .flatten()
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.is_dir()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with("Microsoft.VC") && n.ends_with(".CRT"))
                    && p.join("msvcp140.dll").is_file()
            })
            .collect();
        candidates.sort();
        let redist = candidates
            .pop()
            .unwrap_or_else(|| x64_dir.join("Microsoft.VC143.CRT"));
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
