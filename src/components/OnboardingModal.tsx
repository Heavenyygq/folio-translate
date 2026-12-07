import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Columns2,
  Cpu,
  Download,
  FileUp,
  FolderOpen,
  HardDrive,
  Keyboard,
  Loader2,
  Palette,
  Sparkles,
  X,
} from "lucide-react";
import { THEME_OPTIONS, type AppTheme } from "@/lib/theme";
import type { DeviceProfile, LocalLlmPresetId } from "@/types/ipc";
import {
  detectDeviceProfile,
  isMobileRuntime,
  pickLocalLlmDirectory,
  setLocalLlmDir,
} from "@/lib/ipc";
import { ThemeFolioMark } from "@/components/ui/RetroGraphics";
import { Button } from "@/components/ui/primitives";
import { cn, formatBytes } from "@/lib/utils";

const ONBOARDING_STORAGE_KEY = "folio-onboarding-seen-v1";

export function hasSeenOnboarding(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

export function markOnboardingSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
  } catch {
    // ignore
  }
}

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  theme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  onOpenSettings: () => void;
  onStartBackgroundModelDownload?: (presetId: LocalLlmPresetId) => void;
}

export function OnboardingModal({
  open,
  onClose,
  theme,
  onSelectTheme,
  onOpenSettings,
  onStartBackgroundModelDownload,
}: OnboardingModalProps) {
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<LocalLlmPresetId>("qwen4-9b");
  const [dirChanging, setDirChanging] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const totalSteps = 4;
  const onMobile = isMobileRuntime();

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setDirError(null);
    setProfileLoading(true);
    void detectDeviceProfile()
      .then((p) => {
        setProfile(p);
        setSelectedPreset(p.bestPreset);
      })
      .catch(() => {})
      .finally(() => setProfileLoading(false));
  }, [open]);

  async function handleChangeDir() {
    const picked = await pickLocalLlmDirectory();
    if (!picked) return;
    setDirChanging(true);
    setDirError(null);
    try {
      const updated = await setLocalLlmDir(picked, false);
      setProfile(updated);
      setSelectedPreset(updated.bestPreset);
    } catch (err) {
      setDirError(err instanceof Error ? err.message : String(err));
    } finally {
      setDirChanging(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        handleFinish();
      } else if (e.key === "ArrowRight") {
        setStep((s) => Math.min(totalSteps - 1, s + 1));
      } else if (e.key === "ArrowLeft") {
        setStep((s) => Math.max(0, s - 1));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;

  function handleFinish() {
    markOnboardingSeen();
    onClose();
  }

  return (
    <div
      className="motion-overlay fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Folio Translate 功能介绍与新手引导"
      onClick={handleFinish}
    >
      <div
        className="acrylic-modal motion-sheet sm:motion-dialog safe-bottom relative flex max-h-[90dvh] w-full max-w-[660px] flex-col overflow-hidden rounded-t-[26px] rounded-b-none border sm:max-h-[86vh] sm:rounded-[var(--radius-shell)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-rule-strong/60 sm:hidden" />
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-rule px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ThemeFolioMark theme={theme} className="h-7 w-7 shrink-0" />
            <div>
              <div className="font-editorial text-[16px] font-bold leading-tight text-ink">
                Folio Translate · 使用引导
              </div>
              <div className="text-[11.5px] text-ink-muted">
                第 {step + 1} / {totalSteps} 步 · 保版面双语文档翻译工作台
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleFinish}
            aria-label="关闭引导"
            className="rounded-[var(--radius-control)] p-1.5 text-ink-muted transition-colors hover:bg-sheet hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 0 && (
            <div className="motion-enter space-y-5">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border border-lapis-rule bg-lapis-tint px-2.5 py-0.5 text-[12px] font-semibold text-lapis">
                  <Sparkles className="h-3.5 w-3.5" />
                  欢迎使用 Folio Translate
                </div>
                <h2 className="font-editorial mt-2.5 text-[21px] font-bold leading-snug text-ink sm:text-[24px]">
                  {onMobile
                    ? "拍照识图、粘贴即译与双语文档，一机全搞定"
                    : "把外文 PDF、Word、PPT 变成赏心悦目的双语译本"}
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary sm:text-[13.5px]">
                  {onMobile
                    ? "专为手机单手操作设计：随时拍照或选图识字翻译、剪贴板一键粘贴即译、全屏大字给对方看，也能直接导入手机文档双语阅读。"
                    : "无需复杂配置，拖入文件即可自动保留原文档公式、表格与版式，并支持翻译完成后自由切换多种双语对照排版。"}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3.5">
                  <FileUp className="h-5 w-5 text-vermilion" strokeWidth={1.8} />
                  <div className="mt-2 text-[13.5px] font-bold text-ink">原位保版翻译</div>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-muted">
                    内置独立 BabelDOC 引擎，精准保留 PDF 论文公式、图表与多栏结构。
                  </p>
                </div>
                <div className="rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3.5">
                  <Columns2 className="h-5 w-5 text-lapis" strokeWidth={1.8} />
                  <div className="mt-2 text-[13.5px] font-bold text-ink">一译四排零耗额</div>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-muted">
                    译完后秒切左右对照、上下逐段、交替整页或纯译文，切换不重翻。
                  </p>
                </div>
                <div className="rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3.5">
                  <Cpu className="h-5 w-5 text-verdigris" strokeWidth={1.8} />
                  <div className="mt-2 text-[13.5px] font-bold text-ink">开箱即用 + 本地 AI</div>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-muted">
                    自带免费内置 AI，也可按本机硬件自动推荐并离线部署 Qwen4 / Qwen3.5 大模型。
                  </p>
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="motion-enter space-y-4">
              <div>
                <div className="text-[12px] font-semibold text-lapis">核心工作流</div>
                <h2 className="font-editorial mt-1 text-[22px] font-bold text-ink">
                  三步搞定整篇文档翻译与排版导出
                </h2>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    num: "01",
                    title: "直接拖拽或点击导入文档",
                    desc: "把本地 PDF、Word (.docx)、PPT (.pptx) 或 Markdown 直接拖进窗口任意位置即可识别页数与段落。",
                    accent: "bg-vermilion-tint text-vermilion border-vermilion-rule",
                  },
                  {
                    num: "02",
                    title: "确认语言方向并一键翻译",
                    desc: "自动检测源语言，逐段实时写入本地缓存，遇到网络波动可复用已翻段落，不浪费额度。",
                    accent: "bg-lapis-tint text-lapis border-lapis-rule",
                  },
                  {
                    num: "03",
                    title: "自由切换 4 种排版并导出成品",
                    desc: "支持互换原文/译文顺序、调整阅读字号与目录跳转，满意后一键导出为可分享文件。",
                    accent: "bg-verdigris-tint text-verdigris border-verdigris-rule",
                  },
                ].map((item) => (
                  <div
                    key={item.num}
                    className="flex items-start gap-3.5 rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3.5"
                  >
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] border text-[13px] font-bold tabular-nums",
                        item.accent
                      )}
                    >
                      {item.num}
                    </span>
                    <div>
                      <div className="text-[14px] font-bold text-ink">{item.title}</div>
                      <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-secondary">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="motion-enter space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-verdigris">
                    <Cpu className="h-3.5 w-3.5" />
                    硬件体检与本地模型推荐
                  </div>
                  <h2 className="font-editorial mt-1 text-[20px] font-bold text-ink">
                    自动匹配最适合你电脑的离线翻译模型
                  </h2>
                </div>
                <span className="rounded-full bg-verdigris-tint px-2.5 py-1 text-[11px] font-semibold text-verdigris">
                  默认已开启免费内置 AI
                </span>
              </div>

              {profileLoading && !profile ? (
                <div className="flex items-center gap-2 rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-4 text-[13px] text-ink-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-lapis" />
                  正在检测本机内存、CPU 与磁盘剩余空间...
                </div>
              ) : profile ? (
                <>
                  <div className="space-y-2 rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-secondary tabular-nums">
                      <span className="inline-flex items-center gap-1 rounded-full bg-linen px-2.5 py-0.5 font-semibold text-ink">
                        <Cpu className="h-3.5 w-3.5 text-lapis" />
                        {profile.cpuCores} 核 {profile.arch}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-linen px-2.5 py-0.5 font-semibold text-ink">
                        内存 {formatBytes(profile.totalRamBytes)}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold",
                          profile.diskSufficient
                            ? "bg-verdigris-tint text-verdigris"
                            : "bg-ochre-tint text-ochre"
                        )}
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                        目标盘剩余 {formatBytes(profile.diskFreeBytes)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-rule/80 bg-linen/60 px-2.5 py-1.5 text-[11.5px]">
                      <span className="min-w-0 truncate text-ink-secondary" title={profile.targetDir}>
                        保存目录：{profile.targetDir}
                      </span>
                      <button
                        type="button"
                        disabled={dirChanging}
                        onClick={() => void handleChangeDir()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-rule bg-sheet px-2 py-0.5 text-[11.5px] font-semibold text-lapis hover:border-lapis-rule cursor-pointer"
                      >
                        {dirChanging ? <Loader2 className="h-3 w-3 animate-spin" /> : <FolderOpen className="h-3 w-3" />}
                        更改目录
                      </button>
                    </div>

                    <div
                      className={cn(
                        "flex items-start gap-2 rounded-lg px-2.5 py-2 text-[12px] leading-snug",
                        profile.diskSufficient
                          ? "bg-lapis-tint/55 text-ink-secondary"
                          : "bg-ochre-tint text-ochre"
                      )}
                    >
                      {!profile.diskSufficient && <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                      <span>{profile.recommendationReason}</span>
                    </div>

                    {dirError && (
                      <div className="rounded-lg bg-vermilion-tint px-2.5 py-1.5 text-[11.5px] text-vermilion">
                        {dirError}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {profile.candidates.slice(0, 4).map((cand) => {
                      const active = selectedPreset === cand.id;
                      const afterFree = Math.max(0, profile.diskFreeBytes - (cand.cached ? 0 : cand.sizeBytes));
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => setSelectedPreset(cand.id)}
                          className={cn(
                            "flex flex-col items-start rounded-[var(--radius-card)] border p-3 text-left transition-colors cursor-pointer",
                            active
                              ? "border-lapis bg-lapis-tint/45 shadow-xs"
                              : "border-rule bg-sheet/80 hover:border-rule-strong"
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-1.5">
                            <span className="text-[13px] font-bold text-ink">{cand.label}</span>
                            <div className="flex items-center gap-1">
                              {cand.recommended && (
                                <span className="rounded-full bg-lapis px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                  推荐
                                </span>
                              )}
                              {cand.cached && (
                                <span className="rounded-full bg-verdigris-tint px-1.5 py-0.5 text-[10px] font-semibold text-verdigris">
                                  已下载
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="mt-1 text-[11.5px] text-ink-muted">{cand.note}</div>
                          <div className="mt-1.5 flex w-full items-center justify-between text-[11px] tabular-nums">
                            <span className="font-semibold text-ink-secondary">{formatBytes(cand.sizeBytes)}</span>
                            <span className={cand.fitsDisk ? "text-ink-muted" : "font-semibold text-vermilion"}>
                              {cand.cached
                                ? "无需重复下载"
                                : cand.fitsDisk
                                  ? `下载后约剩 ${formatBytes(afterFree)}`
                                  : "当前分区空间不足"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Button variant="ghost" size="sm" onClick={handleFinish}>
                      暂不下载，先用免费 AI
                    </Button>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          handleFinish();
                          onOpenSettings();
                        }}
                      >
                        更多引擎设置
                      </Button>
                      <Button
                        variant="brand"
                        size="sm"
                        onClick={() => {
                          onStartBackgroundModelDownload?.(selectedPreset);
                          handleFinish();
                        }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        后台下载并进入工作台
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-[var(--radius-card)] border border-verdigris-rule bg-verdigris-tint/70 p-4 text-[13px] text-ink-secondary">
                  默认已开启「免费内置 AI」，无需配置密钥即可翻译；你也可以随时在「设置 → 本地 LLM」一键部署离线大模型。
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="motion-enter space-y-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-lapis">
                  <Palette className="h-3.5 w-3.5" />
                  个性化主题与快捷操作
                </div>
                <h2 className="font-editorial mt-1 text-[22px] font-bold text-ink">
                  默认「港风海报」，5 套主题现在就能点选试看
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {THEME_OPTIONS.map((opt) => {
                  const active = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectTheme(opt.id)}
                      className={cn(
                        "flex flex-col items-start rounded-[var(--radius-card)] border p-2.5 text-left transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer",
                        active
                          ? "border-lapis bg-lapis-tint/75"
                          : "border-rule bg-sheet/75 hover:border-rule-strong"
                      )}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span
                          className="h-4 w-4 rounded-full border border-black/20"
                          style={{ background: opt.swatchBg }}
                        />
                        {active && <Check className="h-3.5 w-3.5 text-lapis" strokeWidth={2.5} />}
                      </div>
                      <span className="mt-2 text-[12px] font-bold text-ink">{opt.shortLabel}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3.5">
                <div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
                  <Keyboard className="h-4 w-4 text-lapis" />
                  高频快捷键
                </div>
                <div className="grid grid-cols-2 gap-2 text-[12px] text-ink-secondary">
                  <div className="flex items-center justify-between gap-2">
                    <span>全局指令与历史搜索</span>
                    <kbd className="keycap">Ctrl K</kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>收起 / 展开左侧边栏</span>
                    <kbd className="keycap">Ctrl B</kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>预览时切换 4 种排版</span>
                    <kbd className="keycap">1 – 4</kbd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>互换原文 / 译文顺序</span>
                    <kbd className="keycap">S</kbd>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-rule px-6 py-3.5">
          <div className="flex items-center gap-1.5">
            {Array.from({ length: totalSteps }).map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`跳到第 ${i + 1} 步`}
                onClick={() => setStep(i)}
                className={cn(
                  "h-2 rounded-full transition-all duration-200 cursor-pointer",
                  i === step ? "w-6 bg-lapis" : "w-2 bg-rule-strong/45 hover:bg-rule-strong"
                )}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step === 0 ? (
              <Button variant="ghost" size="sm" onClick={handleFinish}>
                跳过引导
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                <ArrowLeft className="h-3.5 w-3.5" />
                上一步
              </Button>
            )}

            {step < totalSteps - 1 ? (
              <Button variant="brand" size="sm" onClick={() => setStep((s) => s + 1)}>
                下一步
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button variant="brand" size="sm" onClick={handleFinish}>
                立即开始使用
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
