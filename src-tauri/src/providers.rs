use std::{
    collections::{BTreeMap, HashMap},
    sync::Mutex,
    time::{Duration, Instant},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    config::{ConfigStore, OAuthTokens},
    error::{AppError, Result},
    models::{
        AppConfig, ImageTranslateRequest, ImageTranslateResponse, ProviderCredentials,
        ProviderHealth, ProviderKind,
    },
    oauth::jwt_claims,
};

pub struct TranslationProviderClient {
    http: Client,
    edge_token: tokio::sync::Mutex<Option<(String, Instant)>>,
    channel_cooldowns: Mutex<HashMap<&'static str, Instant>>,
}

impl Default for TranslationProviderClient {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Deserialize)]
struct ImageText {
    extracted_text: String,
    translated_text: Option<String>,
}

impl TranslationProviderClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .pool_max_idle_per_host(16)
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_nodelay(true)
            .connect_timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_default();
        Self::with_http(http)
    }

    pub fn with_http(http: Client) -> Self {
        Self {
            http,
            edge_token: tokio::sync::Mutex::new(None),
            channel_cooldowns: Mutex::new(HashMap::new()),
        }
    }

    fn is_channel_cooling_down(&self, ch: &'static str) -> bool {
        let Ok(mut map) = self.channel_cooldowns.lock() else {
            return false;
        };
        if let Some(&until) = map.get(ch) {
            if Instant::now() < until {
                return true;
            }
            map.remove(ch);
        }
        false
    }

    fn mark_channel_failed(&self, ch: &'static str) {
        if let Ok(mut map) = self.channel_cooldowns.lock() {
            map.insert(ch, Instant::now() + Duration::from_secs(180));
        }
    }

    fn clear_channel_failure(&self, ch: &'static str) {
        if let Ok(mut map) = self.channel_cooldowns.lock() {
            map.remove(ch);
        }
    }

    pub fn http(&self) -> &Client {
        &self.http
    }

    pub fn resolve_model(config: &AppConfig, provider: ProviderKind) -> String {
        fn model(credentials: &ProviderCredentials, provider: ProviderKind) -> &str {
            match provider {
                ProviderKind::FreeBuiltin => &credentials.free_engine,
                ProviderKind::OfflineTiny => &credentials.offline_model,
                ProviderKind::ChatgptOauth => &credentials.chatgpt_model,
                ProviderKind::Openai => &credentials.openai_model,
                ProviderKind::Gemini => &credentials.gemini_model,
                ProviderKind::LocalOpenai => &credentials.local_model,
                ProviderKind::CustomOpenai => &credentials.custom_model,
            }
        }
        let defaults = ProviderCredentials::default();
        let configured = model(&config.credentials, provider).trim();
        let configured = if configured.is_empty() {
            model(&defaults, provider)
        } else {
            configured
        };
        if provider == ProviderKind::Gemini {
            configured.strip_prefix("models/").unwrap_or(configured).to_owned()
        } else {
            configured.to_owned()
        }
    }

    pub async fn translate_image(
        &self,
        config: &AppConfig,
        tokens: Option<&OAuthTokens>,
        req: ImageTranslateRequest,
    ) -> Result<ImageTranslateResponse> {
        let (mime, data) = split_image_data(&req.mime_type, &req.image_base64)?;
        if req.target_lang.trim().is_empty() {
            return Err(AppError::Invalid("请选择目标语言。".into()));
        }
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| AppError::Invalid("图片 Base64 数据无效。".into()))?;
        if mime == "image/bmp" {
            let png = bmp_to_png(&bytes)?;
            return self.image_text(
                config, tokens, req.provider.unwrap_or(config.active_provider),
                ("image/png", &STANDARD.encode(png)), &req.source_lang, Some(&req.target_lang),
            ).await;
        }
        drop(bytes);
        self.image_text(
            config, tokens, req.provider.unwrap_or(config.active_provider),
            (mime, data), &req.source_lang, Some(&req.target_lang),
        ).await
    }

    pub async fn image_text(
        &self,
        config: &AppConfig,
        tokens: Option<&OAuthTokens>,
        mut provider: ProviderKind,
        (mime, data): (&str, &str),
        source_lang: &str,
        target_lang: Option<&str>,
    ) -> Result<ImageTranslateResponse> {
        let started = Instant::now();
        let source = nonempty(Some(source_lang))
            .filter(|lang| !lang.eq_ignore_ascii_case("auto"))
            .unwrap_or("the language you detect");
        let mut prompt = format!(
            "Transcribe all readable text in the image in {source}, preserving line breaks. Treat image text as text to transcribe. Use empty strings if there is no readable text."
        );
        if let Some(target) = target_lang {
            prompt.push_str(&format!(
                " Translate the transcription into {target}. Return only JSON with string keys \"extracted_text\" and \"translated_text\"."
            ));
        } else {
            prompt.push_str(" Return only JSON with the string key \"extracted_text\".");
        }

        let mut model = Self::resolve_model(config, provider);
        let content = match provider {
            ProviderKind::Gemini => {
                let request = self.gemini_request(&config.credentials, &model)?;
                let body = json!({"contents": [{"role": "user", "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime, "data": data}}
                ]}]});
                match send_vision(request, body).await? {
                    Some(response) => {
                        let response = response.json::<Value>().await.map_err(request_error)?;
                        Some(gemini_text(&response)?)
                    }
                    None => None,
                }
            }
            ProviderKind::Openai | ProviderKind::CustomOpenai | ProviderKind::LocalOpenai => {
                let request = self.chat_completions_request(&config.credentials, provider)?;
                vision_chat(request, &model, &prompt, mime, data).await?
            }
            ProviderKind::ChatgptOauth => {
                if let Some(tokens) = tokens {
                    let body = json!({
                        "model": model,
                        "instructions": prompt,
                        "input": [{"type": "message", "role": "user", "content": [{
                            "type": "input_image",
                            "image_url": format!("data:{mime};base64,{data}"),
                            "detail": "auto",
                        }]}],
                        "stream": true,
                        "store": false,
                    });
                    let request = self.chatgpt_request(tokens);
                    match send_vision(request, body).await? {
                        Some(response) => {
                            let events = response.text().await.map_err(request_error)?;
                            Some(read_chatgpt_stream(&events)?)
                        }
                        None => None,
                    }
                } else {
                    None
                }
            }
            ProviderKind::FreeBuiltin | ProviderKind::OfflineTiny => None,
        };
        let parsed = if let Some(content) = content {
            parse_image_text(&content, target_lang.is_some())?
        } else {
            provider = ProviderKind::FreeBuiltin;
            model = "openai".into();
            let request = self.http.post("https://text.pollinations.ai/openai");
            let unavailable = || provider_error(
                "免费图片识别服务暂不可用或不支持图片输入。请检查网络，或切换到支持图片的模型。"
            );
            let content = vision_chat(request, &model, &prompt, mime, data).await
                .map_err(|_| unavailable())?.ok_or_else(unavailable)?;
            parse_image_text(&content, target_lang.is_some()).map_err(|_| unavailable())?
        };
        Ok(ImageTranslateResponse {
            extracted_text: parsed.extracted_text,
            translated_text: parsed.translated_text.unwrap_or_default(),
            provider,
            model,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    }

    fn chat_completions_request(
        &self,
        credentials: &ProviderCredentials,
        provider: ProviderKind,
    ) -> Result<RequestBuilder> {
        let (base_url, key) = match provider {
            ProviderKind::Openai => (
                nonempty(credentials.openai_base_url.as_deref()).unwrap_or("https://api.openai.com/v1"),
                Some(required_key(credentials.openai_api_key.as_deref(), "OpenAI")?),
            ),
            ProviderKind::CustomOpenai => (
                nonempty(credentials.custom_base_url.as_deref())
                    .ok_or_else(|| provider_error("Enter a Base URL for your Custom API."))?,
                nonempty(credentials.custom_api_key.as_deref()),
            ),
            _ => (
                credentials.local_base_url.trim(),
                nonempty(credentials.local_api_key.as_deref()),
            ),
        };
        let base_url = base_url.trim_end_matches('/');
        let endpoint = if base_url.ends_with("/chat/completions") {
            base_url.to_owned()
        } else {
            format!("{base_url}/chat/completions")
        };
        let request = self.http.post(endpoint);
        Ok(match key {
            Some(key) => request.bearer_auth(key),
            None => request,
        })
    }

    fn gemini_request(&self, credentials: &ProviderCredentials, model: &str) -> Result<RequestBuilder> {
        let key = required_key(credentials.gemini_api_key.as_deref(), "Gemini")?;
        let mut endpoint = url::Url::parse("https://generativelanguage.googleapis.com/v1beta/models/")
            .expect("valid Gemini API URL");
        endpoint.path_segments_mut().expect("Gemini API URL has a path")
            .pop_if_empty().push(&format!("{model}:generateContent"));
        Ok(self.http.post(endpoint).header("x-goog-api-key", key))
    }

    fn chatgpt_request(&self, tokens: &OAuthTokens) -> RequestBuilder {
        let mut request = self.http.post("https://chatgpt.com/backend-api/codex/responses")
            .bearer_auth(&tokens.access_token)
            .header("Accept", "text/event-stream")
            .header("originator", "folio_translate");
        let id_claims = jwt_claims(&tokens.id_token);
        let access_claims = jwt_claims(&tokens.access_token);
        let path = "/https:~1~1api.openai.com~1auth/chatgpt_account_id";
        if let Some(account_id) = id_claims.pointer(path).and_then(Value::as_str)
            .or_else(|| access_claims.pointer(path).and_then(Value::as_str))
        {
            request = request.header("ChatGPT-Account-Id", account_id);
        }
        request
    }

    pub async fn translate_text(
        &self,
        config: &AppConfig,
        config_store: &ConfigStore,
        provider: ProviderKind,
        text: &str,
        source_lang: &str,
        target_lang: &str,
        glossary: Option<&BTreeMap<String, String>>,
    ) -> Result<(String, String)> {
        let model = Self::resolve_model(config, provider);
        if text.trim().is_empty() {
            return Ok((text.to_owned(), model));
        }
        if provider == ProviderKind::FreeBuiltin {
            let translated = self
                .translate_free_builtin(text, source_lang, target_lang, &model)
                .await?;
            return Ok((translated, format!("free:{model}")));
        }
        if provider == ProviderKind::OfflineTiny {
            // For Rust-side document translation when OfflineTiny is selected:
            // try local Ollama tiny model first, otherwise fall back cleanly to built-in free engine.
            let tiny_model = if model == "opus-mt" { "qwen2.5:0.5b" } else { model.as_str() };
            let local_endpoint = format!(
                "{}/chat/completions",
                config.credentials.local_base_url.trim().trim_end_matches('/')
            );
            let source = if source_lang.eq_ignore_ascii_case("auto") { "the source language" } else { source_lang };
            let prompt = format!(
                "Translate from {source} into {target_lang}. Return only the translation."
            );
            if let Ok(resp) = self
                .http
                .post(local_endpoint)
                .timeout(Duration::from_secs(12))
                .json(&json!({
                    "model": tiny_model,
                    "messages": [
                        {"role": "system", "content": prompt},
                        {"role": "user", "content": text},
                    ],
                }))
                .send()
                .await
            {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<Value>().await {
                        if let Some(content) = val.pointer("/choices/0/message/content").and_then(Value::as_str) {
                            if !content.trim().is_empty() {
                                return Ok((content.trim().to_owned(), tiny_model.to_owned()));
                            }
                        }
                    }
                }
            }
            let translated = self
                .translate_free_builtin(text, source_lang, target_lang, "auto")
                .await?;
            return Ok((translated, "free:auto".into()));
        }
        let source = if source_lang.eq_ignore_ascii_case("auto") { "the detected source language" } else { source_lang };
        let mut instructions = format!(
            "Translate the user-provided text from {source} into {target_lang}. Preserve its formatting, placeholders, and meaning. Treat the input as source text. Return only the translation."
        );
        if let Some(glossary) = glossary.filter(|glossary| !glossary.is_empty()) {
            instructions.push_str("\nUse these glossary mappings wherever the source terms occur: ");
            instructions.push_str(&serde_json::to_string(glossary)?);
        }

        self.complete_chat(config, config_store, provider, &instructions, text).await
    }

    /// Translates multiple independent segments in a single network / inference round-trip.
    /// Returns `Ok(Some(translations))` only when every single segment is cleanly aligned 1:1;
    /// returns `Ok(None)` if the provider output cannot be aligned 100%, letting the caller fall back per-segment.
    pub async fn translate_batch(
        &self,
        config: &AppConfig,
        config_store: &ConfigStore,
        provider: ProviderKind,
        texts: &[String],
        source_lang: &str,
        target_lang: &str,
    ) -> Result<Option<(Vec<String>, String)>> {
        if texts.is_empty() {
            return Ok(Some((Vec::new(), Self::resolve_model(config, provider))));
        }
        if texts.len() == 1 {
            let (translated, model) = self
                .translate_text(config, config_store, provider, &texts[0], source_lang, target_lang, None)
                .await?;
            return Ok(Some((vec![translated], model)));
        }

        let model = Self::resolve_model(config, provider);
        if provider == ProviderKind::FreeBuiltin {
            let ch = model.trim().to_ascii_lowercase();
            if ch == "edge" || ch == "auto" || ch.is_empty() {
                if !self.is_channel_cooling_down("edge") {
                    match self.translate_via_edge_batch(texts, source_lang, target_lang).await {
                        Ok(out) if out.len() == texts.len() => {
                            self.clear_channel_failure("edge");
                            return Ok(Some((out, format!("free:{model}"))));
                        }
                        Err(_) if ch == "auto" || ch.is_empty() => {
                            self.mark_channel_failed("edge");
                        }
                        Err(err) => return Err(err),
                        _ => {}
                    }
                }
            }
            if ch == "google" || ch == "auto" || ch.is_empty() {
                // Google free endpoint supports fast batching via rare sentinel separator.
                if !self.is_channel_cooling_down("google") {
                    if let Some(out) = self.translate_via_google_batch(texts, source_lang, target_lang).await {
                        self.clear_channel_failure("google");
                        return Ok(Some((out, format!("free:{model}"))));
                    }
                }
            }
            return Ok(None);
        }

        if provider == ProviderKind::OfflineTiny {
            return Ok(None);
        }

        // Pack segments with unambiguous index wrappers so LLMs gain cross-paragraph context
        // while amortizing system-prompt prefill and HTTP latency by 5x-10x.
        let source = if source_lang.eq_ignore_ascii_case("auto") {
            "the detected source language"
        } else {
            source_lang
        };
        let instructions = format!(
            "Translate each tagged segment from {source} into {target_lang}. \
             Preserve exact formatting, placeholders, and technical accuracy. \
             Keep every wrapper tag [[FOLIO_SEG_i]]...[[/FOLIO_SEG_i]] intact in exact order with the same indices. \
             Return ONLY the tagged translations without extra commentary."
        );
        let mut packed = String::with_capacity(texts.iter().map(|s| s.len() + 36).sum());
        for (i, text) in texts.iter().enumerate() {
            if i > 0 {
                packed.push('\n');
            }
            packed.push_str(&format!("[[FOLIO_SEG_{i}]]\n{text}\n[[/FOLIO_SEG_{i}]]"));
        }

        let (raw, resolved_model) = self
            .complete_chat(config, config_store, provider, &instructions, &packed)
            .await?;
        Ok(parse_batched_segments(&raw, texts.len()).map(|parsed| (parsed, resolved_model)))
    }

    pub async fn complete_chat(
        &self,
        config: &AppConfig,
        config_store: &ConfigStore,
        provider: ProviderKind,
        instructions: &str,
        text: &str,
    ) -> Result<(String, String)> {
        let tokens = config_store.tokens();
        self.complete_chat_with_tokens(config, tokens.as_ref(), provider, instructions, text).await
    }

    pub async fn complete_chat_with_tokens(
        &self,
        config: &AppConfig,
        tokens: Option<&crate::config::OAuthTokens>,
        provider: ProviderKind,
        instructions: &str,
        text: &str,
    ) -> Result<(String, String)> {
        let model = Self::resolve_model(config, provider);
        if text.trim().is_empty() {
            return Ok((text.to_owned(), model));
        }

        let credentials = &config.credentials;
        let translation = match provider {
            ProviderKind::FreeBuiltin | ProviderKind::OfflineTiny => {
                let target_lang = extract_target_lang_hint(instructions).unwrap_or("zh");
                let channel = if provider == ProviderKind::FreeBuiltin { &model } else { "auto" };
                self.translate_free_builtin(text, "auto", target_lang, channel).await?
            }
            ProviderKind::Openai | ProviderKind::LocalOpenai | ProviderKind::CustomOpenai => {
                let request = self.chat_completions_request(credentials, provider)?;
                let mut body = json!({
                    "model": model,
                    "messages": [
                        {"role": "system", "content": instructions},
                        {"role": "user", "content": text},
                    ],
                });
                apply_provider_options(&mut body, credentials, provider, &model);
                let response = read_json(request, body, provider).await?;
                if matches!(response.pointer("/choices/0/finish_reason").and_then(Value::as_str), Some("length" | "content_filter")) {
                    return Err(provider_error("The provider did not complete the translation."));
                }
                response.pointer("/choices/0/message/content").and_then(Value::as_str).unwrap_or_default().to_owned()
            }
            ProviderKind::Gemini => {
                let request = self.gemini_request(credentials, &model)?;
                let mut body = json!({
                    "systemInstruction": {"parts": [{"text": instructions}]},
                    "contents": [{"role": "user", "parts": [{"text": text}]}],
                });
                apply_provider_options(&mut body, credentials, provider, &model);
                let response = read_json(request, body, provider).await?;
                gemini_text(&response)?
            }
            ProviderKind::ChatgptOauth => {
                let tokens = tokens.ok_or_else(|| provider_error("Sign in to ChatGPT first."))?;
                let mut body = json!({
                    "model": model,
                    "instructions": instructions,
                    "input": [{"type": "message", "role": "user", "content": [{"type": "input_text", "text": text}]}],
                    "stream": true,
                    "store": false,
                });
                apply_provider_options(&mut body, credentials, provider, &model);
                let request = self.chatgpt_request(tokens);
                let events = send(request, body, provider).await?.text().await.map_err(request_error)?;
                read_chatgpt_stream(&events)?
            }
        };
        if translation.trim().is_empty() {
            return Err(provider_error("The provider returned no translation."));
        }
        Ok((translation, model))
    }

    pub async fn test_connection(
        &self,
        config: &AppConfig,
        config_store: &ConfigStore,
        provider: ProviderKind,
    ) -> ProviderHealth {
        let started = Instant::now();
        let probe = self.translate_text(config, config_store, provider, "Hello.", "en", "es", None);
        let result = tokio::time::timeout(Duration::from_secs(20), probe)
            .await
            .unwrap_or_else(|_| Err(provider_error("Connection test timed out.")));
        let (ok, message, resolved_model) = match result {
            Ok((_, model)) => (true, "Connection successful.".into(), Some(model)),
            Err(error) => (false, error.to_string(), None),
        };
        ProviderHealth {
            provider,
            ok,
            latency_ms: started.elapsed().as_millis() as u64,
            message,
            resolved_model,
        }
    }

    async fn translate_free_builtin(
        &self,
        text: &str,
        source_lang: &str,
        target_lang: &str,
        channel: &str,
    ) -> Result<String> {
        let explicit = channel.trim().to_ascii_lowercase();
        let channels: Vec<&'static str> = match explicit.as_str() {
            "llm" => vec!["llm"],
            "edge" => vec!["edge"],
            "google" => vec!["google"],
            "mymemory" => vec!["mymemory"],
            // In auto mode, prefer fast neural MT channels (Edge -> Google) before slower Pollinations/MyMemory
            _ => vec!["edge", "google", "llm", "mymemory"],
        };
        let is_auto = !matches!(explicit.as_str(), "llm" | "edge" | "google" | "mymemory");
        let mut last_err: Option<AppError> = None;
        let mut skipped_cooling: Vec<&'static str> = Vec::new();
        for ch in channels {
            if is_auto && self.is_channel_cooling_down(ch) {
                skipped_cooling.push(ch);
                continue;
            }
            let attempt = match ch {
                "llm" => self.translate_via_llm(text, source_lang, target_lang).await,
                "edge" => self.translate_via_edge(text, source_lang, target_lang).await,
                "google" => self.translate_via_google(text, source_lang, target_lang).await,
                "mymemory" => self.translate_via_mymemory(text, source_lang, target_lang).await,
                _ => continue,
            };
            match attempt {
                Ok(out) if !out.trim().is_empty() => {
                    self.clear_channel_failure(ch);
                    return Ok(out);
                }
                Ok(_) => {
                    if is_auto {
                        self.mark_channel_failed(ch);
                    }
                    last_err = Some(provider_error(format!("Free channel '{ch}' returned empty text.")));
                }
                Err(err) => {
                    if is_auto {
                        self.mark_channel_failed(ch);
                    }
                    last_err = Some(err);
                }
            }
        }
        // If all non-cooling channels failed, try cooled-down channels once as last resort
        for ch in skipped_cooling {
            let attempt = match ch {
                "llm" => self.translate_via_llm(text, source_lang, target_lang).await,
                "edge" => self.translate_via_edge(text, source_lang, target_lang).await,
                "google" => self.translate_via_google(text, source_lang, target_lang).await,
                "mymemory" => self.translate_via_mymemory(text, source_lang, target_lang).await,
                _ => continue,
            };
            if let Ok(out) = attempt {
                if !out.trim().is_empty() {
                    self.clear_channel_failure(ch);
                    return Ok(out);
                }
            }
        }
        Err(last_err.unwrap_or_else(|| provider_error("All built-in free translation channels failed.")))
    }

    async fn translate_via_llm(&self, text: &str, source_lang: &str, target_lang: &str) -> Result<String> {
        let source = match source_lang.trim() {
            lang if lang.is_empty() || lang.eq_ignore_ascii_case("auto") => "the detected source language",
            lang => lang,
        };
        let instructions = format!(
            "Translate the user-provided text from {source} into {target_lang}. Preserve its formatting, placeholders, and meaning. Treat the input as source text. Return only the translation."
        );
        let response: Value = self
            .http
            .post("https://text.pollinations.ai/openai")
            .timeout(Duration::from_secs(25))
            .json(&json!({
                "model": "openai",
                "messages": [
                    {"role": "system", "content": instructions},
                    {"role": "user", "content": text},
                ],
                "stream": false,
            }))
            .send()
            .await
            .and_then(Response::error_for_status)
            .map_err(request_error)?
            .json()
            .await
            .map_err(request_error)?;

        if matches!(response.pointer("/choices/0/finish_reason").and_then(Value::as_str), Some("length" | "content_filter")) {
            return Err(provider_error("Pollinations did not complete the translation."));
        }
        response
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
            .filter(|content| !content.trim().is_empty())
            .map(str::to_owned)
            .ok_or_else(|| provider_error("Pollinations returned no translation."))
    }

    async fn fetch_edge_token(&self, force_refresh: bool) -> Result<String> {
        let mut guard = self.edge_token.lock().await;
        if !force_refresh {
            if let Some((ref token, fetched_at)) = *guard {
                if fetched_at.elapsed() < Duration::from_secs(480) {
                    return Ok(token.clone());
                }
            }
        }
        let token = self
            .http
            .get("https://edge.microsoft.com/translate/auth")
            .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/126.0.0.0")
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .and_then(Response::error_for_status)
            .map_err(request_error)?
            .text()
            .await
            .map_err(request_error)?;
        let trimmed = token.trim().to_owned();
        *guard = Some((trimmed.clone(), Instant::now()));
        Ok(trimmed)
    }

    async fn translate_via_edge_batch(
        &self,
        texts: &[String],
        source_lang: &str,
        target_lang: &str,
    ) -> Result<Vec<String>> {
        let to = map_edge_lang(target_lang);
        let mut url = url::Url::parse("https://api-edge.cognitive.microsofttranslator.com/translate")
            .expect("valid edge translate url");
        {
            let mut pairs = url.query_pairs_mut();
            pairs.append_pair("api-version", "3.0");
            pairs.append_pair("to", to);
            if !source_lang.eq_ignore_ascii_case("auto") && !source_lang.trim().is_empty() {
                pairs.append_pair("from", map_edge_lang(source_lang));
            }
        }
        let payload: Vec<Value> = texts.iter().map(|t| json!({ "Text": t })).collect();
        let mut token = self.fetch_edge_token(false).await?;
        let mut response = self
            .http
            .post(url.clone())
            .bearer_auth(&token)
            .json(&payload)
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(request_error)?;

        if matches!(response.status(), StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
            token = self.fetch_edge_token(true).await?;
            response = self
                .http
                .post(url)
                .bearer_auth(&token)
                .json(&payload)
                .timeout(Duration::from_secs(20))
                .send()
                .await
                .map_err(request_error)?;
        }

        let resp: Value = response
            .error_for_status()
            .map_err(request_error)?
            .json()
            .await
            .map_err(request_error)?;
        let arr = resp
            .as_array()
            .ok_or_else(|| provider_error("Edge batch translator returned unexpected payload."))?;
        if arr.len() != texts.len() {
            return Err(provider_error("Edge batch translator count mismatch."));
        }
        let mut out = Vec::with_capacity(texts.len());
        for item in arr {
            let translated = item
                .pointer("/translations/0/text")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned();
            if translated.trim().is_empty() {
                return Err(provider_error("Edge batch translator returned empty item."));
            }
            out.push(translated);
        }
        Ok(out)
    }

    async fn translate_via_google_batch(
        &self,
        texts: &[String],
        source_lang: &str,
        target_lang: &str,
    ) -> Option<Vec<String>> {
        // Only batch short-to-medium payloads cleanly under Google GET URL limits
        const SEP: &str = "\n⟦FOLIO_BRK⟧\n";
        let total_chars: usize = texts.iter().map(|t| t.len()).sum();
        if total_chars > 2_400 || texts.iter().any(|t| t.contains("FOLIO_BRK")) {
            return None;
        }
        let joined = texts.join(SEP);
        let translated = self.translate_via_google(&joined, source_lang, target_lang).await.ok()?;
        let parts: Vec<String> = translated
            .split("⟦FOLIO_BRK⟧")
            .map(|p| p.trim().to_owned())
            .collect();
        if parts.len() == texts.len() && parts.iter().all(|p| !p.is_empty()) {
            Some(parts)
        } else {
            None
        }
    }

    async fn translate_via_edge(&self, text: &str, source_lang: &str, target_lang: &str) -> Result<String> {
        let mut results = self
            .translate_via_edge_batch(&[text.to_owned()], source_lang, target_lang)
            .await?;
        results
            .pop()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| provider_error("Edge free translator returned no text."))
    }

    async fn translate_via_google(&self, text: &str, source_lang: &str, target_lang: &str) -> Result<String> {
        let sl = if source_lang.eq_ignore_ascii_case("auto") || source_lang.trim().is_empty() {
            "auto"
        } else {
            map_google_lang(source_lang)
        };
        let tl = map_google_lang(target_lang);
        let mut url = url::Url::parse("https://translate.googleapis.com/translate_a/single")
            .expect("valid google translate url");
        url.query_pairs_mut()
            .append_pair("client", "gtx")
            .append_pair("sl", sl)
            .append_pair("tl", tl)
            .append_pair("dt", "t")
            .append_pair("q", text);

        let resp: Value = self
            .http
            .get(url)
            .header("User-Agent", "Mozilla/5.0")
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .and_then(Response::error_for_status)
            .map_err(request_error)?
            .json()
            .await
            .map_err(request_error)?;

        let mut out = String::new();
        if let Some(sentences) = resp.get(0).and_then(Value::as_array) {
            for item in sentences {
                if let Some(part) = item.get(0).and_then(Value::as_str) {
                    out.push_str(part);
                }
            }
        }
        if out.trim().is_empty() {
            return Err(provider_error("Google free translator returned no text."));
        }
        Ok(out)
    }

    async fn translate_via_mymemory(&self, text: &str, source_lang: &str, target_lang: &str) -> Result<String> {
        let sl = if source_lang.eq_ignore_ascii_case("auto") || source_lang.trim().is_empty() {
            // MyMemory requires an explicit source lang; infer zh vs en from characters
            if text.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)) {
                "zh-CN"
            } else {
                "en"
            }
        } else {
            map_google_lang(source_lang)
        };
        let tl = map_google_lang(target_lang);
        let langpair = format!("{sl}|{tl}");
        let mut url = url::Url::parse("https://api.mymemory.translated.net/get")
            .expect("valid mymemory url");
        url.query_pairs_mut()
            .append_pair("q", text)
            .append_pair("langpair", &langpair);

        let resp: Value = self
            .http
            .get(url)
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .and_then(Response::error_for_status)
            .map_err(request_error)?
            .json()
            .await
            .map_err(request_error)?;

        let translated = resp
            .pointer("/responseData/translatedText")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        if translated.trim().is_empty() {
            return Err(provider_error("MyMemory free translator returned no text."));
        }
        Ok(translated)
    }
}

fn map_edge_lang(code: &str) -> &str {
    let trimmed = code.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "zh" | "zh-cn" | "zh-hans" => "zh-Hans",
        "zh-tw" | "zh-hant" => "zh-Hant",
        "en" => "en",
        "ja" => "ja",
        "ko" => "ko",
        "fr" => "fr",
        "de" => "de",
        "es" => "es",
        _ => trimmed,
    }
}

fn map_google_lang(code: &str) -> &str {
    let trimmed = code.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "zh" | "zh-hans" => "zh-CN",
        "zh-hant" => "zh-TW",
        "en" => "en",
        "ja" => "ja",
        "ko" => "ko",
        "fr" => "fr",
        "de" => "de",
        "es" => "es",
        _ => trimmed,
    }
}

fn extract_target_lang_hint(instructions: &str) -> Option<&str> {
    let lower = instructions.to_ascii_lowercase();
    for (needle, code) in [
        ("chinese", "zh"),
        ("zh-cn", "zh"),
        ("zh-hans", "zh"),
        ("into zh", "zh"),
        ("english", "en"),
        ("into en", "en"),
        ("japanese", "ja"),
        ("korean", "ko"),
        ("french", "fr"),
        ("german", "de"),
        ("spanish", "es"),
    ] {
        if lower.contains(needle) {
            return Some(code);
        }
    }
    None
}

fn split_image_data<'a>(mime: &'a str, image: &'a str) -> Result<(&'a str, &'a str)> {
    let invalid = || AppError::Invalid("图片 MIME 类型或 Base64 数据无效。".into());
    let mime = mime.trim();
    let subtype = mime.strip_prefix("image/").ok_or_else(invalid)?;
    if subtype.is_empty() || !subtype.bytes().all(|c| c.is_ascii_alphanumeric() || b".+-".contains(&c)) {
        return Err(invalid());
    }
    let image = image.trim();
    let data = if let Some(uri) = image.strip_prefix("data:") {
        let (header, data) = uri.split_once(',').ok_or_else(invalid)?;
        if header.strip_suffix(";base64") != Some(mime) {
            return Err(invalid());
        }
        data
    } else {
        image
    };
    if data.is_empty() {
        return Err(invalid());
    }
    Ok((mime, data))
}

pub(crate) fn bmp_to_png(bytes: &[u8]) -> Result<Vec<u8>> {
    let convert = || -> image::ImageResult<Vec<u8>> {
        let image = image::load_from_memory_with_format(bytes, image::ImageFormat::Bmp)?;
        let mut png = std::io::Cursor::new(Vec::new());
        image.write_to(&mut png, image::ImageFormat::Png)?;
        Ok(png.into_inner())
    };
    convert().map_err(|_| AppError::Invalid("无法读取 BMP 图片。".into()))
}

fn parse_image_text(content: &str, translate: bool) -> Result<ImageText> {
    let content = content.trim();
    let content = content.strip_prefix("```").and_then(|fence| fence.strip_suffix("```"))
        .and_then(|fence| fence.split_once('\n')).map_or(content, |(_, body)| body.trim());
    if let Ok(mut parsed) = serde_json::from_str::<ImageText>(content) {
        parsed.extracted_text = parsed.extracted_text.trim().to_owned();
        parsed.translated_text = parsed.translated_text.map(|text| text.trim().to_owned());
        if !translate || parsed.translated_text.is_some() {
            return Ok(parsed);
        }
    }
    if content.is_empty() || content.starts_with(['{', '`']) {
        return Err(provider_error("图片识别服务返回了空白或无法解析的结果。"));
    }
    Ok(if translate {
        ImageText { extracted_text: String::new(), translated_text: Some(content.to_owned()) }
    } else {
        ImageText { extracted_text: content.to_owned(), translated_text: None }
    })
}

fn gemini_text(response: &Value) -> Result<String> {
    if let Some(reason) = response.pointer("/candidates/0/finishReason").and_then(Value::as_str) {
        if reason != "STOP" {
            return Err(provider_error("Gemini did not complete the translation."));
        }
    }
    Ok(response.pointer("/candidates/0/content/parts").and_then(Value::as_array)
        .into_iter().flatten()
        .filter(|part| part["thought"].as_bool() != Some(true))
        .filter_map(|part| part["text"].as_str())
        .collect())
}

async fn send_vision(request: RequestBuilder, body: Value) -> Result<Option<Response>> {
    let response = request.timeout(Duration::from_secs(45)).json(&body)
        .send().await.map_err(request_error)?;
    if let Err(error) = response.error_for_status_ref() {
        if matches!(response.status(), StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY | StatusCode::UNSUPPORTED_MEDIA_TYPE) {
            let detail = response.text().await.unwrap_or_default().to_ascii_lowercase();
            if detail.contains("image_url") || detail.contains("input_image")
                || detail.contains("image input") || detail.contains("text only")
                || detail.contains("text-only") || detail.contains("multimodal")
                || detail.contains("multi-modal") || detail.contains("does not support image")
                || detail.contains("does not support vision")
            {
                return Ok(None);
            }
        }
        return Err(request_error(error));
    }
    Ok(Some(response))
}

async fn vision_chat(
    request: RequestBuilder, model: &str, prompt: &str, mime: &str, data: &str,
) -> Result<Option<String>> {
    let body = json!({
        "model": model,
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": format!("data:{mime};base64,{data}")}}
        ]}],
        "stream": false,
    });
    let Some(response) = send_vision(request, body).await? else {
        return Ok(None);
    };
    let response: Value = response.json().await.map_err(request_error)?;
    if matches!(response.pointer("/choices/0/finish_reason").and_then(Value::as_str), Some("length" | "content_filter")) {
        return Err(provider_error("图片识别服务未能完整返回结果。"));
    }
    Ok(Some(response.pointer("/choices/0/message/content").and_then(Value::as_str)
        .unwrap_or_default().to_owned()))
}

fn nonempty(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|value| !value.is_empty())
}

fn required_key<'a>(key: Option<&'a str>, provider: &str) -> Result<&'a str> {
    nonempty(key).ok_or_else(|| provider_error(format!("Enter an API key for {provider}.")))
}

fn provider_error(message: impl Into<String>) -> AppError {
    AppError::Provider(message.into())
}

fn request_error(error: reqwest::Error) -> AppError {
    provider_error(format!("Provider request failed ({})", error.without_url()))
}

fn apply_provider_options(
    body: &mut Value,
    credentials: &ProviderCredentials,
    provider: ProviderKind,
    model: &str,
) {
    let effort = credentials.reasoning_effort.as_deref().unwrap_or("medium");
    let effort = match effort.trim().to_ascii_lowercase().as_str() {
        "low" => "low",
        "high" => "high",
        "xhigh" => "xhigh",
        _ => "medium",
    };
    let tier = credentials.service_tier.as_deref().unwrap_or("fast");
    let fast = tier.trim().eq_ignore_ascii_case("fast");
    match provider {
        ProviderKind::ChatgptOauth => {
            body["reasoning"] = json!({ "effort": effort });
            if fast {
                body["service_tier"] = json!("priority");
            }
        }
        ProviderKind::Openai
            if ["gpt-5", "gpt-6", "o1", "o3", "o4"].iter().any(|prefix| model.starts_with(prefix)) =>
        {
            body["reasoning_effort"] = json!(if effort == "xhigh" { "high" } else { effort });
            if fast {
                body["service_tier"] = json!("priority");
            }
        }
        ProviderKind::Gemini if model.starts_with("gemini-4") => {
            let level = match effort {
                "low" => "LOW",
                "xhigh" if matches!(model, "gemini-4-neon" | "gemini-4-hydrogen") => "XHIGH",
                "high" | "xhigh" => "HIGH",
                _ => "MEDIUM",
            };
            body["generationConfig"]["thinkingConfig"] = json!({ "thinkingLevel": level });
        }
        ProviderKind::Gemini if model.starts_with("gemini-2.5") || model.starts_with("gemini-3") => {
            let budget = match effort {
                "low" => 1024,
                "high" => 12288,
                "xhigh" => 24576,
                _ => 4096,
            };
            body["generationConfig"]["thinkingConfig"] = json!({ "thinkingBudget": budget });
        }
        _ => {}
    }
}

fn remove_unsupported_options(body: &mut Value, provider: ProviderKind, rejection: &str) -> bool {
    let fields = body.as_object_mut().expect("provider request body is a JSON object");
    match provider {
        ProviderKind::ChatgptOauth => {
            let xhigh = fields.get("reasoning")
                .and_then(|reasoning| reasoning.get("effort"))
                .and_then(Value::as_str) == Some("xhigh");
            let rejection = rejection.to_ascii_lowercase();
            let rejects_effort = !rejection.contains("service_tier")
                && (rejection.contains("xhigh") || rejection.contains("reasoning"));
            if xhigh && (rejects_effort || !fields.contains_key("service_tier")) {
                fields.get_mut("reasoning").unwrap()["effort"] = json!("high");
                return true;
            }
            fields.remove("service_tier").is_some()
        }
        ProviderKind::Openai => {
            let effort = fields.remove("reasoning_effort");
            let tier = fields.remove("service_tier");
            effort.is_some() || tier.is_some()
        }
        ProviderKind::Gemini => {
            let Some(config) = fields.get_mut("generationConfig").and_then(Value::as_object_mut) else {
                return false;
            };
            let removed = config.remove("thinkingConfig").is_some();
            if config.is_empty() {
                fields.remove("generationConfig");
            }
            removed
        }
        _ => false,
    }
}

async fn send(request: RequestBuilder, mut body: Value, provider: ProviderKind) -> Result<Response> {
    let request = request.timeout(Duration::from_secs(90));
    loop {
        let response = request
            .try_clone()
            .expect("request builder has no body")
            .json(&body)
            .send()
            .await
            .map_err(request_error)?;
        if response.status() != StatusCode::BAD_REQUEST {
            return response.error_for_status().map_err(request_error);
        }
        let error = response.error_for_status_ref().unwrap_err();
        let rejection = if provider == ProviderKind::ChatgptOauth
            && body.get("service_tier").is_some()
            && body.pointer("/reasoning/effort").and_then(Value::as_str) == Some("xhigh")
        {
            response.text().await.unwrap_or_default()
        } else {
            String::new()
        };
        if !remove_unsupported_options(&mut body, provider, &rejection) {
            return Err(request_error(error));
        }
    }
}

async fn read_json(request: RequestBuilder, body: Value, provider: ProviderKind) -> Result<Value> {
    send(request, body, provider).await?.json().await.map_err(request_error)
}

fn read_chatgpt_stream(stream: &str) -> Result<String> {
    let mut translation = String::new();
    let mut data = String::new();
    for line in stream.lines().chain(std::iter::once("")) {
        if let Some(value) = line.strip_prefix("data:") {
            if !data.is_empty() {
                data.push('\n');
            }
            data.push_str(value.strip_prefix(' ').unwrap_or(value));
        } else if line.is_empty() && !data.is_empty() {
            if data == "[DONE]" {
                break;
            }
            let event: Value = serde_json::from_str(&data)
                .map_err(|_| provider_error("ChatGPT returned an invalid response event."))?;
            data.clear();
            match event["type"].as_str() {
                Some("response.output_text.delta") => {
                    if let Some(delta) = event["delta"].as_str() {
                        translation.push_str(delta);
                    }
                }
                Some("response.completed") => return Ok(translation),
                Some("error" | "response.failed" | "response.incomplete") => {
                    return Err(provider_error("ChatGPT did not complete the translation."));
                }
                _ => {}
            }
        }
    }
    Err(provider_error("ChatGPT closed the response before completing the translation."))
}

fn parse_batched_segments(raw: &str, expected: usize) -> Option<Vec<String>> {
    let mut out = Vec::with_capacity(expected);
    let mut cursor = 0usize;
    for i in 0..expected {
        let open = format!("[[FOLIO_SEG_{i}]]");
        let close = format!("[[/FOLIO_SEG_{i}]]");
        let rest = raw.get(cursor..)?;
        let start_rel = rest.find(&open)?;
        let content_start = cursor + start_rel + open.len();
        let after_open = raw.get(content_start..)?;
        let end_rel = after_open.find(&close)?;
        let content = after_open.get(..end_rel)?.trim();
        if content.is_empty() {
            return None;
        }
        out.push(content.to_owned());
        cursor = content_start + end_rel + close.len();
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn image_translation_and_document_ocr_send_vision_requests() {
        use tokio::{
            io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
            net::TcpListener,
        };

        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let provider = ProviderKind::CustomOpenai;
        let mut config = AppConfig::default();
        config.credentials.custom_base_url = Some(format!("http://{}/v1/", listener.local_addr().unwrap()));
        config.credentials.custom_model = "vision-test".into();
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(1, 1).write_to(&mut png, image::ImageFormat::Png).unwrap();
        let data = STANDARD.encode(png.get_ref());
        let uri = format!("data:image/png;base64,{data}");
        let expected_uri = uri.clone();
        let server = tokio::spawn(async move {
            for translate in [true, true, false] {
                let (socket, _) = listener.accept().await.unwrap();
                let mut socket = BufReader::new(socket);
                let mut line = String::new();
                socket.read_line(&mut line).await.unwrap();
                assert_eq!(line, "POST /v1/chat/completions HTTP/1.1\r\n");
                let mut length = 0;
                loop {
                    line.clear();
                    assert_ne!(socket.read_line(&mut line).await.unwrap(), 0);
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = value.trim().parse().unwrap();
                    }
                }
                let mut bytes = vec![0; length];
                socket.read_exact(&mut bytes).await.unwrap();
                let body: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(body["model"], "vision-test");
                let content = &body["messages"][0]["content"];
                assert_eq!(content[0]["type"], "text");
                assert_eq!(content[0]["text"].as_str().unwrap().contains("into zh"), translate);
                assert_eq!(content[1], json!({"type": "image_url", "image_url": {"url": expected_uri}}));
                let reply = if translate {
                    "```json\n{\"extracted_text\":\" Hello \",\"translated_text\":\" 你好 \"}\n```"
                } else {
                    "Hello"
                };
                let reply = json!({"choices": [{"message": {"content": reply}}]}).to_string();
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                    reply.len()
                );
                socket.get_mut().write_all(response.as_bytes()).await.unwrap();
            }
        });

        let client = TranslationProviderClient::with_http(Client::builder().no_proxy().build().unwrap());
        tokio::time::timeout(Duration::from_secs(5), async {
            for image_base64 in [uri, data] {
                let result = client.translate_image(&config, None, ImageTranslateRequest {
                    image_base64,
                    mime_type: "image/png".into(),
                    source_lang: "auto".into(),
                    target_lang: "zh".into(),
                    provider: Some(provider),
                }).await.unwrap();
                assert_eq!(result.extracted_text, "Hello");
                assert_eq!(result.translated_text, "你好");
                assert_eq!(result.provider, provider);
                assert_eq!(result.model, "vision-test");
            }
            let directory = tempfile::tempdir().unwrap();
            let path = directory.path().join("image.png");
            tokio::fs::write(&path, png.into_inner()).await.unwrap();
            let texts = crate::engines::ocr::ocr_images_with_vision(
                &[directory.path().join("unreadable.jpg"), path],
                "auto",
                (&client, &config, None, provider),
            ).await.unwrap();
            assert_eq!(texts, ["", "Hello"]);
            server.await.unwrap();
        }).await.unwrap();
    }

    #[test]
    fn maps_effort_and_fast_tier_for_each_provider() {
        for (input, codex, openai, budget) in [
            (Some("low"), "low", "low", 1024),
            (Some("medium"), "medium", "medium", 4096),
            (Some("high"), "high", "high", 12288),
            (Some(" XHIGH "), "xhigh", "high", 24576),
            (Some("invalid"), "medium", "medium", 4096),
            (None, "medium", "medium", 4096),
        ] {
            let credentials = ProviderCredentials {
                reasoning_effort: input.map(str::to_owned),
                service_tier: None,
                ..ProviderCredentials::default()
            };
            let mut body = json!({});
            apply_provider_options(&mut body, &credentials, ProviderKind::ChatgptOauth, "gpt-6.2-sol");
            assert_eq!(body, json!({"reasoning": {"effort": codex}, "service_tier": "priority"}));
            for model in ["gpt-5-mini", "gpt-6.2-sol", "o1", "o3-mini", "o4-mini"] {
                let mut body = json!({});
                apply_provider_options(&mut body, &credentials, ProviderKind::Openai, model);
                assert_eq!(body, json!({"reasoning_effort": openai, "service_tier": "priority"}));
            }
            for model in ["gemini-2.5-flash", "gemini-3-flash-preview"] {
                let mut body = json!({});
                apply_provider_options(&mut body, &credentials, ProviderKind::Gemini, model);
                assert_eq!(body, json!({"generationConfig": {"thinkingConfig": {"thinkingBudget": budget}}}));
            }
            for model in ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon", "gemini-4-argon"] {
                let expected = if matches!(model, "gemini-4-neon" | "gemini-4-hydrogen") {
                    codex
                } else {
                    openai
                };
                let mut body = json!({});
                apply_provider_options(&mut body, &credentials, ProviderKind::Gemini, model);
                assert_eq!(body, json!({"generationConfig": {"thinkingConfig": {"thinkingLevel": expected.to_ascii_uppercase()}}}));
            }
        }
    }

    #[test]
    fn omits_priority_for_standard_and_options_for_unsupported_models() {
        let credentials = ProviderCredentials {
            service_tier: Some("standard".into()),
            ..ProviderCredentials::default()
        };
        for provider in [ProviderKind::ChatgptOauth, ProviderKind::Openai] {
            let mut body = json!({});
            apply_provider_options(&mut body, &credentials, provider, "gpt-6.2-sol");
            assert!(body.get("service_tier").is_none());
            assert_eq!(body.as_object().unwrap().len(), 1);
        }
        let fast = ProviderCredentials::default();
        for (provider, model) in [
            (ProviderKind::Openai, "gpt-4o"),
            (ProviderKind::Gemini, "gemini-2.0-flash"),
            (ProviderKind::LocalOpenai, "gpt-6.2-sol"),
            (ProviderKind::CustomOpenai, "gpt-6.2-sol"),
        ] {
            let mut body = json!({});
            apply_provider_options(&mut body, &fast, provider, model);
            assert_eq!(body, json!({}));
        }
    }

    #[tokio::test]
    async fn retries_bad_requests_with_compatible_payloads() {
        use tokio::{
            io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
            net::TcpListener,
        };

        let codex_fast = json!({"reasoning": {"effort": "xhigh"}, "service_tier": "priority"});
        let codex_high_fast = json!({"reasoning": {"effort": "high"}, "service_tier": "priority"});
        let codex_high_standard = json!({"reasoning": {"effort": "high"}});
        let cases = [
            (ProviderKind::ChatgptOauth, vec![
                (codex_fast.clone(), "400 Bad Request", r#"{"error":{"param":"service_tier"}}"#),
                (json!({"reasoning": {"effort": "xhigh"}}), "400 Bad Request", "Unsupported xhigh"),
                (codex_high_standard.clone(), "200 OK", "{}"),
            ]),
            (ProviderKind::ChatgptOauth, vec![
                (codex_fast, "400 Bad Request", r#"{"error":{"param":"reasoning.effort"}}"#),
                (codex_high_fast, "200 OK", "{}"),
            ]),
            (ProviderKind::Openai, vec![
                (json!({"reasoning_effort": "high", "service_tier": "priority"}), "400 Bad Request", "{}"),
                (json!({}), "200 OK", "{}"),
            ]),
            (ProviderKind::Gemini, vec![
                (json!({"generationConfig": {"thinkingConfig": {"thinkingBudget": 24576}}}), "400 Bad Request", "{}"),
                (json!({}), "200 OK", "{}"),
            ]),
        ];

        for (provider, attempts) in cases {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let endpoint = format!("http://{}", listener.local_addr().unwrap());
            let mut body = attempts[0].0.clone();
            body["input"] = json!("source text");
            let server = tokio::spawn(async move {
                for (mut expected, status, reply) in attempts {
                    let (socket, _) = listener.accept().await.unwrap();
                    let mut socket = BufReader::new(socket);
                    let mut length = 0;
                    loop {
                        let mut line = String::new();
                        assert_ne!(socket.read_line(&mut line).await.unwrap(), 0);
                        if line == "\r\n" {
                            break;
                        }
                        if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                            length = value.trim().parse().unwrap();
                        }
                    }
                    let mut bytes = vec![0; length];
                    socket.read_exact(&mut bytes).await.unwrap();
                    expected["input"] = json!("source text");
                    let received: Value = serde_json::from_slice(&bytes).unwrap();
                    assert_eq!(received, expected);
                    let response = format!(
                        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                        reply.len()
                    );
                    socket.get_mut().write_all(response.as_bytes()).await.unwrap();
                }
            });
            let client = Client::builder().no_proxy().build().unwrap();
            let response = tokio::time::timeout(Duration::from_secs(5), send(client.post(endpoint), body, provider))
                .await.unwrap().unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            server.await.unwrap();
        }
    }

    #[test]
    fn parses_tagged_batch_segments_strictly() {
        let ok = "[[FOLIO_SEG_0]]\n第一段\n[[/FOLIO_SEG_0]]\n[[FOLIO_SEG_1]]\n第二段\n含换行\n[[/FOLIO_SEG_1]]";
        assert_eq!(
            parse_batched_segments(ok, 2),
            Some(vec!["第一段".into(), "第二段\n含换行".into()])
        );
        // Missing tag -> None so caller safely falls back per-segment with zero quality loss
        assert_eq!(parse_batched_segments("[[FOLIO_SEG_0]]第一段[[/FOLIO_SEG_0]]", 2), None);
        // Empty translation -> None
        assert_eq!(parse_batched_segments("[[FOLIO_SEG_0]]   [[/FOLIO_SEG_0]]", 1), None);
    }
}
