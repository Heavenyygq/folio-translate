import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { openPath } from "@tauri-apps/plugin-opener";
import type {
  AppConfig,
  BilingualDocumentArtifact,
  BilingualOrder,
  CacheStats,
  ComposeLayoutRequest,
  ComposedOutput,
  DeleteLocalLlmResult,
  DeviceProfile,
  DocumentJobStarted,
  DocumentMeta,
  DocumentTranslateRequest,
  EngineEnvironmentStatus,
  ExportDocumentRequest,
  ExportResult,
  ImageTranslateRequest,
  ImageTranslateResponse,
  JobProgressEvent,
  LayoutMode,
  LocalLlmPresetId,
  LocalLlmProgressEvent,
  LocalLlmStatus,
  NmtPairId,
  NmtProgressEvent,
  NmtStatus,
  OAuthSessionInfo,
  ProviderHealth,
  ProviderKind,
  SegmentBatchEvent,
  StorageOverview,
  TextTranslateRequest,
  TextTranslateResponse,
} from "@/types/ipc";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isIosRuntime(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  if (isIosRuntime()) return false;
  const ua = navigator.userAgent || "";
  const plat = navigator.platform || "";
  return /Mac/i.test(plat) || /Macintosh/i.test(ua);
}

export function isMobileRuntime(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android/i.test(ua) || isIosRuntime();
}

// ---------- Demo fallback state (used only when previewing outside Tauri webview) ----------
let demoConfig: AppConfig = {
  activeProvider: "free_builtin",
  defaultSourceLang: "auto",
  defaultTargetLang: "zh",
  credentials: {
    openaiModel: "gpt-6.2-sol",
    geminiModel: "gemini-4-neon",
    localBaseUrl: "http://localhost:11434/v1",
    localModel: "qwen3.5:4b",
    chatgptModel: "gpt-6.2-sol",
    customLabel: "通义千问 · 百炼",
    customBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    customModel: "qwen4-max",
    freeEngine: "auto",
    offlineModel: "opus-mt",
    reasoningEffort: "medium",
    serviceTier: "fast",
  },
  rateLimit: {
    requestsPerMinute: 30,
    maxConcurrency: 2,
    minIntervalMs: 1000,
  },
  enableCache: true,
  enableHybridNmt: true,
  chatgptOAuth: {
    connected: false,
    statusMessage: "使用 ChatGPT 订阅账号一键登录，无需手动配置 API Key",
  },
};

const demoTextCache = new Map<string, string>();
let demoCacheHits = 0;
const demoArtifacts = new Map<string, BilingualDocumentArtifact>();

const DEMO_SEGMENTS: BilingualDocumentArtifact["segments"] = [
  {
    id: "0:0",
    pageIndex: 0,
    blockType: "heading",
    sourceText: "1. Translating Documents Without Breaking Their Soul",
    targetText: "1. 在不破坏版式灵魂的前提下翻译文档",
    cached: false,
  },
  {
    id: "0:1",
    pageIndex: 0,
    blockType: "paragraph",
    sourceText:
      "Modern knowledge workers read research papers, slide decks, and product specifications across languages every day. Yet most translation tools force a painful trade-off: either copy raw text out of a document and lose every table, figure, and hierarchy, or pay to re-translate the entire file every time you want a different bilingual layout.",
    targetText:
      "现代知识工作者每天都在跨语言阅读论文、演示文稿与产品规格书。然而大多数翻译工具都迫使我们做出痛苦取舍：要么把纯文本复制出来翻译，丢失所有表格、图表与层级结构；要么每次想换一种双语对照排版，就不得不重新消耗额度把整份文档再翻译一遍。",
    cached: false,
  },
  {
    id: "0:2",
    pageIndex: 0,
    blockType: "quote",
    sourceText:
      "Translate once into a structured bilingual artifact, then compose any reading layout locally in milliseconds.",
    targetText:
      "只翻译一次，生成结构化双语中间产物；随后在本地毫秒级自由拼装任意阅读排版。",
    cached: true,
  },
  {
    id: "1:0",
    pageIndex: 1,
    blockType: "heading",
    sourceText: "2. Local-First Caching & Gentle Rate Limiting",
    targetText: "2. 本地优先缓存与温和限速策略",
    cached: false,
  },
  {
    id: "1:1",
    pageIndex: 1,
    blockType: "paragraph",
    sourceText:
      "Long PDFs and slide decks often contain hundreds of segments. By hashing each normalized paragraph together with the target language and model identifier into an embedded SQLite database, interrupted jobs resume instantaneously without spending duplicate tokens.",
    targetText:
      "长篇 PDF 与演示文稿往往包含数百个文本片段。通过将归一化段落与目标语言、模型标识共同哈希并存入本地嵌入式 SQLite 数据库，即使长文档翻译中途断开，也能瞬间断点续传，不再重复消耗 Token。",
    cached: true,
  },
  {
    id: "1:2",
    pageIndex: 1,
    blockType: "paragraph",
    sourceText:
      "At the same time, a token-bucket rate limiter smooths outbound requests so personal subscriptions and API tiers stay comfortably below rate limits.",
    targetText:
      "与此同时，令牌桶限速器会平滑控制并发与请求节奏，让个人订阅额度与 API 密钥都能稳定运行在限流阈值之内。",
    cached: false,
  },
  {
    id: "2:0",
    pageIndex: 2,
    blockType: "heading",
    sourceText: "3. Four Layouts, One-Click Order Swap",
    targetText: "3. 四种对照排版，一键互换顺序",
    cached: false,
  },
  {
    id: "2:1",
    pageIndex: 2,
    blockType: "paragraph",
    sourceText:
      "Whether you prefer a clean translated-only reading edition, a side-by-side bilingual spread, stacked top-and-bottom paragraphs, or alternating original and translated pages for printing, Folio lets you toggle layouts and swap source/target order live before exporting.",
    targetText:
      "无论你偏爱纯净的仅译文阅读版、左右双栏对照、上下逐段对照，还是适合打印装订的一页原文一页译文交替排版，Folio 都支持在预览区实时切换并一键互换原文与译文顺序，调满意再直接导出。",
    cached: false,
  },
];

function buildDemoMarkdown(
  artifact: BilingualDocumentArtifact,
  layoutMode: LayoutMode,
  order: BilingualOrder
): string {
  const pair = <T,>(s: T, t: T): [T, T] => (order === "source_first" ? [s, t] : [t, s]);
  const formatSeg = (text: string, type: string) => {
    if (type === "heading") return `## ${text}`;
    if (type === "quote") return `> ${text}`;
    return text;
  };

  if (layoutMode === "translated_only") {
    return artifact.segments.map((s) => formatSeg(s.targetText, s.blockType)).join("\n\n");
  }
  if (layoutMode === "top_bottom") {
    return artifact.segments
      .map((s) => {
        const [a, b] = pair(formatSeg(s.sourceText, s.blockType), formatSeg(s.targetText, s.blockType));
        return `${a}\n\n${b}`;
      })
      .join("\n\n---\n\n");
  }
  if (layoutMode === "side_by_side") {
    const [h1, h2] = pair("原文 Source", "译文 Translation");
    const rows = artifact.segments.map((s) => {
      const [a, b] = pair(s.sourceText.replace(/\|/g, "\\|"), s.targetText.replace(/\|/g, "\\|"));
      return `| ${a} | ${b} |`;
    });
    return `| ${h1} | ${h2} |\n| --- | --- |\n${rows.join("\n")}`;
  }
  const pages = new Map<number, typeof artifact.segments>();
  for (const seg of artifact.segments) {
    const list = pages.get(seg.pageIndex) ?? [];
    list.push(seg);
    pages.set(seg.pageIndex, list);
  }
  const chunks: string[] = [];
  for (const [pageIdx, segs] of pages.entries()) {
    const src = segs.map((s) => formatSeg(s.sourceText, s.blockType)).join("\n\n");
    const tgt = segs.map((s) => formatSeg(s.targetText, s.blockType)).join("\n\n");
    const [first, second] = pair(
      `### 第 ${pageIdx + 1} 页 · 原文\n\n${src}`,
      `### 第 ${pageIdx + 1} 页 · 译文\n\n${tgt}`
    );
    chunks.push(first, second);
  }
  return chunks.join("\n\n---\n\n");
}

// ---------- Public IPC API ----------

export async function getAppConfig(): Promise<AppConfig> {
  if (!isTauriRuntime()) return structuredClone(demoConfig);
  return invoke<AppConfig>("get_app_config");
}

export async function saveAppConfig(config: AppConfig): Promise<AppConfig> {
  if (!isTauriRuntime()) {
    demoConfig = structuredClone(config);
    return structuredClone(demoConfig);
  }
  return invoke<AppConfig>("save_app_config", { config });
}

export async function startChatgptOAuth(): Promise<OAuthSessionInfo> {
  if (!isTauriRuntime()) {
    await new Promise((r) => setTimeout(r, 600));
    demoConfig.chatgptOAuth = {
      connected: true,
      accountEmail: "demo@chatgpt.user",
      planType: "Plus",
      statusMessage: "演示模式已连接 ChatGPT 订阅账号",
    };
    return demoConfig.chatgptOAuth;
  }
  return invoke<OAuthSessionInfo>("start_chatgpt_oauth");
}

export async function disconnectChatgptOAuth(): Promise<void> {
  if (!isTauriRuntime()) {
    demoConfig.chatgptOAuth = {
      connected: false,
      statusMessage: "已断开连接",
    };
    return;
  }
  await invoke("disconnect_chatgpt_oauth");
}

export async function testProviderConnection(provider: ProviderKind): Promise<ProviderHealth> {
  if (!isTauriRuntime()) {
    await new Promise((r) => setTimeout(r, 420));
    return {
      provider,
      ok: true,
      latencyMs: 185,
      message: "连接正常（当前为浏览器预览模式）",
      resolvedModel:
        provider === "free_builtin"
          ? `free:${demoConfig.credentials.freeEngine}`
          : provider === "offline_tiny"
            ? demoConfig.credentials.offlineModel
            : provider === "gemini"
              ? demoConfig.credentials.geminiModel
              : provider === "local_openai"
                ? demoConfig.credentials.localModel
                : provider === "custom_openai"
                  ? demoConfig.credentials.customModel
                  : demoConfig.credentials.openaiModel,
    };
  }
  return invoke<ProviderHealth>("test_provider_connection", { provider });
}

export async function detectEngines(): Promise<EngineEnvironmentStatus> {
  if (!isTauriRuntime()) {
    return {
      babeldocAvailable: true,
      babeldocCommand: "babeldoc",
      babeldocVersion: "0.4.x (Demo)",
      uvxAvailable: true,
      pythonAvailable: true,
      hint: "uv tool install babeldoc",
    };
  }
  return invoke<EngineEnvironmentStatus>("detect_engines");
}

export async function installBabeldoc(): Promise<EngineEnvironmentStatus> {
  if (!isTauriRuntime()) {
    await new Promise((r) => setTimeout(r, 800));
    return {
      babeldocAvailable: true,
      babeldocCommand: "babeldoc",
      babeldocVersion: "0.4.x (Demo)",
      uvxAvailable: true,
      pythonAvailable: true,
      hint: "uv tool install babeldoc",
    };
  }
  return invoke<EngineEnvironmentStatus>("install_babeldoc");
}

export async function getLocalLlmStatus(): Promise<LocalLlmStatus> {
  if (!isTauriRuntime()) {
    return {
      installed: false,
      running: false,
      message: "点击一键部署，自动下载独立推理引擎与最新 Qwen3.5 本地大模型（免装 Ollama）",
    };
  }
  return invoke<LocalLlmStatus>("get_local_llm_status");
}

export async function deployLocalLlm(presetId: LocalLlmPresetId): Promise<LocalLlmStatus> {
  if (!isTauriRuntime()) {
    await new Promise((r) => setTimeout(r, 700));
    return {
      installed: true,
      running: true,
      activeModelId: presetId,
      baseUrl: "http://127.0.0.1:18434/v1",
      modelFileBytes: presetId === "qwen3.5-4b" ? 2_550_000_000 : 1_280_000_000,
      message: "本地大模型已部署并运行中（演示模式）",
    };
  }
  return invoke<LocalLlmStatus>("deploy_local_llm", { presetId });
}

export async function stopLocalLlm(): Promise<LocalLlmStatus> {
  if (!isTauriRuntime()) {
    return {
      installed: true,
      running: false,
      message: "本地大模型服务已停止",
    };
  }
  return invoke<LocalLlmStatus>("stop_local_llm");
}

export async function deleteLocalLlmModel(presetId: LocalLlmPresetId): Promise<LocalLlmStatus> {
  if (!isTauriRuntime()) {
    return {
      installed: false,
      running: false,
      cachedModels: [],
      message: "已删除缓存模型（演示模式）",
    };
  }
  return invoke<LocalLlmStatus>("delete_local_llm_model", { presetId });
}

export async function pickLocalGgufFile(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await open({
    multiple: false,
    title: "选择本地 GGUF 模型文件",
    filters: [{ name: "GGUF 模型", extensions: ["gguf"] }],
  });
  if (Array.isArray(selected)) return selected[0] ?? null;
  return selected;
}

export async function deployCustomLocalLlm(filePath: string): Promise<LocalLlmStatus> {
  if (!isTauriRuntime()) {
    return {
      installed: true,
      running: true,
      nativeEngine: true,
      activeModelId: "custom:demo",
      baseUrl: "http://127.0.0.1:18434/v1",
      message: "自定义 GGUF 模型已启动（演示模式）",
    };
  }
  return invoke<LocalLlmStatus>("deploy_custom_local_llm", { filePath });
}

export async function detectDeviceProfile(targetDir?: string): Promise<DeviceProfile> {
  if (!isTauriRuntime()) {
    const mobile = typeof window !== "undefined" && window.innerWidth < 768;
    return {
      platform: mobile ? "android" : "windows",
      arch: mobile ? "aarch64" : "x86_64",
      cpuCores: 8,
      totalRamBytes: (mobile ? 12 : 16) * 1024 ** 3,
      availableRamBytes: (mobile ? 6 : 9) * 1024 ** 3,
      nativeEngine: true,
      armDotprod: mobile,
      armI8mm: mobile,
      targetDir: mobile ? "/data/user/0/app.foliotranslate/files/local-llm" : "F:\\FolioModels",
      diskFreeBytes: 64 * 1024 ** 3,
      diskTotalBytes: 256 * 1024 ** 3,
      bestPreset: mobile ? "qwen3.5-0.8b" : "qwen4-9b",
      recommendationReason: mobile
        ? "检测到 8 GB 内存、剩余空间 64.0 GB，优先推荐 Qwen3.5 0.8B（508MB 轻量流畅省电）。"
        : "检测到 16 GB 内存、剩余空间 64.0 GB，优先推荐 Qwen4 9B 轻量版（离线流畅且兼顾翻译质量）。",
      diskSufficient: true,
      candidates: mobile
        ? [
            { id: "qwen3.5-2b", label: "Qwen3.5 2B", sizeBytes: 1_280_835_840, cached: false, recommended: false, fitsRam: true, fitsDisk: true, note: "1.2GB 手机高配上限" },
            { id: "qwen3-1.7b", label: "Qwen3 1.7B", sizeBytes: 1_107_409_472, cached: false, recommended: false, fitsRam: true, fitsDisk: true, note: "1.0GB 经典双语均衡" },
            { id: "qwen3.5-0.8b", label: "Qwen3.5 0.8B", sizeBytes: 532_517_120, cached: false, recommended: true, fitsRam: true, fitsDisk: true, note: "508MB 新代超轻主力" },
            { id: "qwen3-0.6b", label: "Qwen3 0.6B", sizeBytes: 396_705_472, cached: false, recommended: false, fitsRam: true, fitsDisk: true, note: "378MB 极致省内存" },
          ]
        : [
            { id: "qwen4-35b-lite", label: "Qwen4 35B-A3B Lite", sizeBytes: 15_975_453_888, cached: false, recommended: false, fitsRam: false, fitsDisk: true, note: "高配精翻" },
            { id: "qwen4-9b", label: "Qwen4 9B 轻量版", sizeBytes: 3_270_983_104, cached: false, recommended: true, fitsRam: true, fitsDisk: true, note: "社区剪枝 40 层 MoE" },
            { id: "qwen3.5-4b", label: "Qwen3.5 4B", sizeBytes: 2_740_937_888, cached: false, recommended: false, fitsRam: true, fitsDisk: true, note: "中文稳健主力" },
            { id: "qwen3.5-2b", label: "Qwen3.5 2B", sizeBytes: 1_280_835_840, cached: false, recommended: false, fitsRam: true, fitsDisk: true, note: "轻快低耗" },
          ],
      storageLocations: [
        {
          id: "internal",
          label: mobile ? "应用内置目录" : "默认应用目录",
          path: mobile ? "/data/user/0/app.foliotranslate/files/local-llm" : "F:\\FolioModels",
          freeBytes: 64 * 1024 ** 3,
          totalBytes: 256 * 1024 ** 3,
          active: true,
        },
      ],
    };
  }
  return invoke<DeviceProfile>("detect_device_profile", { targetDir: targetDir ?? null });
}

export async function pickLocalLlmDirectory(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    directory: true,
    multiple: false,
    title: "选择本地模型保存目录",
  });
  if (Array.isArray(selected)) return selected[0] ?? null;
  return selected;
}

export async function setLocalLlmDir(
  newDir: string,
  migrateExisting: boolean
): Promise<DeviceProfile> {
  if (!isTauriRuntime()) {
    return detectDeviceProfile(newDir);
  }
  return invoke<DeviceProfile>("set_local_llm_dir", { newDir, migrateExisting });
}

export async function openLocalLlmDir(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_local_llm_dir");
}

export async function cancelLocalLlmDownload(keepPart = true): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return invoke<boolean>("cancel_local_llm_download", { keepPart });
}

export async function getStorageOverview(): Promise<StorageOverview> {
  if (!isTauriRuntime()) {
    return {
      modelDirPath: "F:\\FolioModels",
      modelDirFreeBytes: 64 * 1024 ** 3,
      modelDirTotalBytes: 256 * 1024 ** 3,
      appDataPath: "F:\\FolioData",
      appDataFreeBytes: 64 * 1024 ** 3,
      appDataTotalBytes: 256 * 1024 ** 3,
      modelsBytes: 3_270_983_104,
      partsBytes: 0,
      enginesBytes: 26_000_000,
      docCacheBytes: 4_200_000,
      sqliteDbBytes: 180_000,
      totalFolioBytes: 3_301_363_104,
      items: [
        {
          id: "qwen4-9b",
          kind: "preset",
          name: "Qwen4 9B 轻量版",
          sizeBytes: 3_270_983_104,
          path: "F:\\FolioModels\\Qwen4-9B-Preview.gguf",
          running: false,
          deletable: true,
        },
        {
          id: "doc-temp-cache",
          kind: "doc_cache",
          name: "文档临时文件与预览缓存",
          sizeBytes: 4_200_000,
          path: "F:\\FolioData",
          running: false,
          deletable: true,
        },
      ],
    };
  }
  return invoke<StorageOverview>("get_storage_overview");
}

export async function deleteLocalLlmItem(
  kind: "preset" | "part" | "custom" | "all",
  id?: string
): Promise<DeleteLocalLlmResult> {
  if (!isTauriRuntime()) {
    const overview = await getStorageOverview();
    return {
      status: { installed: false, running: false, cachedModels: [], message: "已清理（演示模式）" },
      overview,
      fallbackToFree: false,
      freedBytes: 0,
    };
  }
  return invoke<DeleteLocalLlmResult>("delete_local_llm_item", { kind, id: id ?? null });
}

export async function clearDocTempCache(): Promise<StorageOverview> {
  if (!isTauriRuntime()) return getStorageOverview();
  return invoke<StorageOverview>("clear_doc_temp_cache");
}

export async function getNmtStatus(): Promise<NmtStatus> {
  if (!isTauriRuntime()) {
    return {
      anyInstalled: false,
      pairs: [
        {
          id: "en-zh",
          label: "英 → 中 极速 NMT (Opus-MT Q8)",
          installed: false,
          loaded: false,
          sizeBytes: 0,
          estimatedDownloadBytes: 85 * 1024 * 1024,
        },
        {
          id: "zh-en",
          label: "中 → 英 极速 NMT (Opus-MT Q8)",
          installed: false,
          loaded: false,
          sizeBytes: 0,
          estimatedDownloadBytes: 85 * 1024 * 1024,
        },
      ],
    };
  }
  return invoke<NmtStatus>("get_nmt_status");
}

export async function downloadNmtPair(pairId: NmtPairId): Promise<NmtStatus> {
  if (!isTauriRuntime()) return getNmtStatus();
  return invoke<NmtStatus>("download_nmt_pair", { pairId });
}

export async function deleteNmtPair(pairId: NmtPairId): Promise<NmtStatus> {
  if (!isTauriRuntime()) return getNmtStatus();
  return invoke<NmtStatus>("delete_nmt_pair", { pairId });
}

export async function subscribeNmtEvents(
  onProgress: (ev: NmtProgressEvent) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<NmtProgressEvent>("nmt:progress", (e) => onProgress(e.payload));
  return () => unlisten();
}

export async function subscribeLocalLlmEvents(
  onProgress: (ev: LocalLlmProgressEvent) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<LocalLlmProgressEvent>("llm:progress", (e) =>
    onProgress(e.payload)
  );
  return () => unlisten();
}

export async function translateText(req: TextTranslateRequest): Promise<TextTranslateResponse> {
  if (!isTauriRuntime()) {
    const start = performance.now();
    const key = `${req.sourceLang}|${req.targetLang}|${req.text.trim()}`;
    const hit = demoConfig.enableCache && demoTextCache.has(key);
    if (hit) {
      demoCacheHits += 1;
      return {
        translatedText: demoTextCache.get(key)!,
        provider: req.provider ?? demoConfig.activeProvider,
        model: demoConfig.credentials.chatgptModel,
        cached: true,
        elapsedMs: Math.max(1, Math.round(performance.now() - start)),
      };
    }
    await new Promise((r) => setTimeout(r, 380));
    const translated =
      req.targetLang === "en"
        ? `[Demo Translation -> EN]\n${req.text}`
        : `【演示译文 · ${req.targetLang.toUpperCase()}】\n${req.text}\n\n（在 Tauri 桌面端连接 ChatGPT / Gemini / OpenAI / 本地模型后将返回真实高质量译文并自动写入 SQLite 缓存）`;
    if (demoConfig.enableCache) {
      demoTextCache.set(key, translated);
    }
    return {
      translatedText: translated,
      provider: req.provider ?? demoConfig.activeProvider,
      model: demoConfig.credentials.chatgptModel,
      cached: false,
      elapsedMs: Math.round(performance.now() - start),
    };
  }
  return invoke<TextTranslateResponse>("translate_text", { req });
}

export async function translateImageBytes(
  req: ImageTranslateRequest
): Promise<ImageTranslateResponse> {
  if (!isTauriRuntime()) {
    const start = performance.now();
    await new Promise((r) => setTimeout(r, 420));
    return {
      extractedText: "Folio Translate Mobile Vision Demo\nTap camera or album to translate any sign, menu, or screenshot.",
      translatedText: "Folio Translate 移动端识图演示\n点击拍照或相册即可直接识别并翻译路牌、菜单或屏幕截图中的文字。",
      provider: req.provider ?? demoConfig.activeProvider,
      model: demoConfig.credentials.chatgptModel,
      elapsedMs: Math.round(performance.now() - start),
    };
  }
  return invoke<ImageTranslateResponse>("translate_image_bytes", { req });
}

export async function pickDocumentFile(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return "demo://Folio-Architecture-Paper.md";
  }
  const selected = await open({
    multiple: false,
    pickerMode: "document",
    fileAccessMode: "scoped",
    filters: [
      {
        name: "支持的文档与图片 (PDF, Word, PPT, Markdown, PNG/JPG/WEBP)",
        extensions: ["pdf", "docx", "pptx", "md", "markdown", "png", "jpg", "jpeg", "webp", "bmp"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickImageFile(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return "demo://Folio-Architecture-Paper.md";
  }
  const selected = await open({
    multiple: false,
    pickerMode: "image",
    fileAccessMode: "scoped",
    filters: [
      {
        name: "图片 (PNG, JPG, WEBP, BMP)",
        extensions: ["png", "jpg", "jpeg", "webp", "bmp"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function inspectDocument(filePath: string): Promise<DocumentMeta> {
  if (!isTauriRuntime() || filePath.startsWith("demo://")) {
    const cleanName = filePath.replace("demo://", "") || "Folio-Architecture-Paper.md";
    const ext = cleanName.split(".").pop()?.toLowerCase() ?? "";
    const isImage = ["png", "jpg", "jpeg", "webp", "bmp"].includes(ext);
    return {
      filePath,
      fileName: cleanName,
      format: isImage ? "image" : "md",
      sizeBytes: 18420,
      pageCount: isImage ? 1 : 3,
      segmentEstimate: isImage ? 2 : DEMO_SEGMENTS.length,
    };
  }
  return invoke<DocumentMeta>("inspect_document", { filePath });
}

export async function startDocumentTranslation(
  req: DocumentTranslateRequest,
  onDemoProgress?: (event: JobProgressEvent) => void,
  onDemoCompleted?: (artifact: BilingualDocumentArtifact) => void
): Promise<DocumentJobStarted> {
  if (!isTauriRuntime() || req.filePath.startsWith("demo://")) {
    const jobId = `demo-${Date.now()}`;
    const meta = await inspectDocument(req.filePath);
    const artifact: BilingualDocumentArtifact = {
      jobId,
      createdAt: new Date().toISOString(),
      meta,
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      provider: req.provider ?? demoConfig.activeProvider,
      model: demoConfig.credentials.chatgptModel,
      engine: "Folio AST Engine",
      originalPath: req.filePath,
      segments: DEMO_SEGMENTS,
      cacheHits: 2,
      totalSegments: DEMO_SEGMENTS.length,
    };
    demoArtifacts.set(jobId, artifact);

    let completed = 0;
    const total = DEMO_SEGMENTS.length;
    const timer = window.setInterval(() => {
      completed += 2;
      if (completed >= total) {
        window.clearInterval(timer);
        onDemoProgress?.({
          jobId,
          stage: "done",
          percent: 100,
          completedSegments: total,
          totalSegments: total,
          cacheHits: 2,
          engine: artifact.engine,
          message: "翻译完成，已缓存双语结构，可自由切换排版",
        });
        onDemoCompleted?.(artifact);
      } else {
        onDemoProgress?.({
          jobId,
          stage: "translating",
          percent: Math.round((completed / total) * 100),
          completedSegments: completed,
          totalSegments: total,
          cacheHits: Math.min(2, completed),
          engine: artifact.engine,
          message: `正在温和限速翻译片段 ${completed}/${total}...`,
        });
      }
    }, 180);

    return { jobId, meta };
  }
  return invoke<DocumentJobStarted>("start_document_translation", { req });
}

export async function prioritizeDocumentPage(jobId: string, pageIndex: number): Promise<void> {
  if (!isTauriRuntime() || jobId.startsWith("demo-")) return;
  try {
    await invoke("prioritize_document_page", { jobId, pageIndex });
  } catch {
    // ignore if job already completed
  }
}

export async function cancelDocumentTranslation(jobId: string): Promise<void> {
  if (!isTauriRuntime() || jobId.startsWith("demo-")) return;
  await invoke("cancel_document_translation", { jobId });
}

export async function getDocumentArtifact(jobId: string): Promise<BilingualDocumentArtifact | null> {
  if (!isTauriRuntime() || jobId.startsWith("demo-")) {
    return demoArtifacts.get(jobId) ?? null;
  }
  try {
    return await invoke<BilingualDocumentArtifact>("get_document_artifact", { jobId });
  } catch {
    return null;
  }
}

export async function composePreview(req: ComposeLayoutRequest): Promise<ComposedOutput> {
  if (!isTauriRuntime() || req.jobId.startsWith("demo-")) {
    const artifact = demoArtifacts.get(req.jobId);
    if (!artifact) throw new Error("Demo artifact not found");
    const renderedMarkdown = buildDemoMarkdown(artifact, req.layoutMode, req.order);
    return {
      jobId: req.jobId,
      format: artifact.meta.format,
      layoutMode: req.layoutMode,
      order: req.order,
      previewPath: `demo://preview-${req.layoutMode}-${req.order}.md`,
      mimeType: "text/markdown",
      byteSize: new Blob([renderedMarkdown]).size,
      renderedMarkdown,
    };
  }
  return invoke<ComposedOutput>("compose_preview", { req });
}

export async function exportComposedDocument(
  artifact: BilingualDocumentArtifact,
  layoutMode: LayoutMode,
  order: BilingualOrder
): Promise<ExportResult | null> {
  const ext = artifact.meta.format === "image" ? "md" : artifact.meta.format;
  const stem = artifact.meta.fileName.replace(/\.[^.]+$/, "");
  const suggestedName = `${stem}-${layoutMode}-${order}.${ext}`;

  if (!isTauriRuntime() || artifact.jobId.startsWith("demo-")) {
    const md = buildDemoMarkdown(artifact, layoutMode, order);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = suggestedName;
    a.click();
    URL.revokeObjectURL(url);
    return {
      destinationPath: suggestedName,
      byteSize: blob.size,
      format: artifact.meta.format,
    };
  }

  // The iOS save picker exports a placeholder before the destination is returned.
  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let destinationPath: string | null = "";
  if (!isIos) {
    try {
      destinationPath = await save({
        defaultPath: suggestedName,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
    } catch {
      destinationPath = "";
    }
  }
  if (destinationPath === null) return null;

  const req: ExportDocumentRequest = {
    jobId: artifact.jobId,
    layoutMode,
    order,
    destinationPath,
  };
  return invoke<ExportResult>("export_composed_document", { req });
}

export async function openExportedFile(path: string): Promise<boolean> {
  if (!isTauriRuntime() || !path) return false;
  try {
    await openPath(path);
    return true;
  } catch {
    return false;
  }
}

export async function subscribeMacosMenuEvents(
  onAction: (action: string) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<string>("macos:menu", (e) => onAction(e.payload));
  return () => unlisten();
}

export async function readBinaryFile(path: string): Promise<Uint8Array> {
  if (!isTauriRuntime()) {
    throw new Error("Binary file reading requires the Tauri runtime");
  }
  try {
    const raw = await invoke<ArrayBuffer | number[]>("read_local_file_bytes", { path });
    if (raw instanceof ArrayBuffer) {
      return new Uint8Array(raw);
    }
    if (Array.isArray(raw)) {
      return new Uint8Array(raw);
    }
  } catch {
    // Fallback to tauri-plugin-fs when direct scoped path is provided
  }
  return readFile(path);
}

export async function getCacheStats(): Promise<CacheStats> {
  if (!isTauriRuntime()) {
    return {
      entryCount: demoTextCache.size + DEMO_SEGMENTS.length,
      dbSizeBytes: 24576 + demoTextCache.size * 380,
      totalHits: demoCacheHits + 2,
    };
  }
  return invoke<CacheStats>("get_cache_stats");
}

export async function clearTranslationCache(): Promise<void> {
  if (!isTauriRuntime()) {
    demoTextCache.clear();
    demoCacheHits = 0;
    return;
  }
  await invoke("clear_translation_cache");
}

export async function subscribeDocumentEvents(handlers: {
  onParsed?: (artifact: BilingualDocumentArtifact) => void;
  onSegmentBatch?: (ev: SegmentBatchEvent) => void;
  onProgress: (ev: JobProgressEvent) => void;
  onCompleted: (artifact: BilingualDocumentArtifact) => void;
  onError: (ev: { jobId: string; message: string }) => void;
  onAuthUpdated?: (info: OAuthSessionInfo) => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const unlisteners: UnlistenFn[] = [];
  if (handlers.onParsed) {
    unlisteners.push(
      await listen<BilingualDocumentArtifact>("doc:parsed", (e) => handlers.onParsed?.(e.payload))
    );
  }
  if (handlers.onSegmentBatch) {
    unlisteners.push(
      await listen<SegmentBatchEvent>("doc:segment_batch", (e) =>
        handlers.onSegmentBatch?.(e.payload)
      )
    );
  }
  unlisteners.push(await listen<JobProgressEvent>("doc:progress", (e) => handlers.onProgress(e.payload)));
  unlisteners.push(
    await listen<BilingualDocumentArtifact>("doc:completed", (e) => handlers.onCompleted(e.payload))
  );
  unlisteners.push(
    await listen<{ jobId: string; message: string }>("doc:error", (e) => handlers.onError(e.payload))
  );
  if (handlers.onAuthUpdated) {
    unlisteners.push(
      await listen<OAuthSessionInfo>("auth:updated", (e) => handlers.onAuthUpdated?.(e.payload))
    );
  }
  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
