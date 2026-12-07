export type ProviderKind =
  | "free_builtin"
  | "offline_tiny"
  | "chatgpt_oauth"
  | "openai"
  | "gemini"
  | "local_openai"
  | "custom_openai";

export type DocumentFormat = "docx" | "pptx" | "pdf" | "md" | "image";

export type LayoutMode =
  | "translated_only"
  | "side_by_side"
  | "top_bottom"
  | "alternating_pages";

export type BilingualOrder = "source_first" | "target_first";

export interface RateLimitConfig {
  requestsPerMinute: number;
  maxConcurrency: number;
  minIntervalMs: number;
}

export type ReasoningEffort = "low" | "medium" | "high" | "xhigh";
export type ServiceTier = "standard" | "fast";

export interface ProviderCredentials {
  openaiApiKey?: string;
  openaiBaseUrl?: string;
  openaiModel: string;
  geminiApiKey?: string;
  geminiModel: string;
  localBaseUrl: string;
  localApiKey?: string;
  localModel: string;
  chatgptModel: string;
  customLabel?: string;
  customBaseUrl?: string;
  customApiKey?: string;
  customModel: string;
  freeEngine: string;
  offlineModel: string;
  reasoningEffort?: ReasoningEffort;
  serviceTier?: ServiceTier;
}

export interface OAuthSessionInfo {
  connected: boolean;
  accountEmail?: string;
  planType?: string;
  expiresAt?: string;
  statusMessage?: string;
}

export interface AppConfig {
  activeProvider: ProviderKind;
  defaultSourceLang: string;
  defaultTargetLang: string;
  credentials: ProviderCredentials;
  rateLimit: RateLimitConfig;
  enableCache: boolean;
  enableHybridNmt?: boolean;
  babeldocPath?: string;
  localLlmDir?: string;
  chatgptOAuth: OAuthSessionInfo;
}

export interface ProviderHealth {
  provider: ProviderKind;
  ok: boolean;
  latencyMs: number;
  message: string;
  resolvedModel?: string;
}

export interface EngineEnvironmentStatus {
  babeldocAvailable: boolean;
  babeldocCommand?: string;
  babeldocVersion?: string;
  uvxAvailable: boolean;
  pythonAvailable: boolean;
  hint: string;
}

export interface TextTranslateRequest {
  text: string;
  sourceLang: string;
  targetLang: string;
  provider?: ProviderKind;
  glossary?: Record<string, string>;
}

export interface TextTranslateResponse {
  translatedText: string;
  detectedSourceLang?: string;
  provider: ProviderKind;
  model: string;
  cached: boolean;
  elapsedMs: number;
}

export interface ImageTranslateRequest {
  imageBase64: string;
  mimeType: string;
  sourceLang: string;
  targetLang: string;
  provider?: ProviderKind;
}

export interface ImageTranslateResponse {
  extractedText: string;
  translatedText: string;
  provider: ProviderKind;
  model: string;
  elapsedMs: number;
}

export interface DocumentMeta {
  filePath: string;
  fileName: string;
  format: DocumentFormat;
  sizeBytes: number;
  pageCount: number;
  segmentEstimate: number;
}

export interface DocumentTranslateRequest {
  filePath: string;
  sourceLang: string;
  targetLang: string;
  provider?: ProviderKind;
  useBabeldocForPdf?: boolean;
  translateImages?: boolean;
  preExtractedSegments?: BilingualSegment[];
}

export interface DocumentJobStarted {
  jobId: string;
  meta: DocumentMeta;
}

export interface SegmentDelta {
  id: string;
  pageIndex: number;
  targetText: string;
  cached: boolean;
}

export interface SegmentBatchEvent {
  jobId: string;
  updates: SegmentDelta[];
  completedSegments: number;
  totalSegments: number;
  cacheHits: number;
  percent: number;
}

export interface JobProgressEvent {
  jobId: string;
  stage: "parsing" | "translating" | "composing" | "done" | "cancelled" | "error";
  percent: number;
  completedSegments: number;
  totalSegments: number;
  cacheHits: number;
  engine: string;
  message: string;
}

export interface BilingualSegment {
  id: string;
  pageIndex: number;
  blockType: "heading" | "paragraph" | "list_item" | "table_cell" | "slide_text" | "code" | "quote" | "figure";
  sourceText: string;
  targetText: string;
  cached: boolean;
  bbox?: [number, number, number, number];
}

export interface BilingualDocumentArtifact {
  jobId: string;
  createdAt: string;
  meta: DocumentMeta;
  sourceLang: string;
  targetLang: string;
  provider: ProviderKind;
  model: string;
  engine: string;
  originalPath: string;
  translatedMonoPath?: string;
  segments: BilingualSegment[];
  cacheHits: number;
  totalSegments: number;
}

export interface ComposeLayoutRequest {
  jobId: string;
  layoutMode: LayoutMode;
  order: BilingualOrder;
}

export interface ComposedOutput {
  jobId: string;
  format: DocumentFormat;
  layoutMode: LayoutMode;
  order: BilingualOrder;
  previewPath: string;
  mimeType: string;
  byteSize: number;
  renderedMarkdown?: string;
}

export interface ExportDocumentRequest {
  jobId: string;
  layoutMode: LayoutMode;
  order: BilingualOrder;
  destinationPath: string;
}

export interface ExportResult {
  destinationPath: string;
  byteSize: number;
  format: DocumentFormat;
}

export interface CacheStats {
  entryCount: number;
  dbSizeBytes: number;
  totalHits: number;
}

export type LocalLlmPresetId =
  | "qwen4-9b"
  | "qwen4-35b-lite"
  | "qwen3.5-0.8b"
  | "qwen3.5-2b"
  | "qwen3.5-4b"
  | "qwen3.5-9b"
  | "qwen3-0.6b"
  | "qwen3-1.7b";

export interface LocalLlmStatus {
  installed: boolean;
  running: boolean;
  nativeEngine?: boolean;
  cachedModels?: string[];
  activeModelId?: string;
  baseUrl?: string;
  modelFileBytes?: number;
  message: string;
}

export interface LocalLlmProgressEvent {
  stage: "engine" | "model" | "starting" | "ready" | "cancelled" | "error";
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

export interface StorageLocationOption {
  id: string;
  label: string;
  path: string;
  freeBytes: number;
  totalBytes: number;
  active: boolean;
}

export interface ModelRecommendationCandidate {
  id: LocalLlmPresetId;
  label: string;
  sizeBytes: number;
  cached: boolean;
  recommended: boolean;
  fitsRam: boolean;
  fitsDisk: boolean;
  note: string;
}

export interface DeviceProfile {
  platform: "windows" | "macos" | "android" | "ios" | "linux";
  arch: string;
  cpuCores: number;
  totalRamBytes: number;
  availableRamBytes: number;
  nativeEngine: boolean;
  armDotprod: boolean;
  armI8mm: boolean;
  targetDir: string;
  diskFreeBytes: number;
  diskTotalBytes: number;
  bestPreset: LocalLlmPresetId;
  recommendationReason: string;
  diskSufficient: boolean;
  candidates: ModelRecommendationCandidate[];
  storageLocations: StorageLocationOption[];
}

export interface StorageItem {
  id: string;
  kind: "preset" | "part" | "custom" | "nmt" | "engine" | "doc_cache" | "sqlite_db";
  name: string;
  sizeBytes: number;
  path: string;
  running: boolean;
  deletable: boolean;
}

export type NmtPairId = "en-zh" | "zh-en";

export interface NmtPairStatus {
  id: NmtPairId;
  label: string;
  installed: boolean;
  loaded: boolean;
  sizeBytes: number;
  estimatedDownloadBytes: number;
}

export interface NmtStatus {
  pairs: NmtPairStatus[];
  anyInstalled: boolean;
}

export interface NmtProgressEvent {
  pairId: NmtPairId;
  stage: "tokenizer" | "downloading" | "quantizing" | "ready" | "error";
  percent: number;
  message: string;
}

export interface StorageOverview {
  modelDirPath: string;
  modelDirFreeBytes: number;
  modelDirTotalBytes: number;
  appDataPath: string;
  appDataFreeBytes: number;
  appDataTotalBytes: number;
  modelsBytes: number;
  partsBytes: number;
  enginesBytes: number;
  docCacheBytes: number;
  sqliteDbBytes: number;
  totalFolioBytes: number;
  items: StorageItem[];
}

export interface DeleteLocalLlmResult {
  status: LocalLlmStatus;
  overview: StorageOverview;
  fallbackToFree: boolean;
  freedBytes: number;
}
