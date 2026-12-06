import { useEffect, useState } from "react";
import {
  Check,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  LogOut,
  Palette,
  Square,
  Trash2,
  Wifi,
} from "lucide-react";
import type {
  AppConfig,
  CacheStats,
  LocalLlmPresetId,
  LocalLlmProgressEvent,
  LocalLlmStatus,
  ProviderHealth,
  ProviderKind,
} from "@/types/ipc";
import {
  clearTranslationCache,
  deployLocalLlm,
  disconnectChatgptOAuth,
  getCacheStats,
  getLocalLlmStatus,
  saveAppConfig,
  startChatgptOAuth,
  stopLocalLlm,
  subscribeLocalLlmEvents,
  testProviderConnection,
} from "@/lib/ipc";
import type { AppTheme } from "@/lib/theme";
import { FONT_PRESETS, type AppearanceSettings } from "@/lib/appearance";
import { cn, formatBytes } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";

const MOBILE_PROVIDERS: { id: ProviderKind; label: string; badge?: string }[] = [
  { id: "free_builtin", label: "免费 AI", badge: "免配" },
  { id: "local_openai", label: "本地模型", badge: "离线" },
  { id: "chatgpt_oauth", label: "ChatGPT" },
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "OpenAI" },
  { id: "custom_openai", label: "自定义" },
];

const MOBILE_LOCAL_MODELS: {
  id: LocalLlmPresetId;
  label: string;
  size: string;
  desc: string;
}[] = [
  {
    id: "qwen3-0.6b",
    label: "Qwen3 0.6B · 极速",
    size: "378 MB",
    desc: "低内存流畅，文档与快译秒出",
  },
  {
    id: "qwen3-1.7b",
    label: "Qwen3 1.7B · 高质",
    size: "1.03 GB",
    desc: "8GB+ 推荐，长文译文更自然",
  },
];

const MOBILE_PALETTES: { id: AppTheme; label: string; desc: string; swatch: string; accent: string }[] = [
  { id: "liquid-glass", label: "宣纸群青", desc: "米白纸感 · 群青", swatch: "#f9f7f2", accent: "#1b4fd8" },
  { id: "parchment", label: "京都暖纸", desc: "暖纸书卷 · 印红", swatch: "#f7f1e5", accent: "#a63422" },
  { id: "dark-glass", label: "暗夜墨韵", desc: "深墨夜间低眩光", swatch: "#121215", accent: "#90b4ff" },
  { id: "retro-hifi", label: "青瓷雅灰", desc: "松烟青灰极简", swatch: "#f4f6f3", accent: "#1a664b" },
];

const MOBILE_FONT_SCALES = [
  { scale: 90, label: "紧凑" },
  { scale: 100, label: "标准" },
  { scale: 112, label: "大字" },
] as const;

const CUSTOM_PRESETS = [
  { label: "通义千问 · 国内", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen4-max" },
  { label: "DeepSeek · 国内", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-v4-pro" },
  { label: "智谱 GLM · 国内", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-5.4" },
  { label: "Kimi · 国内", baseUrl: "https://api.moonshot.cn/v1", model: "kimi-k3.1-pro" },
];

const GEMINI_PRESETS = ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-3.8-flash"];
const OPENAI_PRESETS = ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna"];

export function MobileSettingsTab({
  config,
  onConfigSaved,
  theme,
  onThemeChange,
  appearance,
  onAppearanceChange,
  onToast,
}: {
  config: AppConfig;
  onConfigSaved: (next: AppConfig) => void;
  theme: AppTheme;
  onThemeChange: (next: AppTheme) => void;
  appearance: AppearanceSettings;
  onAppearanceChange: (next: AppearanceSettings) => void;
  onToast: (msg: string) => void;
}) {
  const [draft, setDraft] = useState<AppConfig>(config);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<ProviderHealth | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);

  // Built-in On-Device Qwen3 GGUF LLM state
  const [localStatus, setLocalStatus] = useState<LocalLlmStatus | null>(null);
  const [selectedLocalPreset, setSelectedLocalPreset] = useState<LocalLlmPresetId>("qwen3-0.6b");
  const [localProgress, setLocalProgress] = useState<LocalLlmProgressEvent | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    void getCacheStats().then(setCacheStats).catch(() => {});
    void getLocalLlmStatus()
      .then((st) => {
        setLocalStatus(st);
        if (st.activeModelId === "qwen3-1.7b" || st.activeModelId === "qwen3-0.6b") {
          setSelectedLocalPreset(st.activeModelId);
        }
      })
      .catch(() => {});
    let unlisten: (() => void) | undefined;
    void subscribeLocalLlmEvents((ev) => {
      setLocalProgress(ev);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  async function handleDeployMobileLocalLlm(preset: LocalLlmPresetId) {
    setLocalBusy(true);
    setLocalError(null);
    setLocalProgress({
      stage: "model",
      percent: 2,
      downloadedBytes: 0,
      totalBytes: 0,
      message: "正在连接国内/海外镜像通道...",
    });
    try {
      const st = await deployLocalLlm(preset);
      setLocalStatus(st);
      setLocalProgress(null);
      if (st.baseUrl) {
        const next: AppConfig = {
          ...draft,
          activeProvider: "local_openai",
          credentials: {
            ...draft.credentials,
            localBaseUrl: st.baseUrl,
            localModel: preset,
          },
        };
        const saved = await saveAppConfig(next);
        setDraft(saved);
        onConfigSaved(saved);
      }
      onToast("内置离线大模型已启动，可断网翻译文档");
    } catch (err) {
      setLocalProgress(null);
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalBusy(false);
    }
  }

  async function handleStopMobileLocalLlm() {
    setLocalBusy(true);
    setLocalError(null);
    try {
      const st = await stopLocalLlm();
      setLocalStatus(st);
      onToast("已停止内置模型并释放内存");
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalBusy(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await saveAppConfig(draft);
      onConfigSaved(saved);
      onToast("设置已保存");
    } catch (err) {
      onToast(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setHealth(null);
    try {
      const saved = await saveAppConfig(draft);
      onConfigSaved(saved);
      const res = await testProviderConnection(saved.activeProvider);
      setHealth(res);
    } catch (err) {
      setHealth({
        provider: draft.activeProvider,
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleChatgptLogin() {
    setOauthBusy(true);
    try {
      const info = await startChatgptOAuth();
      const next = { ...draft, chatgptOAuth: info };
      setDraft(next);
      onConfigSaved(next);
      onToast("ChatGPT 账号已连接");
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleChatgptLogout() {
    setOauthBusy(true);
    try {
      await disconnectChatgptOAuth();
      const next: AppConfig = {
        ...draft,
        chatgptOAuth: { connected: false, statusMessage: "已退出登录" },
      };
      setDraft(next);
      onConfigSaved(next);
      onToast("已退出 ChatGPT 账号");
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleClearCache() {
    setClearingCache(true);
    try {
      await clearTranslationCache();
      setCacheStats(await getCacheStats());
      onToast("本地缓存已清空");
    } finally {
      setClearingCache(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-[var(--m3-surface)]">
      {/* M3 Top App Bar (64dp + safe inset) */}
      <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
        <div className="flex h-16 items-center justify-between px-4">
          <span className="m3-editorial-title text-[1.4rem] leading-7 font-semibold text-[var(--m3-on-surface)]">
            设置
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-4 text-[13.5px] font-medium text-[var(--m3-on-primary)] active:opacity-90 cursor-pointer"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            保存
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 pt-1 pb-8">
        {/* SECTION 1: AI ENGINE & MODEL */}
        <section className="space-y-3 rounded-[24px] bg-[var(--m3-surface-container-low)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-medium text-[var(--m3-on-surface)]">翻译引擎与模型</span>
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest()}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--m3-secondary-container)] px-3 text-[12px] font-medium text-[var(--m3-on-secondary-container)] cursor-pointer"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
              测试连接
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {MOBILE_PROVIDERS.map((p) => {
              const active = draft.activeProvider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, activeProvider: p.id })}
                  className={cn(
                    "flex min-h-[48px] items-center gap-2 rounded-2xl px-3 py-2 text-left text-[13px] font-medium transition-colors cursor-pointer",
                    active
                      ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                      : "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)]"
                  )}
                >
                  <ProviderIcon provider={p.id} className="h-4 w-4 shrink-0" />
                  <span className="truncate">{p.label}</span>
                  {p.badge && (
                    <span className="ml-auto shrink-0 rounded-md bg-[var(--m3-tertiary-container)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-tertiary-container)]">
                      {p.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {draft.activeProvider === "free_builtin" && (
            <div className="rounded-2xl bg-[var(--m3-tertiary-container)]/60 px-3.5 py-3 text-[0.8125rem] leading-relaxed text-[var(--m3-on-tertiary-container)]">
              免 Key 开箱即用，支持文档翻译与图片识字。
            </div>
          )}

          {draft.activeProvider === "local_openai" && (
            <div className="space-y-3 rounded-2xl bg-[var(--m3-surface-container-lowest)] p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4.5 w-4.5 shrink-0 text-[var(--m3-primary)]" />
                  <div>
                    <div className="text-[0.875rem] font-medium text-[var(--m3-on-surface)]">
                      本地离线模型
                    </div>
                    <div className="text-[0.75rem] text-[var(--m3-on-surface-variant)]">
                      {localStatus?.running
                        ? `运行中 · ${localStatus.activeModelId ?? selectedLocalPreset}`
                        : "下载后可断网翻译文档与文本"}
                    </div>
                  </div>
                </div>
                {localStatus?.running && (
                  <span className="shrink-0 rounded-full bg-[var(--m3-tertiary-container)] px-2 py-0.5 text-[11px] font-semibold text-[var(--m3-on-tertiary-container)]">
                    运行中
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {MOBILE_LOCAL_MODELS.map((m) => {
                  const active = selectedLocalPreset === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={localBusy}
                      onClick={() => setSelectedLocalPreset(m.id)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                        active
                          ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                          : "bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface)]"
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-[13.5px] font-medium">{m.label}</div>
                        <div className="mt-0.5 text-[11.5px] opacity-75">{m.desc}</div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-[var(--m3-surface-container-lowest)] px-2 py-1 text-[11.5px] font-semibold text-[var(--m3-on-surface-variant)] tabular-nums">
                        {m.size}
                      </span>
                    </button>
                  );
                })}
              </div>

              {localProgress && (
                <div className="space-y-1.5 rounded-xl bg-[var(--m3-surface-container-low)] p-3">
                  <div className="flex items-center justify-between text-[12px] font-medium">
                    <span className="truncate text-[var(--m3-on-surface)]">
                      {localProgress.message}
                    </span>
                    <span className="shrink-0 text-[var(--m3-primary)] tabular-nums">
                      {Math.round(localProgress.percent)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container-highest)]">
                    <div
                      className="h-full rounded-full bg-[var(--m3-primary)] transition-[width] duration-300"
                      style={{ width: `${Math.max(4, Math.min(100, localProgress.percent))}%` }}
                    />
                  </div>
                  {localProgress.totalBytes > 0 && (
                    <div className="text-[11px] text-[var(--m3-on-surface-variant)] tabular-nums">
                      {formatBytes(localProgress.downloadedBytes)} / {formatBytes(localProgress.totalBytes)}
                    </div>
                  )}
                </div>
              )}

              {localError && (
                <div className="rounded-xl bg-[var(--m3-error-container)] px-3 py-2 text-[12px] text-[var(--m3-on-error-container)]">
                  {localError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={localBusy}
                  onClick={() => void handleDeployMobileLocalLlm(selectedLocalPreset)}
                  className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-4 text-[13.5px] font-medium text-[var(--m3-on-primary)] disabled:opacity-50 active:opacity-90 cursor-pointer"
                >
                  {localBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {localBusy
                    ? "部署中..."
                    : localStatus?.running && localStatus.activeModelId === selectedLocalPreset
                      ? "重新加载"
                      : "下载并启动"}
                </button>
                {localStatus?.running && (
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => void handleStopMobileLocalLlm()}
                    className="inline-flex h-11 items-center justify-center gap-1 rounded-full bg-[var(--m3-error-container)] px-4 text-[13px] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    停止
                  </button>
                )}
              </div>

              <div className="border-t border-[var(--m3-outline-variant)]/40 pt-2.5">
                <div className="mb-1.5 text-[11.5px] text-[var(--m3-on-surface-variant)]">
                  或填写局域网电脑 Ollama / LM Studio 地址
                </div>
                <input
                  type="text"
                  value={draft.credentials.localBaseUrl ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      credentials: { ...draft.credentials, localBaseUrl: e.target.value },
                    })
                  }
                  placeholder="http://127.0.0.1:18434/v1"
                  className="h-10 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-low)] px-3 text-[13.5px] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {draft.activeProvider === "chatgpt_oauth" && (
            <div className="space-y-3 rounded-2xl bg-[var(--m3-surface-container-lowest)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[var(--m3-on-surface)]">ChatGPT 订阅账号</div>
                  <div className="truncate text-[12px] text-[var(--m3-on-surface-variant)]">
                    {draft.chatgptOAuth.connected
                      ? draft.chatgptOAuth.accountEmail ?? "已连接"
                      : "直接复用个人订阅额度"}
                  </div>
                </div>
                {draft.chatgptOAuth.connected ? (
                  <button
                    type="button"
                    disabled={oauthBusy}
                    onClick={() => void handleChatgptLogout()}
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--m3-outline)] px-3.5 text-[12.5px] font-medium cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    退出
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={oauthBusy}
                    onClick={() => void handleChatgptLogin()}
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-primary)] px-4 text-[12.5px] font-medium text-[var(--m3-on-primary)] cursor-pointer"
                  >
                    {oauthBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
                    登录
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {OPENAI_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, credentials: { ...draft.credentials, chatgptModel: m } })
                    }
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-[12px] font-medium cursor-pointer",
                      draft.credentials.chatgptModel === m
                        ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                        : "border border-[var(--m3-outline-variant)] text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}

          {draft.activeProvider === "gemini" && (
            <div className="space-y-3">
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={draft.credentials.geminiApiKey ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      credentials: { ...draft.credentials, geminiApiKey: e.target.value },
                    })
                  }
                  placeholder="Gemini API Key (AIza...)"
                  className="h-12 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 pr-11 text-[15px] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[var(--m3-on-surface-variant)] cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {GEMINI_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, credentials: { ...draft.credentials, geminiModel: m } })
                    }
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-[12px] font-medium cursor-pointer",
                      draft.credentials.geminiModel === m
                        ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                        : "border border-[var(--m3-outline-variant)] text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}

          {draft.activeProvider === "openai" && (
            <div className="space-y-3">
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={draft.credentials.openaiApiKey ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      credentials: { ...draft.credentials, openaiApiKey: e.target.value },
                    })
                  }
                  placeholder="OpenAI API Key (sk-...)"
                  className="h-12 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 pr-11 text-[15px] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[var(--m3-on-surface-variant)] cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {OPENAI_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, credentials: { ...draft.credentials, openaiModel: m } })
                    }
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-[12px] font-medium cursor-pointer",
                      draft.credentials.openaiModel === m
                        ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                        : "border border-[var(--m3-outline-variant)] text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}

          {draft.activeProvider === "custom_openai" && (
            <div className="space-y-2.5">
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                {CUSTOM_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        credentials: {
                          ...draft.credentials,
                          customLabel: p.label,
                          customBaseUrl: p.baseUrl,
                          customModel: p.model,
                        },
                      })
                    }
                    className="shrink-0 rounded-lg border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3 py-1.5 text-[12px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={draft.credentials.customBaseUrl ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    credentials: { ...draft.credentials, customBaseUrl: e.target.value },
                  })
                }
                placeholder="Base URL"
                className="h-12 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 text-[14.5px] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
              />
              <input
                type={showKey ? "text" : "password"}
                value={draft.credentials.customApiKey ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    credentials: { ...draft.credentials, customApiKey: e.target.value },
                  })
                }
                placeholder="API Key"
                className="h-12 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 text-[14.5px] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
              />
              <input
                type="text"
                value={draft.credentials.customModel ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    credentials: { ...draft.credentials, customModel: e.target.value },
                  })
                }
                placeholder="模型名称 (如 qwen4-max / deepseek-v4-pro)"
                className="h-12 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 text-[14.5px] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
              />
            </div>
          )}

          {health && (
            <div
              className={cn(
                "rounded-xl px-3.5 py-2.5 text-[13px] font-medium",
                health.ok
                  ? "bg-[var(--m3-tertiary-container)] text-[var(--m3-on-tertiary-container)]"
                  : "bg-[var(--m3-error-container)] text-[var(--m3-on-error-container)]"
              )}
            >
              {health.ok
                ? `连接正常 · ${health.latencyMs}ms (${health.resolvedModel ?? "OK"})`
                : `连接失败：${health.message}`}
            </div>
          )}
        </section>

        {/* SECTION 2: MATERIAL YOU COLOR THEME & FONT */}
        <section className="space-y-3.5 rounded-[24px] bg-[var(--m3-surface-container-low)] p-4">
          <div className="flex items-center gap-2 text-[0.95rem] font-medium text-[var(--m3-on-surface)]">
            <Palette className="h-4.5 w-4.5 text-[var(--m3-primary)]" />
            外观与字号
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {MOBILE_PALETTES.map((opt) => {
              const active =
                theme === opt.id || (opt.id === "parchment" && theme === "retro-poster");
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onThemeChange(opt.id)}
                  className={cn(
                    "flex flex-col items-start rounded-2xl p-3 text-left transition-colors cursor-pointer",
                    active
                      ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                      : "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)]"
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-4 w-4 rounded-full border border-black/15"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      <span
                        className="h-4 w-4 -ml-1.5 rounded-full border border-white/80"
                        style={{ backgroundColor: opt.accent }}
                      />
                    </span>
                    {active && <Check className="h-4 w-4" />}
                  </div>
                  <span className="mt-2 text-[13.5px] font-medium">{opt.label}</span>
                  <span className="mt-0.5 line-clamp-1 text-[11px] opacity-75">{opt.desc}</span>
                </button>
              );
            })}
          </div>

          <div>
            <div className="mb-2 text-[0.8rem] font-medium text-[var(--m3-on-surface-variant)]">
              界面字号
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MOBILE_FONT_SCALES.map((item) => {
                const cur = appearance.uiScale ?? 100;
                const active =
                  (item.scale === 90 && cur <= 92) ||
                  (item.scale === 100 && cur > 92 && cur < 110) ||
                  (item.scale === 112 && cur >= 110);
                return (
                  <button
                    key={item.scale}
                    type="button"
                    onClick={() => onAppearanceChange({ ...appearance, uiScale: item.scale })}
                    className={cn(
                      "m3-press min-h-[38px] rounded-xl text-[0.8125rem] font-medium cursor-pointer",
                      active
                        ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                        : "border border-[var(--m3-outline-variant)] text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[0.8rem] font-medium text-[var(--m3-on-surface-variant)]">
              字体
            </div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
              {FONT_PRESETS.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => onAppearanceChange({ ...appearance, fontPreset: fp.id })}
                  className={cn(
                    "shrink-0 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium cursor-pointer",
                    (appearance.fontPreset ?? "rounded") === fp.id
                      ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                      : "border border-[var(--m3-outline-variant)] text-[var(--m3-on-surface-variant)]"
                  )}
                >
                  {fp.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 3: LOCAL CACHE */}
        <section className="rounded-[24px] bg-[var(--m3-surface-container-low)] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--m3-tertiary-container)] text-[var(--m3-on-tertiary-container)]">
                <Database className="h-5 w-5" />
              </span>
              <div>
                <div className="text-[14.5px] font-medium text-[var(--m3-on-surface)]">本地译文缓存</div>
                <div className="text-[12px] text-[var(--m3-on-surface-variant)] tabular-nums">
                  {cacheStats
                    ? `${cacheStats.entryCount} 条 · ${formatBytes(cacheStats.dbSizeBytes)} · 命中 ${cacheStats.totalHits} 次`
                    : "断点续传与秒开复用"}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={clearingCache}
              onClick={() => void handleClearCache()}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-error-container)] px-3.5 text-[12.5px] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
