use std::{
    fs,
    io::{self, Read},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

#[cfg(not(target_os = "macos"))]
use std::io::Write;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;

use crate::commands::AppState;

const PREFERRED_PORT: u16 = 18434;
const IS_MOBILE: bool = cfg!(any(target_os = "android", target_os = "ios"));
const ENGINE_NAME: &str = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
const PLATFORM_NOTICE: Option<&str> = if cfg!(any(
    target_os = "android",
    target_os = "ios",
    all(windows, target_arch = "x86_64"),
    all(target_os = "macos", any(target_arch = "aarch64", target_arch = "x86_64"))
)) {
    None
} else {
    Some("本地大模型一键部署目前支持 Windows x64、macOS、Android 和 iOS。")
};
const DOMESTIC: &str = "国内通道";
const OVERSEAS: &str = "海外通道";
const ENGINE_STAMP_FILE: &str = ".folio-engine-qwen4";
const RELEASES_URL: &str = "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10";
const FALLBACK_ENGINE: Download<'static> = if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
    Download {
        url: "https://github.com/ggml-org/llama.cpp/releases/download/b13042/llama-b13042-bin-macos-arm64.tar.gz",
        size: 17_196_634,
        sha: "759df6ba811611789382edb8041e9a2b40a208801d43ab744b06259decb4a3cd",
    }
} else if cfg!(target_os = "macos") {
    Download {
        url: "https://github.com/ggml-org/llama.cpp/releases/download/b13042/llama-b13042-bin-macos-x64.tar.gz",
        size: 12_805_658,
        sha: "02819b5d3a8f54e4054847ef530a0de69e52e97e79c69f84c7558f69e2feea09",
    }
} else {
    Download {
        url: "https://github.com/ggml-org/llama.cpp/releases/download/b13042/llama-b13042-bin-win-cpu-x64.zip",
        size: 25_633_645,
        sha: "ca1ac52cbd28028a377774d413c62c3c7c84a85bed4e82436c54f5c93a183b25",
    }
};

#[cfg(all(target_os = "windows", target_arch = "x86_64", target_env = "msvc"))]
const RUNTIME_DLLS: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/llama_runtime.rs"));
#[cfg(not(any(
    target_os = "macos",
    all(target_os = "windows", target_arch = "x86_64", target_env = "msvc")
)))]
const RUNTIME_DLLS: &[(&str, &[u8])] = &[];

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
pub enum LocalLlmPresetId {
    #[serde(rename = "qwen4-9b")]
    Qwen4_9b,
    #[serde(rename = "qwen4-35b-lite")]
    Qwen4_35bLite,
    #[serde(rename = "qwen3.5-2b")]
    Qwen2b,
    #[serde(rename = "qwen3.5-4b")]
    Qwen4b,
    #[serde(rename = "qwen3.5-9b")]
    Qwen9b,
    #[serde(rename = "qwen3-0.6b")]
    Qwen3_06b,
    #[serde(rename = "qwen3-1.7b")]
    Qwen3_17b,
}

const PRESETS: [LocalLlmPresetId; 7] = [
    LocalLlmPresetId::Qwen4_9b,
    LocalLlmPresetId::Qwen4_35bLite,
    LocalLlmPresetId::Qwen9b,
    LocalLlmPresetId::Qwen4b,
    LocalLlmPresetId::Qwen2b,
    LocalLlmPresetId::Qwen3_06b,
    LocalLlmPresetId::Qwen3_17b,
];

impl LocalLlmPresetId {
    fn id(self) -> &'static str {
        match self {
            Self::Qwen4_9b => "qwen4-9b",
            Self::Qwen4_35bLite => "qwen4-35b-lite",
            Self::Qwen2b => "qwen3.5-2b",
            Self::Qwen4b => "qwen3.5-4b",
            Self::Qwen9b => "qwen3.5-9b",
            Self::Qwen3_06b => "qwen3-0.6b",
            Self::Qwen3_17b => "qwen3-1.7b",
        }
    }

    fn display_label(self) -> &'static str {
        match self {
            Self::Qwen4_9b => " Qwen4 9B 轻量版",
            Self::Qwen4_35bLite => " Qwen4 35B-A3B Lite",
            Self::Qwen2b | Self::Qwen4b | Self::Qwen9b => " Qwen3.5 模型",
            Self::Qwen3_06b | Self::Qwen3_17b => " Qwen3 端侧模型",
        }
    }

    fn is_qwen4(self) -> bool {
        matches!(self, Self::Qwen4_9b | Self::Qwen4_35bLite)
    }

    fn file(self) -> &'static str {
        match self {
            Self::Qwen4_9b => "Qwen4-9B-Preview.gguf",
            Self::Qwen4_35bLite => "Qwen4-35B-A3B-UD-IQ2_XXS-REAP224-Engram-Q2_0.gguf",
            Self::Qwen2b => "Qwen3.5-2B-Q4_K_M.gguf",
            Self::Qwen4b => "Qwen3.5-4B-Q4_K_M.gguf",
            Self::Qwen9b => "Qwen3.5-9B-Q4_K_M.gguf",
            Self::Qwen3_06b => "Qwen3-0.6B-Q4_K_M.gguf",
            Self::Qwen3_17b => "Qwen3-1.7B-Q4_K_M.gguf",
        }
    }

    fn download(self) -> (&'static str, u64, &'static str) {
        match self {
            Self::Qwen4_9b => (
                "AGofficial/Qwen4-9b-Preview",
                3_270_983_104,
                "56f1e966d69d2a57fc72c82b6246a3e7f6630d195622f639340c00d67c1baf63",
            ),
            Self::Qwen4_35bLite => (
                "Poindexter-Labs/Qwen4-35B-A3B-Lite",
                15_975_453_888,
                "6d0ac915ead0bb74c678f8c9b525086156d965d04b090e1d7c74a0510947d4a1",
            ),
            Self::Qwen2b => (
                "unsloth/Qwen3.5-2B-GGUF",
                1_280_835_840,
                "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
            ),
            Self::Qwen4b => (
                "unsloth/Qwen3.5-4B-GGUF",
                2_740_937_888,
                "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
            ),
            Self::Qwen9b => (
                "unsloth/Qwen3.5-9B-GGUF",
                5_680_522_464,
                "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
            ),
            Self::Qwen3_06b => (
                "unsloth/Qwen3-0.6B-GGUF",
                396_705_472,
                "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a",
            ),
            Self::Qwen3_17b => (
                "unsloth/Qwen3-1.7B-GGUF",
                1_107_409_472,
                "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897",
            ),
        }
    }

    fn cached(self, root: &Path) -> bool {
        fs::metadata(root.join(self.file()))
            .is_ok_and(|meta| meta.is_file() && meta.len() == self.download().1)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLlmStatus {
    installed: bool,
    running: bool,
    native_engine: bool,
    cached_models: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    active_model_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model_file_bytes: Option<u64>,
    message: &'static str,
}

#[cfg(target_os = "android")]
fn find_android_native_server() -> Option<(PathBuf, PathBuf)> {
    let check_dir = |dir: PathBuf| {
        let server = dir.join("libllama_server.so");
        let core = dir.join("libllama.so");
        if server.is_file() && core.is_file() {
            Some((dir, server))
        } else {
            None
        }
    };
    if let Some(env_dir) = std::env::var_os("FOLIO_ANDROID_NATIVE_LIB_DIR") {
        if let Some(found) = check_dir(PathBuf::from(env_dir)) {
            return Some(found);
        }
    }
    if let Ok(maps) = fs::read_to_string("/proc/self/maps") {
        for line in maps.lines() {
            if let Some(path_str) = line.split_whitespace().last() {
                if path_str.ends_with("/libfolio_translate_lib.so") {
                    if let Some(parent) = Path::new(path_str).parent() {
                        if let Some(found) = check_dir(parent.to_path_buf()) {
                            return Some(found);
                        }
                    }
                }
            }
        }
    }
    None
}

#[cfg(not(target_os = "android"))]
fn find_android_native_server() -> Option<(PathBuf, PathBuf)> {
    None
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalLlmProgressEvent<'a> {
    stage: &'static str,
    percent: f64,
    downloaded_bytes: u64,
    total_bytes: u64,
    message: &'a str,
}

fn progress(
    app: &AppHandle,
    stage: &'static str,
    percent: f64,
    bytes: u64,
    total: u64,
    message: &str,
) {
    let _ = app.emit(
        "llm:progress",
        LocalLlmProgressEvent {
            stage,
            percent,
            downloaded_bytes: bytes,
            total_bytes: total,
            message,
        },
    );
}

#[derive(Default)]
pub struct LocalLlm {
    operation: tokio::sync::Mutex<()>,
    process: Mutex<ProcessState>,
}

#[derive(Default)]
struct ProcessState {
    server: Option<Server>,
    exiting: bool,
}

enum ServerBackend {
    Child(Child),
    InProcess(tokio::task::JoinHandle<()>),
}

struct Server {
    backend: ServerBackend,
    model_id: String,
    model_bytes: u64,
    port: u16,
    ready: bool,
}

impl Drop for Server {
    fn drop(&mut self) {
        match &mut self.backend {
            ServerBackend::Child(child) => {
                if child.kill().is_ok() {
                    let _ = child.wait();
                }
            }
            ServerBackend::InProcess(handle) => {
                handle.abort();
            }
        }
    }
}

impl LocalLlm {
    pub fn shutdown(&self) {
        let mut process = self.process.lock().unwrap_or_else(|err| err.into_inner());
        process.exiting = true;
        process.server = None;
    }

    fn status(&self, root: &Path) -> LocalLlmStatus {
        let mut process = self.process.lock().unwrap_or_else(|err| err.into_inner());
        if process.server.as_mut().is_some_and(|server| {
            server.ready
                && match &mut server.backend {
                    ServerBackend::Child(child) => matches!(child.try_wait(), Ok(Some(_))),
                    ServerBackend::InProcess(handle) => handle.is_finished(),
                }
        }) {
            process.server = None;
        }
        let server = process.server.as_ref().filter(|server| server.ready);
        let active_model_id = server.map(|server| server.model_id.clone());
        let running = server.is_some();
        let native_engine = if IS_MOBILE {
            find_android_native_server().is_some()
        } else {
            true
        };
        let cached_presets: Vec<LocalLlmPresetId> = PRESETS
            .into_iter()
            .filter(|preset| preset.cached(root))
            .collect();
        let cached_models: Vec<String> = cached_presets
            .iter()
            .map(|preset| preset.id().to_owned())
            .collect();
        let first_cached_bytes = server
            .map(|s| s.model_bytes)
            .or_else(|| cached_presets.first().map(|preset| preset.download().1));
        let engine_ready = if IS_MOBILE {
            true
        } else {
            engine_installed(&root.join("bin"))
        };
        let installed = running || (engine_ready && !cached_presets.is_empty());
        LocalLlmStatus {
            installed,
            running,
            native_engine,
            cached_models,
            active_model_id,
            base_url: server.map(|server| format!("http://127.0.0.1:{}/v1", server.port)),
            model_file_bytes: first_cached_bytes,
            message: if let Some(notice) = PLATFORM_NOTICE {
                notice
            } else if running {
                "内置本地大模型已就绪并运行中"
            } else if installed {
                "本地大模型已下载，点击一键启动"
            } else if IS_MOBILE && native_engine {
                "已内置 ARM64 原生 llama.cpp 引擎，支持手机本地跑 Qwen4 / Qwen3.5 / Qwen3 与自定义 GGUF"
            } else if IS_MOBILE {
                "点击一键下载内置 Qwen3 端侧模型，完全离线可用"
            } else {
                "点击一键部署，自动下载最新版推理引擎与 Qwen4 / Qwen3.5 本地大模型"
            },
        }
    }
}

#[tauri::command]
pub fn get_local_llm_status(state: State<'_, AppState>) -> LocalLlmStatus {
    state
        .local_llm
        .status(&state.app_data_dir.join("local-llm"))
}

#[tauri::command]
pub fn stop_local_llm(state: State<'_, AppState>) -> Result<LocalLlmStatus, String> {
    let llm = &state.local_llm;
    let _operation = llm
        .operation
        .try_lock()
        .map_err(|_| "本地大模型正在部署，请稍候".to_owned())?;
    llm.process
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .server = None;
    let mut status = llm.status(&state.app_data_dir.join("local-llm"));
    status.message = "本地大模型服务已停止";
    Ok(status)
}

#[tauri::command]
pub fn delete_local_llm_model(
    state: State<'_, AppState>,
    preset_id: LocalLlmPresetId,
) -> Result<LocalLlmStatus, String> {
    let llm = &state.local_llm;
    let _operation = llm
        .operation
        .try_lock()
        .map_err(|_| "本地大模型正在部署，请稍候".to_owned())?;
    {
        let mut process = llm.process.lock().unwrap_or_else(|err| err.into_inner());
        if process
            .server
            .as_ref()
            .is_some_and(|s| s.model_id == preset_id.id())
        {
            process.server = None;
        }
    }
    let root = state.app_data_dir.join("local-llm");
    let path = root.join(preset_id.file());
    if path.exists() {
        fs::remove_file(&path).map_err(|_| "无法删除模型文件，请稍后重试".to_owned())?;
    }
    let mut status = llm.status(&root);
    status.message = "已删除缓存模型并释放空间";
    Ok(status)
}

#[tauri::command]
pub async fn deploy_custom_local_llm(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<LocalLlmStatus, String> {
    let llm = &state.local_llm;
    let _operation = llm
        .operation
        .try_lock()
        .map_err(|_| "本地大模型正在部署，请稍候".to_owned())?;
    let root = state.app_data_dir.join("local-llm");
    match deploy_custom(&app, llm, &root, &file_path).await {
        Ok(()) => {
            let status = llm.status(&root);
            progress(&app, "ready", 100.0, 0, 0, status.message);
            Ok(status)
        }
        Err(error) => {
            progress(&app, "error", 0.0, 0, 0, &error);
            Err(error)
        }
    }
}

async fn deploy_custom(
    app: &AppHandle,
    llm: &LocalLlm,
    root: &Path,
    file_path: &str,
) -> Result<(), String> {
    if let Some(notice) = PLATFORM_NOTICE {
        return Err(notice.into());
    }
    fs::create_dir_all(root).map_err(|_| "无法创建模型文件夹，请检查存储权限后重试")?;
    let android_native = find_android_native_server();
    if IS_MOBILE && android_native.is_none() {
        return Err("自定义 GGUF 模型需要 ARM64 安卓真机内置的原生 llama.cpp 引擎。".into());
    }

    let resolved_path: PathBuf =
        if let Some(url) = crate::documents::staging::document_url(file_path).map_err(|e| e.to_string())? {
            progress(app, "model", 10.0, 0, 0, "正在导入所选 GGUF 模型文件...");
            let custom_dir = root.join("custom");
            fs::create_dir_all(&custom_dir).map_err(|_| "无法创建自定义模型目录")?;
            let raw_name = url
                .path_segments()
                .and_then(|mut s| s.next_back())
                .unwrap_or("custom-model.gguf");
            let decoded = percent_encoding::percent_decode_str(raw_name).decode_utf8_lossy();
            let clean_name = decoded
                .rsplit(['/', '\\', ':'])
                .next()
                .filter(|n| !n.is_empty())
                .unwrap_or("custom-model.gguf");
            let final_name = if clean_name.to_ascii_lowercase().ends_with(".gguf") {
                clean_name.to_owned()
            } else {
                format!("{clean_name}.gguf")
            };
            let dest = custom_dir.join(&final_name);
            let app_clone = app.clone();
            let dest_clone = dest.clone();
            tokio::task::spawn_blocking(move || {
                let mut opts = tauri_plugin_fs::OpenOptions::new();
                opts.read(true);
                crate::documents::staging::with_url_file(&app_clone, &url, opts, |mut src| {
                    let mut magic = [0u8; 4];
                    src.read_exact(&mut magic).map_err(|_| {
                        crate::error::AppError::Invalid("无法读取所选文件，请确认是有效的 .gguf 模型".into())
                    })?;
                    if &magic != b"GGUF" {
                        return Err(crate::error::AppError::Invalid(
                            "所选文件不是有效的 GGUF 格式模型（缺少 GGUF 文件头）".into(),
                        ));
                    }
                    let mut out = fs::File::create(&dest_clone)?;
                    io::Write::write_all(&mut out, &magic)?;
                    io::copy(&mut src, &mut out)?;
                    Ok(())
                })
                .map_err(|e| e.to_string())
            })
            .await
            .map_err(|_| "导入模型文件意外中断".to_owned())??;
            dest
        } else {
            let p = PathBuf::from(file_path);
            let mut f = fs::File::open(&p).map_err(|_| "无法打开所选 GGUF 文件，请检查路径或权限")?;
            let mut magic = [0u8; 4];
            f.read_exact(&mut magic)
                .map_err(|_| "所选文件过小或不可读，请选择完整的 .gguf 模型")?;
            if &magic != b"GGUF" {
                return Err("所选文件不是有效的 GGUF 模型（缺少 GGUF 文件头）".into());
            }
            p
        };

    if !IS_MOBILE && !engine_installed(&root.join("bin")) {
        let client = Client::builder()
            .user_agent("Folio-Translate")
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .build()
            .map_err(|_| "无法准备下载，请重新打开应用后重试")?;
        llm.process
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .server = None;
        install_engine(app, &client, root).await?;
    }

    let model_bytes = fs::metadata(&resolved_path).map(|m| m.len()).unwrap_or(0);
    let stem = resolved_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("custom-gguf");
    let model_id = format!("custom:{stem}");

    progress(app, "starting", 0.0, 0, 0, "正在启动本地推理引擎加载自定义模型...");
    let health_client = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|_| "无法检查本地大模型是否已启动，请重试")?;
    start_server_for_path(llm, root, &resolved_path, &model_id, model_bytes, true, android_native)?;
    if let Err(error) = wait_until_ready(llm, &health_client).await {
        llm.process
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .server = None;
        return Err(format!(
            "{error}。日志：{}",
            root.join("llama-server.log").display()
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn deploy_local_llm(
    app: AppHandle,
    state: State<'_, AppState>,
    preset_id: LocalLlmPresetId,
) -> Result<LocalLlmStatus, String> {
    let llm = &state.local_llm;
    let _operation = llm
        .operation
        .try_lock()
        .map_err(|_| "本地大模型正在部署，请稍候".to_owned())?;
    let root = state.app_data_dir.join("local-llm");
    match deploy(&app, llm, &root, preset_id).await {
        Ok(()) => {
            let status = llm.status(&root);
            progress(&app, "ready", 100.0, 0, 0, status.message);
            Ok(status)
        }
        Err(error) => {
            progress(&app, "error", 0.0, 0, 0, &error);
            Err(error)
        }
    }
}

async fn deploy(
    app: &AppHandle,
    llm: &LocalLlm,
    root: &Path,
    preset: LocalLlmPresetId,
) -> Result<(), String> {
    if let Some(notice) = PLATFORM_NOTICE {
        return Err(notice.into());
    }
    let android_native = find_android_native_server();
    if IS_MOBILE
        && android_native.is_none()
        && !matches!(
            preset,
            LocalLlmPresetId::Qwen3_06b | LocalLlmPresetId::Qwen3_17b
        )
    {
        return Err(
            "当前设备未内置 ARM64 原生引擎，请选择 Qwen3 0.6B / 1.7B，或在 ARM64 安卓真机上运行 Qwen3.5 / Qwen4。"
                .into(),
        );
    }
    let status = llm.status(root);
    if status.active_model_id.as_deref() == Some(preset.id()) {
        return Ok(());
    }
    fs::create_dir_all(root).map_err(|_| "无法创建模型文件夹，请检查存储权限后重试")?;
    let client = Client::builder()
        .user_agent("Folio-Translate")
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| "无法准备下载，请重新打开应用后重试")?;
    let use_inprocess = if IS_MOBILE {
        android_native.is_none()
    } else {
        matches!(
            preset,
            LocalLlmPresetId::Qwen3_06b | LocalLlmPresetId::Qwen3_17b
        )
    };
    if !IS_MOBILE && !use_inprocess && !engine_installed(&root.join("bin")) {
        llm.process
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .server = None;
        install_engine(app, &client, root).await?;
    }
    if !preset.cached(root) {
        let (repo, size, sha) = preset.download();
        let file = preset.file();
        let channels = [
            (
                format!("https://www.modelscope.cn/models/{repo}/resolve/master/{file}"),
                DOMESTIC,
            ),
            (
                format!("https://hf-mirror.com/{repo}/resolve/main/{file}?download=true"),
                DOMESTIC,
            ),
            (
                format!("https://huggingface.co/{repo}/resolve/main/{file}?download=true"),
                OVERSEAS,
            ),
        ];
        fetch_from_channels(
            app,
            &client,
            root,
            "model",
            preset.display_label(),
            channels,
            size,
            sha,
        )
        .await?
        .persist(root.join(file))
        .map_err(|_| "无法保存模型，请检查磁盘空间和存储权限后重试")?;
    }

    progress(app, "starting", 0.0, 0, 0, "正在加载本地大模型到内存...");
    if use_inprocess {
        {
            let mut process = llm.process.lock().unwrap_or_else(|err| err.into_inner());
            if process.exiting {
                return Err("应用正在退出".into());
            }
            process.server = None;
        }
        let listener = reserve_local_port().map_err(|_| "无法为内置大模型分配本地端口")?;
        let port = listener
            .local_addr()
            .map_err(|_| "无法读取本地端口")?
            .port();
        let handle = crate::engines::mobile_llm::spawn_inprocess_server(
            root.join(preset.file()),
            preset.id().to_owned(),
            listener,
        )
        .await?;
        let mut process = llm.process.lock().unwrap_or_else(|err| err.into_inner());
        if process.exiting {
            handle.abort();
            return Err("应用正在退出".into());
        }
        process.server = Some(Server {
            backend: ServerBackend::InProcess(handle),
            model_id: preset.id().to_owned(),
            model_bytes: preset.download().1,
            port,
            ready: true,
        });
        return Ok(());
    }

    let health_client = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|_| "无法检查本地大模型是否已启动，请重新打开应用后重试")?;
    start_server_for_path(
        llm,
        root,
        &root.join(preset.file()),
        preset.id(),
        preset.download().1,
        preset.is_qwen4(),
        android_native,
    )?;
    if let Err(error) = wait_until_ready(llm, &health_client).await {
        llm.process
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .server = None;
        return Err(format!(
            "{error}。日志：{}",
            root.join("llama-server.log").display()
        ));
    }
    Ok(())
}

#[derive(Deserialize)]
struct Release {
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

async fn find_engine(client: &Client) -> Option<Asset> {
    let releases: Vec<Release> = client
        .get(RELEASES_URL)
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    releases
        .into_iter()
        .flat_map(|release| release.assets)
        .find(|asset| {
            let name = asset.name.as_str();
            let matches_platform = if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
                name.ends_with("-bin-macos-arm64.zip") || name.ends_with("-bin-macos-arm64.tar.gz")
            } else if cfg!(target_os = "macos") {
                name.ends_with("-bin-macos-x64.zip") || name.ends_with("-bin-macos-x64.tar.gz")
            } else {
                name.ends_with("-bin-win-cpu-x64.zip")
            };
            matches_platform
                && asset.size > 0
                && asset
                    .browser_download_url
                    .starts_with("https://github.com/ggml-org/llama.cpp/releases/download/")
                && asset
                    .digest
                    .as_deref()
                    .is_some_and(|digest| digest.starts_with("sha256:"))
        })
}

#[cfg(target_os = "macos")]
fn engine_installed(bin: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;

    ["libllama.dylib", "libggml.dylib", ENGINE_STAMP_FILE]
        .into_iter()
        .all(|file| bin.join(file).is_file())
        && fs::metadata(bin.join(ENGINE_NAME))
            .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o100 != 0)
}

#[cfg(not(target_os = "macos"))]
fn engine_installed(bin: &Path) -> bool {
    [ENGINE_NAME, "llama.dll", "ggml.dll", ENGINE_STAMP_FILE]
        .into_iter()
        .all(|file| bin.join(file).is_file())
        && RUNTIME_DLLS
            .iter()
            .all(|(name, _)| bin.join(name).is_file())
}

async fn install_engine(app: &AppHandle, client: &Client, root: &Path) -> Result<(), String> {
    progress(app, "engine", 0.0, 0, 0, "正在准备下载推理引擎");
    let latest = find_engine(client).await;
    let fallback = FALLBACK_ENGINE;
    let download = latest
        .as_ref()
        .and_then(|asset| {
            Some(Download {
                url: &asset.browser_download_url,
                size: asset.size,
                sha: asset.digest.as_deref()?.strip_prefix("sha256:")?,
            })
        })
        .unwrap_or(fallback);
    let (archive, gzip) = match download.fetch_engine(app, client, root).await {
        Err(_) if download.url != fallback.url => {
            (fallback.fetch_engine(app, client, root).await?, fallback.url.ends_with(".tar.gz"))
        }
        result => (result?, download.url.ends_with(".tar.gz")),
    };
    progress(app, "engine", 100.0, 0, 0, "正在解压推理引擎");
    let root = root.to_owned();
    tokio::task::spawn_blocking(move || extract_engine(&archive, &root, gzip))
        .await
        .map_err(|_| "解压推理引擎时意外中断，请重试".to_owned())?
        .map_err(|_| "无法解压推理引擎，请检查磁盘空间和存储权限后重试".to_owned())
}

#[cfg(not(target_os = "macos"))]
fn extract_engine(zip: &Path, root: &Path, _gzip: bool) -> io::Result<()> {
    let mut archive = zip::ZipArchive::new(fs::File::open(zip)?)?;
    let staging = tempfile::tempdir_in(root)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        let Some(name) = entry
            .enclosed_name()
            .and_then(|path| path.file_name()?.to_str().map(str::to_owned))
        else {
            continue;
        };
        if entry.is_file() && (name == ENGINE_NAME || name.to_ascii_lowercase().ends_with(".dll")) {
            let mut file = fs::File::create_new(staging.path().join(name))?;
            io::copy(&mut entry, &mut file)?;
        }
    }
    for (name, bytes) in RUNTIME_DLLS {
        fs::File::create(staging.path().join(name))?.write_all(bytes)?;
    }
    fs::write(staging.path().join(ENGINE_STAMP_FILE), b"b13042")?;
    if !engine_installed(staging.path()) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "llama-server.exe or DLLs missing",
        ));
    }
    let bin = root.join("bin");
    if !bin.exists() {
        return fs::rename(staging.path(), bin);
    }
    for entry in fs::read_dir(staging.path())? {
        let entry = entry?;
        if entry.file_name() != ENGINE_NAME {
            fs::rename(entry.path(), bin.join(entry.file_name()))?;
        }
    }
    fs::rename(staging.path().join(ENGINE_NAME), bin.join(ENGINE_NAME))
}

#[cfg(target_os = "macos")]
fn extract_engine(archive: &Path, root: &Path, gzip: bool) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    let staging = tempfile::tempdir_in(root)?;
    if gzip {
        // The download has already passed the release asset's SHA-256 check.
        let status = Command::new("/usr/bin/tar")
            .arg("-xzf")
            .arg(archive)
            .arg("-C")
            .arg(staging.path())
            .status()?;
        if !status.success() {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "Invalid llama.cpp tarball"));
        }
    } else {
        zip::ZipArchive::new(fs::File::open(archive)?)?.extract(staging.path())?;
    }
    let mut source = staging.path().to_path_buf();
    if !source.join(ENGINE_NAME).is_file() {
        source = fs::read_dir(&source)?
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.path())
            .find(|path| path.join(ENGINE_NAME).is_file())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "llama-server missing"))?;
    }
    let server = source.join(ENGINE_NAME);
    let mut permissions = fs::metadata(&server)?.permissions();
    permissions.set_mode(permissions.mode() | 0o111);
    fs::set_permissions(&server, permissions)?;
    fs::write(source.join(ENGINE_STAMP_FILE), b"b13042")?;
    if !engine_installed(&source) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "llama-server or dylibs missing"));
    }
    let bin = root.join("bin");
    if bin.exists() {
        // Preserve the previous directory until validation of the new engine has succeeded.
        let previous = tempfile::tempdir_in(root)?;
        let backup = previous.path().join("bin");
        fs::rename(&bin, &backup)?;
        if let Err(error) = fs::rename(&source, &bin) {
            if fs::rename(&backup, &bin).is_err() {
                let _ = previous.keep();
            }
            return Err(error);
        }
        return Ok(());
    }
    fs::rename(source, bin)
}

#[derive(Clone, Copy)]
struct Download<'a> {
    url: &'a str,
    size: u64,
    sha: &'a str,
}

impl Download<'_> {
    async fn fetch_engine(
        self,
        app: &AppHandle,
        client: &Client,
        root: &Path,
    ) -> Result<tempfile::TempPath, String> {
        let url = self.url;
        let channels = [
            (format!("https://ghfast.top/{url}"), DOMESTIC),
            (format!("https://gh-proxy.com/{url}"), DOMESTIC),
            (url.to_owned(), OVERSEAS),
        ];
        fetch_from_channels(
            app,
            client,
            root,
            "engine",
            "推理引擎",
            channels,
            self.size,
            self.sha,
        )
        .await
    }

    async fn fetch(
        self,
        client: &Client,
        root: &Path,
        stage: &'static str,
        report: impl Fn(u64),
    ) -> Result<tempfile::TempPath, &'static str> {
        report(0);
        let (file, part) = tempfile::Builder::new()
            .prefix(stage)
            .suffix(".part")
            .tempfile_in(root)
            .map_err(|_| "无法创建下载文件，请检查磁盘空间和存储权限")?
            .into_parts();
        let mut file = tokio::fs::File::from_std(file);
        let mut hash = Sha256::new();
        let mut bytes = 0;
        let mut updated = Instant::now();
        // Keep individual CDN requests bounded for multi-gigabyte GGUF files.
        let ranged = stage == "model";
        while bytes < self.size {
            let mut end = if ranged {
                (bytes + 128 * 1024 * 1024).min(self.size)
            } else {
                self.size
            };
            let mut request = client.get(self.url);
            if ranged {
                request =
                    request.header(reqwest::header::RANGE, format!("bytes={bytes}-{}", end - 1));
            }
            let mut response = request
                .send()
                .await
                .and_then(reqwest::Response::error_for_status)
                .map_err(|_| "无法连接下载服务，请检查网络连接")?;
            if ranged && bytes == 0 && response.status() == reqwest::StatusCode::OK {
                // The server ignored the first Range header and sent the whole file.
                end = self.size;
            } else if ranged {
                let expected = format!("bytes {bytes}-{}/{}", end - 1, self.size);
                let actual = response
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|value| value.to_str().ok());
                if response.status() != reqwest::StatusCode::PARTIAL_CONTENT
                    || actual != Some(&expected)
                {
                    return Err("收到的模型文件不完整");
                }
            }
            while let Some(chunk) = response
                .chunk()
                .await
                .map_err(|_| "下载意外中断，请检查网络连接")?
            {
                bytes += chunk.len() as u64;
                if bytes > end {
                    return Err("收到的文件大小不正确");
                }
                hash.update(&chunk);
                file.write_all(&chunk)
                    .await
                    .map_err(|_| "无法写入下载文件，请检查磁盘空间和存储权限")?;
                if bytes < self.size && updated.elapsed() >= Duration::from_millis(250) {
                    report(bytes);
                    updated = Instant::now();
                }
            }
            if bytes != end {
                return Err("收到的文件不完整");
            }
        }
        if hex::encode(hash.finalize()) != self.sha {
            return Err("收到的文件未通过完整性检查");
        }
        file.flush()
            .await
            .map_err(|_| "无法保存下载文件，请检查磁盘空间和存储权限")?;
        drop(file);
        report(bytes);
        Ok(part)
    }
}

async fn fetch_from_channels(
    app: &AppHandle,
    client: &Client,
    root: &Path,
    stage: &'static str,
    item: &str,
    channels: [(String, &str); 3],
    size: u64,
    sha: &str,
) -> Result<tempfile::TempPath, String> {
    let mut reason = "";
    for (url, channel) in channels {
        let message = format!("正在通过{channel}下载{item}");
        let download = Download {
            url: &url,
            size,
            sha,
        };
        match download
            .fetch(client, root, stage, |bytes| {
                progress(
                    app,
                    stage,
                    bytes as f64 / size as f64 * 100.0,
                    bytes,
                    size,
                    &message,
                );
            })
            .await
        {
            Ok(part) => return Ok(part),
            Err(error) => reason = error,
        }
    }
    Err(format!(
        "国内通道和海外通道均未能下载{item}。{reason}，请重试。"
    ))
}

fn reserve_local_port() -> io::Result<TcpListener> {
    for port in PREFERRED_PORT..=18450 {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            return Ok(listener);
        }
    }
    TcpListener::bind(("127.0.0.1", 0))
}

fn start_server_for_path(
    llm: &LocalLlm,
    root: &Path,
    model_path: &Path,
    model_id: &str,
    model_bytes: u64,
    use_jinja: bool,
    android_native: Option<(PathBuf, PathBuf)>,
) -> Result<(), String> {
    let mut process = llm.process.lock().unwrap_or_else(|err| err.into_inner());
    if process.exiting {
        return Err("应用正在退出".into());
    }
    process.server = None;
    let listener = reserve_local_port().map_err(|_| "无法为本地大模型分配端口，请重试")?;
    let port = listener
        .local_addr()
        .map_err(|_| "无法读取本地大模型端口，请重试")?
        .port();
    let log = fs::File::create(root.join("llama-server.log"))
        .map_err(|_| "无法保存运行日志，请检查磁盘空间和存储权限后重试")?;
    let (work_dir, exe_path, is_android_native) = if let Some((lib_dir, server_bin)) = android_native {
        (lib_dir, server_bin, true)
    } else {
        let bin = root.join("bin");
        let exe = bin.join(ENGINE_NAME);
        (bin, exe, false)
    };
    let mut command = Command::new(&exe_path);
    command
        .current_dir(&work_dir)
        .arg("--model")
        .arg(model_path)
        .args([
            "--host",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--ctx-size",
            if is_android_native { "2048" } else { "4096" },
            "--reasoning",
            "off",
            "--alias",
            model_id,
        ]);
    if is_android_native {
        let threads = std::thread::available_parallelism()
            .map(|p| (p.get() / 2).clamp(2, 6))
            .unwrap_or(4);
        command
            .env("LD_LIBRARY_PATH", &work_dir)
            .args(["--threads", &threads.to_string()]);
    }
    if use_jinja {
        command.arg("--jinja");
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::from(log));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    drop(listener);
    let child = command
        .spawn()
        .map_err(|e| format!("无法启动本地推理引擎（{e}），请重试"))?;
    process.server = Some(Server {
        backend: ServerBackend::Child(child),
        model_id: model_id.to_owned(),
        model_bytes,
        port,
        ready: false,
    });
    Ok(())
}

async fn wait_until_ready(llm: &LocalLlm, client: &Client) -> Result<(), String> {
    let port = llm
        .process
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .server
        .as_ref()
        .ok_or("本地大模型服务已停止")?
        .port;
    let health_url = format!("http://127.0.0.1:{port}/health");
    let deadline = Instant::now() + Duration::from_secs(120);
    loop {
        let healthy = client
            .get(&health_url)
            .send()
            .await
            .is_ok_and(|response| response.status() == reqwest::StatusCode::OK);
        {
            let mut process = llm.process.lock().unwrap_or_else(|err| err.into_inner());
            let server = process.server.as_mut().ok_or("本地大模型服务已停止")?;
            let exited = match &mut server.backend {
                ServerBackend::Child(child) => child
                    .try_wait()
                    .map_err(|_| "无法检查本地大模型的运行状态")?
                    .is_some(),
                ServerBackend::InProcess(handle) => handle.is_finished(),
            };
            if exited {
                return Err("本地大模型启动时意外退出".into());
            }
            if healthy {
                server.ready = true;
                return Ok(());
            }
        }
        if Instant::now() >= deadline {
            return Err("本地大模型启动时间过长，请重试".into());
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncBufReadExt, BufReader};

    #[tokio::test]
    async fn streams_full_response_to_first_range_and_checks_hash() {
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        let root = tempfile::tempdir().unwrap();
        let expected = b"GGUF fixture";
        let sha = hex::encode(Sha256::digest(expected));

        for (body, valid) in [(expected, true), (b"GGUF altered", false)] {
            let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
                .await
                .unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let server = tokio::spawn(async move {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut saw_range = false;
                let mut line = String::new();
                loop {
                    line.clear();
                    assert_ne!(socket.read_line(&mut line).await.unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    saw_range |= line.trim_end().eq_ignore_ascii_case("range: bytes=0-11");
                }
                assert!(saw_range);
                let headers = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                socket
                    .get_mut()
                    .write_all(headers.as_bytes())
                    .await
                    .unwrap();
                socket.get_mut().write_all(body).await.unwrap();
            });
            let result = Download {
                url: &url,
                size: expected.len() as u64,
                sha: &sha,
            }
            .fetch(&client, root.path(), "model", |_| {})
            .await;
            server.await.unwrap();
            if valid {
                let part = result.unwrap();
                assert_eq!(fs::read(&part).unwrap(), expected);
            } else {
                assert_eq!(result.unwrap_err(), "收到的文件未通过完整性检查");
            }
            assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
        }
    }

    #[test]
    fn reserves_a_different_port_when_preferred_port_is_occupied() {
        let occupied = TcpListener::bind(("127.0.0.1", PREFERRED_PORT));
        if let Err(err) = &occupied {
            assert_eq!(err.kind(), io::ErrorKind::AddrInUse);
        }
        let listener = reserve_local_port().expect("reserve fallback port");
        let addr = listener.local_addr().unwrap();
        assert!(addr.ip().is_loopback());
        assert_ne!(addr.port(), PREFERRED_PORT);
        assert_ne!(addr.port(), 0);
    }

    #[test]
    fn all_presets_have_valid_metadata_and_qwen4_flags() {
        for preset in PRESETS {
            let (repo, size, sha) = preset.download();
            assert!(!repo.is_empty() && repo.contains('/'));
            assert!(size > 100_000_000, "unexpected small size for {}", preset.id());
            assert_eq!(sha.len(), 64, "invalid sha256 len for {}", preset.id());
            assert!(sha.chars().all(|c| c.is_ascii_hexdigit()));
            assert!(preset.file().ends_with(".gguf"));
            let json = serde_json::to_string(&preset).unwrap();
            let roundtrip: LocalLlmPresetId = serde_json::from_str(&json).unwrap();
            assert!(roundtrip == preset);
        }
        assert!(LocalLlmPresetId::Qwen4_9b.is_qwen4());
        assert!(LocalLlmPresetId::Qwen4_35bLite.is_qwen4());
        assert!(!LocalLlmPresetId::Qwen4b.is_qwen4());
        assert!(!LocalLlmPresetId::Qwen9b.is_qwen4());
    }
}
