import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  Palette,
  Sparkles,
  Wifi,
  X,
} from "lucide-react";
import type { DeviceProfile, LocalLlmPresetId } from "@/types/ipc";
import type { AppTheme } from "@/lib/theme";
import { detectDeviceProfile, isIosRuntime, setLocalLlmDir } from "@/lib/ipc";
import { markOnboardingSeen } from "@/components/OnboardingModal";
import { useMobileBackHandler } from "@/mobile/backStack";
import { FolioSealMark } from "@/mobile/FolioIcons";
import { cn, formatBytes } from "@/lib/utils";

const MOBILE_THEME_PREVIEWS: {
  id: AppTheme;
  label: string;
  desc: string;
  swatch: string;
  accent: string;
}[] = [
  { id: "liquid-glass", label: "宣纸群青", desc: "米白纸感 · 群青", swatch: "#f9f7f2", accent: "#1b4fd8" },
  { id: "parchment", label: "京都暖纸", desc: "暖纸书卷 · 印红", swatch: "#f7f1e5", accent: "#a63422" },
  { id: "dark-glass", label: "暗夜墨韵", desc: "深墨夜间低眩光", swatch: "#121215", accent: "#90b4ff" },
  { id: "retro-hifi", label: "青瓷雅灰", desc: "松烟青灰极简", swatch: "#f4f6f3", accent: "#1a664b" },
];

function isCellularNetwork(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as unknown as { connection?: { type?: string } }).connection;
  return conn?.type === "cellular";
}

export function MobileOnboardingSheet({
  open,
  onClose,
  theme,
  onThemeChange,
  onStartBackgroundDownload,
}: {
  open: boolean;
  onClose: () => void;
  theme: AppTheme;
  onThemeChange: (next: AppTheme) => void;
  onStartBackgroundDownload: (presetId: LocalLlmPresetId) => void;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<LocalLlmPresetId>("qwen3.5-0.8b");
  const [switchingDir, setSwitchingDir] = useState(false);
  const onCellular = isCellularNetwork();

  const finish = () => {
    markOnboardingSeen();
    onClose();
  };

  useMobileBackHandler(open, () => {
    if (step > 0) {
      setStep((s) => (s - 1) as 0 | 1 | 2);
    } else {
      finish();
    }
  });

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setLoading(true);
    void detectDeviceProfile()
      .then((p) => {
        setProfile(p);
        setSelectedPreset(p.bestPreset);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  async function handleSelectStoragePath(path: string) {
    setSwitchingDir(true);
    try {
      const next = await setLocalLlmDir(path, false);
      setProfile(next);
      setSelectedPreset(next.bestPreset);
    } finally {
      setSwitchingDir(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={finish}
    >
      <div
        className="m3-sheet-enter m3-safe-bottom flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-[var(--m3-surface)] text-[var(--m3-on-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[var(--m3-outline-variant)]" />

        {/* Header */}
        <div className="flex shrink-0 items-center justify-between px-5 pt-3 pb-2.5">
          <div className="flex items-center gap-2.5">
            <FolioSealMark className="h-7 w-7 shrink-0" />
            <div>
              <div className="m3-editorial-title text-[1.05rem] font-semibold">
                {isIosRuntime() ? "Folio iOS 引导" : "Folio 手机版引导"}
              </div>
              <div className="text-[0.72rem] text-[var(--m3-on-surface-variant)]">
                第 {step + 1} / 3 步
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={finish}
            aria-label="跳过引导"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable Step Content */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          {step === 0 && (
            <div className="m3-enter space-y-3.5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--m3-primary-container)] px-3 py-1 text-[0.75rem] font-semibold text-[var(--m3-on-primary-container)]">
                <Sparkles className="h-3.5 w-3.5" />
                手机原生文档翻译工坊
              </div>
              <h2 className="m3-editorial-title text-[1.35rem] leading-snug font-semibold">
                原版保留双语阅读，也支持手机离线跑大模型
              </h2>
              <p className="text-[0.84rem] leading-relaxed text-[var(--m3-on-surface-variant)]">
                导入 PDF / Word / PPT 即可原版保排版阅读与四排切换；内置免费 AI 开箱即用，也可按手机内存选配 0.6B–2B 轻量离线模型。
              </p>

              <div className="space-y-2 pt-1">
                {[
                  { title: "原版 PDF 渲染与双语对照", desc: "支持论文双栏/图表保留渲染，译后随时切换原版渲染与逐段精读" },
                  { title: "手机轻量化离线模型", desc: "精选 378MB–1.2GB 轻量端侧模型，省电省内存断网直跑" },
                  {
                    title: isIosRuntime() ? "边缘右滑返回 & 原生文件集成" : "侧滑分层回退 & 大字适配",
                    desc: isIosRuntime()
                      ? "遵循 Apple HIG 手势与安全区规范，导出直达系统「文件」App"
                      : "全面屏手势友好，支持三档界面字号",
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-2xl bg-[var(--m3-surface-container-low)] px-3.5 py-3"
                  >
                    <div className="text-[0.875rem] font-semibold text-[var(--m3-on-surface)]">
                      {item.title}
                    </div>
                    <div className="mt-0.5 text-[0.75rem] text-[var(--m3-on-surface-variant)]">
                      {item.desc}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="m3-enter space-y-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-semibold text-[var(--m3-primary)]">
                  <Cpu className="h-3.5 w-3.5" />
                  手机硬件体检与本地模型匹配
                </div>
                <h2 className="m3-editorial-title mt-1 text-[1.2rem] font-semibold">
                  为这台手机自动匹配离线模型
                </h2>
              </div>

              {onCellular && (
                <div className="flex items-start gap-2 rounded-2xl bg-[var(--m3-error-container)]/75 px-3.5 py-2.5 text-[0.75rem] text-[var(--m3-on-error-container)]">
                  <Wifi className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>当前为移动数据网络，模型文件较大，建议连接 Wi-Fi 后再下载或先用免费 AI。</span>
                </div>
              )}

              {loading && !profile ? (
                <div className="flex items-center gap-2 rounded-2xl bg-[var(--m3-surface-container-low)] p-4 text-[0.84rem] text-[var(--m3-on-surface-variant)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--m3-primary)]" />
                  正在检测手机内存与剩余存储...
                </div>
              ) : profile ? (
                <>
                  {/* Detected Specs */}
                  <div className="space-y-2 rounded-2xl bg-[var(--m3-surface-container-low)] p-3.5">
                    <div className="flex flex-wrap gap-1.5 text-[0.72rem] font-semibold tabular-nums">
                      <span className="rounded-full bg-[var(--m3-surface-container-lowest)] px-2.5 py-1">
                        {profile.cpuCores} 核 {profile.arch}
                      </span>
                      <span className="rounded-full bg-[var(--m3-surface-container-lowest)] px-2.5 py-1">
                        内存 {formatBytes(profile.totalRamBytes)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--m3-tertiary-container)] px-2.5 py-1 text-[var(--m3-on-tertiary-container)]">
                        <HardDrive className="h-3 w-3" />
                        剩余 {formatBytes(profile.diskFreeBytes)}
                      </span>
                    </div>

                    <div className="flex items-start gap-1.5 text-[0.76rem] leading-relaxed text-[var(--m3-on-surface-variant)]">
                      {!profile.diskSufficient && (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--m3-vermilion)]" />
                      )}
                      <span>{profile.recommendationReason}</span>
                    </div>

                    {profile.storageLocations.length > 1 && (
                      <div className="pt-1">
                        <div className="mb-1.5 text-[0.72rem] font-medium text-[var(--m3-on-surface-variant)]">
                          模型保存位置
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {profile.storageLocations.map((loc) => (
                            <button
                              key={loc.id}
                              type="button"
                              disabled={switchingDir}
                              onClick={() => void handleSelectStoragePath(loc.path)}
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
                  </div>

                  {/* Candidate Models */}
                  <div className="space-y-1.5">
                    {profile.candidates.map((cand) => {
                      const active = selectedPreset === cand.id;
                      const afterFree = Math.max(0, profile.diskFreeBytes - (cand.cached ? 0 : cand.sizeBytes));
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => setSelectedPreset(cand.id)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                            active
                              ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                              : "bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface)]"
                          )}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[0.84rem] font-semibold">{cand.label}</span>
                              {cand.recommended && (
                                <span className="rounded-md bg-[var(--m3-primary)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-primary)]">
                                  推荐
                                </span>
                              )}
                              {cand.cached && (
                                <span className="rounded-md bg-[var(--m3-tertiary-container)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--m3-on-tertiary-container)]">
                                  已下载
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[0.72rem] opacity-75 tabular-nums">
                              {cand.note} ·{" "}
                              {cand.cached
                                ? "可直接启动"
                                : cand.fitsDisk
                                  ? `下载后约剩 ${formatBytes(afterFree)}`
                                  : "空间偏紧"}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-lg bg-[var(--m3-surface-container-lowest)] px-2 py-1 text-[0.72rem] font-semibold tabular-nums">
                            {formatBytes(cand.sizeBytes)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </div>
          )}

          {step === 2 && (
            <div className="m3-enter space-y-3.5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-semibold text-[var(--m3-primary)]">
                  <Palette className="h-3.5 w-3.5" />
                  东方纸墨主题
                </div>
                <h2 className="m3-editorial-title mt-1 text-[1.2rem] font-semibold">
                  选一套你最顺眼的阅读底色
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {MOBILE_THEME_PREVIEWS.map((opt) => {
                  const active =
                    theme === opt.id || (opt.id === "parchment" && theme === "retro-poster");
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onThemeChange(opt.id)}
                      className={cn(
                        "m3-press flex flex-col items-start rounded-2xl p-3.5 text-left cursor-pointer",
                        active
                          ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                          : "bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface)]"
                      )}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="inline-flex items-center">
                          <span
                            className="h-4.5 w-4.5 rounded-full border border-black/15"
                            style={{ backgroundColor: opt.swatch }}
                          />
                          <span
                            className="-ml-1.5 h-4.5 w-4.5 rounded-full border border-white/80"
                            style={{ backgroundColor: opt.accent }}
                          />
                        </span>
                        {active && <Check className="h-4 w-4" />}
                      </div>
                      <span className="mt-2.5 text-[0.875rem] font-semibold">{opt.label}</span>
                      <span className="mt-0.5 text-[0.72rem] opacity-75">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 space-y-2 border-t border-[var(--m3-outline-variant)]/40 px-5 pt-3 pb-4">
          {step === 1 ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="m3-press min-h-[44px] flex-1 rounded-full border border-[var(--m3-outline-variant)] px-3 text-[0.82rem] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
              >
                暂不下载，先用免费 AI
              </button>
              <button
                type="button"
                onClick={() => {
                  onStartBackgroundDownload(selectedPreset);
                  finish();
                }}
                className="m3-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-3 text-[0.82rem] font-semibold text-[var(--m3-on-primary)] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                后台下载并进入
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-1.5 rounded-full transition-all",
                      step === i
                        ? "w-5 bg-[var(--m3-primary)]"
                        : "w-1.5 bg-[var(--m3-outline-variant)]"
                    )}
                  />
                ))}
              </div>
              {step < 2 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
                  className="m3-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-5 text-[0.85rem] font-semibold text-[var(--m3-on-primary)] cursor-pointer"
                >
                  下一步
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={finish}
                  className="m3-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-6 text-[0.85rem] font-semibold text-[var(--m3-on-primary)] cursor-pointer"
                >
                  开始使用 Folio
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
