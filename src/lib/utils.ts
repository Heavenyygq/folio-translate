import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const LANGUAGES = [
  { code: "auto", label: "自动检测" },
  { code: "zh", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
] as const;

export const TARGET_LANGUAGES = LANGUAGES.filter((l) => l.code !== "auto");

export function getProviderLabel(kind: string, customLabel?: string): string {
  switch (kind) {
    case "free_builtin":
      return "免费内置 AI";
    case "offline_tiny":
      return "本地大模型";
    case "chatgpt_oauth":
      return "ChatGPT 订阅";
    case "openai":
      return "OpenAI API";
    case "gemini":
      return "Google Gemini";
    case "local_openai":
      return "本地 LLM";
    case "custom_openai":
      return customLabel?.trim() || "自定义 API";
    default:
      return kind;
  }
}

export function getActiveModelName(config: {
  activeProvider: string;
  credentials: {
    chatgptModel: string;
    openaiModel: string;
    geminiModel: string;
    localModel: string;
    customModel: string;
    freeEngine?: string;
    offlineModel?: string;
  };
}): string {
  switch (config.activeProvider) {
    case "free_builtin": {
      const ch = config.credentials.freeEngine || "auto";
      if (ch === "llm") return "免费 LLM 大模型";
      if (ch === "edge") return "Edge 极速通道";
      if (ch === "google") return "Google 通道";
      if (ch === "mymemory") return "MyMemory 通道";
      return "免费 LLM · 智能兜底";
    }
    case "offline_tiny":
      return config.credentials.localModel || "qwen2.5:7b";
    case "chatgpt_oauth":
      return config.credentials.chatgptModel;
    case "gemini":
      return config.credentials.geminiModel;
    case "local_openai":
      return config.credentials.localModel;
    case "custom_openai":
      return config.credentials.customModel;
    default:
      return config.credentials.openaiModel;
  }
}

export function getLanguageLabel(code: string): string {
  const found = LANGUAGES.find((l) => l.code === code);
  return found ? found.label : code.toUpperCase();
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}
