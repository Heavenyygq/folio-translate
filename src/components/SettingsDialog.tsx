import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import * as Switch from "@radix-ui/react-switch";
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  ImagePlus,
  Loader2,
  LogIn,
  LogOut,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type {
  AppConfig,
  CacheStats,
  DeviceProfile,
  EngineEnvironmentStatus,
  LocalLlmPresetId,
  LocalLlmProgressEvent,
  LocalLlmStatus,
  NmtPairId,
  NmtProgressEvent,
  NmtStatus,
  ProviderHealth,
  ProviderKind,
  ReasoningEffort,
  ServiceTier,
  StorageOverview,
} from "@/types/ipc";
import {
  cancelLocalLlmDownload,
  clearDocTempCache,
  clearTranslationCache,
  deleteLocalLlmItem,
  deleteNmtPair,
  deployCustomLocalLlm,
  deployLocalLlm,
  detectDeviceProfile,
  detectEngines,
  disconnectChatgptOAuth,
  downloadNmtPair,
  getCacheStats,
  getLocalLlmStatus,
  getNmtStatus,
  getStorageOverview,
  installBabeldoc,
  isMobileRuntime,
  openLocalLlmDir,
  pickLocalGgufFile,
  pickLocalLlmDirectory,
  saveAppConfig,
  setLocalLlmDir,
  startChatgptOAuth,
  stopLocalLlm,
  subscribeLocalLlmEvents,
  subscribeNmtEvents,
  testProviderConnection,
} from "@/lib/ipc";
import { cn, formatBytes } from "@/lib/utils";
import { THEME_OPTIONS, type AppTheme } from "@/lib/theme";
import {
  ACCENT_PRESETS,
  BACKGROUND_PRESETS,
  BG_FROST_LEVELS,
  compressWallpaperFile,
  FONT_PRESETS,
  GLASS_OPACITY_LEVELS,
  THEME_DEFAULT_APPEARANCE,
  type AppearanceSettings,
  type MotionLevel,
} from "@/lib/appearance";
import { Button, Input } from "@/components/ui/primitives";
import { ProviderIcon } from "@/components/ui/ProviderIcon";

const RATE_PRESETS = [
  { id: "gentle", label: "温和", rpm: 30, conc: 2, interval: 1000 },
  { id: "balanced", label: "标准", rpm: 60, conc: 4, interval: 450 },
  { id: "fast", label: "极速", rpm: 120, conc: 6, interval: 150 },
] as const;

const PROVIDERS: { id: ProviderKind; label: string; tag?: string }[] = [
  { id: "free_builtin", label: "免费内置 AI", tag: "免配置" },
  { id: "chatgpt_oauth", label: "ChatGPT" },
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "OpenAI" },
  { id: "custom_openai", label: "自定义 API" },
  { id: "local_openai", label: "本地 LLM" },
];

const FREE_CHANNELS = [
  {
    id: "auto",
    label: "免费 AI 大模型 · 智能兜底（推荐）",
    desc: "优先调用免费免 Key LLM（语义自然流畅），限流时自动无缝回退 Edge / Google",
  },
  {
    id: "llm",
    label: "纯免费 AI 大模型（免 Key）",
    desc: "始终使用公开免 Key LLM 进行上下文语境与学术术语翻译",
  },
  {
    id: "edge",
    label: "Edge 极速通道",
    desc: "国内直连速度快，适合超长文档快速初翻",
  },
  {
    id: "google",
    label: "Google 免费通道",
    desc: "多语种覆盖全面",
  },
] as const;

const ONE_CLICK_LOCAL_MODELS: {
  id: LocalLlmPresetId;
  family: "qwen4" | "qwen35";
  label: string;
  tag: string;
  desc: string;
}[] = [
  {
    id: "qwen4-9b",
    family: "qwen4",
    label: "Qwen4 9B 轻量版",
    tag: "社区精简 · 3.1 GB",
    desc: "社区剪枝 40 层 MoE + 压缩 PLE · 8–16G 内存直跑",
  },
  {
    id: "qwen4-35b-lite",
    family: "qwen4",
    label: "Qwen4 35B-A3B Lite",
    tag: "社区高配 · 14.9 GB",
    desc: "REAP-224 单文件 · 仅激活 3B 参数 · 24G+ 内存精翻",
  },
  {
    id: "qwen3.5-4b",
    family: "qwen35",
    label: "Qwen3.5 4B",
    tag: "推荐 · 2.6 GB",
    desc: "中文稳健主力 · 16G 内存学术长句流畅",
  },
  {
    id: "qwen3.5-9b",
    family: "qwen35",
    label: "Qwen3.5 9B",
    tag: "高精 · 5.3 GB",
    desc: "满血 9B 稠密双语 · 多语种专业文档极稳",
  },
  {
    id: "qwen3.5-2b",
    family: "qwen35",
    label: "Qwen3.5 2B",
    tag: "轻快 · 1.2 GB",
    desc: "8G 轻薄本低内存流畅运行",
  },
];

const LOCAL_LLM_PRESETS = [
  { label: "Qwen4 9B 轻量版", model: "qwen4-9b", baseUrl: "http://localhost:1234/v1" },
  { label: "Qwen4 35B-A3B Lite", model: "qwen4-35b-lite", baseUrl: "http://localhost:11434/v1" },
  { label: "Qwen4 35B-A3B (Ollama)", model: "qwen4:35b-a3b", baseUrl: "http://localhost:11434/v1" },
  { label: "Qwen3.5 9B", model: "qwen3.5:9b", baseUrl: "http://localhost:11434/v1" },
  { label: "LM Studio 默认", model: "local-model", baseUrl: "http://localhost:1234/v1" },
] as const;

interface ModelChoice {
  id: string;
  tier: string;
  tierTone: "fast" | "balanced" | "flagship" | "special";
  desc: string;
}

const CHATGPT_MODELS: ModelChoice[] = [
  { id: "gpt-6.2-astra", tier: "最新旗舰", tierTone: "flagship", desc: "GPT-6.2 最强推理与专业精翻" },
  { id: "gpt-6.2-sol", tier: "最新主力", tierTone: "balanced", desc: "GPT-6.2 均衡高效 · 日常首选" },
  { id: "gpt-6-luna", tier: "最新极速", tierTone: "fast", desc: "GPT-6 高并发低成本批量翻译" },
];

const OPENAI_MODELS: ModelChoice[] = [
  { id: "gpt-6.2-astra", tier: "最新旗舰", tierTone: "flagship", desc: "GPT-6.2 最强精度与术语理解" },
  { id: "gpt-6.2-sol", tier: "最新主力", tierTone: "balanced", desc: "GPT-6.2 速度与质量黄金平衡" },
  { id: "gpt-6-luna", tier: "最新极速", tierTone: "fast", desc: "GPT-6 极速低成本初翻" },
];

const GEMINI_MODELS: ModelChoice[] = [
  { id: "gemini-4-carbon", tier: "最新旗舰", tierTone: "flagship", desc: "Gemini 4 最强学术与文学精翻" },
  { id: "gemini-4-neon", tier: "最新均衡", tierTone: "balanced", desc: "Gemini 4 均衡主力 · 推荐" },
  { id: "gemini-4-hydrogen", tier: "最新极速", tierTone: "fast", desc: "Gemini 4 高速高性价比" },
  { id: "gemini-3.8-flash", tier: "超快档", tierTone: "special", desc: "低延迟大批量文档翻译" },
];

const CUSTOM_API_PRESETS: {
  label: string;
  badge: "国内" | "海外";
  baseUrl: string;
  model: string;
  models: ModelChoice[];
}[] = [
  {
    label: "通义千问 · 百炼",
    badge: "国内",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen4-max",
    models: [
      { id: "qwen4-max", tier: "最新旗舰", tierTone: "flagship", desc: "Qwen4 原生多模态旗舰" },
      { id: "qwen4-35b-a3b", tier: "最新稀疏", tierTone: "balanced", desc: "Qwen4 MoE 激活 3B · 1M 上下文" },
    ],
  },
  {
    label: "DeepSeek",
    badge: "国内",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-flash",
    models: [
      { id: "deepseek-flash", tier: "最新主力", tierTone: "fast", desc: "DeepSeek-V4.1-Flash · 支持推理" },
      { id: "deepseek-v4-pro", tier: "最新旗舰", tierTone: "flagship", desc: "DeepSeek-V4-Pro · 专业精翻" },
    ],
  },
  {
    label: "智谱 GLM",
    badge: "国内",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-5.4",
    models: [
      { id: "glm-5.4", tier: "最新旗舰", tierTone: "flagship", desc: "GLM-5.4 原生深度推理旗舰" },
      { id: "glm-5.3-flash", tier: "最新极速", tierTone: "fast", desc: "GLM-5.3 多模态高速低耗" },
    ],
  },
  {
    label: "Kimi",
    badge: "国内",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "kimi-k3.1-pro",
    models: [
      { id: "kimi-k3.1-pro", tier: "最新旗舰", tierTone: "flagship", desc: "Kimi K3.1 Pro · 深度思考" },
      { id: "kimi-k3.1-pro-highspeed", tier: "最新极速", tierTone: "fast", desc: "K3.1 Pro 2–3x 高速通道" },
    ],
  },
  {
    label: "魔搭 ModelScope",
    badge: "国内",
    baseUrl: "https://api-inference.modelscope.cn/v1",
    model: "Qwen/Qwen4-35B-A3B",
    models: [
      { id: "Qwen/Qwen4-35B-A3B", tier: "Qwen4 MoE", tierTone: "flagship", desc: "Qwen4 开源主力 · 1M 上下文" },
      { id: "Qwen/Qwen3.8-Flash", tier: "高速通道", tierTone: "fast", desc: "Qwen3.8 低延迟批量翻译" },
    ],
  },
  {
    label: "硅基流动",
    badge: "国内",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-V4.1-Flash",
    models: [
      { id: "deepseek-ai/DeepSeek-V4.1-Flash", tier: "最新主力", tierTone: "flagship", desc: "DeepSeek-V4.1 高速推理" },
      { id: "Qwen/Qwen3.8-Flash", tier: "最新极速", tierTone: "fast", desc: "Qwen3.8 轻量高速" },
    ],
  },
  {
    label: "OpenRouter",
    badge: "海外",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-6.2-astra",
    models: [
      { id: "openai/gpt-6.2-astra", tier: "GPT 最新", tierTone: "flagship", desc: "GPT-6.2 Astra 旗舰" },
      { id: "google/gemini-4-carbon", tier: "Gemini 最新", tierTone: "balanced", desc: "Gemini 4 Carbon 旗舰" },
    ],
  },
];

const REASONING_EFFORT_OPTIONS: {
  id: ReasoningEffort;
  label: string;
  sub: string;
}[] = [
  { id: "low", label: "Low", sub: "低 · 极速" },
  { id: "medium", label: "Medium", sub: "中 · 推荐" },
  { id: "high", label: "High", sub: "高 · 精翻" },
  { id: "xhigh", label: "XHigh", sub: "极高 · 学术" },
];

const SERVICE_TIER_OPTIONS: {
  id: ServiceTier;
  label: string;
  sub: string;
}[] = [
  { id: "standard", label: "Standard", sub: "标准" },
  { id: "fast", label: "Fast", sub: "极速通道" },
];

function CodexTierSelector({
  effort,
  serviceTier,
  showServiceTier = false,
  onChangeEffort,
  onChangeServiceTier,
}: {
  effort: ReasoningEffort;
  serviceTier: ServiceTier;
  showServiceTier?: boolean;
  onChangeEffort: (v: ReasoningEffort) => void;
  onChangeServiceTier: (v: ServiceTier) => void;
}) {
  return (
    <div className="space-y-2.5 rounded-[var(--radius-card)] border border-rule bg-sheet/65 p-3">
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
          <span className="font-semibold text-ink">推理思考档位（Codex 同款）</span>
          <span className="font-mono text-[11.5px] font-semibold text-lapis uppercase">
            {effort}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {REASONING_EFFORT_OPTIONS.map((opt) => {
            const active = effort === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeEffort(opt.id)}
                className={cn(
                  "flex flex-col items-center rounded-[var(--radius-control)] border py-1.5 text-center transition-colors cursor-pointer",
                  active
                    ? "border-lapis bg-lapis-tonal text-lapis-on-tonal font-semibold"
                    : "border-rule bg-sheet/80 text-ink-secondary hover:border-rule-strong hover:text-ink"
                )}
              >
                <span className="font-mono text-[12px] font-bold">{opt.label}</span>
                <span className="text-[10px] opacity-80">{opt.sub}</span>
              </button>
            );
          })}
        </div>
      </div>

      {showServiceTier && (
        <div className="flex items-center justify-between gap-3 border-t border-rule pt-2.5">
          <div>
            <div className="text-[12.5px] font-semibold text-ink">响应速度档位</div>
            <div className="text-[11px] text-ink-muted">优先低延迟通道，不支持时自动回退标准</div>
          </div>
          <div className="inline-flex overflow-hidden rounded-[var(--radius-control)] border border-rule-strong bg-sheet/80 text-[12px]">
            {SERVICE_TIER_OPTIONS.map((opt, idx) => {
              const active = serviceTier === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeServiceTier(opt.id)}
                  className={cn(
                    "px-3 py-1 font-medium transition-colors cursor-pointer",
                    idx > 0 && "border-l border-rule",
                    active
                      ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                      : "text-ink-secondary hover:bg-sheet"
                  )}
                >
                  {opt.label} · {opt.sub}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function ModelTierPicker({
  models,
  value,
  onChange,
  placeholder,
  label = "选择模型与档位",
}: {
  models: ModelChoice[];
  value: string;
  onChange: (modelId: string) => void;
  placeholder: string;
  label?: string;
}) {
  const toneClass: Record<ModelChoice["tierTone"], string> = {
    fast: "bg-verdigris-tint text-verdigris",
    balanced: "bg-lapis-tint text-lapis",
    flagship: "bg-ochre-tint text-ochre",
    special: "bg-vermilion-tint text-vermilion",
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[13px] font-medium text-ink-secondary">{label}</label>
        <span className="text-[11.5px] text-ink-muted">点选即生效，也可在下方手动填写</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {models.map((m) => {
          const active = value.trim() === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChange(m.id)}
              className={cn(
                "flex flex-col items-start rounded-[var(--radius-control)] border px-3 py-2 text-left transition-colors cursor-pointer",
                active
                  ? "border-lapis bg-lapis-tint/65"
                  : "border-rule bg-sheet/75 hover:border-rule-strong hover:bg-sheet"
              )}
            >
              <div className="flex w-full items-center justify-between gap-1.5">
                <span className="truncate font-mono text-[12px] font-semibold text-ink">
                  {m.id}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                    toneClass[m.tierTone]
                  )}
                >
                  {m.tier}
                </span>
              </div>
              <span className="mt-0.5 truncate text-[11px] text-ink-muted">{m.desc}</span>
            </button>
          );
        })}
      </div>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`自定义模型名（如 ${placeholder}）`}
      />
    </div>
  );
}

export function SettingsDialog({
  open,
  onOpenChange,
  config,
  onConfigSaved,
  theme,
  onThemeChange,
  appearance,
  onAppearanceChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: AppConfig;
  onConfigSaved: (next: AppConfig) => void;
  theme: AppTheme;
  onThemeChange: (next: AppTheme) => void;
  appearance: AppearanceSettings;
  onAppearanceChange: (next: AppearanceSettings) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [bgUploading, setBgUploading] = useState(false);
  const [installingBabeldoc, setInstallingBabeldoc] = useState(false);
  const [babeldocInstallError, setBabeldocInstallError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AppConfig>(config);
  const [saving, setSaving] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<ProviderHealth | null>(null);
  const [engines, setEngines] = useState<EngineEnvironmentStatus | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOpenaiKey, setShowOpenaiKey] = useState(false);
  const [showCustomKey, setShowCustomKey] = useState(false);
  const [selectedLocalPreset, setSelectedLocalPreset] = useState<LocalLlmPresetId>("qwen4-9b");
  const [localLlmStatus, setLocalLlmStatus] = useState<LocalLlmStatus | null>(null);
  const [deployingLocalLlm, setDeployingLocalLlm] = useState(false);
  const [localLlmProgress, setLocalLlmProgress] = useState<LocalLlmProgressEvent | null>(null);
  const [localLlmError, setLocalLlmError] = useState<string | null>(null);
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile | null>(null);
  const [storageOverview, setStorageOverview] = useState<StorageOverview | null>(null);
  const [pendingDirMove, setPendingDirMove] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [nmtStatus, setNmtStatus] = useState<NmtStatus | null>(null);
  const [nmtBusyPair, setNmtBusyPair] = useState<NmtPairId | null>(null);
  const [nmtProgress, setNmtProgress] = useState<NmtProgressEvent | null>(null);
  const [nmtError, setNmtError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(config);
    setHealth(null);
    setCacheCleared(false);
    setShowGeminiKey(false);
    setShowOpenaiKey(false);
    setShowCustomKey(false);
    setLocalLlmError(null);
    setPendingDirMove(null);
    void detectEngines().then(setEngines);
    void getCacheStats().then(setCacheStats);
    void getNmtStatus().then(setNmtStatus).catch(() => {});
    void getStorageOverview().then(setStorageOverview).catch(() => {});
    void detectDeviceProfile().then(setDeviceProfile).catch(() => {});
    void getLocalLlmStatus().then((st) => {
      setLocalLlmStatus(st);
      if (
        st.activeModelId &&
        ONE_CLICK_LOCAL_MODELS.some((m) => m.id === st.activeModelId)
      ) {
        setSelectedLocalPreset(st.activeModelId as LocalLlmPresetId);
      }
    });
    let unlisten: (() => void) | undefined;
    let unlistenNmt: (() => void) | undefined;
    void subscribeLocalLlmEvents((ev) => setLocalLlmProgress(ev)).then((fn) => {
      unlisten = fn;
    });
    void subscribeNmtEvents((ev) => setNmtProgress(ev)).then((fn) => {
      unlistenNmt = fn;
    });
    return () => {
      unlisten?.();
      unlistenNmt?.();
    };
  }, [open, config]);

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await saveAppConfig(draft);
      onConfigSaved(saved);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleChatgptLogin() {
    setOauthBusy(true);
    try {
      const info = await startChatgptOAuth();
      const updated = {
        ...draft,
        activeProvider: "chatgpt_oauth" as ProviderKind,
        chatgptOAuth: info,
      };
      setDraft(updated);
      onConfigSaved(updated);
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleChatgptLogout() {
    setOauthBusy(true);
    try {
      await disconnectChatgptOAuth();
      const updated = {
        ...draft,
        chatgptOAuth: { connected: false, statusMessage: "已断开连接" },
      };
      setDraft(updated);
      onConfigSaved(updated);
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    try {
      await saveAppConfig(draft);
      const res = await testProviderConnection(draft.activeProvider);
      setHealth(res);
    } finally {
      setTesting(false);
    }
  }

  async function handleClearCache() {
    setClearingCache(true);
    try {
      await clearTranslationCache();
      setCacheStats(await getCacheStats());
      setCacheCleared(true);
      window.setTimeout(() => setCacheCleared(false), 2200);
    } finally {
      setClearingCache(false);
    }
  }

  async function handleDeployLocalLlm() {
    setDeployingLocalLlm(true);
    setLocalLlmError(null);
    setLocalLlmProgress({
      stage: "engine",
      percent: 4,
      downloadedBytes: 0,
      totalBytes: 0,
      message: "正在准备一键部署独立推理引擎与模型...",
    });
    try {
      const status = await deployLocalLlm(selectedLocalPreset);
      setLocalLlmStatus(status);
      if (status.baseUrl && status.activeModelId) {
        const nextConfig: AppConfig = {
          ...draft,
          activeProvider: "local_openai",
          credentials: {
            ...draft.credentials,
            localBaseUrl: status.baseUrl,
            localModel: status.activeModelId,
          },
        };
        setDraft(nextConfig);
        const saved = await saveAppConfig(nextConfig);
        onConfigSaved(saved);
      }
    } catch (err) {
      setLocalLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeployingLocalLlm(false);
      setLocalLlmProgress(null);
    }
  }

  async function handleStopLocalLlm() {
    setDeployingLocalLlm(true);
    try {
      const status = await stopLocalLlm();
      setLocalLlmStatus(status);
      void getStorageOverview().then(setStorageOverview).catch(() => {});
    } finally {
      setDeployingLocalLlm(false);
    }
  }

  async function handlePickModelDir() {
    const picked = await pickLocalLlmDirectory();
    if (!picked) return;
    const hasExisting = (storageOverview?.modelsBytes ?? 0) + (storageOverview?.partsBytes ?? 0) > 0;
    if (hasExisting) {
      setPendingDirMove(picked);
    } else {
      await applyNewModelDir(picked, false);
    }
  }

  async function applyNewModelDir(newDir: string, migrateExisting: boolean) {
    setStorageBusy(true);
    setLocalLlmError(null);
    setPendingDirMove(null);
    try {
      const updated = await setLocalLlmDir(newDir, migrateExisting);
      setDeviceProfile(updated);
      setDraft((prev) => ({ ...prev, localLlmDir: newDir }));
      const [st, ov] = await Promise.all([getLocalLlmStatus(), getStorageOverview()]);
      setLocalLlmStatus(st);
      setStorageOverview(ov);
    } catch (err) {
      setLocalLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setStorageBusy(false);
    }
  }

  async function handleImportCustomGguf() {
    const picked = await pickLocalGgufFile();
    if (!picked) return;
    setDeployingLocalLlm(true);
    setLocalLlmError(null);
    try {
      const status = await deployCustomLocalLlm(picked);
      setLocalLlmStatus(status);
      if (status.baseUrl && status.activeModelId) {
        const nextConfig: AppConfig = {
          ...draft,
          activeProvider: "local_openai",
          credentials: {
            ...draft.credentials,
            localBaseUrl: status.baseUrl,
            localModel: status.activeModelId,
          },
        };
        setDraft(nextConfig);
        const saved = await saveAppConfig(nextConfig);
        onConfigSaved(saved);
      }
      void getStorageOverview().then(setStorageOverview).catch(() => {});
    } catch (err) {
      setLocalLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeployingLocalLlm(false);
      setLocalLlmProgress(null);
    }
  }

  async function handleDeleteStorageItem(kind: "preset" | "part" | "custom" | "all", id?: string) {
    setStorageBusy(true);
    setLocalLlmError(null);
    try {
      const res = await deleteLocalLlmItem(kind, id);
      setLocalLlmStatus(res.status);
      setStorageOverview(res.overview);
      void detectDeviceProfile().then(setDeviceProfile).catch(() => {});
      if (res.fallbackToFree) {
        const next: AppConfig = { ...draft, activeProvider: "free_builtin" };
        setDraft(next);
        onConfigSaved(next);
      }
    } catch (err) {
      setLocalLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setStorageBusy(false);
    }
  }

  async function handleClearDocTempCache() {
    setStorageBusy(true);
    try {
      const ov = await clearDocTempCache();
      setStorageOverview(ov);
    } finally {
      setStorageBusy(false);
    }
  }

  async function handleInstallBabeldoc() {
    setInstallingBabeldoc(true);
    setBabeldocInstallError(null);
    try {
      const status = await installBabeldoc();
      setEngines(status);
    } catch (err) {
      setBabeldocInstallError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingBabeldoc(false);
    }
  }

  async function handleCopyInstallCmd() {
    const cmd = engines?.hint ?? "uv tool install babeldoc";
    await navigator.clipboard.writeText(cmd);
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1800);
  }

  async function handleWallpaperSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBgUploading(true);
    try {
      const dataUrl = await compressWallpaperFile(file);
      onAppearanceChange({
        ...appearance,
        customBgImage: dataUrl,
      });
    } finally {
      setBgUploading(false);
      e.target.value = "";
    }
  }

  const onMobile = isMobileRuntime();
  const visibleProviders = onMobile
    ? PROVIDERS.filter((p) => p.id !== "local_openai" || draft.activeProvider === "local_openai")
    : PROVIDERS;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="motion-overlay fixed inset-0 z-40 bg-black/28 backdrop-blur-[6px]" />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center p-0 md:items-center md:p-6">
          <Dialog.Content className="motion-sheet md:motion-dialog acrylic-modal safe-bottom pointer-events-auto flex max-h-[92dvh] w-full max-w-[600px] flex-col overflow-hidden rounded-t-[26px] rounded-b-none focus:outline-none md:max-h-[86vh] md:rounded-[var(--radius-shell)]">
          <div className="mx-auto mt-3 mb-2 h-1 w-10 shrink-0 rounded-full bg-rule-strong/60 md:hidden" />
          <div className="flex shrink-0 items-start justify-between px-4 pt-3 pb-3.5 md:px-6 md:pt-5">
            <div>
              <Dialog.Title className="font-editorial text-[1.35rem] font-semibold text-ink">
                设置与个性外观
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[0.8rem] text-ink-muted">
                AI 引擎、Qwen4 本地模型、材质主题与缓存
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon">
                <X className="h-4 w-4" strokeWidth={1.6} />
              </Button>
            </Dialog.Close>
          </div>

          <Tabs.Root defaultValue="provider" className="flex min-h-0 flex-1 flex-col">
            <Tabs.List className="mx-4 mb-4 grid shrink-0 grid-cols-3 gap-1 rounded-full border border-rule bg-linen p-1 md:mx-6">
              <Tabs.Trigger
                value="provider"
                className="rounded-full py-1.5 text-[13px] font-medium text-ink-secondary transition-[background-color,color,box-shadow] data-[state=active]:bg-sheet data-[state=active]:font-semibold data-[state=active]:text-lapis data-[state=active]:shadow-xs cursor-pointer"
              >
                账号与模型
              </Tabs.Trigger>
              <Tabs.Trigger
                value="appearance"
                className="rounded-full py-1.5 text-[13px] font-medium text-ink-secondary transition-[background-color,color,box-shadow] data-[state=active]:bg-sheet data-[state=active]:font-semibold data-[state=active]:text-lapis data-[state=active]:shadow-xs cursor-pointer"
              >
                外观与背景
              </Tabs.Trigger>
              <Tabs.Trigger
                value="engine"
                className="rounded-full py-1.5 text-[13px] font-medium text-ink-secondary transition-[background-color,color,box-shadow] data-[state=active]:bg-sheet data-[state=active]:font-semibold data-[state=active]:text-lapis data-[state=active]:shadow-xs cursor-pointer"
              >
                引擎与存储空间
              </Tabs.Trigger>
            </Tabs.List>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 md:px-6">
            <Tabs.Content value="provider" className="space-y-5">
              {/* Provider Selector Pills (Zero-Config Free, Offline Tiny, Cloud AI & Custom) */}
              <div
                role="radiogroup"
                aria-label="翻译服务提供方"
                className="flex flex-wrap gap-1.5"
              >
                {visibleProviders.map((item) => {
                  const active = draft.activeProvider === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setDraft({ ...draft, activeProvider: item.id })}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-95 cursor-pointer",
                        active
                          ? "border-lapis bg-lapis-tonal text-lapis-on-tonal font-semibold shadow-xs"
                          : "border-rule bg-sheet/65 text-ink-secondary hover:border-rule-strong hover:bg-sheet hover:text-ink"
                      )}
                    >
                      <ProviderIcon provider={item.id} className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                      {item.tag && (
                        <span className="rounded-full bg-verdigris-tint px-1.5 py-0.2 text-[10px] font-semibold text-verdigris">
                          {item.tag}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {draft.activeProvider === "free_builtin" && (
                <div className="space-y-3.5 border-t border-rule pt-4">
                  <div className="rounded-xl border border-verdigris-rule bg-verdigris-tint/65 px-3.5 py-2.5 text-[12.5px] text-verdigris">
                    <span className="font-semibold">开箱即用真 LLM 大模型：</span>
                    无需注册账号、无需填写 API Key，默认优先使用免费上下文大模型翻译，遇到限流自动兜底切换。
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {FREE_CHANNELS.map((ch) => {
                      const active = (draft.credentials.freeEngine || "auto") === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              credentials: { ...draft.credentials, freeEngine: ch.id },
                            })
                          }
                          className={cn(
                            "flex flex-col items-start rounded-xl border p-3 text-left transition-colors cursor-pointer",
                            active
                              ? "border-lapis bg-lapis-tint/65"
                              : "border-rule bg-sheet/65 hover:border-rule-strong"
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-ink">{ch.label}</span>
                            {active && <Check className="h-3.5 w-3.5 text-lapis" strokeWidth={2.5} />}
                          </div>
                          <span className="mt-0.5 text-[11.5px] text-ink-muted">{ch.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {draft.activeProvider === "chatgpt_oauth" && (
                <div className="space-y-4 border-t border-rule pt-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                        <ProviderIcon provider="chatgpt_oauth" className="h-4 w-4" />
                        Sign in with ChatGPT
                      </div>
                      <p className="mt-0.5 text-[13px] text-ink-muted">
                        {draft.chatgptOAuth.connected
                          ? `已连接 ${draft.chatgptOAuth.accountEmail ?? "ChatGPT 账号"}（${draft.chatgptOAuth.planType ?? "Subscription"}）`
                          : "直接复用 ChatGPT 订阅额度，通过官方 OAuth PKCE 授权。"}
                      </p>
                    </div>
                    {draft.chatgptOAuth.connected ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={oauthBusy}
                        onClick={() => void handleChatgptLogout()}
                      >
                        <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />
                        退出
                      </Button>
                    ) : (
                      <Button
                        variant="brand"
                        size="sm"
                        disabled={oauthBusy}
                        onClick={() => void handleChatgptLogin()}
                      >
                        {oauthBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <LogIn className="h-3.5 w-3.5" strokeWidth={1.7} />
                        )}
                        一键登录
                      </Button>
                    )}
                  </div>
                  <ModelTierPicker
                    label="ChatGPT 模型与档位"
                    models={CHATGPT_MODELS}
                    value={draft.credentials.chatgptModel}
                    onChange={(modelId) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, chatgptModel: modelId },
                      })
                    }
                    placeholder="gpt-6.2-sol"
                  />
                  <CodexTierSelector
                    effort={draft.credentials.reasoningEffort ?? "medium"}
                    serviceTier={draft.credentials.serviceTier ?? "fast"}
                    showServiceTier
                    onChangeEffort={(reasoningEffort) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, reasoningEffort },
                      })
                    }
                    onChangeServiceTier={(serviceTier) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, serviceTier },
                      })
                    }
                  />
                </div>
              )}

              {draft.activeProvider === "gemini" && (
                <div className="space-y-3.5 border-t border-rule pt-4">
                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-ink-secondary">
                      Gemini API Key（存入系统钥匙串）
                    </label>
                    <div className="relative">
                      <Input
                        type={showGeminiKey ? "text" : "password"}
                        value={draft.credentials.geminiApiKey ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            credentials: { ...draft.credentials, geminiApiKey: e.target.value },
                          })
                        }
                        placeholder="AIza..."
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGeminiKey((v) => !v)}
                        aria-label={showGeminiKey ? "隐藏密钥" : "显示密钥"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink cursor-pointer"
                      >
                        {showGeminiKey ? (
                          <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                        ) : (
                          <Eye className="h-4 w-4" strokeWidth={1.6} />
                        )}
                      </button>
                    </div>
                  </div>
                  <ModelTierPicker
                    label="Gemini 模型与档位"
                    models={GEMINI_MODELS}
                    value={draft.credentials.geminiModel}
                    onChange={(modelId) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, geminiModel: modelId },
                      })
                    }
                    placeholder="gemini-4-neon"
                  />
                  <CodexTierSelector
                    effort={draft.credentials.reasoningEffort ?? "medium"}
                    serviceTier={draft.credentials.serviceTier ?? "fast"}
                    onChangeEffort={(reasoningEffort) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, reasoningEffort },
                      })
                    }
                    onChangeServiceTier={(serviceTier) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, serviceTier },
                      })
                    }
                  />
                </div>
              )}

              {draft.activeProvider === "openai" && (
                <div className="space-y-3.5 border-t border-rule pt-4">
                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-ink-secondary">
                      OpenAI API Key（存入系统钥匙串）
                    </label>
                    <div className="relative">
                      <Input
                        type={showOpenaiKey ? "text" : "password"}
                        value={draft.credentials.openaiApiKey ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            credentials: { ...draft.credentials, openaiApiKey: e.target.value },
                          })
                        }
                        placeholder="sk-..."
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowOpenaiKey((v) => !v)}
                        aria-label={showOpenaiKey ? "隐藏密钥" : "显示密钥"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink cursor-pointer"
                      >
                        {showOpenaiKey ? (
                          <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                        ) : (
                          <Eye className="h-4 w-4" strokeWidth={1.6} />
                        )}
                      </button>
                    </div>
                  </div>
                  <ModelTierPicker
                    label="GPT 模型与档位"
                    models={OPENAI_MODELS}
                    value={draft.credentials.openaiModel}
                    onChange={(modelId) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, openaiModel: modelId },
                      })
                    }
                    placeholder="gpt-6.2-sol"
                  />
                  <CodexTierSelector
                    effort={draft.credentials.reasoningEffort ?? "medium"}
                    serviceTier={draft.credentials.serviceTier ?? "fast"}
                    showServiceTier
                    onChangeEffort={(reasoningEffort) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, reasoningEffort },
                      })
                    }
                    onChangeServiceTier={(serviceTier) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, serviceTier },
                      })
                    }
                  />
                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-ink-secondary">
                      Base URL（可选，使用官方接口留空即可）
                    </label>
                    <Input
                      value={draft.credentials.openaiBaseUrl ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          credentials: { ...draft.credentials, openaiBaseUrl: e.target.value },
                        })
                      }
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                </div>
              )}

              {draft.activeProvider === "custom_openai" && (
                <div className="space-y-3.5 border-t border-rule pt-4">
                  <div>
                    <div className="mb-1.5 text-[12px] font-medium text-ink-muted">
                      一键填入常用接口（标注「国内」的通道可直接访问，无需代理）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {CUSTOM_API_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              credentials: {
                                ...draft.credentials,
                                customLabel: preset.label,
                                customBaseUrl: preset.baseUrl,
                                customModel: preset.model,
                              },
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-rule bg-sheet/80 px-2.5 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:border-lapis-rule hover:bg-lapis-tint/60 hover:text-lapis cursor-pointer"
                        >
                          <span>{preset.label}</span>
                          {preset.badge && (
                            <span className="rounded-full bg-verdigris-tint px-1.5 text-[10px] font-semibold text-verdigris">
                              {preset.badge}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(() => {
                    const matchedPreset =
                      CUSTOM_API_PRESETS.find(
                        (p) =>
                          p.baseUrl === draft.credentials.customBaseUrl ||
                          p.label === draft.credentials.customLabel
                      ) ?? CUSTOM_API_PRESETS[0];
                    return (
                      <ModelTierPicker
                        label={`${matchedPreset.label} 模型与档位`}
                        models={matchedPreset.models}
                        value={draft.credentials.customModel}
                        onChange={(modelId) =>
                          setDraft({
                            ...draft,
                            credentials: { ...draft.credentials, customModel: modelId },
                          })
                        }
                        placeholder={matchedPreset.model}
                      />
                    );
                  })()}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1.5 block text-[13px] font-medium text-ink-secondary">
                        接口名称（可选）
                      </label>
                      <Input
                        value={draft.credentials.customLabel ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            credentials: { ...draft.credentials, customLabel: e.target.value },
                          })
                        }
                        placeholder="如 通义千问 / DeepSeek"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[13px] font-medium text-ink-secondary">
                        Base URL
                      </label>
                      <Input
                        value={draft.credentials.customBaseUrl ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            credentials: { ...draft.credentials, customBaseUrl: e.target.value },
                          })
                        }
                        placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-ink-secondary">
                      API Key（存入系统钥匙串，内网无鉴权可留空）
                    </label>
                    <div className="relative">
                      <Input
                        type={showCustomKey ? "text" : "password"}
                        value={draft.credentials.customApiKey ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            credentials: { ...draft.credentials, customApiKey: e.target.value },
                          })
                        }
                        placeholder="sk-..."
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCustomKey((v) => !v)}
                        aria-label={showCustomKey ? "隐藏密钥" : "显示密钥"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink cursor-pointer"
                      >
                        {showCustomKey ? (
                          <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                        ) : (
                          <Eye className="h-4 w-4" strokeWidth={1.6} />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {(draft.activeProvider === "local_openai" || draft.activeProvider === "offline_tiny") && (
                <div className="space-y-4 border-t border-rule pt-4">
                  {/* Flagship 1-Click Zero-Setup Local LLM Deploy Card */}
                  <div className="space-y-3.5 rounded-2xl border border-lapis-rule/80 bg-lapis-tint/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[0.9375rem] font-semibold text-ink">
                          一键部署本地大模型（免装 Ollama）
                        </div>
                        <p className="mt-0.5 text-[0.75rem] text-ink-muted">
                          自动下载最新 llama.cpp 引擎与 Qwen4 社区轻量版 / Qwen3.5 模型，纯本地离线隐私运行
                        </p>
                      </div>
                      {localLlmStatus?.running && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-verdigris-tint px-2.5 py-1 text-[0.72rem] font-semibold text-verdigris">
                          <span className="h-2 w-2 rounded-full bg-verdigris-solid" />
                          运行中 · {localLlmStatus.activeModelId}
                        </span>
                      )}
                    </div>

                    {/* Qwen4 Community Lightweight Tier */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[0.72rem] font-semibold text-ink-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-lapis" />
                          Qwen4 社区轻量版
                        </span>
                        <span className="font-normal text-ink-muted">混合稀疏 MoE · 自动升级 Qwen4 引擎</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {ONE_CLICK_LOCAL_MODELS.filter((m) => m.family === "qwen4").map((m) => {
                          const active = selectedLocalPreset === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              disabled={deployingLocalLlm}
                              onClick={() => setSelectedLocalPreset(m.id)}
                              className={cn(
                                "flex flex-col items-start rounded-xl border p-3 text-left transition-colors cursor-pointer disabled:opacity-60",
                                active
                                  ? "border-lapis bg-sheet shadow-xs"
                                  : "border-rule bg-sheet/70 hover:border-rule-strong hover:bg-sheet"
                              )}
                            >
                              <div className="flex w-full items-center justify-between gap-1.5">
                                <span className="text-[0.8125rem] font-semibold text-ink">{m.label}</span>
                                <span className="shrink-0 rounded-full bg-lapis-tonal px-2 py-0.5 text-[0.65rem] font-semibold text-lapis-on-tonal tabular-nums">
                                  {m.tag}
                                </span>
                              </div>
                              <span className="mt-1 text-[0.72rem] leading-snug text-ink-muted">{m.desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Qwen3.5 Steady Bilingual Tier */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[0.72rem] font-semibold text-ink-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-verdigris-solid" />
                          Qwen3.5 双语稳健版
                        </span>
                        <span className="font-normal text-ink-muted">国内魔搭直连高速下载</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {ONE_CLICK_LOCAL_MODELS.filter((m) => m.family === "qwen35").map((m) => {
                          const active = selectedLocalPreset === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              disabled={deployingLocalLlm}
                              onClick={() => setSelectedLocalPreset(m.id)}
                              className={cn(
                                "flex flex-col items-start rounded-xl border p-2.5 text-left transition-colors cursor-pointer disabled:opacity-60",
                                active
                                  ? "border-lapis bg-sheet shadow-xs"
                                  : "border-rule bg-sheet/65 hover:border-rule-strong hover:bg-sheet"
                              )}
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="text-[0.8rem] font-semibold text-ink">{m.label}</span>
                                <span className="shrink-0 rounded-full bg-verdigris-tint px-1.5 py-0.5 text-[0.625rem] font-semibold text-verdigris tabular-nums">
                                  {m.tag}
                                </span>
                              </div>
                              <span className="mt-1 text-[0.7rem] leading-snug text-ink-muted">{m.desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {localLlmProgress && (
                      <div className="space-y-1.5 rounded-xl border border-lapis-rule bg-sheet/85 px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2 text-[12px] text-ink-secondary">
                          <span className="truncate">{localLlmProgress.message}</span>
                          <span className="shrink-0 font-semibold text-lapis tabular-nums">
                            {Math.round(localLlmProgress.percent)}%
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-linen">
                          <div
                            className="motion-shimmer h-full rounded-full bg-lapis transition-[width] duration-200"
                            style={{ width: `${Math.max(5, Math.min(100, localLlmProgress.percent))}%` }}
                          />
                        </div>
                        {localLlmProgress.totalBytes > 0 && (
                          <div className="text-right text-[11px] text-ink-muted tabular-nums">
                            {formatBytes(localLlmProgress.downloadedBytes)} /{" "}
                            {formatBytes(localLlmProgress.totalBytes)}
                          </div>
                        )}
                      </div>
                    )}

                    {localLlmError && (
                      <div className="rounded-xl border border-vermilion-rule bg-vermilion-tint px-3 py-2 text-[12px] text-vermilion">
                        {localLlmError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="brand"
                        size="sm"
                        disabled={deployingLocalLlm}
                        onClick={() => void handleDeployLocalLlm()}
                      >
                        {deployingLocalLlm ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : localLlmStatus?.running ? (
                          <Play className="h-3.5 w-3.5" strokeWidth={1.8} />
                        ) : (
                          <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                        )}
                        {deployingLocalLlm
                          ? "正在一键部署..."
                          : localLlmStatus?.running
                            ? "切换或重启此模型"
                            : "一键部署并启动"}
                      </Button>

                      {localLlmStatus?.running && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={deployingLocalLlm}
                          onClick={() => void handleStopLocalLlm()}
                        >
                          <Square className="h-3 w-3" strokeWidth={2} />
                          停止服务
                        </Button>
                      )}

                      {deployingLocalLlm && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => void cancelLocalLlmDownload(true)}
                        >
                          <X className="h-3.5 w-3.5" />
                          取消下载（保留断点）
                        </Button>
                      )}

                      {!deployingLocalLlm && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleImportCustomGguf()}
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          导入本地 .gguf
                        </Button>
                      )}
                    </div>

                    {/* Save Directory Picker & Open Folder */}
                    {deviceProfile && (
                      <div className="space-y-2 rounded-xl border border-rule bg-sheet/75 px-3 py-2.5 text-[12px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 font-medium text-ink">
                              <HardDrive className="h-3.5 w-3.5 shrink-0 text-lapis" />
                              <span className="truncate" title={deviceProfile.targetDir}>
                                模型目录：{deviceProfile.targetDir}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                              当前盘剩余 {formatBytes(deviceProfile.diskFreeBytes)} · 系统推荐 {deviceProfile.bestPreset}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={storageBusy || deployingLocalLlm}
                              onClick={() => void handlePickModelDir()}
                              className="rounded-lg border border-rule bg-sheet px-2.5 py-1 text-[11.5px] font-medium text-lapis hover:border-lapis-rule cursor-pointer"
                            >
                              更改目录
                            </button>
                            <button
                              type="button"
                              onClick={() => void openLocalLlmDir()}
                              className="rounded-lg border border-rule bg-sheet px-2.5 py-1 text-[11.5px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                            >
                              打开文件夹
                            </button>
                          </div>
                        </div>

                        {pendingDirMove && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ochre-rule bg-ochre-tint/70 px-2.5 py-2 text-[11.5px]">
                            <span className="text-ink">
                              新目录：{pendingDirMove}，是否迁移已有模型？
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void applyNewModelDir(pendingDirMove, true)}
                                className="rounded-md bg-lapis px-2 py-0.5 font-semibold text-white cursor-pointer"
                              >
                                迁移已有模型
                              </button>
                              <button
                                type="button"
                                onClick={() => void applyNewModelDir(pendingDirMove, false)}
                                className="rounded-md border border-rule bg-sheet px-2 py-0.5 font-medium text-ink cursor-pointer"
                              >
                                仅对新下载生效
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDirMove(null)}
                                className="px-1.5 text-ink-muted cursor-pointer"
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Advanced: Manual Ollama / LM Studio connection */}
                  <details className="rounded-xl border border-rule bg-sheet/55 px-3.5 py-2.5">
                    <summary className="cursor-pointer text-[12.5px] font-medium text-ink-secondary select-none">
                      高级：手动连接外部 Ollama / LM Studio / vLLM
                    </summary>
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {LOCAL_LLM_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                activeProvider: "local_openai",
                                credentials: {
                                  ...draft.credentials,
                                  localBaseUrl: preset.baseUrl,
                                  localModel: preset.model,
                                },
                              })
                            }
                            className="rounded-full border border-rule bg-sheet/80 px-2.5 py-1 text-[11.5px] font-medium text-ink-secondary transition-colors hover:border-lapis-rule hover:bg-lapis-tint/60 hover:text-lapis cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[12px] font-medium text-ink-secondary">
                            本地接口地址
                          </label>
                          <Input
                            value={draft.credentials.localBaseUrl}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                credentials: { ...draft.credentials, localBaseUrl: e.target.value },
                              })
                            }
                            placeholder="http://localhost:11434/v1"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[12px] font-medium text-ink-secondary">
                            本地模型名称
                          </label>
                          <Input
                            value={draft.credentials.localModel}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                credentials: { ...draft.credentials, localModel: e.target.value },
                              })
                            }
                            placeholder="qwen3.5:4b"
                          />
                        </div>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <Button variant="outline" size="sm" disabled={testing} onClick={() => void handleTest()}>
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.6} />
                  )}
                  测试连接
                </Button>
                {health && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-[13px] tabular-nums",
                      health.ok ? "text-verdigris" : "text-vermilion"
                    )}
                  >
                    {health.ok && <CheckCircle2 className="h-4 w-4" strokeWidth={1.8} />}
                    {health.message}（{health.latencyMs}ms）
                  </span>
                )}
              </div>
            </Tabs.Content>

            {/* ==================== APPEARANCE & BACKGROUND TAB ==================== */}
            <Tabs.Content value="appearance" className="space-y-5">
              {/* 1. Material Theme */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <span className="text-[14px] font-semibold text-ink">主题风格</span>
                    <span className="ml-2 text-[12px] text-ink-muted">
                      每个主题独立保存下方所有自定义参数
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAppearanceChange({ ...THEME_DEFAULT_APPEARANCE[theme] });
                    }}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-ink-muted transition-colors hover:bg-sheet hover:text-ink cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                    恢复本主题默认
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {THEME_OPTIONS.map((opt) => {
                    const active = theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onThemeChange(opt.id)}
                        className={cn(
                          "flex flex-col items-start rounded-2xl border p-3 text-left transition-[border-color,background-color,transform] duration-150 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer",
                          active
                            ? "border-lapis bg-lapis-tint/65 shadow-xs"
                            : "border-rule bg-sheet/65 hover:border-rule-strong"
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            <span
                              className="h-4 w-4 rounded-full border border-black/15"
                              style={{ background: opt.swatchBg }}
                            />
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: opt.swatchAccent }}
                            />
                          </span>
                          {active && <Check className="h-3.5 w-3.5 text-lapis" strokeWidth={2.5} />}
                        </div>
                        <span className="mt-2 text-[13px] font-semibold text-ink">{opt.label}</span>
                        <span className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                          {opt.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Background Wallpapers + Custom Local Image */}
              <div className="border-t border-rule pt-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-ink">背景壁纸</span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleWallpaperSelected(e)}
                    />
                    {appearance.customBgImage && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          onAppearanceChange({ ...appearance, customBgImage: undefined })
                        }
                      >
                        清除图片
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={bgUploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {bgUploading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      上传自定义背景
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {BACKGROUND_PRESETS.map((bg) => {
                    const active = !appearance.customBgImage && appearance.backgroundPreset === bg.id;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() =>
                          onAppearanceChange({
                            ...appearance,
                            backgroundPreset: bg.id,
                            customBgImage: undefined,
                          })
                        }
                        className={cn(
                          "group flex flex-col items-center gap-1.5 rounded-xl border p-1.5 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 active:scale-95 cursor-pointer",
                          active ? "border-lapis bg-lapis-tint/55" : "border-rule bg-sheet/60"
                        )}
                      >
                        <span
                          className="relative block h-9 w-full rounded-lg border border-black/10"
                          style={{ background: bg.preview }}
                        >
                          {active && (
                            <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-lapis text-white">
                              <Check className="h-2.5 w-2.5" strokeWidth={3} />
                            </span>
                          )}
                        </span>
                        <span className="truncate text-[11px] font-medium text-ink-secondary">
                          {bg.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 space-y-2 rounded-[var(--radius-card)] border border-rule bg-sheet/65 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-ink-secondary">
                      背景壁纸磨砂档位
                    </span>
                    <span className="text-[12px] font-semibold text-lapis">
                      {BG_FROST_LEVELS.find((l) => l.level === appearance.bgFrostLevel)?.label ??
                        "2 档 · 轻雾"}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {BG_FROST_LEVELS.map((step) => {
                      const active = appearance.bgFrostLevel === step.level;
                      return (
                        <button
                          key={step.level}
                          type="button"
                          onClick={() =>
                            onAppearanceChange({
                              ...appearance,
                              bgFrostLevel: step.level,
                            })
                          }
                          className={cn(
                            "rounded-[var(--radius-control)] border py-1.5 text-[12px] font-medium transition-colors cursor-pointer",
                            active
                              ? "border-lapis bg-lapis-tonal text-lapis-on-tonal font-semibold"
                              : "border-rule bg-sheet/75 text-ink-secondary hover:border-rule-strong hover:text-ink"
                          )}
                        >
                          {step.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Accent Color Swatches */}
              <div className="border-t border-rule pt-4">
                <div className="mb-2.5 text-[14px] font-semibold text-ink">主题强调色</div>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_PRESETS.map((ac) => {
                    const active = appearance.accentPreset === ac.id;
                    return (
                      <button
                        key={ac.id}
                        type="button"
                        onClick={() => onAppearanceChange({ ...appearance, accentPreset: ac.id })}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-[border-color,transform] duration-150 hover:-translate-y-0.5 active:scale-95 cursor-pointer",
                          active
                            ? "border-lapis bg-lapis-tonal text-lapis-on-tonal font-semibold"
                            : "border-rule bg-sheet/70 text-ink-secondary hover:border-rule-strong"
                        )}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-black/15"
                          style={{ background: ac.swatch }}
                        />
                        {ac.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3.5 Unified Font Selector */}
              <div className="border-t border-rule pt-4">
                <div className="mb-2.5 text-[14px] font-semibold text-ink">界面与阅读字体</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {FONT_PRESETS.map((fp) => {
                    const active = (appearance.fontPreset ?? "rounded") === fp.id;
                    return (
                      <button
                        key={fp.id}
                        type="button"
                        onClick={() => onAppearanceChange({ ...appearance, fontPreset: fp.id })}
                        className={cn(
                          "flex flex-col items-start rounded-xl border p-2.5 text-left transition-[border-color,background-color,transform] duration-150 hover:-translate-y-0.5 active:scale-95 cursor-pointer",
                          active
                            ? "border-lapis bg-lapis-tint/65"
                            : "border-rule bg-sheet/65 hover:border-rule-strong"
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="text-[12.5px] font-semibold text-ink">{fp.label}</span>
                          {active && <Check className="h-3.5 w-3.5 text-lapis" strokeWidth={2.5} />}
                        </div>
                        <span
                          className="mt-1 truncate text-[12px] text-ink-muted"
                          style={{ fontFamily: fp.stack }}
                        >
                          {fp.sample}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. 5-Level Discrete Glass Transparency Control (Rounded-Rectangle Geometry Locked Per Theme) */}
              <div className="border-t border-rule pt-4">
                <div className="rounded-[var(--radius-card)] border border-rule bg-sheet/65 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13.5px] font-semibold text-ink">背景玻璃透明度</div>
                      <div className="text-[11.5px] text-ink-muted">
                        圆角矩形已按当前主题定型，玻璃通透度支持 1–5 档精准调节
                      </div>
                    </div>
                    <span className="shrink-0 text-[12.5px] font-semibold text-lapis">
                      {GLASS_OPACITY_LEVELS.find((g) => g.level === appearance.glassLevel)?.label ??
                        "2 档 · 轻透"}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                    {GLASS_OPACITY_LEVELS.map((step) => {
                      const active = appearance.glassLevel === step.level;
                      return (
                        <button
                          key={step.level}
                          type="button"
                          onClick={() =>
                            onAppearanceChange({
                              ...appearance,
                              glassLevel: step.level,
                            })
                          }
                          className={cn(
                            "flex flex-col items-center gap-1 rounded-[var(--radius-control)] border py-2 text-[12px] font-medium transition-colors cursor-pointer",
                            active
                              ? "border-lapis bg-lapis-tonal text-lapis-on-tonal font-semibold"
                              : "border-rule bg-sheet/75 text-ink-secondary hover:border-rule-strong hover:text-ink"
                          )}
                        >
                          <span>{step.shortLabel}</span>
                          <span className="text-[10.5px] opacity-75">
                            {step.label.split("·")[1]?.trim()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 5. Global UI Scale & Motion Intensity */}
              <div className="space-y-3 border-t border-rule pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[14px] font-semibold text-ink">界面缩放比例</div>
                    <div className="hidden text-[11.5px] text-ink-muted md:block">
                      支持快捷键 Ctrl + / - / 0 随时调节
                    </div>
                  </div>
                  <div className="inline-flex overflow-hidden rounded-full border border-rule-strong bg-sheet/70 text-[12px] tabular-nums">
                    {([90, 100, 110, 115] as const).map((pct, idx) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => onAppearanceChange({ ...appearance, uiScale: pct })}
                        className={cn(
                          "px-3 py-1 font-medium transition-colors cursor-pointer",
                          idx > 0 && "border-l border-rule",
                          (appearance.uiScale ?? 100) === pct
                            ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                            : "text-ink-secondary hover:bg-sheet"
                        )}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                    <Sparkles className="h-4 w-4 text-lapis" strokeWidth={1.8} />
                    按钮与界面动效
                  </span>
                  <div className="inline-flex overflow-hidden rounded-full border border-rule-strong bg-sheet/70 text-[12px]">
                    {(
                      [
                        { id: "vivid", label: "灵动增强" },
                        { id: "standard", label: "标准" },
                        { id: "reduced", label: "极简" },
                      ] as { id: MotionLevel; label: string }[]
                    ).map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onAppearanceChange({ ...appearance, motionLevel: m.id })}
                        className={cn(
                          "px-3 py-1 font-medium transition-colors cursor-pointer",
                          idx > 0 && "border-l border-rule",
                          appearance.motionLevel === m.id
                            ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                            : "text-ink-secondary hover:bg-sheet"
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Tabs.Content>

            <Tabs.Content value="engine" className="divide-y divide-rule">
              {onMobile ? (
                <div className="pb-4">
                  <div className="flex items-baseline justify-between gap-4">
                    <div className="text-[15px] font-semibold text-ink">移动端轻量化引擎</div>
                    <span className="text-[13px] font-medium text-verdigris">已内置</span>
                  </div>
                  <p className="mt-1 text-[13px] text-ink-muted">
                    手机端已内置轻量文档解析（PDF / Word / PPT / Markdown）与多模态拍照/相册识图翻译，无需安装桌面端 Python 或本地大模型组件。
                  </p>
                </div>
              ) : (
              <div className="pb-4">
                <div className="flex items-baseline justify-between gap-4">
                  <div className="text-[15px] font-semibold text-ink">BabelDOC PDF 保排版引擎</div>
                  <span
                    className={cn(
                      "text-[13px] font-medium",
                      engines?.babeldocAvailable ? "text-verdigris" : "text-ochre"
                    )}
                  >
                    {engines?.babeldocAvailable ? "已就绪" : "待安装"}
                  </span>
                </div>
                <p className="mt-1 text-[13px] text-ink-muted">
                  {engines?.babeldocAvailable
                    ? `已就绪（${engines.babeldocVersion ?? "available"}），翻译 PDF 时自动保留公式、图表与多栏版式。`
                    : "未安装时也可直接用内置 PDF 引擎翻译；点击下方一键安装即可解锁论文公式与多栏保排版（无需预装 Python）。"}
                </p>
                {!engines?.babeldocAvailable && (
                  <div className="mt-2.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="brand"
                        size="sm"
                        disabled={installingBabeldoc}
                        onClick={() => void handleInstallBabeldoc()}
                      >
                        {installingBabeldoc ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
                        )}
                        {installingBabeldoc ? "正在自动安装（约 1 分钟）..." : "一键自动安装（免装 Python）"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleCopyInstallCmd()}
                      >
                        {copiedCmd ? (
                          <Check className="h-3.5 w-3.5 text-verdigris" strokeWidth={2.2} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
                        )}
                        {copiedCmd ? "已复制命令" : "复制手动命令"}
                      </Button>
                    </div>
                    {babeldocInstallError && (
                      <div className="rounded-lg border border-vermilion-rule bg-vermilion-tint px-3 py-2 text-[12px] text-vermilion">
                        {babeldocInstallError}
                      </div>
                    )}
                  </div>
                )}
              </div>
              )}

              {/* Tiered Hybrid NMT (Q8_0 Marian in-process + LLM confidence escalation) */}
              <div className="space-y-3 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                      <Zap className="h-4 w-4 text-lapis" strokeWidth={1.8} />
                      极速混合翻译（本地 Q8 NMT + 难句 AI 精翻）
                    </div>
                    <p className="mt-0.5 text-[12.5px] text-ink-muted">
                      80–90% 常规段落由本地 85 MB 专用引擎毫秒秒译；低置信度/复杂长难句自动升级交由当前 AI 模型精翻。
                    </p>
                  </div>
                  <label className="inline-flex shrink-0 items-center gap-2 text-[13px] font-medium text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.enableHybridNmt !== false}
                      onChange={(e) =>
                        setDraft({ ...draft, enableHybridNmt: e.target.checked })
                      }
                      className="h-4 w-4 accent-lapis cursor-pointer"
                    />
                    启用
                  </label>
                </div>

                {nmtStatus && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {nmtStatus.pairs.map((p) => {
                      const busy = nmtBusyPair === p.id;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-rule bg-sheet/75 px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-ink">
                              {p.label}
                            </div>
                            <div className="text-[11.5px] text-ink-muted tabular-nums">
                              {p.installed
                                ? `已就绪 · ${formatBytes(p.sizeBytes)}`
                                : `量化后约 ${formatBytes(p.estimatedDownloadBytes)} · 零 API 消耗`}
                            </div>
                          </div>
                          {p.installed ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={nmtBusyPair !== null}
                              onClick={async () => {
                                setNmtBusyPair(p.id);
                                setNmtError(null);
                                try {
                                  const next = await deleteNmtPair(p.id);
                                  setNmtStatus(next);
                                  void getStorageOverview().then(setStorageOverview).catch(() => {});
                                } finally {
                                  setNmtBusyPair(null);
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              删除
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={nmtBusyPair !== null}
                              onClick={async () => {
                                setNmtBusyPair(p.id);
                                setNmtError(null);
                                try {
                                  const next = await downloadNmtPair(p.id);
                                  setNmtStatus(next);
                                  setNmtProgress(null);
                                  void getStorageOverview().then(setStorageOverview).catch(() => {});
                                } catch (err) {
                                  setNmtError(err instanceof Error ? err.message : String(err));
                                } finally {
                                  setNmtBusyPair(null);
                                }
                              }}
                            >
                              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                              {busy ? "安装中..." : "下载"}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {nmtProgress && nmtBusyPair && (
                  <div className="space-y-1 rounded-xl border border-lapis-rule bg-lapis-tint/45 px-3 py-2 text-[12px]">
                    <div className="flex items-center justify-between gap-2 font-medium text-ink">
                      <span className="truncate">{nmtProgress.message}</span>
                      <span className="tabular-nums text-lapis">{Math.round(nmtProgress.percent)}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sheet">
                      <div
                        className="h-full rounded-full bg-lapis transition-[width] duration-200"
                        style={{ width: `${Math.max(4, Math.min(100, nmtProgress.percent))}%` }}
                      />
                    </div>
                  </div>
                )}

                {nmtError && (
                  <div className="rounded-lg border border-vermilion-rule bg-vermilion-tint px-3 py-2 text-[12px] text-vermilion">
                    {nmtError}
                  </div>
                )}
              </div>

              <div className="py-4">
                <div className="mb-2.5 text-[15px] font-semibold text-ink">温和限速节奏</div>
                <div
                  role="radiogroup"
                  aria-label="限速预设"
                  className="grid grid-cols-3 overflow-hidden rounded-full border border-rule-strong bg-sheet/60"
                >
                  {RATE_PRESETS.map((preset, idx) => {
                    const active = draft.rateLimit.requestsPerMinute === preset.rpm;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            rateLimit: {
                              requestsPerMinute: preset.rpm,
                              maxConcurrency: preset.conc,
                              minIntervalMs: preset.interval,
                            },
                          })
                        }
                        className={cn(
                          "py-2 text-center text-[13px] font-medium transition-colors cursor-pointer tabular-nums",
                          idx > 0 && "border-l border-rule-strong",
                          active
                            ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                            : "bg-transparent text-ink-secondary hover:bg-ink/[0.05]"
                        )}
                      >
                        {preset.label} · {preset.rpm} RPM
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Visual Storage Space Overview & Granular Deletion */}
              {storageOverview && (
                <div className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <HardDrive className="h-4 w-4 text-lapis" strokeWidth={1.8} />
                      <span className="text-[15px] font-semibold text-ink">存储空间占用</span>
                    </div>
                    <span className="text-[12.5px] font-semibold text-ink-secondary tabular-nums">
                      Folio 共占 {formatBytes(storageOverview.totalFolioBytes)} · 模型盘剩{" "}
                      {formatBytes(storageOverview.modelDirFreeBytes)}
                    </span>
                  </div>

                  {/* Segmented Stacked Bar */}
                  {(() => {
                    const tot = Math.max(1, storageOverview.totalFolioBytes);
                    const segs = [
                      { label: "模型文件", bytes: storageOverview.modelsBytes, color: "bg-lapis" },
                      { label: "未完分片", bytes: storageOverview.partsBytes, color: "bg-ochre-solid" },
                      { label: "引擎工具", bytes: storageOverview.enginesBytes, color: "bg-verdigris-solid" },
                      { label: "文档缓存", bytes: storageOverview.docCacheBytes, color: "bg-vermilion-solid" },
                      { label: "译文库", bytes: storageOverview.sqliteDbBytes, color: "bg-ink-muted" },
                    ];
                    return (
                      <div className="space-y-2">
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-linen">
                          {segs
                            .filter((s) => s.bytes > 0)
                            .map((s) => (
                              <div
                                key={s.label}
                                title={`${s.label}: ${formatBytes(s.bytes)}`}
                                className={cn("h-full transition-[width] duration-300", s.color)}
                                style={{ width: `${Math.max(2, (s.bytes / tot) * 100)}%` }}
                              />
                            ))}
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-muted tabular-nums">
                          {segs.map((s) => (
                            <span key={s.label} className="inline-flex items-center gap-1">
                              <span className={cn("h-2 w-2 rounded-full", s.color)} />
                              {s.label} {formatBytes(s.bytes)}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Granular Item List */}
                  {storageOverview.items.length > 0 && (
                    <div className="divide-y divide-rule overflow-hidden rounded-xl border border-rule bg-sheet/75">
                      {storageOverview.items.map((item) => (
                        <div
                          key={`${item.kind}-${item.id}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium text-ink">{item.name}</span>
                              {item.running && (
                                <span className="shrink-0 rounded-full bg-verdigris-tint px-1.5 py-0.5 text-[10px] font-semibold text-verdigris">
                                  运行中
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-ink-muted tabular-nums">
                              {formatBytes(item.sizeBytes)}
                            </div>
                          </div>
                          {item.deletable && (
                            <button
                              type="button"
                              disabled={storageBusy}
                              onClick={() => {
                                if (item.kind === "doc_cache") {
                                  void handleClearDocTempCache();
                                } else if (item.kind === "sqlite_db") {
                                  void handleClearCache().then(() =>
                                    getStorageOverview().then(setStorageOverview)
                                  );
                                } else if (item.kind === "nmt") {
                                  const pairId = item.id.replace(/^nmt:/, "") as NmtPairId;
                                  void deleteNmtPair(pairId).then((st) => {
                                    setNmtStatus(st);
                                    void getStorageOverview().then(setStorageOverview);
                                  });
                                } else if (
                                  item.kind === "preset" ||
                                  item.kind === "part" ||
                                  item.kind === "custom"
                                ) {
                                  void handleDeleteStorageItem(item.kind, item.id);
                                }
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-vermilion-rule/70 bg-vermilion-tint/60 px-2 py-1 text-[11px] font-semibold text-vermilion hover:bg-vermilion-tint cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              删除
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <button
                      type="button"
                      onClick={() => void openLocalLlmDir()}
                      className="inline-flex items-center gap-1 font-medium text-lapis hover:underline cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      打开模型目录
                    </button>
                    {storageOverview.partsBytes > 0 && (
                      <button
                        type="button"
                        disabled={storageBusy}
                        onClick={() => void handleDeleteStorageItem("part")}
                        className="font-medium text-ochre hover:underline cursor-pointer"
                      >
                        清理未完成分片 ({formatBytes(storageOverview.partsBytes)})
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <Database className="mt-0.5 h-4 w-4 text-verdigris" strokeWidth={1.6} />
                    <div>
                      <div className="text-[15px] font-semibold text-ink">SQLite 本地缓存</div>
                      <p className="mt-0.5 text-[13px] text-ink-muted tabular-nums">
                        {cacheStats
                          ? `${cacheStats.entryCount} 条译文 · ${formatBytes(cacheStats.dbSizeBytes)} · 命中 ${cacheStats.totalHits} 次`
                          : "长文档断点续传，避免重复消耗额度"}
                      </p>
                    </div>
                  </div>
                  <Switch.Root
                    checked={draft.enableCache}
                    onCheckedChange={(checked) => setDraft({ ...draft, enableCache: checked })}
                    className="relative h-6 w-11 rounded-full bg-rule transition-colors duration-150 data-[state=checked]:bg-lapis cursor-pointer"
                  >
                    <Switch.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow-xs transition-transform duration-150 data-[state=checked]:translate-x-5" />
                  </Switch.Root>
                </div>
                <div className="mt-3 flex items-center justify-end gap-3">
                  {cacheCleared && (
                    <span className="motion-pop inline-flex items-center gap-1 text-[12.5px] font-medium text-verdigris">
                      <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                      缓存已清空
                    </span>
                  )}
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={clearingCache}
                    onClick={() => void handleClearCache()}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                    清空缓存
                  </Button>
                </div>
              </div>
            </Tabs.Content>
            </div>
          </Tabs.Root>

          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-rule bg-sheet/40 px-4 py-3.5 backdrop-blur-md md:px-6">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button variant="brand" disabled={saving} onClick={() => void handleSave()}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存设置
            </Button>
          </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
