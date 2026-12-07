use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, Eq, Hash, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderKind {
    #[default]
    FreeBuiltin,
    OfflineTiny,
    ChatgptOauth,
    Openai,
    Gemini,
    LocalOpenai,
    CustomOpenai,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentFormat {
    Docx,
    Pptx,
    Pdf,
    Md,
    Image,
}

impl DocumentFormat {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Docx => "docx",
            Self::Pptx => "pptx",
            Self::Pdf => "pdf",
            Self::Md | Self::Image => "md",
        }
    }

    pub fn mime_type(self) -> &'static str {
        match self {
            Self::Docx => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            Self::Pptx => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            Self::Pdf => "application/pdf",
            Self::Md | Self::Image => "text/markdown",
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LayoutMode {
    TranslatedOnly,
    SideBySide,
    TopBottom,
    AlternatingPages,
}

impl LayoutMode {
    pub fn name(self) -> &'static str {
        match self {
            Self::TranslatedOnly => "translated_only",
            Self::SideBySide => "side_by_side",
            Self::TopBottom => "top_bottom",
            Self::AlternatingPages => "alternating_pages",
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BilingualOrder {
    SourceFirst,
    TargetFirst,
}

impl BilingualOrder {
    pub fn pair<T>(self, source: T, target: T) -> [T; 2] {
        match self {
            Self::SourceFirst => [source, target],
            Self::TargetFirst => [target, source],
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::SourceFirst => "source_first",
            Self::TargetFirst => "target_first",
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BlockType {
    Heading,
    Paragraph,
    ListItem,
    TableCell,
    SlideText,
    Code,
    Quote,
    Figure,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStage {
    Parsing,
    Translating,
    Composing,
    Done,
    Cancelled,
    Error,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RateLimitConfig {
    pub requests_per_minute: u32,
    pub max_concurrency: usize,
    pub min_interval_ms: u64,
}

impl Default for RateLimitConfig {
    fn default() -> Self {
        Self { requests_per_minute: 30, max_concurrency: 2, min_interval_ms: 1_000 }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ProviderCredentials {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub openai_api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub openai_base_url: Option<String>,
    pub openai_model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gemini_api_key: Option<String>,
    pub gemini_model: String,
    pub local_base_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_api_key: Option<String>,
    pub local_model: String,
    pub chatgpt_model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_api_key: Option<String>,
    pub custom_model: String,
    pub free_engine: String,
    pub offline_model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning_effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service_tier: Option<String>,
}

impl Default for ProviderCredentials {
    fn default() -> Self {
        Self {
            openai_api_key: None,
            openai_base_url: None,
            openai_model: "gpt-6.2-sol".into(),
            gemini_api_key: None,
            gemini_model: "gemini-4-neon".into(),
            local_base_url: "http://localhost:11434/v1".into(),
            local_api_key: None,
            local_model: "qwen3.5:4b".into(),
            chatgpt_model: "gpt-6.2-sol".into(),
            custom_label: Some("自定义 API".into()),
            custom_base_url: None,
            custom_api_key: None,
            custom_model: "qwen4-max".into(),
            free_engine: "auto".into(),
            offline_model: "opus-mt".into(),
            reasoning_effort: Some("medium".into()),
            service_tier: Some("fast".into()),
        }
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct OAuthSessionInfo {
    pub connected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_message: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AppConfig {
    pub active_provider: ProviderKind,
    pub default_source_lang: String,
    pub default_target_lang: String,
    pub credentials: ProviderCredentials,
    pub rate_limit: RateLimitConfig,
    pub enable_cache: bool,
    #[serde(default = "default_true")]
    pub enable_hybrid_nmt: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub babeldoc_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_llm_dir: Option<String>,
    pub chatgpt_oauth: OAuthSessionInfo,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            active_provider: ProviderKind::default(),
            default_source_lang: "auto".into(),
            default_target_lang: "zh".into(),
            credentials: ProviderCredentials::default(),
            rate_limit: RateLimitConfig::default(),
            enable_cache: true,
            enable_hybrid_nmt: true,
            babeldoc_path: None,
            local_llm_dir: None,
            chatgpt_oauth: OAuthSessionInfo::default(),
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderHealth {
    pub provider: ProviderKind,
    pub ok: bool,
    pub latency_ms: u64,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_model: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineEnvironmentStatus {
    pub babeldoc_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub babeldoc_command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub babeldoc_version: Option<String>,
    pub uvx_available: bool,
    pub python_available: bool,
    pub hint: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextTranslateRequest {
    pub text: String,
    pub source_lang: String,
    pub target_lang: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<ProviderKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glossary: Option<BTreeMap<String, String>>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextTranslateResponse {
    pub translated_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_source_lang: Option<String>,
    pub provider: ProviderKind,
    pub model: String,
    pub cached: bool,
    pub elapsed_ms: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageTranslateRequest {
    pub image_base64: String,
    pub mime_type: String,
    pub source_lang: String,
    pub target_lang: String,
    pub provider: Option<ProviderKind>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageTranslateResponse {
    pub extracted_text: String,
    pub translated_text: String,
    pub provider: ProviderKind,
    pub model: String,
    pub elapsed_ms: u64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMeta {
    pub file_path: String,
    pub file_name: String,
    pub format: DocumentFormat,
    pub size_bytes: u64,
    pub page_count: usize,
    pub segment_estimate: usize,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentTranslateRequest {
    pub file_path: String,
    pub source_lang: String,
    pub target_lang: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<ProviderKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_babeldoc_for_pdf: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translate_images: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_extracted_segments: Option<Vec<BilingualSegment>>,
}

#[cfg(test)]
mod image_ipc_tests {
    use super::*;

    #[test]
    fn image_format_and_figure_block_match_ipc() {
        let format = serde_json::from_str::<DocumentFormat>(r#""image""#).unwrap();
        assert_eq!(format, DocumentFormat::Image);
        assert_eq!(serde_json::to_string(&format).unwrap(), r#""image""#);
        assert_eq!(format.extension(), "md");
        assert_eq!(format.mime_type(), "text/markdown");

        let block = serde_json::from_str::<BlockType>(r#""figure""#).unwrap();
        assert_eq!(block, BlockType::Figure);
        assert_eq!(serde_json::to_string(&block).unwrap(), r#""figure""#);
    }

    #[test]
    fn translate_images_accepts_omitted_and_explicit_values() {
        let base = serde_json::json!({"filePath": "sample.pdf", "sourceLang": "en", "targetLang": "zh"});
        let request: DocumentTranslateRequest = serde_json::from_value(base.clone()).unwrap();
        assert_eq!(request.translate_images, None);
        assert!(serde_json::to_value(request).unwrap().get("translateImages").is_none());
        for value in [true, false] {
            let mut input = base.clone();
            input["translateImages"] = value.into();
            let request: DocumentTranslateRequest = serde_json::from_value(input.clone()).unwrap();
            assert_eq!(request.translate_images, Some(value));
            assert_eq!(serde_json::to_value(request).unwrap(), input);
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentJobStarted {
    pub job_id: String,
    pub meta: DocumentMeta,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobProgressEvent {
    pub job_id: String,
    pub stage: JobStage,
    pub percent: f64,
    pub completed_segments: usize,
    pub total_segments: usize,
    pub cache_hits: usize,
    pub engine: String,
    pub message: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BilingualSegment {
    pub id: String,
    pub page_index: usize,
    pub block_type: BlockType,
    pub source_text: String,
    pub target_text: String,
    pub cached: bool,
    /// Optional normalized visual bounding box `[x, y, width, height]` in 0..1 page coordinates (top-left origin).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bbox: Option<[f32; 4]>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BilingualDocumentArtifact {
    pub job_id: String,
    pub created_at: DateTime<Utc>,
    pub meta: DocumentMeta,
    pub source_lang: String,
    pub target_lang: String,
    pub provider: ProviderKind,
    pub model: String,
    pub engine: String,
    pub original_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub translated_mono_path: Option<String>,
    pub segments: Vec<BilingualSegment>,
    pub cache_hits: usize,
    pub total_segments: usize,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeLayoutRequest {
    pub job_id: String,
    pub layout_mode: LayoutMode,
    pub order: BilingualOrder,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposedOutput {
    pub job_id: String,
    pub format: DocumentFormat,
    pub layout_mode: LayoutMode,
    pub order: BilingualOrder,
    pub preview_path: String,
    pub mime_type: String,
    pub byte_size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rendered_markdown: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDocumentRequest {
    pub job_id: String,
    pub layout_mode: LayoutMode,
    pub order: BilingualOrder,
    pub destination_path: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub destination_path: String,
    pub byte_size: u64,
    pub format: DocumentFormat,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub entry_count: u64,
    pub db_size_bytes: u64,
    pub total_hits: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentErrorEvent {
    pub job_id: String,
    pub message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentDelta {
    pub id: String,
    pub page_index: usize,
    pub target_text: String,
    pub cached: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentBatchEvent {
    pub job_id: String,
    pub updates: Vec<SegmentDelta>,
    pub completed_segments: usize,
    pub total_segments: usize,
    pub cache_hits: usize,
    pub percent: f64,
}
