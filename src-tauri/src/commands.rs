use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};

use chrono::Utc;
use futures_util::{stream, StreamExt};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::OpenOptions;
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::{
    cache::Cache as TranslationCache,
    config::ConfigStore,
    documents,
    engines::{babeldoc, local_llm::LocalLlm, nmt::{self, NmtEngine}, ocr},
    error::{AppError, Result},
    models::{
        AppConfig, BilingualDocumentArtifact, BilingualSegment, BlockType, CacheStats, ComposeLayoutRequest, ComposedOutput,
        DocumentErrorEvent, DocumentFormat, DocumentJobStarted, DocumentMeta,
        DocumentTranslateRequest, EngineEnvironmentStatus, ExportDocumentRequest, ExportResult,
        ImageTranslateRequest, ImageTranslateResponse, JobProgressEvent, JobStage, OAuthSessionInfo,
        ProviderCredentials, ProviderHealth,
        ProviderKind, RateLimitConfig, SegmentBatchEvent, SegmentDelta, TextTranslateRequest,
        TextTranslateResponse,
    },
    oauth,
    providers::TranslationProviderClient,
    rate_limiter::GentleRateLimiter,
};

const SEGMENT_ENGINE: &str = "segments";
const BABELDOC_ENGINE: &str = "babeldoc";

pub struct AppState {
    pub(crate) app_data_dir: PathBuf,
    pub(crate) resource_dir: Option<PathBuf>,
    pub(crate) config: RwLock<ConfigStore>,
    pub(crate) cache: Arc<TranslationCache>,
    pub(crate) rate_limiter: Mutex<Arc<GentleRateLimiter>>,
    pub(crate) provider_client: Arc<TranslationProviderClient>,
    pub(crate) cancel_tokens: Mutex<HashMap<String, CancellationToken>>,
    pub(crate) viewport_pages: Mutex<HashMap<String, Arc<AtomicUsize>>>,
    pub(crate) local_llm: LocalLlm,
    pub(crate) nmt: Arc<NmtEngine>,
}

#[derive(Deserialize, Serialize)]
#[serde(remote = "AppConfig", rename_all = "camelCase")]
struct AppConfigPayload {
    active_provider: ProviderKind,
    default_source_lang: String,
    default_target_lang: String,
    credentials: ProviderCredentials,
    rate_limit: RateLimitConfig,
    enable_cache: bool,
    #[serde(default = "default_enable_hybrid_nmt")]
    enable_hybrid_nmt: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    babeldoc_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    local_llm_dir: Option<String>,
    #[serde(default, rename = "chatgptOAuth", alias = "chatgptOauth")]
    chatgpt_oauth: OAuthSessionInfo,
}

fn default_enable_hybrid_nmt() -> bool {
    true
}

#[derive(Deserialize, Serialize)]
#[serde(transparent)]
pub struct IpcAppConfig(#[serde(with = "AppConfigPayload")] AppConfig);

#[tauri::command]
pub async fn get_app_config(state: State<'_, AppState>) -> Result<IpcAppConfig> {
    Ok(IpcAppConfig(state.config.read().await.config()))
}

#[tauri::command]
pub async fn save_app_config(
    state: State<'_, AppState>,
    config: IpcAppConfig,
) -> Result<IpcAppConfig> {
    let mut store = state.config.write().await;
    let mut limiter = state.rate_limiter.lock().map_err(|_| AppError::State)?;
    let config = store.save(config.0)?;
    *limiter = Arc::new(GentleRateLimiter::new(config.rate_limit));
    Ok(IpcAppConfig(config))
}

#[tauri::command]
pub async fn start_chatgpt_oauth(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<OAuthSessionInfo> {
    let mut store = state.config.write().await;
    let session = oauth::start_chatgpt_oauth(&app, &mut store, state.provider_client.http()).await?;
    let _ = app.emit("auth:updated", session.clone());
    Ok(session)
}

#[tauri::command]
pub async fn disconnect_chatgpt_oauth(app: AppHandle, state: State<'_, AppState>) -> Result<()> {
    let mut store = state.config.write().await;
    let session = oauth::disconnect_chatgpt_oauth(&mut store)?;
    let _ = app.emit("auth:updated", session);
    Ok(())
}

#[tauri::command]
pub async fn test_provider_connection(
    state: State<'_, AppState>,
    provider: ProviderKind,
) -> Result<ProviderHealth> {
    let store = state.config.read().await;
    Ok(state.provider_client.test_connection(&store.config(), &store, provider).await)
}

#[tauri::command]
pub async fn detect_engines(state: State<'_, AppState>) -> Result<EngineEnvironmentStatus> {
    let config = state.config.read().await.config();
    Ok(babeldoc::detect_engines(
        config.babeldoc_path.as_deref(),
        Some(&state.app_data_dir),
        state.resource_dir.as_deref(),
    )
    .await)
}

#[tauri::command]
pub async fn install_babeldoc(state: State<'_, AppState>) -> Result<EngineEnvironmentStatus> {
    babeldoc::install_babeldoc(&state.app_data_dir, state.resource_dir.as_deref()).await
}

#[tauri::command]
pub async fn translate_text(
    state: State<'_, AppState>,
    req: TextTranslateRequest,
) -> Result<TextTranslateResponse> {
    let started = Instant::now();
    let config = state.config.read().await.config();
    let provider = req.provider.unwrap_or(config.active_provider);
    let model = TranslationProviderClient::resolve_model(&config, provider);
    let (translated_text, cached) = translate_cached(&state, &config, provider, &model, &req).await?;
    Ok(TextTranslateResponse {
        translated_text,
        detected_source_lang: None,
        provider,
        model,
        cached,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
pub async fn translate_image_bytes(
    state: State<'_, AppState>,
    req: ImageTranslateRequest,
) -> Result<ImageTranslateResponse> {
    let (config, tokens) = {
        let store = state.config.read().await;
        (store.config(), store.tokens())
    };
    state.provider_client.translate_image(&config, tokens.as_ref(), req).await
}

async fn translate_cached(
    state: &AppState,
    config: &AppConfig,
    provider: ProviderKind,
    model: &str,
    req: &TextTranslateRequest,
) -> Result<(String, bool)> {
    match lookup_translation(state, config, provider, model, req)? {
        CachedTranslation::Ready(text, cached) => Ok((text, cached)),
        CachedTranslation::Pending(key) => {
            let text = translate_uncached(state, config, provider, req, key, true).await?;
            Ok((text, false))
        }
    }
}

enum CachedTranslation {
    Ready(String, bool),
    Pending(Option<String>),
}

fn lookup_translation(
    state: &AppState,
    config: &AppConfig,
    provider: ProviderKind,
    model: &str,
    req: &TextTranslateRequest,
) -> Result<CachedTranslation> {
    if req.text.trim().is_empty() {
        return Ok(CachedTranslation::Ready(req.text.clone(), false));
    }
    if !config.enable_cache {
        return Ok(CachedTranslation::Pending(None));
    }
    let mut key = TranslationCache::key(provider, model, &req.source_lang, &req.target_lang, &req.text)?;
    if let Some(glossary) = req.glossary.as_ref().filter(|glossary| !glossary.is_empty()) {
        key = hex::encode(Sha256::digest(serde_json::to_vec(&(key, glossary))?));
    }
    match state.cache.get_cached(&key)? {
        Some(text) => Ok(CachedTranslation::Ready(text, true)),
        None => Ok(CachedTranslation::Pending(Some(key))),
    }
}

async fn translate_uncached(
    state: &AppState,
    config: &AppConfig,
    provider: ProviderKind,
    req: &TextTranslateRequest,
    cache_key: Option<String>,
    rate_limited: bool,
) -> Result<String> {
    let permit = if rate_limited {
        let limiter = state.rate_limiter.lock().map_err(|_| AppError::State)?.clone();
        Some(limiter.acquire().await?)
    } else {
        None
    };
    let store = state.config.read().await;
    let (text, _) = state.provider_client.translate_text(
        config,
        &store,
        provider,
        &req.text,
        &req.source_lang,
        &req.target_lang,
        req.glossary.as_ref(),
    ).await?;
    drop(store);
    drop(permit);

    if let Some(key) = cache_key {
        state.cache.put_cached(&key, &text)?;
    }
    Ok(text)
}

#[tauri::command]
pub async fn inspect_document(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<DocumentMeta> {
    inspect_document_path(app, state.app_data_dir.clone(), file_path).await
}

async fn inspect_document_path(
    app: AppHandle,
    app_data_dir: PathBuf,
    file_path: String,
) -> Result<DocumentMeta> {
    tokio::task::spawn_blocking(move || {
        documents::staging::inspect(&app, &app_data_dir, &file_path)
    })
    .await?
}

#[tauri::command]
pub async fn start_document_translation(
    app: AppHandle,
    state: State<'_, AppState>,
    req: DocumentTranslateRequest,
) -> Result<DocumentJobStarted> {
    let meta = inspect_document_path(app.clone(), state.app_data_dir.clone(), req.file_path.clone())
        .await?;
    let job_id = Uuid::new_v4().to_string();
    let cancellation = CancellationToken::new();
    let viewport_page = Arc::new(AtomicUsize::new(0));
    state.cancel_tokens.lock().map_err(|_| AppError::State)?
        .insert(job_id.clone(), cancellation.clone());
    state.viewport_pages.lock().map_err(|_| AppError::State)?
        .insert(job_id.clone(), Arc::clone(&viewport_page));

    tauri::async_runtime::spawn(run_document_job(
        app,
        job_id.clone(),
        meta.clone(),
        req,
        cancellation,
        viewport_page,
    ));
    Ok(DocumentJobStarted { job_id, meta })
}

#[tauri::command]
pub fn prioritize_document_page(
    state: State<'_, AppState>,
    job_id: String,
    page_index: usize,
) -> Result<()> {
    if let Some(vp) = state.viewport_pages.lock().map_err(|_| AppError::State)?.get(&job_id) {
        vp.store(page_index, Ordering::Relaxed);
    }
    Ok(())
}

async fn run_document_job(
    app: AppHandle,
    job_id: String,
    meta: DocumentMeta,
    req: DocumentTranslateRequest,
    cancellation: CancellationToken,
    viewport_page: Arc<AtomicUsize>,
) {
    let state = app.state::<AppState>();
    let use_babeldoc = meta.format == DocumentFormat::Pdf && req.use_babeldoc_for_pdf.unwrap_or(true);
    let mut progress = JobProgressEvent {
        job_id: job_id.clone(),
        stage: JobStage::Parsing,
        percent: 0.0,
        completed_segments: 0,
        total_segments: meta.segment_estimate,
        cache_hits: 0,
        engine: if use_babeldoc { BABELDOC_ENGINE } else { SEGMENT_ENGINE }.into(),
        message: "正在解析文档...".into(),
    };
    emit_progress(&app, &progress);

    let result = tokio::select! {
        biased;
        _ = cancellation.cancelled() => Err(AppError::Cancelled),
        result = translate_document(&app, &state, meta, req, use_babeldoc, &cancellation, &viewport_page, &mut progress) => result,
    };
    if let Ok(mut viewports) = state.viewport_pages.lock() {
        viewports.remove(&job_id);
    }
    let result = match state.cancel_tokens.lock() {
        Ok(mut tokens) => {
            tokens.remove(&job_id);
            if cancellation.is_cancelled() { Err(AppError::Cancelled) } else { result }
        }
        Err(_) => Err(AppError::State),
    }.and_then(|artifact| {
        state.cache.save_artifact(&artifact)?;
        Ok(artifact)
    });

    match result {
        Ok(artifact) => {
            progress.stage = JobStage::Done;
            progress.percent = 100.0;
            progress.completed_segments = artifact.total_segments;
            progress.total_segments = artifact.total_segments;
            progress.cache_hits = artifact.cache_hits;
            progress.message = "Translation complete".into();
            emit_progress(&app, &progress);
            let _ = app.emit("doc:completed", artifact);
        }
        Err(AppError::Cancelled) => {
            progress.stage = JobStage::Cancelled;
            progress.message = "Translation cancelled".into();
            emit_progress(&app, &progress);
        }
        Err(error) => {
            let message = error.to_string();
            progress.stage = JobStage::Error;
            progress.message = message.clone();
            emit_progress(&app, &progress);
            let _ = app.emit("doc:error", DocumentErrorEvent { job_id, message });
        }
    }
}

async fn translate_document(
    app: &AppHandle,
    state: &AppState,
    meta: DocumentMeta,
    req: DocumentTranslateRequest,
    use_babeldoc: bool,
    cancellation: &CancellationToken,
    viewport_page: &Arc<AtomicUsize>,
    progress: &mut JobProgressEvent,
) -> Result<BilingualDocumentArtifact> {
    let config = state.config.read().await.config();
    let provider = req.provider.unwrap_or(config.active_provider);
    let model = TranslationProviderClient::resolve_model(&config, provider);
    let original_path = std::path::absolute(&meta.file_path)?;
    let translate_pdf_images = meta.format == DocumentFormat::Pdf && req.translate_images.unwrap_or(true);
    let mut artifact = BilingualDocumentArtifact {
        job_id: progress.job_id.clone(),
        created_at: Utc::now(),
        original_path: original_path.to_string_lossy().into_owned(),
        meta,
        source_lang: req.source_lang,
        target_lang: req.target_lang,
        provider,
        model,
        engine: progress.engine.clone(),
        translated_mono_path: None,
        segments: Vec::new(),
        cache_hits: 0,
        total_segments: 0,
    };

    if artifact.meta.format == DocumentFormat::Image {
        progress.message = "正在识别图片中的文字…".into();
        emit_progress(app, progress);
        let tokens = state.config.read().await.tokens();
        let texts = ocr::ocr_images(
            &[original_path],
            &artifact.source_lang,
            state.resource_dir.as_deref(),
            (&state.provider_client, &config, tokens.as_ref(), provider),
        ).await?;
        let figures = figure_segments(texts.into_iter().map(|text| (0, text)));
        if figures.is_empty() {
            return Err(AppError::Document("未在图片中识别到文字。请检查图片清晰度和所选源语言。".into()));
        }
        translate_figures(app, state, &config, &mut artifact, figures, progress).await?;
        return Ok(artifact);
    }

    if use_babeldoc {
        progress.stage = JobStage::Translating;
        let output_dir = state.app_data_dir.join("jobs").join(&artifact.job_id);
        let tokens = state.config.read().await.tokens();
        let rate_limiter = state.rate_limiter.lock().map_err(|_| AppError::State)?.clone();
        let progress_app = app.clone();
        let progress_event = progress.clone();
        let progress_cancel = cancellation.clone();
        let bridge_ctx = babeldoc::BabeldocBridgeContext {
            config: config.clone(),
            tokens,
            provider,
            model: artifact.model.clone(),
            cache: Arc::clone(&state.cache),
            rate_limiter,
            provider_client: Arc::clone(&state.provider_client),
            translated: Default::default(),
            cache_hits: Default::default(),
            progress: Default::default(),
            on_progress: Box::new(move |percent, message, completed_segments, cache_hits| {
                if !progress_cancel.is_cancelled() {
                    let event = JobProgressEvent {
                        percent: if translate_pdf_images { percent * 0.9 } else { percent },
                        message,
                        completed_segments,
                        total_segments: progress_event.total_segments.max(completed_segments),
                        cache_hits,
                        ..progress_event.clone()
                    };
                    emit_progress(&progress_app, &event);
                }
            }),
        };
        let result = babeldoc::translate_pdf_with_babeldoc(
            &original_path,
            &output_dir,
            Some(&state.app_data_dir),
            state.resource_dir.as_deref(),
            &artifact.source_lang,
            &artifact.target_lang,
            translate_pdf_images,
            bridge_ctx,
        ).await;
        match result {
            Ok(output) => {
                artifact.translated_mono_path = Some(output.translated_mono_path.to_string_lossy().into_owned());
                artifact.total_segments = output.segments.len();
                artifact.segments = output.segments;
                if translate_pdf_images {
                    progress.percent = 90.0;
                    translate_pdf_figures(app, state, &config, &mut artifact, progress).await;
                }
                return Ok(artifact);
            }
            Err(_error) => {
                artifact.engine = SEGMENT_ENGINE.into();
                progress.engine = artifact.engine.clone();
                progress.stage = JobStage::Parsing;
                progress.message = "正在使用内置 PDF 引擎解析并翻译段落...".into();
                emit_progress(app, progress);
            }
        }
    }

    let mut segments = if let Some(pre) = req.pre_extracted_segments {
        let cleaned: Vec<BilingualSegment> = pre
            .into_iter()
            .filter_map(|mut seg| {
                let trimmed = seg.source_text.trim().to_owned();
                if trimmed.is_empty() {
                    return None;
                }
                seg.source_text = trimmed;
                seg.target_text.clear();
                seg.cached = false;
                Some(seg)
            })
            .collect();
        if !cleaned.is_empty() {
            if artifact.meta.format == DocumentFormat::Pdf
                && cleaned.iter().any(|seg| seg.bbox.is_some())
            {
                artifact.engine = "pdf_overlay".into();
                progress.engine = artifact.engine.clone();
            }
            cleaned
        } else {
            let format = artifact.meta.format;
            let segment_path = original_path.clone();
            tokio::task::spawn_blocking(move || {
                documents::extract_segments(&segment_path, format)
            }).await??
        }
    } else {
        let format = artifact.meta.format;
        let segment_path = original_path.clone();
        tokio::task::spawn_blocking(move || {
            documents::extract_segments(&segment_path, format)
        }).await??
    };
    let total_segments = segments.len();
    progress.stage = JobStage::Translating;
    progress.total_segments = total_segments;
    progress.completed_segments = 0;
    progress.cache_hits = 0;
    progress.percent = 0.0;
    progress.message = format!("已解析 {total_segments} 段，正在检查本地译文缓存...");
    emit_progress(app, progress);

    // 1. Single-transaction batch SQLite lookup + intra-document deduplication
    let mut key_order: Vec<Option<String>> = Vec::with_capacity(segments.len());
    let mut lookup_keys: Vec<String> = Vec::new();
    let mut lookup_positions: Vec<usize> = Vec::new();

    for (index, segment) in segments.iter().enumerate() {
        if config.enable_cache {
            let key = crate::cache::Cache::key(
                provider,
                &artifact.model,
                &artifact.source_lang,
                &artifact.target_lang,
                &segment.source_text,
            )?;
            lookup_keys.push(key.clone());
            lookup_positions.push(index);
            key_order.push(Some(key));
        } else {
            key_order.push(None);
        }
    }

    let cached_hits = if config.enable_cache && !lookup_keys.is_empty() {
        state.cache.get_cached_batch(&lookup_keys)?
    } else {
        Vec::new()
    };

    let mut hit_by_index: Vec<Option<String>> = vec![None; segments.len()];
    for (pos, hit) in lookup_positions.into_iter().zip(cached_hits.into_iter()) {
        hit_by_index[pos] = hit;
    }

    // Group identical uncached segments so duplicate headers/footers/labels translate ONCE.
    // Preserve first page index so page-priority batching schedules the visible viewport first.
    let mut dedup_groups: Vec<(String, Option<String>, Vec<usize>, usize)> = Vec::new();
    let mut dedup_map: HashMap<String, usize> = HashMap::new();

    for (index, segment) in segments.iter_mut().enumerate() {
        if cancellation.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        if segment.source_text.trim().is_empty() {
            complete_segment(app, progress, segment, segment.source_text.clone(), false);
            continue;
        }
        if let Some(hit) = hit_by_index[index].take() {
            complete_segment(app, progress, segment, hit, true);
            continue;
        }
        let dedup_key = key_order[index]
            .clone()
            .unwrap_or_else(|| segment.source_text.clone());
        if let Some(&group_idx) = dedup_map.get(&dedup_key) {
            dedup_groups[group_idx].2.push(index);
            dedup_groups[group_idx].3 = dedup_groups[group_idx].3.min(segment.page_index);
        } else {
            let group_idx = dedup_groups.len();
            dedup_map.insert(dedup_key, group_idx);
            dedup_groups.push((
                segment.source_text.clone(),
                key_order[index].clone(),
                vec![index],
                segment.page_index,
            ));
        }
    }

    // ARCHITECTURE 1: Emit `doc:parsed` immediately so the reader opens in ~0.3s (O(1) TTFR)
    // with all cached segments already filled while remaining segments stream in live by viewport priority!
    {
        let mut initial_artifact = artifact.clone();
        initial_artifact.cache_hits = progress.cache_hits;
        initial_artifact.total_segments = total_segments;
        initial_artifact.segments = segments.clone();
        let _ = app.emit("doc:parsed", &initial_artifact);
    }

    // ARCHITECTURE 4: Tiered Hybrid NMT Pass (Q8_0 Marian in-process + real confidence escalation).
    // Routine segments translate locally in ~25-60ms each and stream straight to the reader;
    // ambiguous / complex / low-confidence segments automatically escalate to the active LLM queue!
    let mut llm_groups: Vec<(String, Option<String>, Vec<usize>, usize)> = Vec::new();
    let mut nmt_fast_count = 0usize;

    if config.enable_hybrid_nmt && !dedup_groups.is_empty() {
        let mut nmt_candidates: Vec<(usize, nmt::NmtPairId, String, Option<String>, Vec<usize>, usize)> =
            Vec::new();
        for (pos, (text, cache_key, indices, page_index)) in dedup_groups.into_iter().enumerate() {
            if let Some(pair) = nmt::resolve_nmt_pair(&artifact.source_lang, &artifact.target_lang, &text)
            {
                if state.nmt.is_pair_installed(&state.app_data_dir, pair)
                    && !nmt::should_escalate_before_nmt(&text)
                {
                    nmt_candidates.push((pos, pair, text, cache_key, indices, page_index));
                    continue;
                }
            }
            llm_groups.push((text, cache_key, indices, page_index));
        }

        if !nmt_candidates.is_empty() {
            // Sort NMT sweep by viewport page priority so page 0 pops in first within milliseconds!
            let target_p = viewport_page.load(Ordering::Relaxed);
            nmt_candidates.sort_by_key(|(_, _, _, _, _, pg)| (page_priority(*pg, target_p), *pg));

            for chunk in nmt_candidates.chunks(4) {
                if cancellation.is_cancelled() {
                    return Err(AppError::Cancelled);
                }
                let nmt_arc = Arc::clone(&state.nmt);
                let data_dir = state.app_data_dir.clone();
                let batch_in: Vec<(nmt::NmtPairId, String)> =
                    chunk.iter().map(|(_, p, t, _, _, _)| (*p, t.clone())).collect();
                let outcomes = tokio::task::spawn_blocking(move || {
                    batch_in
                        .into_iter()
                        .map(|(pair, text)| nmt_arc.try_translate_fast(&data_dir, pair, &text).ok().flatten())
                        .collect::<Vec<_>>()
                })
                .await
                .unwrap_or_default();

                let mut deltas = Vec::new();
                let mut to_cache = Vec::new();
                for ((_, _, text, cache_key, indices, page_index), outcome) in
                    chunk.iter().zip(outcomes.into_iter())
                {
                    if let Some(res) = outcome {
                        if let Some(key) = cache_key {
                            to_cache.push((key.clone(), res.text.clone()));
                        }
                        for &idx in indices {
                            let seg = &mut segments[idx];
                            seg.target_text = res.text.clone();
                            seg.cached = false;
                            progress.completed_segments += 1;
                            nmt_fast_count += 1;
                            deltas.push(SegmentDelta {
                                id: seg.id.clone(),
                                page_index: seg.page_index,
                                target_text: seg.target_text.clone(),
                                cached: false,
                            });
                        }
                    } else {
                        // Confidence/entropy gate triggered -> seamlessly escalate to active LLM!
                        llm_groups.push((text.clone(), cache_key.clone(), indices.clone(), *page_index));
                    }
                }
                if !to_cache.is_empty() {
                    let _ = state.cache.put_cached_batch(&to_cache);
                }
                if !deltas.is_empty() {
                    progress.percent = if progress.total_segments > 0 {
                        99.0 * progress.completed_segments as f64 / progress.total_segments as f64
                    } else {
                        99.0
                    };
                    progress.message = format!(
                        "本地 Q8 NMT 已秒译 {nmt_fast_count} 段（总进度 {}/{}）",
                        progress.completed_segments, progress.total_segments
                    );
                    emit_progress(app, progress);
                    let _ = app.emit(
                        "doc:segment_batch",
                        SegmentBatchEvent {
                            job_id: progress.job_id.clone(),
                            updates: deltas,
                            completed_segments: progress.completed_segments,
                            total_segments: progress.total_segments,
                            cache_hits: progress.cache_hits,
                            percent: progress.percent,
                        },
                    );
                }
            }
            if !llm_groups.is_empty() && nmt_fast_count > 0 {
                progress.message = format!(
                    "本地 Q8 NMT 已完成 {nmt_fast_count} 段，剩余 {} 段难句升级 AI 精翻...",
                    llm_groups.len()
                );
                emit_progress(app, progress);
            }
        }
    } else {
        llm_groups = dedup_groups;
    }

    // 2. Page-aware smart multi-segment batching (keeps each batch tight to one page so P0 pops in <500ms)
    let (max_batch_items, max_batch_chars) = match provider {
        ProviderKind::FreeBuiltin => (16usize, 3_600usize),
        ProviderKind::LocalOpenai => (4usize, 1_000usize),
        ProviderKind::OfflineTiny => (1usize, 800usize),
        _ => (6usize, 2_000usize),
    };
    let mut batches: Vec<PendingBatch> = Vec::new();
    let mut cur_items: Vec<(String, Option<String>, Vec<usize>)> = Vec::new();
    let mut cur_chars = 0usize;
    let mut cur_page: Option<usize> = None;
    for (text, cache_key, indices, page_index) in llm_groups {
        let len = text.chars().count();
        let page_switched = cur_page.is_some_and(|p| p != page_index);
        if !cur_items.is_empty()
            && (page_switched
                || cur_items.len() >= max_batch_items
                || cur_chars + len > max_batch_chars)
        {
            batches.push(PendingBatch {
                min_page: cur_page.unwrap_or(0),
                items: std::mem::take(&mut cur_items),
            });
            cur_chars = 0;
            cur_page = None;
        }
        cur_page = Some(cur_page.map_or(page_index, |p| p.min(page_index)));
        cur_chars += len;
        cur_items.push((text, cache_key, indices));
    }
    if !cur_items.is_empty() {
        batches.push(PendingBatch {
            min_page: cur_page.unwrap_or(0),
            items: cur_items,
        });
    }

    let rate_limited = !matches!(provider, ProviderKind::LocalOpenai | ProviderKind::FreeBuiltin);
    let concurrency = match provider {
        ProviderKind::LocalOpenai => 1,
        ProviderKind::FreeBuiltin => 4,
        _ => config.rate_limit.max_concurrency.clamp(2, 6),
    };

    // 3. Dynamic viewport-gravity priority queue: workers always pull the batch closest to the user's visible page!
    if !batches.is_empty() {
        let queue = Arc::new(Mutex::new(batches));
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Result<Vec<(Vec<usize>, String)>>>();
        let source_lang_arc = Arc::new(artifact.source_lang.clone());
        let target_lang_arc = Arc::new(artifact.target_lang.clone());
        let config_arc = Arc::new(config.clone());

        let worker_count = concurrency.min(queue.lock().map(|q| q.len()).unwrap_or(1)).max(1);
        let mut workers = Vec::with_capacity(worker_count);
        for _ in 0..worker_count {
            let queue = Arc::clone(&queue);
            let tx = tx.clone();
            let app_w = app.clone();
            let cancel_w = cancellation.clone();
            let vp_w = Arc::clone(viewport_page);
            let cfg_w = Arc::clone(&config_arc);
            let src_w = Arc::clone(&source_lang_arc);
            let tgt_w = Arc::clone(&target_lang_arc);

            workers.push(tauri::async_runtime::spawn(async move {
                let state_w = app_w.state::<AppState>();
                loop {
                    if cancel_w.is_cancelled() {
                        break;
                    }
                    let next_batch = {
                        let Ok(mut guard) = queue.lock() else { break };
                        pop_highest_priority_batch(&mut guard, vp_w.load(Ordering::Relaxed))
                    };
                    let Some(batch) = next_batch else { break };
                    let batch_items = batch.items;
                    let texts: Vec<String> = batch_items.iter().map(|(t, _, _)| t.clone()).collect();

                    let batch_res: Result<Vec<(Vec<usize>, String)>> = async {
                        let batch_attempt = if texts.len() > 1 {
                            let _permit = if rate_limited {
                                let limiter = state_w
                                    .rate_limiter
                                    .lock()
                                    .map_err(|_| AppError::State)?
                                    .clone();
                                Some(limiter.acquire().await?)
                            } else {
                                None
                            };
                            let store = state_w.config.read().await;
                            state_w
                                .provider_client
                                .translate_batch(
                                    &cfg_w, &store, provider, &texts, &src_w, &tgt_w,
                                )
                                .await
                                .ok()
                                .flatten()
                                .map(|(out, _)| out)
                        } else {
                            None
                        };

                        let resolved: Vec<String> = match batch_attempt {
                            Some(out) if out.len() == batch_items.len() => out,
                            _ => {
                                let mut fallback = Vec::with_capacity(batch_items.len());
                                for (text, _, _) in &batch_items {
                                    if cancel_w.is_cancelled() {
                                        return Err(AppError::Cancelled);
                                    }
                                    let req = TextTranslateRequest {
                                        text: text.clone(),
                                        source_lang: (*src_w).clone(),
                                        target_lang: (*tgt_w).clone(),
                                        provider: Some(provider),
                                        glossary: None,
                                    };
                                    let translated = translate_uncached(
                                        &state_w, &cfg_w, provider, &req, None, rate_limited,
                                    )
                                    .await?;
                                    fallback.push(translated);
                                }
                                fallback
                            }
                        };

                        let mut to_cache: Vec<(String, String)> = Vec::new();
                        let mut results: Vec<(Vec<usize>, String)> =
                            Vec::with_capacity(batch_items.len());
                        for ((_, cache_key, indices), translated) in
                            batch_items.into_iter().zip(resolved.into_iter())
                        {
                            if let Some(key) = cache_key {
                                to_cache.push((key, translated.clone()));
                            }
                            results.push((indices, translated));
                        }
                        if !to_cache.is_empty() {
                            let _ = state_w.cache.put_cached_batch(&to_cache);
                        }
                        Ok(results)
                    }
                    .await;

                    let failed = batch_res.is_err();
                    if tx.send(batch_res).is_err() || failed {
                        break;
                    }
                }
            }));
        }
        drop(tx);

        while let Some(batch_res) = rx.recv().await {
            let items = batch_res?;
            let mut deltas = Vec::new();
            for (indices, text) in items {
                for idx in indices {
                    let seg = &mut segments[idx];
                    seg.target_text = text.clone();
                    seg.cached = false;
                    progress.completed_segments += 1;
                    deltas.push(SegmentDelta {
                        id: seg.id.clone(),
                        page_index: seg.page_index,
                        target_text: seg.target_text.clone(),
                        cached: false,
                    });
                }
            }
            if !deltas.is_empty() {
                progress.percent = if progress.total_segments > 0 {
                    99.0 * progress.completed_segments as f64 / progress.total_segments as f64
                } else {
                    99.0
                };
                progress.message = format!(
                    "正在流式翻译文档，已完成 {}/{} 段",
                    progress.completed_segments, progress.total_segments,
                );
                emit_progress(app, progress);
                let _ = app.emit(
                    "doc:segment_batch",
                    SegmentBatchEvent {
                        job_id: progress.job_id.clone(),
                        updates: deltas,
                        completed_segments: progress.completed_segments,
                        total_segments: progress.total_segments,
                        cache_hits: progress.cache_hits,
                        percent: progress.percent,
                    },
                );
            }
        }
        for w in workers {
            let _ = w.await;
        }
    }

    artifact.cache_hits = progress.cache_hits;
    artifact.total_segments = total_segments;
    artifact.segments = segments;
    if translate_pdf_images {
        translate_pdf_figures(app, state, &config, &mut artifact, progress).await;
    }
    Ok(artifact)
}

async fn translate_pdf_figures(
    app: &AppHandle,
    state: &AppState,
    config: &AppConfig,
    artifact: &mut BilingualDocumentArtifact,
    progress: &mut JobProgressEvent,
) {
    progress.message = "正在提取 PDF 中的嵌入图片…".into();
    emit_progress(app, progress);
    let Ok(directory) = tempfile::tempdir() else { return };
    let resource_dir = state.resource_dir.as_deref();
    let images = ocr::extract_pdf_embedded_images(
        Path::new(&artifact.original_path), directory.path(), resource_dir,
    ).await;
    if images.is_empty() {
        return;
    }
    progress.message = format!("正在识别 PDF 中 {} 张图片的文字…", images.len());
    emit_progress(app, progress);
    let (page_indices, paths): (Vec<_>, Vec<_>) =
        images.into_iter().map(|image| (image.page_index, image.path)).unzip();
    let tokens = state.config.read().await.tokens();
    let vision = (&*state.provider_client, config, tokens.as_ref(), artifact.provider);
    let Ok(texts) = ocr::ocr_images(&paths, &artifact.source_lang, resource_dir, vision).await else {
        return;
    };
    let figures = figure_segments(page_indices.into_iter().zip(texts));
    let _ = translate_figures(app, state, config, artifact, figures, progress).await;
}

fn figure_segments(texts: impl IntoIterator<Item = (usize, String)>) -> Vec<BilingualSegment> {
    texts.into_iter().enumerate().filter_map(|(index, (page_index, text))| {
        let text = text.trim();
        (!text.is_empty()).then(|| BilingualSegment {
            id: format!("figure:{page_index}:{index}"),
            page_index,
            block_type: BlockType::Figure,
            source_text: text.to_owned(),
            target_text: String::new(),
            cached: false,
            bbox: None,
        })
    }).collect()
}

async fn translate_figures(
    app: &AppHandle,
    state: &AppState,
    config: &AppConfig,
    artifact: &mut BilingualDocumentArtifact,
    figures: Vec<BilingualSegment>,
    progress: &mut JobProgressEvent,
) -> Result<()> {
    let count = figures.len();
    if count == 0 {
        return Ok(());
    }
    let best_effort = artifact.meta.format == DocumentFormat::Pdf;
    let concurrency = if artifact.provider == ProviderKind::LocalOpenai {
        1
    } else {
        config.rate_limit.max_concurrency.clamp(1, 6)
    };
    let start_percent = progress.percent;
    progress.stage = JobStage::Translating;
    progress.total_segments = artifact.segments.len() + count;
    progress.completed_segments = artifact.segments.len();
    progress.cache_hits = artifact.cache_hits;
    progress.message = format!("正在翻译 {count} 段图片文字…");
    emit_progress(app, progress);

    let mut translated_figures = {
        let artifact = &*artifact;
        let mut translations = stream::iter(figures).map(|mut segment| async move {
            let request = TextTranslateRequest {
                text: segment.source_text.clone(),
                source_lang: artifact.source_lang.clone(),
                target_lang: artifact.target_lang.clone(),
                provider: Some(artifact.provider),
                glossary: None,
            };
            (segment.target_text, segment.cached) =
                translate_cached(state, config, artifact.provider, &artifact.model, &request).await?;
            Ok::<_, AppError>(segment)
        }).buffered(concurrency);
        let mut translated = Vec::new();
        let mut processed = 0;
        while let Some(result) = translations.next().await {
            processed += 1;
            match result {
                Ok(segment) => {
                    progress.cache_hits += usize::from(segment.cached);
                    progress.completed_segments += 1;
                    translated.push(segment);
                }
                Err(error) if best_effort => {
                    tracing::warn!(%error, "Skipping a PDF figure translation");
                    progress.total_segments -= 1;
                }
                Err(error) => return Err(error),
            }
            progress.percent = start_percent + (99.0 - start_percent) * processed as f64 / count as f64;
            progress.message = format!("已处理 {processed}/{count} 段图片文字");
            emit_progress(app, progress);
        }
        translated
    };
    artifact.segments.append(&mut translated_figures);
    artifact.segments.sort_by_key(|segment| segment.page_index);
    artifact.total_segments = artifact.segments.len();
    artifact.cache_hits = progress.cache_hits;
    Ok(())
}

fn complete_segment(
    app: &AppHandle,
    progress: &mut JobProgressEvent,
    segment: &mut BilingualSegment,
    text: String,
    cached: bool,
) {
    segment.target_text = text;
    segment.cached = cached;
    progress.cache_hits += usize::from(cached);
    progress.completed_segments += 1;
    progress.percent = 99.0 * progress.completed_segments as f64 / progress.total_segments as f64;
    progress.message = format!(
        "正在翻译文档，已完成 {}/{} 段",
        progress.completed_segments, progress.total_segments,
    );
    emit_progress(app, progress);
}

fn emit_progress(app: &AppHandle, progress: &JobProgressEvent) {
    let _ = app.emit("doc:progress", progress);
}

#[tauri::command]
pub fn cancel_document_translation(state: State<'_, AppState>, job_id: String) -> Result<()> {
    if let Some(token) = state.cancel_tokens.lock().map_err(|_| AppError::State)?.get(&job_id) {
        token.cancel();
    }
    Ok(())
}

#[tauri::command]
pub fn get_document_artifact(state: State<'_, AppState>, job_id: String) -> Result<BilingualDocumentArtifact> {
    state.cache.load_artifact(&job_id)
}

#[tauri::command]
pub async fn compose_preview(state: State<'_, AppState>, req: ComposeLayoutRequest) -> Result<ComposedOutput> {
    let cache = Arc::clone(&state.cache);
    let output_dir = state.app_data_dir.join("previews");
    tokio::task::spawn_blocking(move || {
        let artifact = cache.load_artifact(&req.job_id)?;
        let format = artifact.meta.format;
        let cached_path = output_dir.join(format!(
            "preview-{}-{}-{}.{}",
            hex::encode(artifact.job_id.as_bytes()),
            req.layout_mode.name(),
            req.order.name(),
            format.extension()
        ));
        if let Ok(meta) = fs::metadata(&cached_path) {
            if meta.is_file() && meta.len() > 0 {
                let rendered_markdown = if matches!(format, DocumentFormat::Md | DocumentFormat::Image) {
                    fs::read_to_string(&cached_path).ok()
                } else {
                    None
                };
                return Ok(ComposedOutput {
                    job_id: artifact.job_id,
                    format,
                    layout_mode: req.layout_mode,
                    order: req.order,
                    preview_path: cached_path.to_string_lossy().into_owned(),
                    mime_type: format.mime_type().to_owned(),
                    byte_size: meta.len(),
                    rendered_markdown,
                });
            }
        }
        documents::compose_document(&artifact, req.layout_mode, req.order, &output_dir)
    }).await?
}

#[tauri::command]
pub async fn export_composed_document(
    app: AppHandle,
    state: State<'_, AppState>,
    req: ExportDocumentRequest,
) -> Result<ExportResult> {
    let cache = Arc::clone(&state.cache);
    let app_data_dir = state.app_data_dir.clone();
    tokio::task::spawn_blocking(move || {
        let artifact = cache.load_artifact(&req.job_id)?;
        let output = documents::compose_document(
            &artifact, req.layout_mode, req.order, &app_data_dir.join("previews"),
        )?;
        let destination_path = if req.destination_path.is_empty() {
            let path = documents::default_export_path(
                &app_data_dir, &artifact.meta.file_name, output.format, req.layout_mode, req.order,
            );
            fs::create_dir_all(app_data_dir.join("exports"))?;
            path.to_string_lossy().into_owned()
        } else {
            req.destination_path
        };
        let mut source = fs::File::open(output.preview_path)?;
        let byte_size = if let Some(url) = documents::staging::document_url(&destination_path)? {
            let mut options = OpenOptions::new();
            options.read(false).write(true).create(true).truncate(true);
            documents::staging::with_url_file(&app, &url, options, |mut destination| {
                Ok(std::io::copy(&mut source, &mut destination)?)
            })?
        } else {
            documents::write_output(Path::new(&destination_path), |destination| {
                Ok(std::io::copy(&mut source, destination)?)
            })?
        };
        Ok(ExportResult {
            destination_path,
            byte_size,
            format: output.format,
        })
    }).await?
}

#[tauri::command]
pub async fn read_local_file_bytes(
    state: State<'_, AppState>,
    path: String,
) -> Result<tauri::ipc::Response> {
    let app_data_dir = state.app_data_dir.clone();
    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>> {
        let target = PathBuf::from(&path);
        if !target.is_file() {
            return Err(AppError::Invalid("无法找到目标预览文件".into()));
        }
        let canonical_target = fs::canonicalize(&target)?;
        let inside_app_data = fs::canonicalize(&app_data_dir)
            .map(|root| canonical_target.starts_with(root))
            .unwrap_or(false);
        let allowed_ext = canonical_target
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .is_some_and(|e| {
                matches!(
                    e.as_str(),
                    "pdf" | "docx" | "pptx" | "md" | "markdown" | "png" | "jpg" | "jpeg" | "webp" | "bmp"
                )
            });
        if !inside_app_data && !allowed_ext {
            return Err(AppError::Invalid("不支持读取该路径的文件".into()));
        }
        Ok(fs::read(&canonical_target)?)
    })
    .await??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats> {
    state.cache.get_stats()
}

#[tauri::command]
pub fn clear_translation_cache(state: State<'_, AppState>) -> Result<()> {
    state.cache.clear_cache()
}

struct PendingBatch {
    min_page: usize,
    items: Vec<(String, Option<String>, Vec<usize>)>,
}

fn page_priority(batch_page: usize, target_page: usize) -> usize {
    if batch_page == target_page {
        0
    } else if batch_page == target_page.saturating_add(1) {
        1
    } else if batch_page.saturating_add(1) == target_page {
        2
    } else if batch_page == target_page.saturating_add(2) {
        3
    } else {
        10 + batch_page.abs_diff(target_page)
    }
}

fn pop_highest_priority_batch(
    queue: &mut Vec<PendingBatch>,
    target_page: usize,
) -> Option<PendingBatch> {
    if queue.is_empty() {
        return None;
    }
    let best_idx = queue
        .iter()
        .enumerate()
        .min_by_key(|(idx, batch)| (page_priority(batch.min_page, target_page), batch.min_page, *idx))
        .map(|(idx, _)| idx)?;
    Some(queue.remove(best_idx))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn viewport_priority_queue_preempts_to_target_page_and_neighbors() {
        let mut queue: Vec<PendingBatch> = [0, 1, 2, 10, 46, 47, 48, 49, 80]
            .into_iter()
            .map(|p| PendingBatch { min_page: p, items: Vec::new() })
            .collect();
        // User jumps to page 47 -> scheduler immediately pops 47, 48, 46, 49 before other pages!
        let mut order = Vec::new();
        while let Some(b) = pop_highest_priority_batch(&mut queue, 47) {
            order.push(b.min_page);
        }
        assert_eq!(&order[..4], &[47, 48, 46, 49]);
    }

    #[test]
    fn figure_segments_keep_original_page_indices_when_ocr_is_empty() {
        let figures = figure_segments([
            (2, "  ".into()), (4, " label ".into()), (4, "caption".into()), (7, "legend".into()),
        ]);
        assert_eq!(figures.iter().map(|figure| figure.page_index).collect::<Vec<_>>(), [4, 4, 7]);
        assert!(figures.iter().all(|figure| figure.block_type == BlockType::Figure));
        assert_ne!(figures[0].id, figures[1].id);
        assert_eq!(figures[0].source_text, "label");
    }
}
