import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  Columns2,
  Database,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  List,
  Loader2,
  Presentation,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import type {
  AppConfig,
  BilingualDocumentArtifact,
  BilingualOrder,
  DocumentMeta,
  DocumentTranslateRequest,
  LayoutMode,
} from "@/types/ipc";
import type { ActiveDocumentJob } from "@/lib/jobs";
import type { DocumentHistoryEntry } from "@/lib/history";
import {
  exportComposedDocument,
  getDocumentArtifact,
  inspectDocument,
  pickDocumentFile,
  pickImageFile,
} from "@/lib/ipc";
import { cn, formatBytes, formatRelativeTime, getLanguageLabel, getProviderLabel } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { BilingualSpreadView, type ReaderFontScale } from "@/components/preview/BilingualSpreadView";
import { MobileLanguageSheet } from "@/mobile/MobileLanguageSheet";

const MOBILE_LAYOUTS: { id: LayoutMode; label: string; desc: string }[] = [
  { id: "top_bottom", label: "上下逐段对照", desc: "竖屏逐段精读，手机阅读最佳体验" },
  { id: "translated_only", label: "纯净仅译文", desc: "隐藏原文，沉浸式通读译文" },
  { id: "alternating_pages", label: "原文译文交替", desc: "整页原文后紧接整页译文" },
  { id: "side_by_side", label: "左右双栏对照", desc: "适合横屏或大屏折叠设备" },
];

export function MobileDocumentTab({
  config,
  onOpenSettings,
  recentDocs,
  onOpenRecentDoc,
  activeJobs,
  focusedJob,
  onStartJob,
  onCancelJob,
  onFocusJob,
  onClearFocusedJob,
  completedOpenRequest,
  reopenRequest,
  onReadingModeChange,
  onToast,
}: {
  config: AppConfig;
  onOpenSettings: () => void;
  recentDocs: DocumentHistoryEntry[];
  onOpenRecentDoc: (entry: DocumentHistoryEntry) => void;
  activeJobs: ActiveDocumentJob[];
  focusedJob: ActiveDocumentJob | null;
  onStartJob: (req: DocumentTranslateRequest, meta: DocumentMeta) => Promise<ActiveDocumentJob>;
  onCancelJob: (jobId: string) => Promise<void>;
  onFocusJob: (jobId: string) => void;
  onClearFocusedJob: () => void;
  completedOpenRequest: { artifact: BilingualDocumentArtifact; seq: number } | null;
  reopenRequest: { entry: DocumentHistoryEntry; seq: number } | null;
  onReadingModeChange?: (isReading: boolean) => void;
  onToast: (msg: string) => void;
}) {
  const [sourceLang, setSourceLang] = useState(config.defaultSourceLang);
  const [targetLang, setTargetLang] = useState(config.defaultTargetLang);
  const [langPicker, setLangPicker] = useState<"source" | "target" | null>(null);
  const [swapTurns, setSwapTurns] = useState(0);

  const [selectedMeta, setSelectedMeta] = useState<DocumentMeta | null>(null);
  const [artifact, setArtifact] = useState<BilingualDocumentArtifact | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reader state
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("top_bottom");
  const [order, setOrder] = useState<BilingualOrder>("source_first");
  const [fontScale, setFontScale] = useState<ReaderFontScale>("comfortable");
  const [readerSheet, setReaderSheet] = useState<"layout" | "toc" | null>(null);
  const [exporting, setExporting] = useState(false);

  const displayMeta = focusedJob?.meta ?? selectedMeta;
  const isFullScreenReader = Boolean(artifact);

  useEffect(() => {
    onReadingModeChange?.(isFullScreenReader);
    return () => onReadingModeChange?.(false);
  }, [isFullScreenReader, onReadingModeChange]);

  useEffect(() => {
    if (!completedOpenRequest) return;
    const { artifact: art } = completedOpenRequest;
    setSelectedMeta(art.meta);
    setArtifact(art);
    setSourceLang(art.sourceLang);
    setTargetLang(art.targetLang);
    setStarting(false);
    setError(null);
  }, [completedOpenRequest]);

  useEffect(() => {
    if (!reopenRequest) return;
    let cancelled = false;
    const { entry } = reopenRequest;
    setError(null);
    void getDocumentArtifact(entry.jobId).then((art) => {
      if (cancelled) return;
      if (art) {
        setSelectedMeta(art.meta);
        setArtifact(art);
        setSourceLang(art.sourceLang);
        setTargetLang(art.targetLang);
      } else {
        setSourceLang(entry.sourceLang);
        setTargetLang(entry.targetLang);
        void handlePick(entry.filePath);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reopenRequest]);

  const pageToc = useMemo(() => {
    if (!artifact) return [];
    const seen = new Map<number, string>();
    for (const seg of artifact.segments) {
      if (!seen.has(seg.pageIndex)) {
        seen.set(seg.pageIndex, seg.targetText || seg.sourceText);
      }
    }
    return Array.from(seen.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([pageIndex, title]) => ({ pageIndex, title }));
  }, [artifact]);

  function handleSwapLang() {
    if (sourceLang === "auto") {
      setSourceLang(targetLang === "zh" ? "en" : "zh");
      setTargetLang(targetLang === "zh" ? "zh" : "en");
      setSwapTurns((n) => n + 1);
      return;
    }
    setSourceLang(targetLang);
    setTargetLang(sourceLang);
    setSwapTurns((n) => n + 1);
  }

  async function handlePick(overridePath?: string) {
    setError(null);
    const path = overridePath ?? (await pickDocumentFile());
    if (!path) return;
    try {
      const meta = await inspectDocument(path);
      onClearFocusedJob();
      setSelectedMeta(meta);
      setArtifact(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePickPhotoDoc() {
    setError(null);
    const path = await pickImageFile();
    if (!path) return;
    await handlePick(path);
  }

  async function handleStart() {
    if (!displayMeta) return;
    setStarting(true);
    setError(null);
    try {
      await onStartJob(
        {
          filePath: displayMeta.filePath,
          sourceLang,
          targetLang,
          provider: config.activeProvider,
          useBabeldocForPdf: false,
          translateImages: true,
        },
        displayMeta
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  }

  async function handleExport() {
    if (!artifact) return;
    setExporting(true);
    setError(null);
    try {
      const res = await exportComposedDocument(artifact, layoutMode, order);
      if (res) {
        onToast(`已导出（${formatBytes(res.byteSize)}）`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  function handleBackToHome() {
    onClearFocusedJob();
    setSelectedMeta(null);
    setArtifact(null);
    setError(null);
  }

  const providerLabel = getProviderLabel(config.activeProvider, config.credentials.customLabel);

  // ==================== FULL-SCREEN M3 DISTRACTION-FREE READER ====================
  if (artifact) {
    return (
      <div className="flex h-full flex-col bg-[var(--m3-surface)]">
        {/* M3 Small Top App Bar (56dp + status bar inset) */}
        <header className="m3-safe-top shrink-0 border-b border-[var(--m3-outline-variant)]/40 bg-[var(--m3-surface)]">
          <div className="flex h-14 items-center gap-2 px-2">
            <button
              type="button"
              onClick={handleBackToHome}
              aria-label="返回"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-medium text-[var(--m3-on-surface)]">
                {artifact.meta.fileName}
              </div>
              <div className="text-[12px] text-[var(--m3-on-surface-variant)]">
                {MOBILE_LAYOUTS.find((l) => l.id === layoutMode)?.label} · {artifact.totalSegments} 段
              </div>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport()}
              className="mr-2 inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-4 text-[13px] font-medium text-[var(--m3-on-primary)] active:opacity-90 cursor-pointer"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              导出
            </button>
          </div>
        </header>

        {/* Scrollable Bilingual Reading Canvas */}
        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-6">
          <BilingualSpreadView
            artifact={artifact}
            layoutMode={layoutMode}
            order={order}
            fontScale={fontScale}
            onCopySegment={(msg) => onToast(msg)}
          />
        </div>

        {/* M3 Bottom App Bar (64dp + gesture inset) */}
        <div className="m3-safe-bottom shrink-0 border-t border-[var(--m3-outline-variant)]/45 bg-[var(--m3-surface-container)]">
          <div className="grid h-16 grid-cols-4 items-center px-2">
            <button
              type="button"
              onClick={() => setReaderSheet("layout")}
              className="flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] active:text-[var(--m3-primary)] cursor-pointer"
            >
              <SlidersHorizontal className="h-5 w-5" />
              排版
            </button>
            <button
              type="button"
              disabled={layoutMode === "translated_only"}
              onClick={() => {
                const next: BilingualOrder = order === "source_first" ? "target_first" : "source_first";
                setOrder(next);
                onToast(next === "target_first" ? "已切换：译文在前" : "已切换：原文在前");
              }}
              className="flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] disabled:opacity-40 cursor-pointer"
            >
              <ArrowUpDown className="h-5 w-5" />
              换顺序
            </button>
            <button
              type="button"
              onClick={() => {
                const next: ReaderFontScale =
                  fontScale === "normal" ? "comfortable" : fontScale === "comfortable" ? "large" : "normal";
                setFontScale(next);
                onToast(`字号：${next === "normal" ? "标准" : next === "comfortable" ? "舒适" : "大字"}`);
              }}
              className="flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
            >
              <BookOpen className="h-5 w-5" />
              字号
            </button>
            <button
              type="button"
              onClick={() => setReaderSheet("toc")}
              className="flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
            >
              <List className="h-5 w-5" />
              目录 ({pageToc.length})
            </button>
          </div>
        </div>

        {/* M3 Modal Bottom Sheet for Layout / TOC */}
        {readerSheet && (
          <div
            className="motion-overlay fixed inset-0 z-50 flex items-end bg-black/45"
            onClick={() => setReaderSheet(null)}
          >
            <div
              className="motion-sheet m3-sheet-shadow m3-safe-bottom max-h-[74dvh] w-full overflow-y-auto rounded-t-[28px] bg-[var(--m3-surface-container-low)] px-4 pb-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-center pt-4 pb-3">
                <span className="h-1 w-8 rounded-full bg-[var(--m3-outline)]/40" />
              </div>
              <div className="px-2 pb-3 text-[18px] font-medium text-[var(--m3-on-surface)]">
                {readerSheet === "layout" ? "阅读排版（零重复耗额）" : "文档页码目录"}
              </div>

              {readerSheet === "layout" ? (
                <div className="space-y-2">
                  {MOBILE_LAYOUTS.map((item) => {
                    const active = layoutMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setLayoutMode(item.id);
                          setReaderSheet(null);
                          onToast(`已切换为「${item.label}」`);
                        }}
                        className={cn(
                          "flex min-h-[60px] w-full items-center justify-between rounded-2xl px-4 py-3 text-left cursor-pointer",
                          active
                            ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                            : "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)]"
                        )}
                      >
                        <div>
                          <div className="text-[15px] font-medium">{item.label}</div>
                          <div className="mt-0.5 text-[12px] opacity-75">{item.desc}</div>
                        </div>
                        {active && <Check className="h-5 w-5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {pageToc.map((p) => (
                    <button
                      key={p.pageIndex}
                      type="button"
                      onClick={() => {
                        setReaderSheet(null);
                        const el = document.getElementById(`folio-page-${p.pageIndex}`);
                        el?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-[var(--m3-surface-container-lowest)] px-4 py-2.5 text-left text-[14px] text-[var(--m3-on-surface)] cursor-pointer"
                    >
                      <span className="shrink-0 rounded-lg bg-[var(--m3-primary-container)] px-2 py-0.5 text-[12px] font-semibold text-[var(--m3-on-primary-container)] tabular-nums">
                        P{p.pageIndex + 1}
                      </span>
                      <span className="truncate">{p.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== M3 DOCUMENT CONFIRM / TRANSLATING VIEW ====================
  if (displayMeta) {
    const progress = focusedJob && !focusedJob.error ? focusedJob.progress : null;
    return (
      <div className="flex h-full flex-col bg-[var(--m3-surface)]">
        <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
          <div className="flex h-16 items-center gap-2 px-2">
            <button
              type="button"
              onClick={handleBackToHome}
              aria-label="返回"
              className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <span className="text-[20px] font-medium text-[var(--m3-on-surface)]">确认文档翻译</span>
          </div>
        </header>

        <div className="flex flex-1 flex-col justify-between overflow-y-auto px-4 pt-2 pb-6">
          <div className="space-y-4">
            {/* Document Info Card */}
            <div className="rounded-[24px] bg-[var(--m3-surface-container-low)] p-5">
              <div className="flex items-start gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]">
                  <FileText className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] leading-snug font-medium break-all text-[var(--m3-on-surface)]">
                    {displayMeta.fileName}
                  </div>
                  <div className="mt-1 text-[13px] text-[var(--m3-on-surface-variant)] tabular-nums">
                    {displayMeta.format.toUpperCase()} · {formatBytes(displayMeta.sizeBytes)} · 约{" "}
                    {displayMeta.pageCount} 页 / {displayMeta.segmentEstimate} 段
                  </div>
                </div>
              </div>

              {/* Language Direction Pill */}
              <div className="mt-5 grid h-[52px] grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-full bg-[var(--m3-surface-container-high)] px-2">
                <button
                  type="button"
                  disabled={Boolean(focusedJob)}
                  onClick={() => setLangPicker("source")}
                  className="h-10 rounded-full px-3 text-[14px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
                >
                  {getLanguageLabel(sourceLang)}
                </button>
                <button
                  type="button"
                  disabled={Boolean(focusedJob)}
                  onClick={handleSwapLang}
                  aria-label="互换语言"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-highest)] cursor-pointer"
                >
                  <ArrowLeftRight className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  disabled={Boolean(focusedJob)}
                  onClick={() => setLangPicker("target")}
                  className="h-10 rounded-full px-3 text-[14px] font-semibold text-[var(--m3-primary)] cursor-pointer"
                >
                  {getLanguageLabel(targetLang)}
                </button>
              </div>
            </div>

            {progress && (
              <div className="space-y-3 rounded-[24px] bg-[var(--m3-surface-container-low)] p-5">
                <div className="flex items-center justify-between text-[14px] font-medium">
                  <span className="inline-flex items-center gap-2 text-[var(--m3-on-surface)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--m3-primary)]" />
                    正在翻译文档
                  </span>
                  <span className="font-semibold text-[var(--m3-primary)] tabular-nums">
                    {Math.round(progress.percent)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container-highest)]">
                  <div
                    className="h-full rounded-full bg-[var(--m3-primary)] transition-[width] duration-300"
                    style={{ width: `${Math.max(8, Math.min(100, progress.percent))}%` }}
                  />
                </div>
                <div className="text-[13px] text-[var(--m3-on-surface-variant)]">
                  {progress.message}
                </div>
              </div>
            )}

            {(error || focusedJob?.error) && (
              <div className="rounded-2xl bg-[var(--m3-error-container)] p-4 text-[13.5px] text-[var(--m3-on-error-container)]">
                {error ?? focusedJob?.error}
              </div>
            )}
          </div>

          {/* Bottom Thumb-Zone Action Buttons */}
          <div className="pt-4">
            {progress ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleBackToHome}
                  className="h-12 rounded-full border border-[var(--m3-outline)] text-[14px] font-medium text-[var(--m3-primary)] cursor-pointer"
                >
                  后台继续
                </button>
                <button
                  type="button"
                  onClick={() => focusedJob && void onCancelJob(focusedJob.jobId)}
                  className="h-12 rounded-full bg-[var(--m3-error-container)] text-[14px] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
                >
                  取消任务
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={starting}
                onClick={() => void handleStart()}
                className="flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[var(--m3-primary)] text-[15px] font-medium text-[var(--m3-on-primary)] active:opacity-90 cursor-pointer"
              >
                {starting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
                开始翻译并阅读
              </button>
            )}
          </div>
        </div>

        <MobileLanguageSheet
          open={langPicker !== null}
          mode={langPicker ?? "source"}
          selectedCode={langPicker === "target" ? targetLang : sourceLang}
          onSelect={(c) => (langPicker === "target" ? setTargetLang(c) : setSourceLang(c))}
          onClose={() => setLangPicker(null)}
        />
      </div>
    );
  }

  // ==================== PRIMARY HOME: STRICT MATERIAL DESIGN 3 DOCUMENT HUB ====================
  return (
    <div className="relative flex h-full flex-col bg-[var(--m3-surface)]">
      {/* M3 Top App Bar (64dp content + dynamic status bar / camera cutout safe inset) */}
      <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
        <div className="flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]">
              <FileText className="h-5 w-5" strokeWidth={2} />
            </span>
            <span className="text-[22px] leading-7 font-medium tracking-[-0.01em] text-[var(--m3-on-surface)]">
              Folio 文档
            </span>
          </div>

          {/* M3 Assist Chip (32dp height, 8dp radius) */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex h-8 max-w-[152px] items-center gap-1.5 rounded-lg border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-2.5 text-[12px] font-medium text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
          >
            <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{providerLabel}</span>
          </button>
        </div>
      </header>

      {/* Scrollable Content with Balanced 20:9 Vertical Rhythm & FAB Bottom Clearance */}
      <div className="flex-1 space-y-5 overflow-y-auto px-4 pt-1 pb-24">
        {/* M3 Language Pair Pill Bar (52dp) */}
        <div className="grid h-[52px] grid-cols-[1fr_auto_1fr] items-center rounded-full bg-[var(--m3-surface-container-high)] px-1.5">
          <button
            type="button"
            onClick={() => setLangPicker("source")}
            className="flex h-10 items-center justify-center rounded-full px-3 text-[14.5px] font-medium text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-highest)] cursor-pointer"
          >
            <span className="truncate">{getLanguageLabel(sourceLang)}</span>
          </button>

          <button
            type="button"
            onClick={handleSwapLang}
            aria-label="互换语言"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface-variant)] active:scale-95 cursor-pointer"
          >
            <ArrowLeftRight
              className="h-4.5 w-4.5 transition-transform duration-300"
              style={{ transform: `rotate(${swapTurns * 180}deg)` }}
            />
          </button>

          <button
            type="button"
            onClick={() => setLangPicker("target")}
            className="flex h-10 items-center justify-center rounded-full px-3 text-[14.5px] font-semibold text-[var(--m3-primary)] active:bg-[var(--m3-surface-container-highest)] cursor-pointer"
          >
            <span className="truncate">{getLanguageLabel(targetLang)}</span>
          </button>
        </div>

        {/* Active Background Jobs (when running) */}
        {activeJobs.length > 0 && (
          <section className="space-y-2">
            <div className="px-1 text-[13px] font-medium text-[var(--m3-on-surface-variant)]">
              正在翻译 ({activeJobs.length})
            </div>
            {activeJobs.map((job) => (
              <button
                key={job.jobId}
                type="button"
                onClick={() => onFocusJob(job.jobId)}
                className="w-full rounded-[20px] bg-[var(--m3-primary-container)]/55 p-4 text-left active:opacity-90 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[14.5px] font-medium text-[var(--m3-on-surface)]">
                    {job.meta.fileName}
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold text-[var(--m3-primary)] tabular-nums">
                    {Math.round(job.progress.percent)}%
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container-lowest)]">
                  <div
                    className="h-full rounded-full bg-[var(--m3-primary)] transition-[width] duration-300"
                    style={{ width: `${Math.max(8, Math.round(job.progress.percent))}%` }}
                  />
                </div>
                <div className="mt-1.5 truncate text-[12px] text-[var(--m3-on-surface-variant)]">
                  {job.error ? `失败：${job.error}` : job.progress.message}
                </div>
              </button>
            ))}
          </section>
        )}

        {/* Section 1: 2x2 Material 3 Tonal Format Quick-Import Grid */}
        <section className="space-y-2.5">
          <div className="px-1 text-[13px] font-medium text-[var(--m3-on-surface-variant)]">
            选择文档类型导入
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void handlePick()}
              className="flex flex-col items-start rounded-[20px] bg-[var(--m3-surface-container-low)] p-4 text-left transition-colors active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--m3-error-container)] text-[var(--m3-on-error-container)]">
                <FileText className="h-5 w-5" />
              </span>
              <span className="mt-3 text-[15px] font-medium text-[var(--m3-on-surface)]">PDF 论文</span>
              <span className="mt-0.5 text-[12px] text-[var(--m3-on-surface-variant)]">
                保留公式、图表与多栏
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handlePick()}
              className="flex flex-col items-start rounded-[20px] bg-[var(--m3-surface-container-low)] p-4 text-left transition-colors active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]">
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <span className="mt-3 text-[15px] font-medium text-[var(--m3-on-surface)]">Word 文档</span>
              <span className="mt-0.5 text-[12px] text-[var(--m3-on-surface-variant)]">
                .docx 段落与表格对照
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handlePick()}
              className="flex flex-col items-start rounded-[20px] bg-[var(--m3-surface-container-low)] p-4 text-left transition-colors active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--m3-warm-container)] text-[var(--m3-on-warm-container)]">
                <Presentation className="h-5 w-5" />
              </span>
              <span className="mt-3 text-[15px] font-medium text-[var(--m3-on-surface)]">PPT 演示</span>
              <span className="mt-0.5 text-[12px] text-[var(--m3-on-surface-variant)]">
                .pptx 逐页双语译本
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handlePickPhotoDoc()}
              className="flex flex-col items-start rounded-[20px] bg-[var(--m3-surface-container-low)] p-4 text-left transition-colors active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--m3-tertiary-container)] text-[var(--m3-on-tertiary-container)]">
                <FileImage className="h-5 w-5" />
              </span>
              <span className="mt-3 text-[15px] font-medium text-[var(--m3-on-surface)]">相册文档图</span>
              <span className="mt-0.5 text-[12px] text-[var(--m3-on-surface-variant)]">
                书页/截图识字转双语
              </span>
            </button>
          </div>
        </section>

        {/* Section 2: Recent Documents Bookshelf OR Demo + Workflow Guide (fills 20:9 screen cleanly) */}
        {recentDocs.length > 0 ? (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[13px] font-medium text-[var(--m3-on-surface-variant)]">
                最近翻译的文档
              </span>
              <span className="text-[12px] text-[var(--m3-on-surface-variant)]">
                共 {recentDocs.length} 份
              </span>
            </div>
            <div className="divide-y divide-[var(--m3-outline-variant)]/40 overflow-hidden rounded-[20px] bg-[var(--m3-surface-container-low)]">
              {recentDocs.slice(0, 6).map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onOpenRecentDoc(doc)}
                  className="flex min-h-[72px] w-full items-center gap-3.5 px-4 py-3 text-left active:bg-[var(--m3-surface-container-high)] cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--m3-primary-container)] text-[11px] font-bold text-[var(--m3-on-primary-container)] uppercase">
                    {doc.format}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium text-[var(--m3-on-surface)]">
                      {doc.fileName}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[var(--m3-on-surface-variant)]">
                      <span>
                        {getLanguageLabel(doc.sourceLang)} → {getLanguageLabel(doc.targetLang)}
                      </span>
                      <span>· {doc.totalSegments} 段</span>
                      <span className="inline-flex items-center gap-0.5">
                        · <Clock className="h-3 w-3" /> {formatRelativeTime(doc.createdAt)}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[var(--m3-on-surface-variant)]/60" />
                </button>
              ))}
            </div>
          </section>
        ) : (
          <section className="space-y-3">
            <div className="px-1 text-[13px] font-medium text-[var(--m3-on-surface-variant)]">
              快速体验与特性
            </div>

            {/* Demo Paper M3 Tonal List Card */}
            <button
              type="button"
              onClick={() => void handlePick("demo://Folio-Architecture-Paper.md")}
              className="flex min-h-[72px] w-full items-center gap-3.5 rounded-[20px] bg-[var(--m3-secondary-container)]/65 px-4 py-3.5 text-left active:opacity-90 cursor-pointer"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--m3-surface-container-lowest)] text-[var(--m3-primary)]">
                <Sparkles className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-medium text-[var(--m3-on-secondary-container)]">
                  体验示例双语论文
                </div>
                <div className="mt-0.5 text-[12.5px] text-[var(--m3-on-secondary-container)]/80">
                  无需上传文件，立即预览上下对照与目录阅读
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[var(--m3-on-secondary-container)]/70" />
            </button>

            {/* Clean M3 Feature Highlights Card */}
            <div className="divide-y divide-[var(--m3-outline-variant)]/35 rounded-[20px] bg-[var(--m3-surface-container-low)] px-4">
              <div className="flex items-center gap-3.5 py-3.5">
                <Columns2 className="h-5 w-5 shrink-0 text-[var(--m3-primary)]" />
                <div>
                  <div className="text-[14px] font-medium text-[var(--m3-on-surface)]">
                    一译四排 · 零重复耗额
                  </div>
                  <div className="text-[12px] text-[var(--m3-on-surface-variant)]">
                    译完自由切换上下对照、纯译文、交替页与左右双栏
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3.5 py-3.5">
                <Database className="h-5 w-5 shrink-0 text-[var(--m3-tertiary)]" />
                <div>
                  <div className="text-[14px] font-medium text-[var(--m3-on-surface)]">
                    本地缓存断点续传
                  </div>
                  <div className="text-[12px] text-[var(--m3-on-surface-variant)]">
                    长文档自动分段保存，切换应用或断网也能秒续
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {error && (
          <div className="rounded-2xl bg-[var(--m3-error-container)] p-4 text-[13.5px] text-[var(--m3-on-error-container)]">
            {error}
          </div>
        )}
      </div>

      {/* M3 Extended FAB in Bottom-Right Thumb Zone (56dp height, 16dp corner radius) */}
      <button
        type="button"
        onClick={() => void handlePick()}
        className="m3-fab-shadow absolute right-4 bottom-4 z-20 inline-flex h-14 items-center gap-2.5 rounded-[16px] bg-[var(--m3-primary-container)] px-5 text-[14.5px] font-semibold text-[var(--m3-on-primary-container)] active:scale-[0.97] cursor-pointer"
      >
        <FolderPlus className="h-5 w-5" strokeWidth={2.1} />
        导入文档
      </button>

      <MobileLanguageSheet
        open={langPicker !== null}
        mode={langPicker ?? "source"}
        selectedCode={langPicker === "target" ? targetLang : sourceLang}
        onSelect={(c) => (langPicker === "target" ? setTargetLang(c) : setSourceLang(c))}
        onClose={() => setLangPicker(null)}
      />
    </div>
  );
}
