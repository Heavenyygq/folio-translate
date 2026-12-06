import { useEffect, useState } from "react";
import {
  Check,
  Database,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  LogOut,
  Sparkles,
  Trash2,
  Wifi,
} from "lucide-react";
import type { AppConfig, CacheStats, ProviderHealth, ProviderKind } from "@/types/ipc";
import {
  clearTranslationCache,
  disconnectChatgptOAuth,
  getCacheStats,
  saveAppConfig,
  startChatgptOAuth,
  testProviderConnection,
} from "@/lib/ipc";
import { THEME_OPTIONS, type AppTheme } from "@/lib/theme";
import {
  FONT_PRESETS,
  GLASS_OPACITY_LEVELS,
  type AppearanceSettings,
} from "@/lib/appearance";
import { cn, formatBytes } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";

const MOBILE_PROVIDERS: { id: ProviderKind; label: string; badge?: string }[] = [
  { id: "free_builtin", label: "免费内置 AI", badge: "免配" },
  { id: "chatgpt_oauth", label: "ChatGPT 订阅" },
  { id: "gemini", label: "Gemini API" },
  { id: "openai", label: "OpenAI API" },
  { id: "custom_openai", label: "国内 / 自定义" },
];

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

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    void getCacheStats().then(setCacheStats).catch(() => {});
  }, []);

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
        chatgptOAuth: {
          connected: false,
          statusMessage: "已退出登录",
        },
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
    <div className="flex h-full flex-col overflow-hidden">
      <header className="safe-top flex shrink-0 items-center justify-between px-4 pt-3 pb-2">
        <span className="font-editorial text-[22px] font-bold tracking-[-0.02em] text-ink">
          我的与设置
        </span>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="btn-3d-brand inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-bold text-white active:scale-95 cursor-pointer"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          保存
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-1 pb-8">
        {/* SECTION 1: AI ENGINE & MODEL */}
        <section className="mica-sheet space-y-3.5 rounded-[22px] border border-rule p-4">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-bold text-ink">翻译引擎与模型</span>
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest()}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-rule bg-sheet px-3 text-[12px] font-semibold text-lapis active:scale-95 cursor-pointer"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
              测速连接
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
                    "flex min-h-[46px] items-center gap-2 rounded-2xl border px-3 py-2 text-left text-[13px] font-semibold transition-colors cursor-pointer",
                    active
                      ? "border-lapis bg-lapis-tonal/80 text-lapis"
                      : "border-rule bg-sheet/75 text-ink"
                  )}
                >
                  <ProviderIcon provider={p.id} className="h-4 w-4 shrink-0" />
                  <span className="truncate">{p.label}</span>
                  {p.badge && (
                    <span className="ml-auto shrink-0 rounded-full bg-verdigris-tint px-1.5 py-0.5 text-[10px] font-bold text-verdigris">
                      {p.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {draft.activeProvider === "free_builtin" && (
            <div className="rounded-2xl border border-verdigris-rule bg-verdigris-tint/60 p-3 text-[12.5px] leading-relaxed text-verdigris">
              无需 API Key，开箱即用。同时支持手机拍照/相册多模态识图翻译。
            </div>
          )}

          {draft.activeProvider === "chatgpt_oauth" && (
            <div className="space-y-3 rounded-2xl border border-rule bg-sheet/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-ink">ChatGPT 订阅账号</div>
                  <div className="truncate text-[12px] text-ink-muted">
                    {draft.chatgptOAuth.connected
                      ? draft.chatgptOAuth.accountEmail ?? "已连接"
                      : "复用 ChatGPT 订阅额度"}
                  </div>
                </div>
                {draft.chatgptOAuth.connected ? (
                  <button
                    type="button"
                    disabled={oauthBusy}
                    onClick={() => void handleChatgptLogout()}
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-rule px-3 text-[12.5px] font-semibold text-ink cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    退出
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={oauthBusy}
                    onClick={() => void handleChatgptLogin()}
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-lapis px-3.5 text-[12.5px] font-bold text-white cursor-pointer"
                  >
                    {oauthBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
                    一键登录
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
                      "rounded-full border px-3 py-1 text-[12px] font-semibold cursor-pointer",
                      draft.credentials.chatgptModel === m
                        ? "border-lapis bg-lapis-tonal text-lapis"
                        : "border-rule bg-sheet text-ink-secondary"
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
                  placeholder="粘贴 Gemini API Key (AIza...)"
                  className="h-11 w-full rounded-xl border border-rule bg-sheet px-3.5 pr-11 text-[15px] text-ink focus:border-lapis focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-ink-muted cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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
                      "rounded-full border px-3 py-1 text-[12px] font-semibold cursor-pointer",
                      draft.credentials.geminiModel === m
                        ? "border-lapis bg-lapis-tonal text-lapis"
                        : "border-rule bg-sheet text-ink-secondary"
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
                  placeholder="粘贴 OpenAI API Key (sk-...)"
                  className="h-11 w-full rounded-xl border border-rule bg-sheet px-3.5 pr-11 text-[15px] text-ink focus:border-lapis focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-ink-muted cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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
                      "rounded-full border px-3 py-1 text-[12px] font-semibold cursor-pointer",
                      draft.credentials.openaiModel === m
                        ? "border-lapis bg-lapis-tonal text-lapis"
                        : "border-rule bg-sheet text-ink-secondary"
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
                    className="shrink-0 rounded-full border border-rule bg-sheet px-3 py-1.5 text-[12px] font-semibold text-ink-secondary active:scale-95 cursor-pointer"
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
                placeholder="Base URL (如 https://api.deepseek.com/v1)"
                className="h-11 w-full rounded-xl border border-rule bg-sheet px-3.5 text-[14.5px] text-ink focus:border-lapis focus:outline-none"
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
                className="h-11 w-full rounded-xl border border-rule bg-sheet px-3.5 text-[14.5px] text-ink focus:border-lapis focus:outline-none"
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
                className="h-11 w-full rounded-xl border border-rule bg-sheet px-3.5 text-[14.5px] text-ink focus:border-lapis focus:outline-none"
              />
            </div>
          )}

          {health && (
            <div
              className={cn(
                "rounded-xl border px-3.5 py-2.5 text-[12.5px] font-medium",
                health.ok
                  ? "border-verdigris-rule bg-verdigris-tint text-verdigris"
                  : "border-vermilion-rule bg-vermilion-tint text-vermilion"
              )}
            >
              {health.ok
                ? `连接正常 · ${health.latencyMs}ms (${health.resolvedModel ?? "OK"})`
                : `连接失败：${health.message}`}
            </div>
          )}
        </section>

        {/* SECTION 2: THEME & APPEARANCE */}
        <section className="mica-sheet space-y-3.5 rounded-[22px] border border-rule p-4">
          <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
            <Sparkles className="h-4 w-4 text-lapis" />
            主题与质感
          </div>

          <div className="grid grid-cols-2 gap-2">
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onThemeChange(opt.id)}
                  className={cn(
                    "flex flex-col items-start rounded-2xl border p-3 text-left transition-colors cursor-pointer",
                    active ? "border-lapis bg-lapis-tonal/80" : "border-rule bg-sheet/75"
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className={cn("text-[13.5px] font-bold", active ? "text-lapis" : "text-ink")}>
                      {opt.shortLabel}
                    </span>
                    {active && <Check className="h-4 w-4 text-lapis" strokeWidth={2.5} />}
                  </div>
                  <span className="mt-0.5 line-clamp-1 text-[11px] text-ink-muted">{opt.desc}</span>
                </button>
              );
            })}
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-secondary">背景玻璃通透度</div>
            <div className="grid grid-cols-5 gap-1.5">
              {GLASS_OPACITY_LEVELS.map((step) => (
                <button
                  key={step.level}
                  type="button"
                  onClick={() => onAppearanceChange({ ...appearance, glassLevel: step.level })}
                  className={cn(
                    "rounded-xl border py-2 text-[12px] font-semibold cursor-pointer",
                    appearance.glassLevel === step.level
                      ? "border-lapis bg-lapis-tonal text-lapis"
                      : "border-rule bg-sheet/75 text-ink-secondary"
                  )}
                >
                  {step.shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-secondary">阅读字体</div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
              {FONT_PRESETS.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => onAppearanceChange({ ...appearance, fontPreset: fp.id })}
                  className={cn(
                    "shrink-0 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold cursor-pointer",
                    (appearance.fontPreset ?? "rounded") === fp.id
                      ? "border-lapis bg-lapis-tonal text-lapis"
                      : "border-rule bg-sheet/75 text-ink-secondary"
                  )}
                >
                  {fp.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 3: LOCAL CACHE */}
        <section className="mica-sheet rounded-[22px] border border-rule p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="h-4.5 w-4.5 text-verdigris" />
              <div>
                <div className="text-[14.5px] font-bold text-ink">本地译文缓存</div>
                <div className="text-[12px] text-ink-muted tabular-nums">
                  {cacheStats
                    ? `${cacheStats.entryCount} 条 · ${formatBytes(cacheStats.dbSizeBytes)} · 命中 ${cacheStats.totalHits} 次`
                    : "自动复用历史译文，省时省额度"}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={clearingCache}
              onClick={() => void handleClearCache()}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-vermilion-rule bg-vermilion-tint px-3 text-[12px] font-semibold text-vermilion cursor-pointer"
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
