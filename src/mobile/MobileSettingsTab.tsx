import { useEffect, useState } from "react";
import {
  Check,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  Loader2,
  LogIn,
  LogOut,
  Palette,
  Play,
  Sparkles,
  Square,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import type {
  AppConfig,
  CacheStats,
  DeviceProfile,
  LocalLlmPresetId,
  LocalLlmProgressEvent,
  LocalLlmStatus,
  NmtPairId,
  NmtProgressEvent,
  NmtStatus,
  ProviderHealth,
  ProviderKind,
  StorageOverview,
} from "@/types/ipc";
import {
  cancelLocalLlmDownload,
  clearDocTempCache,
  clearTranslationCache,
  deleteLocalLlmItem,
  deleteLocalLlmModel,
  deleteNmtPair,
  deployCustomLocalLlm,
  deployLocalLlm,
  detectDeviceProfile,
  disconnectChatgptOAuth,
  downloadNmtPair,
  getCacheStats,
  getLocalLlmStatus,
  getNmtStatus,
  getStorageOverview,
  isIosRuntime,
  pickLocalGgufFile,
  saveAppConfig,
  setLocalLlmDir,
  startChatgptOAuth,
  stopLocalLlm,
  subscribeLocalLlmEvents,
  subscribeNmtEvents,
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
  tag?: string;
  size: string;
  desc: string;
}[] = [
  {
    id: "qwen3.5-0.8b",
    label: "Qwen3.5 0.8B",
    tag: "推荐",
    size: "508 MB",
    desc: "新代超轻主力 · 6G+ 手机流畅省电不发烫",
  },
  {
    id: "qwen3-0.6b",
    label: "Qwen3 0.6B",
    tag: "极速",
    size: "378 MB",
    desc: "极致省内存 · 4G–6G 手机秒开",
  },
  {
    id: "qwen3-1.7b",
    label: "Qwen3 1.7B",
    size: "1.03 GB",
    desc: "经典双语均衡 · 8G+ 手机流畅",
  },
  {
    id: "qwen3.5-2b",
    label: "Qwen3.5 2B",
    tag: "高配",
    size: "1.19 GB",
    desc: "手机高配上限 · 12G+ 旗舰机长句更稳",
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
  onOpenOnboarding,
  onToast,
}: {
  config: AppConfig;
  onConfigSaved: (next: AppConfig) => void;
  theme: AppTheme;
  onThemeChange: (next: AppTheme) => void;
  appearance: AppearanceSettings;
  onAppearanceChange: (next: AppearanceSettings) => void;
  onOpenOnboarding?: () => void;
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

  const onIos = isIosRuntime();
  // Built-in On-Device Local LLM state (ARM64 native llama.cpp on Android + App Store compliant Candle on iOS)
  const [localStatus, setLocalStatus] = useState<LocalLlmStatus | null>(null);
  const visibleLocalModels =
    onIos || localStatus?.nativeEngine === false
      ? MOBILE_LOCAL_MODELS.filter((m) => m.id === "qwen3-0.6b" || m.id === "qwen3-1.7b")
      : MOBILE_LOCAL_MODELS;
  const [selectedLocalPreset, setSelectedLocalPreset] = useState<LocalLlmPresetId>(
    onIos ? "qwen3-0.6b" : "qwen3.5-0.8b"
  );
  const [localProgress, setLocalProgress] = useState<LocalLlmProgressEvent | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile | null>(null);
  const [storageOverview, setStorageOverview] = useState<StorageOverview | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [nmtStatus, setNmtStatus] = useState<NmtStatus | null>(null);
  const [nmtBusyPair, setNmtBusyPair] = useState<NmtPairId | null>(null);
  const [nmtProgress, setNmtProgress] = useState<NmtProgressEvent | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    void getCacheStats().then(setCacheStats).catch(() => {});
    void getNmtStatus().then(setNmtStatus).catch(() => {});
    void getStorageOverview().then(setStorageOverview).catch(() => {});
    void detectDeviceProfile().then(setDeviceProfile).catch(() => {});
    void getLocalLlmStatus()
      .then((st) => {
        setLocalStatus(st);
        if (
          st.activeModelId &&
          MOBILE_LOCAL_MODELS.some((m) => m.id === st.activeModelId)
        ) {
          setSelectedLocalPreset(st.activeModelId as LocalLlmPresetId);
        } else if (st.nativeEngine === false) {
          setSelectedLocalPreset("qwen3-0.6b");
        }
      })
      .catch(() => {});
    let unlisten: (() => void) | undefined;
    let unlistenNmt: (() => void) | undefined;
    void subscribeLocalLlmEvents((ev) => {
      setLocalProgress(ev);
    }).then((fn) => {
      unlisten = fn;
    });
    void subscribeNmtEvents((ev) => {
      setNmtProgress(ev);
    }).then((fn) => {
      unlistenNmt = fn;
    });
    return () => {
      unlisten?.();
      unlistenNmt?.();
    };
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
      onToast("已停止本地模型并释放内存");
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalBusy(false);
    }
  }

  async function handleDeleteCachedModel(preset: LocalLlmPresetId) {
    setLocalBusy(true);
    setLocalError(null);
    try {
      const st = await deleteLocalLlmModel(preset);
      setLocalStatus(st);
      void getStorageOverview().then(setStorageOverview).catch(() => {});
      void detectDeviceProfile().then(setDeviceProfile).catch(() => {});
      onToast("已删除缓存模型并释放空间");
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalBusy(false);
    }
  }

  async function handleSwitchMobileStoragePath(path: string) {
    setStorageBusy(true);
    setLocalError(null);
    try {
      const updated = await setLocalLlmDir(path, false);
      setDeviceProfile(updated);
      const [st, ov] = await Promise.all([getLocalLlmStatus(), getStorageOverview()]);
      setLocalStatus(st);
      setStorageOverview(ov);
      onToast("已切换模型保存目录");
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setStorageBusy(false);
    }
  }

  async function handleDeleteMobileStorageItem(
    kind: "preset" | "part" | "custom" | "all",
    id?: string
  ) {
    setStorageBusy(true);
    try {
      const res = await deleteLocalLlmItem(kind, id);
      setLocalStatus(res.status);
      setStorageOverview(res.overview);
      void detectDeviceProfile().then(setDeviceProfile).catch(() => {});
      if (res.fallbackToFree) {
        const next: AppConfig = { ...draft, activeProvider: "free_builtin" };
        setDraft(next);
        onConfigSaved(next);
        onToast("已删除运行中模型并切回免费 AI");
      } else {
        onToast(`已释放 ${formatBytes(res.freedBytes)}`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setStorageBusy(false);
    }
  }

  async function handleClearMobileDocTemp() {
    setStorageBusy(true);
    try {
      const ov = await clearDocTempCache();
      setStorageOverview(ov);
      onToast("文档临时缓存已清理");
    } finally {
      setStorageBusy(false);
    }
  }

  async function handleImportCustomGguf() {
    setLocalError(null);
    const picked = await pickLocalGgufFile();
    if (!picked) return;
    setLocalBusy(true);
    setLocalProgress({
      stage: "model",
      percent: 12,
      downloadedBytes: 0,
      totalBytes: 0,
      message: "正在导入并加载本地 GGUF 模型...",
    });
    try {
      const st = await deployCustomLocalLlm(picked);
      setLocalStatus(st);
      setLocalProgress(null);
      if (st.baseUrl) {
        const next: AppConfig = {
          ...draft,
          activeProvider: "local_openai",
          credentials: {
            ...draft.credentials,
            localBaseUrl: st.baseUrl,
            localModel: st.activeModelId ?? "custom-gguf",
          },
        };
        const saved = await saveAppConfig(next);
        setDraft(saved);
        onConfigSaved(saved);
      }
      onToast("自定义本地 GGUF 模型已启动");
    } catch (err) {
      setLocalProgress(null);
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
        <div className="flex h-16 items-center justify-between gap-2 px-4">
          <span className="m3-editorial-title text-[1.4rem] leading-7 font-semibold text-[var(--m3-on-surface)]">
            设置
          </span>
          <div className="flex items-center gap-2">
            {onOpenOnboarding && (
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="m3-press inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-secondary-container)] px-3 text-[0.76rem] font-medium text-[var(--m3-on-secondary-container)] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                体检引导
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="m3-press inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-4 text-[0.82rem] font-medium text-[var(--m3-on-primary)] active:opacity-90 cursor-pointer"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              保存
            </button>
          </div>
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
                        手机轻量离线模型
                      </div>
                      <div className="text-[0.72rem] text-[var(--m3-on-surface-variant)]">
                        {localStatus?.running
                          ? `运行中 · ${localStatus.activeModelId ?? selectedLocalPreset}`
                          : onIos
                            ? "iOS 沙盒合规进程内推理 · 断网可用"
                            : localStatus?.nativeEngine !== false
                              ? "内置 ARM64 llama.cpp · 精简 0.6B–2B 省内存直跑"
                              : "内置端侧引擎 · 轻量小模型断网可用"}
                      </div>
                  </div>
                </div>
                {localStatus?.running ? (
                  <span className="shrink-0 rounded-full bg-[var(--m3-tertiary-container)] px-2 py-0.5 text-[11px] font-semibold text-[var(--m3-on-tertiary-container)]">
                    运行中
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-[var(--m3-secondary-container)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--m3-on-secondary-container)]">
                    {localStatus?.nativeEngine !== false ? "ARM64 加速" : "离线引擎"}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {visibleLocalModels.map((m) => {
                  const active = selectedLocalPreset === m.id;
                  const isCached = localStatus?.cachedModels?.includes(m.id) ?? false;
                  const isRunningThis = localStatus?.running && localStatus.activeModelId === m.id;
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "flex items-center gap-1.5 rounded-2xl px-3 py-2.5 transition-colors",
                        active
                          ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                          : "bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface)]"
                      )}
                    >
                      <button
                        type="button"
                        disabled={localBusy}
                        onClick={() => setSelectedLocalPreset(m.id)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[0.84rem] font-medium">{m.label}</span>
                            {m.tag && (
                              <span className="rounded-md bg-[var(--m3-primary)]/14 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-primary)]">
                                {m.tag}
                              </span>
                            )}
                            {isRunningThis ? (
                              <span className="rounded-md bg-[var(--m3-tertiary-container)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-tertiary-container)]">
                                运行中
                              </span>
                            ) : isCached ? (
                              <span className="rounded-md bg-[var(--m3-tertiary-container)]/80 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-tertiary-container)]">
                                已下载
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[0.72rem] opacity-75">{m.desc}</div>
                        </div>
                        <span className="shrink-0 rounded-lg bg-[var(--m3-surface-container-lowest)] px-2 py-1 text-[0.7rem] font-semibold text-[var(--m3-on-surface-variant)] tabular-nums">
                          {m.size}
                        </span>
                      </button>
                      {isCached && (
                        <button
                          type="button"
                          disabled={localBusy}
                          onClick={() => void handleDeleteCachedModel(m.id)}
                          aria-label={`删除 ${m.label}`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-error-container)] active:text-[var(--m3-on-error-container)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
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
                <div className="rounded-xl bg-[var(--m3-error-container)] px-3 py-2 text-[12px] leading-relaxed text-[var(--m3-on-error-container)]">
                  {localError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={localBusy}
                  onClick={() => void handleDeployMobileLocalLlm(selectedLocalPreset)}
                  className="m3-press flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-4 text-[0.84rem] font-medium text-[var(--m3-on-primary)] disabled:opacity-50 cursor-pointer"
                >
                  {localBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : localStatus?.cachedModels?.includes(selectedLocalPreset) ? (
                    <Play className="h-4 w-4" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {localBusy
                    ? "部署中..."
                    : localStatus?.running && localStatus.activeModelId === selectedLocalPreset
                      ? "运行中 · 重启"
                      : localStatus?.cachedModels?.includes(selectedLocalPreset)
                        ? "立即启动"
                        : "下载并启动"}
                </button>
                {localBusy && (
                  <button
                    type="button"
                    onClick={() => void cancelLocalLlmDownload(true)}
                    className="m3-press inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-[var(--m3-error-container)] px-3.5 text-[0.78rem] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    取消
                  </button>
                )}
                {localStatus?.running && !localBusy && (
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => void handleStopMobileLocalLlm()}
                    className="m3-press inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-[var(--m3-error-container)] px-4 text-[0.8125rem] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    停止
                  </button>
                )}
              </div>

              {deviceProfile && deviceProfile.storageLocations.length > 1 && (
                <div className="rounded-xl bg-[var(--m3-surface-container-low)] p-2.5">
                  <div className="mb-1.5 text-[0.72rem] font-medium text-[var(--m3-on-surface-variant)]">
                    模型保存位置
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {deviceProfile.storageLocations.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        disabled={storageBusy || localBusy}
                        onClick={() => void handleSwitchMobileStoragePath(loc.path)}
                        className={cn(
                          "rounded-xl px-2.5 py-2 text-left text-[0.72rem] cursor-pointer",
                          loc.active
                            ? "bg-[var(--m3-secondary-container)] font-semibold text-[var(--m3-on-secondary-container)]"
                            : "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface-variant)]"
                        )}
                      >
                        <div className="truncate">{loc.label}</div>
                        <div className="mt-0.5 text-[0.68rem] opacity-75 tabular-nums">
                          剩 {formatBytes(loc.freeBytes)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={localBusy}
                onClick={() => void handleImportCustomGguf()}
                className="m3-press flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-low)] px-3 text-[0.8rem] font-medium text-[var(--m3-on-surface)] disabled:opacity-50 cursor-pointer"
              >
                <FolderOpen className="h-4 w-4 text-[var(--m3-primary)]" />
                导入手机本地 .gguf 模型直接运行
              </button>

              <details className="border-t border-[var(--m3-outline-variant)]/40 pt-2.5">
                <summary className="cursor-pointer text-[0.75rem] font-medium text-[var(--m3-on-surface-variant)] select-none">
                  高级：连接局域网电脑 Ollama / LM Studio
                </summary>
                <div className="mt-2 space-y-2">
                  <input
                    type="text"
                    value={draft.credentials.localBaseUrl ?? ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, localBaseUrl: e.target.value },
                      })
                    }
                    placeholder="http://192.168.x.x:11434/v1"
                    className="h-10 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-low)] px-3 text-[0.84rem] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={draft.credentials.localModel ?? ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        credentials: { ...draft.credentials, localModel: e.target.value },
                      })
                    }
                    placeholder="模型名，如 qwen3.5:2b / qwen4-9b"
                    className="h-10 w-full rounded-xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-low)] px-3 text-[0.84rem] text-[var(--m3-on-surface)] focus:border-[var(--m3-primary)] focus:outline-none"
                  />
                </div>
              </details>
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

        {/* SECTION 1B: TIERED HYBRID NMT (85MB Q8 MARIAN + LLM ESCALATION) */}
        <section className="space-y-3 rounded-[24px] bg-[var(--m3-surface-container-low)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[0.95rem] font-medium text-[var(--m3-on-surface)]">
                <Sparkles className="h-4.5 w-4.5 text-[var(--m3-primary)]" />
                极速混合引擎（Q8 专用 NMT）
              </div>
              <div className="mt-0.5 text-[0.73rem] leading-relaxed text-[var(--m3-on-surface-variant)]">
                85 MB 端侧专用翻译模型秒译常规段落，复杂/低置信度难句自动升级 AI 精翻。
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="启用极速混合翻译"
              checked={draft.enableHybridNmt !== false}
              onChange={(e) => setDraft({ ...draft, enableHybridNmt: e.target.checked })}
              className="mt-1 h-4.5 w-4.5 shrink-0 accent-[var(--m3-primary)] cursor-pointer"
            />
          </div>

          {nmtStatus && (
            <div className="space-y-2">
              {nmtStatus.pairs.map((p) => {
                const busy = nmtBusyPair === p.id;
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--m3-surface-container-lowest)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[0.83rem] font-medium text-[var(--m3-on-surface)]">
                        {p.label}
                      </div>
                      <div className="text-[0.71rem] text-[var(--m3-on-surface-variant)] tabular-nums">
                        {p.installed
                          ? `已安装 · ${formatBytes(p.sizeBytes)}`
                          : `约 ${formatBytes(p.estimatedDownloadBytes)} · 省电秒译`}
                      </div>
                    </div>
                    {p.installed ? (
                      <button
                        type="button"
                        disabled={nmtBusyPair !== null}
                        onClick={async () => {
                          setNmtBusyPair(p.id);
                          try {
                            const next = await deleteNmtPair(p.id);
                            setNmtStatus(next);
                            void getStorageOverview().then(setStorageOverview).catch(() => {});
                            onToast("已移除本地 NMT 语种包");
                          } finally {
                            setNmtBusyPair(null);
                          }
                        }}
                        className="m3-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--m3-error-container)] px-3 text-[0.74rem] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={nmtBusyPair !== null}
                        onClick={async () => {
                          setNmtBusyPair(p.id);
                          try {
                            const next = await downloadNmtPair(p.id);
                            setNmtStatus(next);
                            setNmtProgress(null);
                            void getStorageOverview().then(setStorageOverview).catch(() => {});
                            onToast("Q8 极速翻译包已就绪");
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : String(err));
                          } finally {
                            setNmtBusyPair(null);
                          }
                        }}
                        className="m3-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--m3-primary)] px-3.5 text-[0.74rem] font-medium text-[var(--m3-on-primary)] cursor-pointer"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        {busy ? "安装中" : "下载"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {nmtProgress && nmtBusyPair && (
            <div className="space-y-1.5 rounded-xl bg-[var(--m3-surface-container-lowest)] p-3">
              <div className="flex items-center justify-between text-[12px] font-medium">
                <span className="truncate text-[var(--m3-on-surface)]">{nmtProgress.message}</span>
                <span className="shrink-0 text-[var(--m3-primary)] tabular-nums">
                  {Math.round(nmtProgress.percent)}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container-highest)]">
                <div
                  className="h-full rounded-full bg-[var(--m3-primary)] transition-[width] duration-200"
                  style={{ width: `${Math.max(4, Math.min(100, nmtProgress.percent))}%` }}
                />
              </div>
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
            <div className="flex flex-wrap gap-2 pb-0.5">
              {FONT_PRESETS.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => onAppearanceChange({ ...appearance, fontPreset: fp.id })}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-[0.78rem] font-medium cursor-pointer",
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

        {/* SECTION 3: VISUAL STORAGE SPACE OVERVIEW & GRANULAR CLEANUP */}
        {storageOverview && (
          <section className="space-y-3 rounded-[24px] bg-[var(--m3-surface-container-low)] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[0.95rem] font-medium text-[var(--m3-on-surface)]">
                <HardDrive className="h-4.5 w-4.5 text-[var(--m3-primary)]" />
                存储空间占用
              </div>
              <span className="text-[0.74rem] font-semibold text-[var(--m3-on-surface-variant)] tabular-nums">
                已占 {formatBytes(storageOverview.totalFolioBytes)} · 剩{" "}
                {formatBytes(storageOverview.modelDirFreeBytes)}
              </span>
            </div>

            {(() => {
              const tot = Math.max(1, storageOverview.totalFolioBytes);
              const segs = [
                { label: "模型", bytes: storageOverview.modelsBytes, color: "bg-[var(--m3-primary)]" },
                { label: "分片", bytes: storageOverview.partsBytes, color: "bg-[#d97706]" },
                { label: "文档缓存", bytes: storageOverview.docCacheBytes, color: "bg-[var(--m3-vermilion)]" },
                { label: "译文库", bytes: storageOverview.sqliteDbBytes, color: "bg-[#1a664b]" },
              ];
              return (
                <div className="space-y-2">
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container-highest)]">
                    {segs
                      .filter((s) => s.bytes > 0)
                      .map((s) => (
                        <div
                          key={s.label}
                          className={cn("h-full", s.color)}
                          style={{ width: `${Math.max(3, (s.bytes / tot) * 100)}%` }}
                        />
                      ))}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem] text-[var(--m3-on-surface-variant)] tabular-nums">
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

            {storageOverview.items.length > 0 && (
              <div className="divide-y divide-[var(--m3-outline-variant)]/40 overflow-hidden rounded-2xl bg-[var(--m3-surface-container-lowest)]">
                {storageOverview.items.map((item) => (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[0.8rem] font-medium text-[var(--m3-on-surface)]">
                          {item.name}
                        </span>
                        {item.running && (
                          <span className="shrink-0 rounded-full bg-[var(--m3-tertiary-container)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-tertiary-container)]">
                            运行中
                          </span>
                        )}
                      </div>
                      <div className="text-[0.7rem] text-[var(--m3-on-surface-variant)] tabular-nums">
                        {formatBytes(item.sizeBytes)}
                      </div>
                    </div>
                    {item.deletable && (
                      <button
                        type="button"
                        disabled={storageBusy}
                        onClick={() => {
                          if (item.kind === "doc_cache") {
                            void handleClearMobileDocTemp();
                          } else if (item.kind === "sqlite_db") {
                            void handleClearCache().then(() =>
                              getStorageOverview().then(setStorageOverview)
                            );
                          } else if (item.kind === "nmt") {
                            const pairId = item.id.replace(/^nmt:/, "") as NmtPairId;
                            void deleteNmtPair(pairId).then((st) => {
                              setNmtStatus(st);
                              void getStorageOverview().then(setStorageOverview);
                              onToast("已删除本地 NMT 语种包");
                            });
                          } else if (
                            item.kind === "preset" ||
                            item.kind === "part" ||
                            item.kind === "custom"
                          ) {
                            void handleDeleteMobileStorageItem(item.kind, item.id);
                          }
                        }}
                        className="m3-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--m3-error-container)] px-3 text-[0.74rem] font-medium text-[var(--m3-on-error-container)] cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        删除
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* SECTION 4: LOCAL CACHE */}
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
