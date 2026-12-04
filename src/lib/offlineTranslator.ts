export type OfflinePairId = "en-zh" | "zh-en";

export interface OfflineModelStatus {
  pair: OfflinePairId;
  modelId: string;
  label: string;
  sizeHint: string;
  ready: boolean;
}

export const OFFLINE_MODEL_MAP: Record<
  OfflinePairId,
  { modelId: string; label: string; sizeHint: string }
> = {
  "en-zh": {
    modelId: "Xenova/opus-mt-en-zh",
    label: "英 → 简中（Opus-MT 超小模型）",
    sizeHint: "约 45 MB · CPU 秒翻",
  },
  "zh-en": {
    modelId: "Xenova/opus-mt-zh-en",
    label: "简中 → 英（Opus-MT 超小模型）",
    sizeHint: "约 45 MB · CPU 秒翻",
  },
};

const READY_STORAGE_KEY = "folio-offline-models-ready-v1";

type TranslatorFn = (text: string, opts?: Record<string, unknown>) => Promise<Array<{ translation_text?: string }>>;

const loadedPipelines = new Map<OfflinePairId, TranslatorFn>();

function loadReadySet(): Set<OfflinePairId> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(READY_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr as OfflinePairId[]);
  } catch {
    return new Set();
  }
}

function markPairReady(pair: OfflinePairId): void {
  const set = loadReadySet();
  set.add(pair);
  try {
    window.localStorage.setItem(READY_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

export function getOfflineModelStatuses(): OfflineModelStatus[] {
  const readySet = loadReadySet();
  return (["en-zh", "zh-en"] as OfflinePairId[]).map((pair) => ({
    pair,
    ...OFFLINE_MODEL_MAP[pair],
    ready: loadedPipelines.has(pair) || readySet.has(pair),
  }));
}

export function resolveOfflinePair(
  text: string,
  sourceLang: string,
  targetLang: string
): OfflinePairId | null {
  const tgt = targetLang.toLowerCase();
  const src = sourceLang.toLowerCase();
  const hasCjk = /[\u4e00-\u9fff]/.test(text);
  const effectiveSrc = src === "auto" ? (hasCjk ? "zh" : "en") : src;
  if (effectiveSrc.startsWith("en") && tgt.startsWith("zh")) return "en-zh";
  if (effectiveSrc.startsWith("zh") && tgt.startsWith("en")) return "zh-en";
  return null;
}

interface TransformersRuntime {
  env: {
    allowLocalModels?: boolean;
    useBrowserCache?: boolean;
    remoteHost?: string;
  };
  pipeline: (
    task: string,
    model: string,
    options?: Record<string, unknown>
  ) => Promise<TranslatorFn>;
}

let runtimePromise: Promise<TransformersRuntime> | null = null;

async function loadTransformersRuntime(): Promise<TransformersRuntime> {
  if (runtimePromise) return runtimePromise;
  const cdnUrls = [
    "https://fastly.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js",
    "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js",
  ];
  runtimePromise = (async () => {
    let lastErr: unknown;
    for (const url of cdnUrls) {
      try {
        const mod = (await import(/* @vite-ignore */ url)) as unknown as TransformersRuntime;
        if (mod && typeof mod.pipeline === "function") return mod;
      } catch (err) {
        lastErr = err;
      }
    }
    runtimePromise = null;
    throw lastErr instanceof Error ? lastErr : new Error("无法加载本地 ONNX 推理引擎，请检查网络连接");
  })();
  return runtimePromise;
}

export async function ensureOfflinePipeline(
  pair: OfflinePairId,
  onProgress?: (percent: number, message: string) => void
): Promise<TranslatorFn> {
  const existing = loadedPipelines.get(pair);
  if (existing) return existing;

  onProgress?.(5, "正在按需加载本地 ONNX 推理引擎...");
  const transformers = await loadTransformersRuntime();
  const env = transformers.env;
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  const modelId = OFFLINE_MODEL_MAP[pair].modelId;
  const hosts = ["https://hf-mirror.com/", "https://huggingface.co/"];
  let lastErr: unknown;

  for (const host of hosts) {
    try {
      env.remoteHost = host;
      const pipe = (await transformers.pipeline("translation", modelId, {
        dtype: "q8",
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (typeof info.progress === "number") {
            onProgress?.(
              Math.min(99, Math.round(info.progress)),
              `正在下载 ${info.file ?? modelId} (${Math.round(info.progress)}%)`
            );
          } else if (info.status === "ready") {
            onProgress?.(100, "离线小模型已就绪");
          }
        },
      })) as unknown as TranslatorFn;
      loadedPipelines.set(pair, pipe);
      markPairReady(pair);
      onProgress?.(100, "离线小模型已就绪");
      return pipe;
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "离线模型加载失败"));
}

export async function translateWithOfflineTiny(
  text: string,
  sourceLang: string,
  targetLang: string,
  onProgress?: (percent: number, message: string) => void
): Promise<{ translatedText: string; model: string }> {
  const pair = resolveOfflinePair(text, sourceLang, targetLang);
  if (!pair) {
    throw new Error("内置超小离线模型目前支持英↔中互译，其他语种请切换「免费内置」或 AI 模型");
  }
  const pipe = await ensureOfflinePipeline(pair, onProgress);
  // Split by paragraphs so formatting is preserved cleanly
  const paragraphs = text.split(/\n+/);
  const translatedParts: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      translatedParts.push("");
      continue;
    }
    const out = await pipe(trimmed, { max_new_tokens: 512 });
    translatedParts.push(out?.[0]?.translation_text?.trim() || trimmed);
  }
  return {
    translatedText: translatedParts.join("\n"),
    model: OFFLINE_MODEL_MAP[pair].modelId,
  };
}
