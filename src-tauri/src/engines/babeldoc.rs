use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    process::Command,
    time::timeout,
};
use tokio_util::sync::CancellationToken;

use crate::{
    cache::Cache,
    config::OAuthTokens,
    documents::pdf_composer::extract_pdf_segments,
    error::{AppError, Result},
    models::{AppConfig, BilingualSegment, EngineEnvironmentStatus, ProviderKind},
    providers::TranslationProviderClient,
    rate_limiter::GentleRateLimiter,
};

const INSTALL_HINT: &str = "uv tool install babeldoc";

fn portable_candidates(name: &str, app_data_dir: Option<&Path>) -> Vec<PathBuf> {
    let exe = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    let mut list = Vec::new();
    if let Some(dir) = app_data_dir {
        list.push(dir.join("tools").join("bin").join(&exe));
        list.push(dir.join("tools").join(&exe));
    }
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let home_path = PathBuf::from(home);
        list.push(home_path.join(".local").join("bin").join(&exe));
        list.push(home_path.join(".cargo").join("bin").join(&exe));
    }
    list
}

pub struct BabeldocRunResult {
    pub translated_mono_path: PathBuf,
    pub segments: Vec<BilingualSegment>,
}

pub struct BabeldocBridgeContext {
    pub config: AppConfig,
    pub tokens: Option<OAuthTokens>,
    pub provider: ProviderKind,
    pub model: String,
    pub cache: Arc<Cache>,
    pub rate_limiter: Arc<GentleRateLimiter>,
    pub provider_client: Arc<TranslationProviderClient>,
    pub translated: AtomicUsize,
    pub cache_hits: AtomicUsize,
    pub progress: Mutex<BabeldocProgress>,
    pub on_progress: Box<dyn Fn(f64, String, usize, usize) + Send + Sync>,
}

#[derive(Default)]
pub struct BabeldocProgress {
    percent: f64,
    stage: f64,
}

enum ProgressLine {
    Stage(f64, &'static str),
    Percent(f64),
}

impl BabeldocBridgeContext {
    fn report_progress(&self, update: ProgressLine) {
        let mut progress = self.progress.lock().unwrap_or_else(|err| err.into_inner());
        let message = match update {
            ProgressLine::Stage(percent, message) if percent > progress.stage => {
                progress.stage = percent;
                progress.percent = progress.percent.max(percent);
                message.to_owned()
            }
            ProgressLine::Percent(percent) if percent > progress.percent && percent < 99.0 => {
                progress.percent = percent;
                format!("BabelDOC 保版翻译 {percent:.0}%")
            }
            _ => return,
        };
        (self.on_progress)(
            progress.percent,
            message,
            self.translated.load(Ordering::Relaxed),
            self.cache_hits.load(Ordering::Relaxed),
        );
    }

    fn report_paragraph(&self, cached: bool) {
        let mut progress = self.progress.lock().unwrap_or_else(|err| err.into_inner());
        let translated = self.translated.fetch_add(1, Ordering::Relaxed) + 1;
        let hits = usize::from(cached);
        let cache_hits = self.cache_hits.fetch_add(hits, Ordering::Relaxed) + hits;
        progress.percent = progress.percent.max(30.0);
        (self.on_progress)(
            progress.percent,
            format!("BabelDOC 已完成 {translated} 段翻译（缓存命中 {cache_hits} 段）"),
            translated,
            cache_hits,
        );
    }
}

pub(super) fn find_bundled_babeldoc(resource_dir: Option<&Path>) -> Option<(PathBuf, PathBuf)> {
    let exe_name = if cfg!(windows) { "python.exe" } else { "python3" };
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(res) = resource_dir {
        roots.push(res.join("resources").join("babeldoc"));
        roots.push(res.join("babeldoc"));
    }
    if let Ok(cur_exe) = std::env::current_exe() {
        if let Some(dir) = cur_exe.parent() {
            roots.push(dir.join("resources").join("babeldoc"));
            roots.push(dir.join("babeldoc"));
        }
    }
    for root in roots {
        let py = root.join(exe_name);
        let script = root.join("run_babeldoc.py");
        if py.is_file() && script.is_file() {
            return Some((py, script));
        }
    }
    None
}

pub async fn detect_engines(
    custom_path: Option<&str>,
    app_data_dir: Option<&Path>,
    resource_dir: Option<&Path>,
) -> EngineEnvironmentStatus {
    if let Some((py, script)) = find_bundled_babeldoc(resource_dir) {
        let mut cmd = Command::new(&py);
        configure_no_window(&mut cmd);
        let version = match timeout(
            Duration::from_secs(6),
            cmd.kill_on_drop(true).arg(&script).arg("--version").output(),
        )
        .await
        {
            Ok(Ok(out)) if out.status.success() => {
                let s = String::from_utf8_lossy(&out.stdout);
                let v = s.lines().next().unwrap_or("0.8.1").trim().to_owned();
                format!("{v}（已内置）")
            }
            _ => "已内置".into(),
        };
        return EngineEnvironmentStatus {
            babeldoc_available: true,
            babeldoc_command: Some("内置 BabelDOC 引擎".into()),
            babeldoc_version: Some(version),
            uvx_available: true,
            python_available: true,
            hint: INSTALL_HINT.into(),
        };
    }

    let custom = custom_path.filter(|path| !path.is_empty()).map(Path::new);
    let (babeldoc, uvx, python) = tokio::join!(
        find_program("babeldoc", custom, app_data_dir),
        find_program("uvx", custom, app_data_dir),
        async {
            match find_program("python", custom, app_data_dir).await {
                Some(python) => Some(python),
                None => find_program("python3", custom, app_data_dir).await,
            }
        },
    );
    let (babeldoc_command, babeldoc_version) = match babeldoc {
        Some((path, version)) => (Some(path.to_string_lossy().into_owned()), Some(version)),
        None => (None, None),
    };
    EngineEnvironmentStatus {
        babeldoc_available: babeldoc_command.is_some(),
        babeldoc_command,
        babeldoc_version,
        uvx_available: uvx.is_some(),
        python_available: python.is_some(),
        hint: INSTALL_HINT.into(),
    }
}

pub(super) fn configure_no_window(command: &mut Command) {
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
}

async fn find_program(
    name: &str,
    custom: Option<&Path>,
    app_data_dir: Option<&Path>,
) -> Option<(PathBuf, String)> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(path) = custom {
        if path.is_dir() {
            candidates.push(path.join(format!("{name}{}", std::env::consts::EXE_SUFFIX)));
        } else if name == "babeldoc" {
            candidates.push(path.to_owned());
        }
    }
    for known in portable_candidates(name, app_data_dir) {
        if known.is_file() {
            candidates.push(known);
        }
    }
    candidates.push(PathBuf::from(name));

    for program in candidates {
        let mut cmd = Command::new(&program);
        configure_no_window(&mut cmd);
        let output = timeout(
            Duration::from_secs(6),
            cmd.kill_on_drop(true).arg("--version").output(),
        )
        .await;
        if let Ok(Ok(output)) = output {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let stderr = String::from_utf8_lossy(&output.stderr);
                let version = stdout
                    .lines()
                    .chain(stderr.lines())
                    .find(|line| !line.trim().is_empty())
                    .unwrap_or_default()
                    .trim()
                    .to_owned();
                return Some((program, version));
            }
        }
    }
    None
}

pub async fn install_babeldoc(
    app_data_dir: &Path,
    resource_dir: Option<&Path>,
) -> Result<EngineEnvironmentStatus> {
    if find_bundled_babeldoc(resource_dir).is_some() {
        return Ok(detect_engines(None, Some(app_data_dir), resource_dir).await);
    }
    let tools_dir = app_data_dir.join("tools");
    let bin_dir = tools_dir.join("bin");
    let uv_tools_dir = tools_dir.join("uv-tools");
    fs::create_dir_all(&bin_dir)?;
    fs::create_dir_all(&uv_tools_dir)?;

    let uv_path = match find_program("uv", None, Some(app_data_dir)).await {
        Some((path, _)) => path,
        None => {
            #[cfg(windows)]
            {
                let mut ps = Command::new("powershell.exe");
                configure_no_window(&mut ps);
                ps.args([
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    "$env:UV_UNMANAGED_INSTALL=$env:FOLIO_UV_DIR; irm https://astral.sh/uv/install.ps1 | iex",
                ])
                .env("FOLIO_UV_DIR", &bin_dir);
                let out = timeout(Duration::from_secs(120), ps.kill_on_drop(true).output())
                    .await
                    .map_err(|_| AppError::Document("安装独立运行环境超时，请检查网络后重试".into()))??;
                if !out.status.success() {
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    return Err(AppError::Document(format!("自动安装 uv 失败：{stderr}")));
                }
            }
            #[cfg(not(windows))]
            {
                let mut sh = Command::new("sh");
                sh.args(["-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"])
                    .env("UV_UNMANAGED_INSTALL", &bin_dir);
                let out = timeout(Duration::from_secs(120), sh.kill_on_drop(true).output())
                    .await
                    .map_err(|_| AppError::Document("安装独立运行环境超时，请检查网络后重试".into()))??;
                if !out.status.success() {
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    return Err(AppError::Document(format!("自动安装 uv 失败：{stderr}")));
                }
            }
            bin_dir.join(format!("uv{}", std::env::consts::EXE_SUFFIX))
        }
    };

    let mut install_cmd = Command::new(&uv_path);
    configure_no_window(&mut install_cmd);
    install_cmd
        .args(["tool", "install", "--force", "babeldoc"])
        .env("UV_TOOL_BIN_DIR", &bin_dir)
        .env("UV_TOOL_DIR", &uv_tools_dir);

    let out = timeout(Duration::from_secs(240), install_cmd.kill_on_drop(true).output())
        .await
        .map_err(|_| AppError::Document("安装 BabelDOC 超时，请稍后重试".into()))??;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Document(format!("BabelDOC 安装失败：{stderr}")));
    }

    Ok(detect_engines(None, Some(app_data_dir), resource_dir).await)
}

pub async fn translate_pdf_with_babeldoc(
    input_pdf: &Path,
    output_dir: &Path,
    app_data_dir: Option<&Path>,
    resource_dir: Option<&Path>,
    source_lang: &str,
    target_lang: &str,
    translate_images: bool,
    bridge_ctx: BabeldocBridgeContext,
) -> Result<BabeldocRunResult> {
    bridge_ctx.report_progress(ProgressLine::Stage(2.0, "正在启动 BabelDOC 原位保版引擎..."));
    let config = &bridge_ctx.config;
    let custom = config
        .babeldoc_path
        .as_deref()
        .filter(|path| !path.is_empty())
        .map(Path::new);

    let mut command = if let Some((py, script)) = find_bundled_babeldoc(resource_dir) {
        let mut command = Command::new(py);
        // The embedded Python's ._pth file makes it ignore PYTHON* variables.
        command.args(["-u", "-X", "utf8"]).arg(script);
        command
    } else if let Some((program, _)) = find_program("babeldoc", custom, app_data_dir).await {
        Command::new(program)
    } else if let Some((program, _)) = find_program("uvx", custom, app_data_dir).await {
        let mut command = Command::new(program);
        command.args(["--from", "babeldoc", "babeldoc"]);
        command
    } else {
        return Err(AppError::Document(format!(
            "BabelDOC is unavailable. Run {INSTALL_HINT}."
        )));
    };
    configure_no_window(&mut command);

    tokio::fs::create_dir_all(output_dir).await?;
    let run_dir = tempfile::tempdir_in(output_dir)?;
    let work_dir = run_dir.path().join("work");
    tokio::fs::create_dir_all(&work_dir).await?;

    let model = bridge_ctx.model.clone();
    let enable_cache = config.enable_cache;
    let qps = if bridge_ctx.provider == ProviderKind::LocalOpenai {
        10
    } else {
        config.rate_limit.max_concurrency.max(4)
    }.to_string();
    let workers = config.rate_limit.max_concurrency.clamp(1, 8).to_string();

    let bridge_ctx = Arc::new(bridge_ctx);
    let (bridge_url, bridge_cancel, bridge_handle) = start_openai_bridge(Arc::clone(&bridge_ctx)).await?;
    let _bridge_guard = bridge_cancel.clone().drop_guard();

    command
        .arg("--files")
        .arg(std::path::absolute(input_pdf)?)
        .arg("--output")
        .arg(run_dir.path())
        .arg("--working-dir")
        .arg(&work_dir)
        .args(["--no-dual", "--no-auto-extract-glossary"])
        .args(["--lang-out", target_lang])
        .args([
            "--openai",
            "--openai-model",
            &model,
            "--openai-base-url",
            &bridge_url,
            "--openai-api-key",
            "folio-local-bridge",
            "--no-send-temperature",
            "--qps",
            &qps,
            "--pool-max-workers",
            &workers,
        ])
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUTF8", "1")
        .env("PYTHONUNBUFFERED", "1")
        // Keep Rich's stage rows live when its output is piped.
        .env("TERM", "xterm")
        .env("TTY_COMPATIBLE", "1")
        .env("TTY_INTERACTIVE", "1")
        .env("FORCE_COLOR", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    if !source_lang.eq_ignore_ascii_case("auto") && !source_lang.trim().is_empty() {
        command.args(["--lang-in", source_lang]);
    }
    if !enable_cache {
        command.arg("--ignore-cache");
    }
    if translate_images {
        command.args(["--translate-table-text", "--ocr-mode", "auto"]);
    }

    let mut child = command.spawn()?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    let report = |update| bridge_ctx.report_progress(update);
    let wait_res = tokio::try_join!(
        read_progress(stdout, &report),
        read_progress(stderr, &report),
        child.wait(),
    );

    bridge_cancel.cancel();
    let _ = bridge_handle.await;

    let (out_tail, err_tail, status) = wait_res?;
    if !status.success() {
        let detail = err_tail
            .into_iter()
            .chain(out_tail)
            .rev()
            .find(|line| !line.trim().is_empty())
            .unwrap_or_else(|| format!("exit status {status}"));
        return Err(AppError::Document(format!("BabelDOC failed: {detail}")));
    }

    let input_pdf = input_pdf.to_owned();
    let output_dir = output_dir.to_owned();
    let result = tokio::task::spawn_blocking(move || {
        let mut mono_path = None;
        for entry in fs::read_dir(run_dir.path())? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if entry.file_type()?.is_file() && name.ends_with(".mono.pdf") {
                mono_path = Some(entry.path());
                break;
            }
        }
        // Fallback: if BabelDOC emitted a single non-dual PDF without `.mono.pdf` suffix
        if mono_path.is_none() {
            for entry in fs::read_dir(run_dir.path())? {
                let entry = entry?;
                let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if entry.file_type()?.is_file() && name.ends_with(".pdf") && !name.ends_with(".dual.pdf") {
                    mono_path = Some(entry.path());
                    break;
                }
            }
        }
        let mono_path = mono_path.ok_or_else(|| {
            AppError::Document("BabelDOC did not produce a translated PDF.".into())
        })?;
        let mut segments: BTreeMap<_, _> = extract_pdf_segments(&input_pdf)?
            .into_iter()
            .map(|segment| ((segment.page_index, segment.id.clone()), segment))
            .collect();
        for mut translated in extract_pdf_segments(&mono_path)? {
            let id = (translated.page_index, translated.id.clone());
            translated.target_text = std::mem::take(&mut translated.source_text);
            match segments.entry(id) {
                std::collections::btree_map::Entry::Occupied(mut entry) => {
                    entry.get_mut().target_text = translated.target_text;
                }
                std::collections::btree_map::Entry::Vacant(entry) => {
                    entry.insert(translated);
                }
            }
        }
        let translated_mono_path = output_dir.join(
            mono_path
                .file_name()
                .expect("directory entry has a filename"),
        );
        if translated_mono_path.exists() {
            let _ = fs::remove_file(&translated_mono_path);
        }
        fs::rename(mono_path, &translated_mono_path)?;
        Ok::<_, AppError>(BabeldocRunResult {
            translated_mono_path,
            segments: segments.into_values().collect(),
        })
    })
    .await??;
    bridge_ctx.report_progress(ProgressLine::Stage(99.0, "BabelDOC 原位保版翻译完成"));
    Ok(result)
}

async fn start_openai_bridge(
    ctx: Arc<BabeldocBridgeContext>,
) -> Result<(String, CancellationToken, tokio::task::JoinHandle<()>)> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let addr = listener.local_addr()?;
    let base_url = format!("http://{addr}/v1");
    let cancel = CancellationToken::new();
    let cancel_child = cancel.clone();

    let handle = tokio::spawn(async move {
        loop {
            tokio::select! {
                biased;
                _ = cancel_child.cancelled() => break,
                accepted = listener.accept() => {
                    let Ok((stream, _)) = accepted else { break };
                    let ctx = Arc::clone(&ctx);
                    let cancel = cancel_child.clone();
                    tokio::spawn(async move {
                        tokio::select! {
                            biased;
                            _ = cancel.cancelled() => {}
                            _ = handle_bridge_connection(stream, ctx) => {}
                        }
                    });
                }
            }
        }
    });

    Ok((base_url, cancel, handle))
}

async fn handle_bridge_connection(
    mut stream: TcpStream,
    ctx: Arc<BabeldocBridgeContext>,
) -> std::io::Result<()> {
    let body = match read_http_body(&mut stream).await {
        Ok(body) => body,
        Err(err) => {
            let _ = write_json_response(
                &mut stream,
                400,
                &json!({"error": {"message": err.to_string(), "type": "invalid_request_error"}}),
            )
            .await;
            return Ok(());
        }
    };

    let payload: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(err) => {
            let _ = write_json_response(
                &mut stream,
                400,
                &json!({"error": {"message": format!("Invalid JSON: {err}"), "type": "invalid_request_error"}}),
            )
            .await;
            return Ok(());
        }
    };

    let (instructions, user_text) = extract_messages(&payload);
    let result = run_bridged_completion(&ctx, &instructions, &user_text).await;
    match result {
        Ok((content, cached)) => {
            let response = json!({
                "id": format!("chatcmpl-folio-{}", uuid::Uuid::new_v4().simple()),
                "object": "chat.completion",
                "created": chrono::Utc::now().timestamp(),
                "model": ctx.model,
                "choices": [{
                    "index": 0,
                    "message": {
                        "role": "assistant",
                        "content": content,
                    },
                    "finish_reason": "stop",
                }],
                "usage": {
                    "prompt_tokens": 0,
                    "completion_tokens": 0,
                    "total_tokens": 0,
                }
            });
            write_json_response(&mut stream, 200, &response).await?;
            if !user_text.trim().is_empty() {
                ctx.report_paragraph(cached);
            }
            Ok(())
        }
        Err(err) => {
            let response = json!({
                "error": {
                    "message": err.to_string(),
                    "type": "server_error",
                }
            });
            write_json_response(&mut stream, 502, &response).await
        }
    }
}

async fn run_bridged_completion(
    ctx: &BabeldocBridgeContext,
    instructions: &str,
    user_text: &str,
) -> Result<(String, bool)> {
    if user_text.trim().is_empty() {
        return Ok((user_text.to_owned(), false));
    }
    let cache_key = if ctx.config.enable_cache {
        let prompt_hash = hex::encode(Sha256::digest(instructions.as_bytes()));
        let key = Cache::key(
            ctx.provider,
            &ctx.model,
            "babeldoc",
            &prompt_hash,
            user_text,
        )?;
        if let Some(hit) = ctx.cache.get_cached(&key)? {
            return Ok((hit, true));
        }
        Some(key)
    } else {
        None
    };

    let permit = if ctx.provider == ProviderKind::LocalOpenai {
        None
    } else {
        Some(ctx.rate_limiter.acquire().await?)
    };
    let (content, _) = ctx
        .provider_client
        .complete_chat_with_tokens(
            &ctx.config,
            ctx.tokens.as_ref(),
            ctx.provider,
            instructions,
            user_text,
        )
        .await?;
    drop(permit);

    if let Some(key) = cache_key {
        let _ = ctx.cache.put_cached(&key, &content);
    }
    Ok((content, false))
}

fn extract_messages(payload: &Value) -> (String, String) {
    let mut system_parts = Vec::new();
    let mut user_parts = Vec::new();
    if let Some(messages) = payload.get("messages").and_then(Value::as_array) {
        for msg in messages {
            let role = msg.get("role").and_then(Value::as_str).unwrap_or("user");
            let text = match msg.get("content") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Array(items)) => items
                    .iter()
                    .filter_map(|item| item.get("text").and_then(Value::as_str))
                    .collect::<Vec<_>>()
                    .join("\n"),
                _ => String::new(),
            };
            if text.is_empty() {
                continue;
            }
            if matches!(role, "system" | "developer") {
                system_parts.push(text);
            } else {
                user_parts.push(text);
            }
        }
    }
    let instructions = if system_parts.is_empty() {
        "You are a professional translator. Translate accurately while preserving all tags, placeholders, and formatting. Return only the translation.".to_owned()
    } else {
        system_parts.join("\n\n")
    };
    (instructions, user_parts.join("\n\n"))
}

async fn read_http_body(stream: &mut TcpStream) -> std::io::Result<Vec<u8>> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "EOF while reading HTTP headers",
            ));
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        if buf.len() > 1024 * 1024 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "HTTP headers too large",
            ));
        }
    };

    let headers_str = String::from_utf8_lossy(&buf[..header_end]);
    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;
    for line in headers_str.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse().ok();
            } else if k.eq_ignore_ascii_case("transfer-encoding")
                && v.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            }
        }
    }

    let mut body = buf.split_off(header_end);
    if is_chunked {
        return read_chunked_body(stream, body).await;
    }
    let target_len = content_length.unwrap_or(0);
    while body.len() < target_len {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(target_len);
    Ok(body)
}

async fn read_chunked_body(stream: &mut TcpStream, mut raw: Vec<u8>) -> std::io::Result<Vec<u8>> {
    let mut decoded = Vec::new();
    let mut cursor = 0usize;
    let mut tmp = [0u8; 4096];
    loop {
        let line_end = loop {
            if let Some(pos) = raw[cursor..].windows(2).position(|w| w == b"\r\n") {
                break cursor + pos;
            }
            let n = stream.read(&mut tmp).await?;
            if n == 0 {
                return Ok(decoded);
            }
            raw.extend_from_slice(&tmp[..n]);
        };
        let size_str = String::from_utf8_lossy(&raw[cursor..line_end]);
        let size_hex = size_str.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_hex, 16).unwrap_or(0);
        cursor = line_end + 2;
        if size == 0 {
            break;
        }
        while raw.len() < cursor + size + 2 {
            let n = stream.read(&mut tmp).await?;
            if n == 0 {
                break;
            }
            raw.extend_from_slice(&tmp[..n]);
        }
        let end = (cursor + size).min(raw.len());
        decoded.extend_from_slice(&raw[cursor..end]);
        cursor = (cursor + size + 2).min(raw.len());
    }
    Ok(decoded)
}

async fn write_json_response(
    stream: &mut TcpStream,
    status: u16,
    value: &Value,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        _ => "Bad Gateway",
    };
    let body = serde_json::to_vec(value).unwrap_or_default();
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes()).await?;
    stream.write_all(&body).await?;
    stream.flush().await
}

async fn read_progress(
    mut stream: impl AsyncRead + Unpin,
    on_progress: &(impl Fn(ProgressLine) + Sync),
) -> std::io::Result<Vec<String>> {
    let mut buffer = [0; 4096];
    let mut line = Vec::new();
    let mut tail = Vec::new();
    let mut report = |line: &[u8]| {
        let text = String::from_utf8_lossy(line).trim().to_owned();
        if !text.is_empty() {
            if tail.len() >= 12 {
                tail.remove(0);
            }
            tail.push(text.clone());
            if let Some(update) = progress_line(&text) {
                on_progress(update);
            }
        }
    };
    loop {
        let count = stream.read(&mut buffer).await?;
        if count == 0 {
            report(&line);
            return Ok(tail);
        }
        for &byte in &buffer[..count] {
            if matches!(byte, b'\r' | b'\n') {
                report(&line);
                line.clear();
            } else {
                line.push(byte);
            }
        }
    }
}

fn progress_line(line: &str) -> Option<ProgressLine> {
    let mut parts = line.split("\x1b[");
    let mut text = parts.next()?.to_ascii_lowercase();
    for part in parts {
        if let Some((_, rest)) = part.split_once(|ch| ('@'..='~').contains(&ch)) {
            text.push_str(&rest.to_ascii_lowercase());
        }
    }
    let contains = |terms: &[&str]| terms.iter().any(|term| text.contains(term));
    let stage = if contains(&["loading onnx", "loading model", "loading layout model"]) {
        (5.0, "BabelDOC 正在加载版面识别模型...")
    } else if contains(&["downloading", "download model", "download assets"]) {
        (8.0, "BabelDOC 正在下载模型或字体资源...")
    } else if contains(&[
        "start to translate", "parse pdf", "parse page layout", "parsing layout",
        "parse paragraphs", "layout analysis", "detectscannedfile",
    ]) {
        (15.0, "BabelDOC 正在解析 PDF 版面...")
    } else if contains(&["translate paragraphs", "translating"]) {
        (30.0, "BabelDOC 正在翻译段落...")
    } else if contains(&["typeset", "generate drawing instructions", "save pdf", "subsetting"]) {
        (88.0, "BabelDOC 正在排版并生成 PDF...")
    } else {
        let (prefix, _) = text.split_once('%')?;
        let percent = prefix
            .trim_end()
            .rsplit(|ch: char| !(ch.is_ascii_digit() || ch == '.'))
            .next()?
            .parse()
            .ok()?;
        return Some(ProgressLine::Percent(percent));
    };
    Some(ProgressLine::Stage(stage.0, stage.1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn emits_stage_messages_before_the_pipe_closes_without_percentages() {
        let (mut writer, reader) = tokio::io::duplex(1024);
        let (sender, mut updates) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(async move {
            read_progress(reader, &|update| sender.send(update).unwrap()).await
        });
        for (line, expected) in [
            ("INFO Loading ONNX model...\n", "加载"),
            ("INFO Downloading fonts\r", "下载"),
            ("\x1b[32mParse Page Layout 1/3\x1b[0m\r", "解析"),
            ("Translate Paragraphs 0/3\n", "翻译"),
            ("Typesetting 0/3\n", "排版"),
        ] {
            writer.write_all(line.as_bytes()).await.unwrap();
            let update = timeout(Duration::from_secs(1), updates.recv()).await.unwrap();
            assert!(matches!(update, Some(ProgressLine::Stage(_, message)) if message.contains(expected)));
        }
        drop(writer);
        assert_eq!(task.await.unwrap().unwrap().len(), 5);
    }
}
