use std::{
    collections::HashMap,
    fs::File,
    io,
    path::Path,
    sync::Arc,
};

use candle_core::{quantized::gguf_file, Device, IndexOp, Tensor};
use candle_transformers::models::quantized_qwen3::ModelWeights;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    sync::Mutex as AsyncMutex,
    task::JoinHandle,
};

const MAX_NEW_TOKENS: usize = 768;

/// Pure-Rust GPT-2 / Qwen3 byte-level BPE tokenizer loaded directly from GGUF metadata.
/// Avoids C++ `esaxx-rs` cross-compilation issues on Android/iOS and requires no extra tokenizer.json.
pub struct GgufBpeTokenizer {
    id_to_token: Vec<String>,
    token_to_id: HashMap<String, u32>,
    special_tokens: Vec<(String, u32)>,
    merge_ranks: HashMap<(String, String), usize>,
    byte_to_char: [char; 256],
    char_to_byte: HashMap<char, u8>,
    eos_ids: Vec<u32>,
}

impl GgufBpeTokenizer {
    pub fn from_gguf(content: &gguf_file::Content) -> Result<Self, String> {
        let tokens_val = content
            .metadata
            .get("tokenizer.ggml.tokens")
            .ok_or("GGUF 模型缺少词表元数据 (tokenizer.ggml.tokens)")?;
        let raw_tokens = tokens_val
            .to_vec()
            .map_err(|e| format!("无法读取 GGUF 词表：{e}"))?;

        let mut id_to_token = Vec::with_capacity(raw_tokens.len());
        let mut token_to_id = HashMap::with_capacity(raw_tokens.len());
        let mut special_tokens = Vec::new();

        for (idx, val) in raw_tokens.iter().enumerate() {
            let tok = val
                .to_string()
                .map_err(|e| format!("词表条目无效：{e}"))?
                .to_owned();
            let id = idx as u32;
            if tok.starts_with("<|") && tok.ends_with("|>") {
                special_tokens.push((tok.clone(), id));
            }
            token_to_id.insert(tok.clone(), id);
            id_to_token.push(tok);
        }
        // Match longest special tokens first.
        special_tokens.sort_by(|a, b| b.0.len().cmp(&a.0.len()));

        let mut merge_ranks = HashMap::new();
        if let Some(merges_val) = content.metadata.get("tokenizer.ggml.merges") {
            if let Ok(raw_merges) = merges_val.to_vec() {
                merge_ranks.reserve(raw_merges.len());
                for (rank, val) in raw_merges.iter().enumerate() {
                    if let Ok(line) = val.to_string() {
                        if let Some((a, b)) = line.split_once(' ') {
                            merge_ranks.insert((a.to_owned(), b.to_owned()), rank);
                        }
                    }
                }
            }
        }

        let (byte_to_char, char_to_byte) = build_gpt2_byte_maps();

        let mut eos_ids = Vec::new();
        if let Some(eos) = content
            .metadata
            .get("tokenizer.ggml.eos_token_id")
            .and_then(|v| v.to_u32().ok())
        {
            eos_ids.push(eos);
        }
        for special in ["<|im_end|>", "<|endoftext|>"] {
            if let Some(&id) = token_to_id.get(special) {
                if !eos_ids.contains(&id) {
                    eos_ids.push(id);
                }
            }
        }

        Ok(Self {
            id_to_token,
            token_to_id,
            special_tokens,
            merge_ranks,
            byte_to_char,
            char_to_byte,
            eos_ids,
        })
    }

    pub fn encode(&self, text: &str) -> Vec<u32> {
        let mut out = Vec::new();
        let mut rest = text;
        while !rest.is_empty() {
            // Find earliest special token occurrence.
            let mut best: Option<(usize, usize, u32)> = None;
            for (tok, id) in &self.special_tokens {
                if let Some(pos) = rest.find(tok.as_str()) {
                    if best.is_none_or(|(bpos, blen, _)| pos < bpos || (pos == bpos && tok.len() > blen)) {
                        best = Some((pos, tok.len(), *id));
                    }
                }
            }
            match best {
                Some((pos, len, id)) => {
                    if pos > 0 {
                        self.encode_plain(&rest[..pos], &mut out);
                    }
                    out.push(id);
                    rest = &rest[pos + len..];
                }
                None => {
                    self.encode_plain(rest, &mut out);
                    break;
                }
            }
        }
        out
    }

    fn encode_plain(&self, text: &str, out: &mut Vec<u32>) {
        // Chunk on whitespace/punctuation boundaries so BPE merges match GPT-2/Qwen pre-tokenization.
        for piece in split_pretokens(text) {
            let mut symbols: Vec<String> = piece
                .as_bytes()
                .iter()
                .map(|&b| self.byte_to_char[b as usize].to_string())
                .collect();
            if symbols.len() > 1 {
                loop {
                    let mut best_rank = usize::MAX;
                    let mut best_idx = None;
                    for i in 0..symbols.len().saturating_sub(1) {
                        if let Some(&rank) =
                            self.merge_ranks.get(&(symbols[i].clone(), symbols[i + 1].clone()))
                        {
                            if rank < best_rank {
                                best_rank = rank;
                                best_idx = Some(i);
                            }
                        }
                    }
                    let Some(idx) = best_idx else {
                        break;
                    };
                    let merged = format!("{}{}", symbols[idx], symbols[idx + 1]);
                    symbols[idx] = merged;
                    symbols.remove(idx + 1);
                    if symbols.len() <= 1 {
                        break;
                    }
                }
            }
            for sym in symbols {
                if let Some(&id) = self.token_to_id.get(&sym) {
                    out.push(id);
                } else {
                    for ch in sym.chars() {
                        let single = ch.to_string();
                        if let Some(&id) = self.token_to_id.get(&single) {
                            out.push(id);
                        }
                    }
                }
            }
        }
    }

    pub fn decode(&self, ids: &[u32]) -> String {
        let mut bytes = Vec::with_capacity(ids.len() * 3);
        for &id in ids {
            if self.eos_ids.contains(&id) {
                continue;
            }
            let Some(tok) = self.id_to_token.get(id as usize) else {
                continue;
            };
            if tok.starts_with("<|") && tok.ends_with("|>") {
                continue;
            }
            for ch in tok.chars() {
                if let Some(&b) = self.char_to_byte.get(&ch) {
                    bytes.push(b);
                } else {
                    let mut buf = [0u8; 4];
                    bytes.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
                }
            }
        }
        String::from_utf8_lossy(&bytes).into_owned()
    }

    pub fn is_eos(&self, id: u32) -> bool {
        self.eos_ids.contains(&id)
    }
}

fn build_gpt2_byte_maps() -> ([char; 256], HashMap<char, u8>) {
    let mut bs: Vec<u8> = Vec::with_capacity(256);
    bs.extend(b'!'..=b'~');
    bs.extend(0xA1u8..=0xACu8);
    bs.extend(0xAEu8..=0xFFu8);
    let mut cs: Vec<u32> = bs.iter().map(|&b| b as u32).collect();
    let mut n = 0u32;
    for b in 0u8..=255u8 {
        if !bs.contains(&b) {
            bs.push(b);
            cs.push(256 + n);
            n += 1;
        }
    }
    let mut byte_to_char = ['\0'; 256];
    let mut char_to_byte = HashMap::with_capacity(256);
    for (b, c) in bs.into_iter().zip(cs.into_iter()) {
        let ch = char::from_u32(c).unwrap_or('\u{FFFD}');
        byte_to_char[b as usize] = ch;
        char_to_byte.insert(ch, b);
    }
    (byte_to_char, char_to_byte)
}

fn split_pretokens(text: &str) -> Vec<&str> {
    let mut pieces = Vec::new();
    let mut start = 0usize;
    let bytes = text.as_bytes();
    let mut chars = text.char_indices().peekable();
    while let Some((idx, ch)) = chars.next() {
        if ch == '\n' || ch == '\r' {
            if idx > start {
                pieces.push(&text[start..idx]);
            }
            let end = idx + ch.len_utf8();
            pieces.push(&text[idx..end]);
            start = end;
        } else if ch == ' ' && idx > start && bytes[idx - 1] != b' ' {
            pieces.push(&text[start..idx]);
            start = idx;
        } else if !ch.is_ascii() {
            // Split CJK/non-ASCII characters cleanly so BPE merges operate within word spans.
            if idx > start {
                let prev = &text[start..idx];
                if prev.chars().all(|c| c.is_ascii()) {
                    pieces.push(prev);
                    start = idx;
                }
            }
            if let Some(&(next_idx, next_ch)) = chars.peek() {
                if next_ch.is_ascii() {
                    pieces.push(&text[start..next_idx]);
                    start = next_idx;
                }
            }
        }
    }
    if start < text.len() {
        pieces.push(&text[start..]);
    }
    pieces
}

struct LoadedQwen3 {
    model: ModelWeights,
    tokenizer: GgufBpeTokenizer,
    model_id: String,
}

impl LoadedQwen3 {
    fn load(gguf_path: &Path, model_id: String) -> Result<Self, String> {
        let mut file = File::open(gguf_path)
            .map_err(|e| format!("无法打开本地模型文件：{} ({e})", gguf_path.display()))?;
        let content = gguf_file::Content::read(&mut file)
            .map_err(|e| format!("无法解析 GGUF 模型头：{e}"))?;
        let tokenizer = GgufBpeTokenizer::from_gguf(&content)?;
        let model = ModelWeights::from_gguf(content, &mut file, &Device::Cpu)
            .map_err(|e| format!("无法加载 Qwen3 模型权重：{e}"))?;
        Ok(Self {
            model,
            tokenizer,
            model_id,
        })
    }

    fn generate(&mut self, prompt: &str, max_tokens: usize) -> Result<String, String> {
        self.model.clear_kv_cache();
        let prompt_tokens = self.tokenizer.encode(prompt);
        if prompt_tokens.is_empty() {
            return Ok(String::new());
        }

        let limit = max_tokens.clamp(16, MAX_NEW_TOKENS);
        let mut generated: Vec<u32> = Vec::with_capacity(limit.min(256));

        let input = Tensor::new(prompt_tokens.as_slice(), &Device::Cpu)
            .and_then(|t| t.unsqueeze(0))
            .map_err(|e| format!("推理输入构建失败：{e}"))?;
        let logits = self
            .model
            .forward(&input, 0)
            .map_err(|e| format!("模型首轮推理失败：{e}"))?;
        let mut next_token = sample_greedy_with_penalty(&logits, &generated)?;
        let mut pos = prompt_tokens.len();

        for _ in 0..limit {
            if self.tokenizer.is_eos(next_token) {
                break;
            }
            generated.push(next_token);
            let step_input = Tensor::new(&[next_token], &Device::Cpu)
                .and_then(|t| t.unsqueeze(0))
                .map_err(|e| format!("推理步进张量失败：{e}"))?;
            let step_logits = self
                .model
                .forward(&step_input, pos)
                .map_err(|e| format!("模型生成失败：{e}"))?;
            pos += 1;
            next_token = sample_greedy_with_penalty(&step_logits, &generated)?;
        }

        self.model.clear_kv_cache();
        let decoded = self.tokenizer.decode(&generated);
        Ok(strip_think_blocks(&decoded))
    }
}

fn sample_greedy_with_penalty(logits: &Tensor, recent: &[u32]) -> Result<u32, String> {
    let last = match logits.dims().len() {
        3 => {
            let seq = logits.dim(1).map_err(|e| e.to_string())?;
            logits.i((0, seq.saturating_sub(1))).map_err(|e| e.to_string())?
        }
        2 => logits.i(0).map_err(|e| e.to_string())?,
        _ => logits.clone(),
    };
    let mut vals = last
        .to_dtype(candle_core::DType::F32)
        .and_then(|t| t.to_vec1::<f32>())
        .map_err(|e| format!("无法读取 logits：{e}"))?;

    // Gentle repetition penalty on the last 48 generated tokens to prevent loops.
    let window_start = recent.len().saturating_sub(48);
    for &tok in &recent[window_start..] {
        if let Some(v) = vals.get_mut(tok as usize) {
            if *v > 0.0 {
                *v /= 1.12;
            } else {
                *v *= 1.12;
            }
        }
    }

    let mut best_idx = 0usize;
    let mut best_val = f32::NEG_INFINITY;
    for (idx, &v) in vals.iter().enumerate() {
        if v > best_val {
            best_val = v;
            best_idx = idx;
        }
    }
    Ok(best_idx as u32)
}

#[derive(Deserialize)]
struct ChatCompletionReq {
    messages: Vec<ChatMsg>,
    #[serde(default)]
    max_tokens: Option<usize>,
}

#[derive(Deserialize)]
struct ChatMsg {
    role: String,
    content: Value,
}

fn extract_message_text(content: &Value) -> String {
    if let Some(s) = content.as_str() {
        return s.to_owned();
    }
    if let Some(arr) = content.as_array() {
        let mut out = String::new();
        for item in arr {
            if let Some(text) = item.get("text").and_then(Value::as_str) {
                if !out.is_empty() {
                    out.push('\n');
                }
                out.push_str(text);
            }
        }
        return out;
    }
    String::new()
}

pub fn format_qwen3_no_think_prompt(messages: &[(String, String)]) -> String {
    let mut prompt = String::new();
    for (role, text) in messages {
        prompt.push_str("<|im_start|>");
        prompt.push_str(role);
        prompt.push('\n');
        prompt.push_str(text);
        prompt.push_str("<|im_end|>\n");
    }
    // Prefill an empty <think></think> block so Qwen3 skips chain-of-thought and outputs translation immediately.
    prompt.push_str("<|im_start|>assistant\n<think>\n\n</think>\n");
    prompt
}

pub fn strip_think_blocks(raw: &str) -> String {
    let mut s = raw.trim().to_owned();
    while let Some(start) = s.find("<think>") {
        if let Some(end_rel) = s[start..].find("</think>") {
            let end = start + end_rel + "</think>".len();
            s.replace_range(start..end, "");
        } else {
            s.truncate(start);
            break;
        }
    }
    s.trim().to_owned()
}

/// Loads the Qwen3 GGUF model in-process on a blocking thread and spawns a lightweight
/// OpenAI-compatible HTTP/1.1 loopback server on `127.0.0.1:<port>`.
pub async fn spawn_inprocess_server(
    gguf_path: std::path::PathBuf,
    model_id: String,
    listener: std::net::TcpListener,
) -> Result<JoinHandle<()>, String> {
    let loaded = tokio::task::spawn_blocking(move || LoadedQwen3::load(&gguf_path, model_id))
        .await
        .map_err(|e| format!("模型加载任务异常：{e}"))??;

    listener
        .set_nonblocking(true)
        .map_err(|e| format!("无法配置本地推理端口：{e}"))?;
    let async_listener =
        TcpListener::from_std(listener).map_err(|e| format!("无法监听本地推理端口：{e}"))?;

    let engine = Arc::new(AsyncMutex::new(loaded));
    let handle = tokio::spawn(async move {
        loop {
            let Ok((socket, _)) = async_listener.accept().await else {
                break;
            };
            let engine = Arc::clone(&engine);
            tokio::spawn(async move {
                let _ = handle_http_connection(socket, engine).await;
            });
        }
    });
    Ok(handle)
}

async fn handle_http_connection(
    socket: tokio::net::TcpStream,
    engine: Arc<AsyncMutex<LoadedQwen3>>,
) -> io::Result<()> {
    let mut reader = BufReader::new(socket);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).await? == 0 {
        return Ok(());
    }
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("");

    let mut content_length = 0usize;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).await? == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some(val) = line.to_ascii_lowercase().strip_prefix("content-length:") {
            content_length = val.trim().parse().unwrap_or(0);
        }
    }

    let mut body = vec![0u8; content_length.min(4 * 1024 * 1024)];
    if !body.is_empty() {
        reader.read_exact(&mut body).await?;
    }

    let (status, payload) = match (method, path) {
        ("GET", "/health") => ("200 OK", json!({ "status": "ok" }).to_string()),
        ("GET", "/v1/models") => {
            let id = engine.lock().await.model_id.clone();
            ("200 OK", json!({ "object": "list", "data": [{ "id": id, "object": "model" }] }).to_string())
        }
        ("POST", "/v1/chat/completions") => {
            match serde_json::from_slice::<ChatCompletionReq>(&body) {
                Ok(req) => {
                    let msgs: Vec<(String, String)> = req
                        .messages
                        .iter()
                        .map(|m| (m.role.clone(), extract_message_text(&m.content)))
                        .collect();
                    let prompt = format_qwen3_no_think_prompt(&msgs);
                    let max_tokens = req.max_tokens.unwrap_or(512);
                    let engine_clone = Arc::clone(&engine);
                    let gen_res = tokio::task::spawn_blocking(move || {
                        let mut guard = engine_clone.blocking_lock();
                        let model_id = guard.model_id.clone();
                        let content = guard.generate(&prompt, max_tokens)?;
                        Ok::<(String, String), String>((model_id, content))
                    })
                    .await;
                    match gen_res {
                        Ok(Ok((model_id, content))) => (
                            "200 OK",
                            json!({
                                "id": "folio-local",
                                "object": "chat.completion",
                                "model": model_id,
                                "choices": [{
                                    "index": 0,
                                    "message": { "role": "assistant", "content": content },
                                    "finish_reason": "stop"
                                }]
                            })
                            .to_string(),
                        ),
                        Ok(Err(err)) => (
                            "500 Internal Server Error",
                            json!({ "error": { "message": err } }).to_string(),
                        ),
                        Err(err) => (
                            "500 Internal Server Error",
                            json!({ "error": { "message": err.to_string() } }).to_string(),
                        ),
                    }
                }
                Err(err) => (
                    "400 Bad Request",
                    json!({ "error": { "message": format!("Invalid request JSON: {err}") } })
                        .to_string(),
                ),
            }
        }
        _ => (
            "404 Not Found",
            json!({ "error": { "message": "Not found" } }).to_string(),
        ),
    };

    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
    reader.into_inner().write_all(response.as_bytes()).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_qwen3_no_think_prompt_and_strips_think_tags() {
        let prompt = format_qwen3_no_think_prompt(&[
            ("system".into(), "You are a translator.".into()),
            ("user".into(), "Hello world".into()),
        ]);
        assert!(prompt.contains("<|im_start|>system\nYou are a translator.<|im_end|>"));
        assert!(prompt.ends_with("<|im_start|>assistant\n<think>\n\n</think>\n"));
        assert_eq!(strip_think_blocks("<think>reasoning</think>\n你好世界"), "你好世界");
        assert_eq!(strip_think_blocks("你好世界"), "你好世界");
    }

    #[test]
    fn gpt2_byte_maps_bijection_is_complete() {
        let (b2c, c2b) = build_gpt2_byte_maps();
        assert_eq!(c2b.len(), 256);
        for b in 0u8..=255u8 {
            assert_eq!(c2b.get(&b2c[b as usize]), Some(&b));
        }
    }
}
