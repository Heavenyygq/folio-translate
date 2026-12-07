import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  FolderPlus,
  List,
  Loader2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import type {
  AppConfig,
  BilingualDocumentArtifact,
  BilingualOrder,
  ComposedOutput,
  DocumentMeta,
  DocumentTranslateRequest,
  LayoutMode,
} from "@/types/ipc";
import type { ActiveDocumentJob } from "@/lib/jobs";
import type { DocumentHistoryEntry } from "@/lib/history";
import {
  composePreview,
  exportComposedDocument,
  getDocumentArtifact,
  inspectDocument,
  isIosRuntime,
  isTauriRuntime,
  openExportedFile,
  pickDocumentFile,
  pickImageFile,
  prioritizeDocumentPage,
} from "@/lib/ipc";
import { cn, formatBytes, formatRelativeTime, getLanguageLabel, getProviderLabel } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { BilingualSpreadView, type ReaderFontScale } from "@/components/preview/BilingualSpreadView";
import { useMobileBackHandler } from "@/mobile/backStack";
import { MobileLanguageSheet } from "@/mobile/MobileLanguageSheet";
import {
  FolioSealMark,
  FolioSpecimenVisual,
  PdfArtIcon,
  ScanArtIcon,
  SlidesArtIcon,
  WordArtIcon,
  type SpecimenPreviewMode,
} from "@/mobile/FolioIcons";

const PdfPreview = lazy(() =>
  import("@/components/preview/PdfPreview").then((m) => ({ default: m.PdfPreview }))
);
const PdfOverlayPreview = lazy(() =>
  import("@/components/preview/PdfOverlayPreview").then((m) => ({ default: m.PdfOverlayPreview }))
);

const MOBILE_LAYOUTS: { id: LayoutMode; label: string; desc: string }[] = [
  { id: "top_bottom", label: "上下逐段对照", desc: "竖屏逐段精读，手机阅读最佳体验" },
  { id: "translated_only", label: "纯净仅译文", desc: "隐藏原文，沉浸式通读译文" },
  { id: "alternating_pages", label: "原文译文交替", desc: "整页原文后紧接整页译文" },
  { id: "side_by_side", label: "左右双栏对照", desc: "适合横屏或折叠屏设备" },
];

const SPECIMEN_TABS: { id: SpecimenPreviewMode; label: string }[] = [
  { id: "top_bottom", label: "上下对照" },
  { id: "side_by_side", label: "左右双栏" },
  { id: "translated_only", label: "纯净译文" },
];

export function MobileDocumentTab({
  config,
  onOpenSettings,
  recentDocs,
  onOpenRecentDoc,
  activeJobs,
  focusedJob,
  streamingArtifact = null,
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
  streamingArtifact?: BilingualDocumentArtifact | null;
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
  const [specimenMode, setSpecimenMode] = useState<SpecimenPreviewMode>("top_bottom");

  const [selectedMeta, setSelectedMeta] = useState<DocumentMeta | null>(null);
  const [artifact, setArtifact] = useState<BilingualDocumentArtifact | null>(null);
  const [starting, setStarting] = useState(false);
  const [startingHint, setStartingHint] = useState<string | null>(null);
  const [previewOriginalPdf, setPreviewOriginalPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reader state
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("translated_only");
  const [order, setOrder] = useState<BilingualOrder>("source_first");
  const [fontScale, setFontScale] = useState<ReaderFontScale>("comfortable");
  const [readerView, setReaderView] = useState<"pdf" | "spread">("pdf");
  const [composed, setComposed] = useState<ComposedOutput | null>(null);
  const [composing, setComposing] = useState(false);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [jumpToPage, setJumpToPage] = useState<{ pageIndex: number; seq: number } | null>(null);
  const [readerSheet, setReaderSheet] = useState<"layout" | "toc" | null>(null);
  const [exporting, setExporting] = useState(false);

  const displayMeta = focusedJob?.meta ?? selectedMeta;
  const activeArtifact = artifact ?? streamingArtifact;
  const isStreaming = Boolean(!artifact && streamingArtifact);
  const isFullScreenReader = Boolean(activeArtifact) || previewOriginalPdf;
  const canRenderNativePdf =
    Boolean(activeArtifact) &&
    activeArtifact?.meta.format === "pdf" &&
    isTauriRuntime() &&
    !activeArtifact.jobId.startsWith("demo-");
  const usesDecoupledOverlay =
    canRenderNativePdf &&
    !activeArtifact?.translatedMonoPath &&
    Boolean(activeArtifact?.segments.some((s) => Array.isArray(s.bbox) && s.bbox.length === 4));

  // Back-stack integration: Reader/Confirm exits to Document Home; Reader Sheet & Original Preview close first (LIFO).
  useMobileBackHandler(Boolean(activeArtifact || displayMeta), () => {
    onClearFocusedJob();
    setSelectedMeta(null);
    setArtifact(null);
    setComposed(null);
    setPreviewOriginalPdf(false);
    setError(null);
  });
  useMobileBackHandler(previewOriginalPdf, () => setPreviewOriginalPdf(false));
  useMobileBackHandler(readerSheet !== null, () => setReaderSheet(null));

  useEffect(() => {
    onReadingModeChange?.(isFullScreenReader);
    return () => onReadingModeChange?.(false);
  }, [isFullScreenReader, onReadingModeChange]);

  useEffect(() => {
    if (!completedOpenRequest) return;
    const { artifact: art } = completedOpenRequest;
    setSelectedMeta(art.meta);
    setArtifact(art);
    setComposed(null);
    setPreviewOriginalPdf(false);
    setSourceLang(art.sourceLang);
    setTargetLang(art.targetLang);
    if (art.meta.format === "pdf" && isTauriRuntime() && !art.jobId.startsWith("demo-")) {
      setReaderView("pdf");
      setLayoutMode("translated_only");
    } else {
      setReaderView("spread");
      setLayoutMode("top_bottom");
    }
    setStarting(false);
    setStartingHint(null);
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
        setComposed(null);
        setPreviewOriginalPdf(false);
        setSourceLang(art.sourceLang);
        setTargetLang(art.targetLang);
        if (art.meta.format === "pdf" && isTauriRuntime() && !art.jobId.startsWith("demo-")) {
          setReaderView("pdf");
          setLayoutMode("translated_only");
        } else {
          setReaderView("spread");
          setLayoutMode("top_bottom");
        }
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

  // Auto-open decoupled PDF reader immediately when `doc:parsed` arrives (O(1) TTFR!)
  useEffect(() => {
    if (!streamingArtifact) return;
    setSelectedMeta(streamingArtifact.meta);
    setPreviewOriginalPdf(false);
    if (
      streamingArtifact.meta.format === "pdf" &&
      isTauriRuntime() &&
      !streamingArtifact.jobId.startsWith("demo-")
    ) {
      setReaderView("pdf");
      setLayoutMode("translated_only");
    } else {
      setReaderView("spread");
      setLayoutMode("top_bottom");
    }
  }, [streamingArtifact?.jobId]);

  // Only invoke Rust composePreview when falling back to non-overlay legacy PDF rendering.
  // Decoupled Dual-Layer overlay renders all 4 layouts in <1ms without re-encoding PDF!
  useEffect(() => {
    if (!artifact || !canRenderNativePdf || usesDecoupledOverlay) {
      setComposed(null);
      return;
    }
    let cancelled = false;
    setComposing(true);
    setError(null);
    void composePreview({
      jobId: artifact.jobId,
      layoutMode,
      order,
    })
      .then((res) => {
        if (!cancelled) setComposed(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setComposing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [artifact, canRenderNativePdf, usesDecoupledOverlay, layoutMode, order]);

  const pageToc = useMemo(() => {
    if (!activeArtifact) return [];
    const seen = new Map<number, string>();
    for (const seg of activeArtifact.segments) {
      if (!seen.has(seg.pageIndex)) {
        seen.set(seg.pageIndex, seg.targetText || seg.sourceText);
      }
    }
    const entries = Array.from(seen.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([pageIndex, title]) => ({ pageIndex, title }));
    if (entries.length === 0 && pdfPageCount > 0) {
      return Array.from({ length: pdfPageCount }, (_, i) => ({
        pageIndex: i,
        title: `第 ${i + 1} 页`,
      }));
    }
    return entries;
  }, [activeArtifact, pdfPageCount]);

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
    setStartingHint(null);
    setError(null);
    try {
      let preExtractedSegments: DocumentTranslateRequest["preExtractedSegments"];
      if (
        displayMeta.format === "pdf" &&
        isTauriRuntime() &&
        !displayMeta.filePath.startsWith("demo://")
      ) {
        setStartingHint("正在用 pdf.js 解析版面与坐标...");
        try {
          const { extractPdfLayoutSegments } = await import("@/lib/pdfLayoutExtractor");
          const extracted = await extractPdfLayoutSegments(displayMeta.filePath);
          if (extracted.length > 0) {
            preExtractedSegments = extracted;
          }
        } catch {
          // Gracefully fall back to Rust built-in PDF segment extractor
        }
      }
      setStartingHint("正在启动翻译任务...");
      await onStartJob(
        {
          filePath: displayMeta.filePath,
          sourceLang,
          targetLang,
          provider: config.activeProvider,
          useBabeldocForPdf: false,
          translateImages: true,
          preExtractedSegments,
        },
        displayMeta
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
      setStartingHint(null);
    }
  }

  async function handleExport() {
    if (!artifact) return;
    setExporting(true);
    setError(null);
    try {
      const res = await exportComposedDocument(artifact, layoutMode, order);
      if (res) {
        if (isIosRuntime() && res.destinationPath) {
          const opened = await openExportedFile(res.destinationPath);
          onToast(
            opened
              ? `已导出到「文件」App（${formatBytes(res.byteSize)}）`
              : `已保存到「文件 · Folio Translate」（${formatBytes(res.byteSize)}）`
          );
        } else {
          onToast(`已导出（${formatBytes(res.byteSize)}）`);
        }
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
    setComposed(null);
    setPreviewOriginalPdf(false);
    setError(null);
  }

  const providerLabel = getProviderLabel(config.activeProvider, config.credentials.customLabel);

  // ==================== FULL-SCREEN ORIGINAL PDF PREVIEW (BEFORE TRANSLATING) ====================
  if (previewOriginalPdf && displayMeta && displayMeta.format === "pdf") {
    return (
      <div className="m3-enter flex h-full flex-col bg-[var(--m3-surface)]">
        <header className="m3-safe-top shrink-0 border-b border-[var(--m3-outline-variant)]/45 bg-[var(--m3-surface)]">
          <div className="flex h-14 items-center gap-2 px-2">
            <button
              type="button"
              onClick={() => setPreviewOriginalPdf(false)}
              aria-label="返回"
              className="m3-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="m3-editorial-title truncate text-[16px] font-semibold text-[var(--m3-on-surface)]">
                {displayMeta.fileName}
              </div>
              <div className="text-[11px] text-[var(--m3-on-surface-variant)]">
                原版 PDF 预览 · {displayMeta.pageCount} 页
              </div>
            </div>
            <button
              type="button"
              disabled={starting}
              onClick={() => {
                setPreviewOriginalPdf(false);
                void handleStart();
              }}
              className="m3-press mr-2 inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-primary)] px-3.5 text-[12.5px] font-medium text-[var(--m3-on-primary)] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              开始翻译
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--m3-on-surface-variant)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--m3-primary)]" />
                正在加载 PDF 渲染引擎...
              </div>
            }
          >
            <PdfPreview previewPath={displayMeta.filePath} compact />
          </Suspense>
        </div>
      </div>
    );
  }

  // ==================== FULL-SCREEN EDITORIAL M3 / iOS READER ====================
  if (activeArtifact) {
    const showingNativePdf = canRenderNativePdf && readerView === "pdf";
    return (
      <div className="m3-enter flex h-full flex-col bg-[var(--m3-surface)]">
        <header className="m3-safe-top shrink-0 border-b border-[var(--m3-outline-variant)]/45 bg-[var(--m3-surface)]">
          <div className="flex h-14 items-center gap-2 px-2">
            <button
              type="button"
              onClick={handleBackToHome}
              aria-label="返回"
              className="m3-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="m3-editorial-title truncate text-[16.5px] font-semibold text-[var(--m3-on-surface)]">
                {activeArtifact.meta.fileName}
              </div>
              <div className="text-[11px] text-[var(--m3-on-surface-variant)] tabular-nums">
                {isStreaming
                  ? `流式阅读中 · ${Math.round(focusedJob?.progress.percent ?? 0)}%`
                  : `${MOBILE_LAYOUTS.find((l) => l.id === layoutMode)?.label} · ${activeArtifact.totalSegments} 段`}
              </div>
            </div>
            {isStreaming ? (
              <button
                type="button"
                onClick={() => focusedJob && void onCancelJob(focusedJob.jobId)}
                className="m3-press mr-2 inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-error-container)] px-3.5 text-[12px] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
              >
                停止
              </button>
            ) : (
              <button
                type="button"
                disabled={exporting || composing}
                onClick={() => void handleExport()}
                className="m3-press mr-2 inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-3.5 text-[12.5px] font-medium text-[var(--m3-on-primary)] disabled:opacity-50 cursor-pointer"
              >
                {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                导出
              </button>
            )}
          </div>

          {canRenderNativePdf && (
            <div className="flex items-center gap-2 px-3 pb-2">
              <div className="grid flex-1 grid-cols-2 rounded-full bg-[var(--m3-surface-container-low)] p-0.5 text-[12px] font-medium">
                <button
                  type="button"
                  onClick={() => setReaderView("pdf")}
                  className={cn(
                    "h-8 rounded-full transition-colors cursor-pointer",
                    readerView === "pdf"
                      ? "bg-[var(--m3-secondary-container)] font-semibold text-[var(--m3-on-secondary-container)]"
                      : "text-[var(--m3-on-surface-variant)]"
                  )}
                >
                  原版 PDF 渲染
                </button>
                <button
                  type="button"
                  onClick={() => setReaderView("spread")}
                  className={cn(
                    "h-8 rounded-full transition-colors cursor-pointer",
                    readerView === "spread"
                      ? "bg-[var(--m3-secondary-container)] font-semibold text-[var(--m3-on-secondary-container)]"
                      : "text-[var(--m3-on-surface-variant)]"
                  )}
                >
                  逐段双语精读
                </button>
              </div>
            </div>
          )}
        </header>

        {showingNativePdf ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            {usesDecoupledOverlay ? (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--m3-on-surface-variant)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--m3-primary)]" />
                    正在加载双层 PDF 引擎...
                  </div>
                }
              >
                <PdfOverlayPreview
                  artifact={activeArtifact}
                  layoutMode={layoutMode}
                  order={order}
                  streaming={isStreaming}
                  streamingPercent={focusedJob?.progress.percent}
                  compact
                  jumpToPage={jumpToPage}
                  onPageCountChange={setPdfPageCount}
                  onVisiblePageChange={(pageIdx) => {
                    if (isStreaming) {
                      void prioritizeDocumentPage(activeArtifact.jobId, pageIdx);
                    }
                  }}
                  onCopyText={(msg) => onToast(msg)}
                />
              </Suspense>
            ) : composing && !composed ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--m3-on-surface-variant)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--m3-primary)]" />
                正在合成原版 PDF 排版...
              </div>
            ) : composed ? (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--m3-on-surface-variant)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--m3-primary)]" />
                    正在加载 PDF 渲染引擎...
                  </div>
                }
              >
                <PdfPreview
                  previewPath={composed.previewPath}
                  compact
                  jumpToPage={jumpToPage}
                  onPageCountChange={setPdfPageCount}
                />
              </Suspense>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-[var(--m3-on-surface-variant)]">
                <span>{error ?? "未能生成 PDF 预览"}</span>
                <button
                  type="button"
                  onClick={() => setReaderView("spread")}
                  className="rounded-full bg-[var(--m3-secondary-container)] px-4 py-2 text-xs font-medium text-[var(--m3-on-secondary-container)] cursor-pointer"
                >
                  切换为逐段双语精读
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-6">
            <BilingualSpreadView
              artifact={activeArtifact}
              layoutMode={layoutMode}
              order={order}
              fontScale={fontScale}
              onCopySegment={(msg) => onToast(msg)}
            />
          </div>
        )}

        <div className="m3-safe-bottom shrink-0 border-t border-[var(--m3-outline-variant)]/45 bg-[var(--m3-surface-container)]">
          <div className="grid h-16 grid-cols-4 items-center px-2">
            <button
              type="button"
              onClick={() => setReaderSheet("layout")}
              className="m3-press flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] active:text-[var(--m3-primary)] cursor-pointer"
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
              className="m3-press flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] disabled:opacity-40 cursor-pointer"
            >
              <ArrowUpDown className="h-5 w-5" />
              换顺序
            </button>
            {showingNativePdf ? (
              <button
                type="button"
                onClick={() => setReaderView("spread")}
                className="m3-press flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
              >
                <BookOpen className="h-5 w-5" />
                逐段精读
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const next: ReaderFontScale =
                    fontScale === "normal" ? "comfortable" : fontScale === "comfortable" ? "large" : "normal";
                  setFontScale(next);
                  onToast(`字号：${next === "normal" ? "标准" : next === "comfortable" ? "舒适" : "大字"}`);
                }}
                className="m3-press flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
              >
                <BookOpen className="h-5 w-5" />
                字号
              </button>
            )}
            <button
              type="button"
              onClick={() => setReaderSheet("toc")}
              className="m3-press flex h-full flex-col items-center justify-center gap-1 text-[12px] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
            >
              <List className="h-5 w-5" />
              目录 ({pageToc.length})
            </button>
          </div>
        </div>

        {readerSheet && (
          <div
            className="m3-scrim-enter fixed inset-0 z-50 flex items-end bg-black/45"
            onClick={() => setReaderSheet(null)}
          >
            <div
              className="m3-sheet-enter m3-sheet-shadow m3-safe-bottom max-h-[74dvh] w-full overflow-y-auto rounded-t-[28px] bg-[var(--m3-surface-container-low)] px-4 pb-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-center pt-4 pb-3">
                <span className="h-1 w-8 rounded-full bg-[var(--m3-outline)]/40" />
              </div>
              <div className="m3-editorial-title px-2 pb-3 text-[20px] font-semibold text-[var(--m3-on-surface)]">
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
                          "m3-press flex min-h-[60px] w-full items-center justify-between rounded-2xl px-4 py-3 text-left cursor-pointer",
                          active
                            ? "bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]"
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
                        if (showingNativePdf) {
                          setJumpToPage({ pageIndex: p.pageIndex, seq: Date.now() });
                        } else {
                          const el = document.getElementById(`folio-page-${p.pageIndex}`);
                          el?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                      }}
                      className="m3-press flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-[var(--m3-surface-container-lowest)] px-4 py-2.5 text-left text-[14px] text-[var(--m3-on-surface)] cursor-pointer"
                    >
                      <span className="shrink-0 rounded-lg bg-[var(--m3-primary-container)] px-2 py-0.5 font-mono text-[12px] font-semibold text-[var(--m3-on-primary-container)] tabular-nums">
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

  // ==================== DOCUMENT CONFIRM / TRANSLATING VIEW ====================
  if (displayMeta) {
    const progress = focusedJob && !focusedJob.error ? focusedJob.progress : null;
    return (
      <div className="m3-enter flex h-full flex-col bg-[var(--m3-surface)]">
        <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
          <div className="flex h-16 items-center gap-2 px-2">
            <button
              type="button"
              onClick={handleBackToHome}
              aria-label="返回"
              className="m3-press flex h-12 w-12 items-center justify-center rounded-full text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <span className="m3-editorial-title text-[21px] font-semibold text-[var(--m3-on-surface)]">
              确认文档翻译
            </span>
          </div>
        </header>

        <div className="flex flex-1 flex-col justify-between overflow-y-auto px-4 pt-2 pb-6">
          <div className="space-y-4">
            <div className="m3-folio-card rounded-[24px] p-5">
              <div className="flex items-start gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]">
                  <FileText className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="m3-editorial-title text-[17px] leading-snug font-semibold break-all text-[var(--m3-on-surface)]">
                    {displayMeta.fileName}
                  </div>
                  <div className="mt-1 font-mono text-[12px] text-[var(--m3-on-surface-variant)] tabular-nums">
                    {displayMeta.format.toUpperCase()} · {formatBytes(displayMeta.sizeBytes)} ·{" "}
                    {displayMeta.pageCount}P / {displayMeta.segmentEstimate} 段
                  </div>
                </div>
              </div>

              <div className="mt-5 grid h-[52px] grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-full bg-[var(--m3-surface-container-low)] px-2">
                <button
                  type="button"
                  disabled={Boolean(focusedJob)}
                  onClick={() => setLangPicker("source")}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
                >
                  <span className="h-2 w-2 rounded-full bg-[var(--m3-vermilion)]" />
                  <span className="truncate">{getLanguageLabel(sourceLang)}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(focusedJob)}
                  onClick={handleSwapLang}
                  aria-label="互换语言"
                  className="m3-press flex h-10 w-10 items-center justify-center rounded-full bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface-variant)] cursor-pointer"
                >
                  <ArrowLeftRight
                    className="h-4 w-4 transition-transform duration-200"
                    style={{
                      transform: `rotate(${swapTurns * 180}deg)`,
                      transitionTimingFunction: "var(--m3-ease-out)",
                    }}
                  />
                </button>
                <button
                  type="button"
                  disabled={Boolean(focusedJob)}
                  onClick={() => setLangPicker("target")}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-[var(--m3-primary)] cursor-pointer"
                >
                  <span className="h-2 w-2 rounded-full bg-[var(--m3-primary)]" />
                  <span className="truncate">{getLanguageLabel(targetLang)}</span>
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
                  <span className="font-mono text-[13.5px] font-semibold text-[var(--m3-primary)] tabular-nums">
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

              <div className="pt-4 space-y-2.5">
                {progress ? (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={handleBackToHome}
                      className="m3-press h-12 rounded-full border border-[var(--m3-outline)] text-[14px] font-medium text-[var(--m3-primary)] cursor-pointer"
                    >
                      后台继续
                    </button>
                    <button
                      type="button"
                      onClick={() => focusedJob && void onCancelJob(focusedJob.jobId)}
                      className="m3-press h-12 rounded-full bg-[var(--m3-error-container)] text-[14px] font-medium text-[var(--m3-on-error-container)] cursor-pointer"
                    >
                      取消任务
                    </button>
                  </div>
                ) : (
                  <>
                    {displayMeta.format === "pdf" &&
                      isTauriRuntime() &&
                      !displayMeta.filePath.startsWith("demo://") && (
                        <button
                          type="button"
                          disabled={starting}
                          onClick={() => setPreviewOriginalPdf(true)}
                          className="m3-press flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-low)] text-[13.5px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
                        >
                          <Eye className="h-4 w-4 text-[var(--m3-primary)]" />
                          先预览原版 PDF
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={starting}
                      onClick={() => void handleStart()}
                      className="m3-press flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[var(--m3-primary)] text-[15px] font-medium text-[var(--m3-on-primary)] cursor-pointer"
                    >
                      {starting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
                      {startingHint ?? "开始翻译并阅读"}
                    </button>
                  </>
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

  // ==================== PRIMARY HOME: EDITORIAL MATERIAL 3 DOCUMENT STUDIO ====================
  return (
    <div className="relative flex h-full flex-col bg-[var(--m3-surface)]">
      {/* M3 Top App Bar (64dp + safe cutout inset) */}
      <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
        <div className="flex min-h-[60px] items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-2.5">
            <FolioSealMark className="h-8 w-8 shrink-0" />
            <span className="m3-editorial-title text-[1.4rem] leading-none font-semibold text-[var(--m3-on-surface)]">
              Folio
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="m3-press inline-flex min-h-[34px] max-w-[160px] items-center gap-1.5 rounded-full border border-[var(--m3-outline-variant)]/80 bg-[var(--m3-surface-container-lowest)] px-3 py-1 text-[0.75rem] font-medium text-[var(--m3-on-surface)] cursor-pointer"
          >
            <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{providerLabel}</span>
          </button>
        </div>
      </header>

      {/* Balanced 20:9 Scrollable Canvas */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-1 pb-24">
        {/* Signature Bilingual Language Bar */}
        <div className="m3-stagger-1 grid min-h-[50px] grid-cols-[1fr_auto_1fr] items-center rounded-full border border-[var(--m3-outline-variant)]/50 bg-[var(--m3-surface-container-low)] p-1.5">
          <button
            type="button"
            onClick={() => setLangPicker("source")}
            className="m3-press flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-2 text-[0.875rem] font-medium text-[var(--m3-on-surface)] cursor-pointer"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-vermilion)]" />
            <span className="truncate">{getLanguageLabel(sourceLang)}</span>
          </button>

          <button
            type="button"
            onClick={handleSwapLang}
            aria-label="互换语言"
            className="m3-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface-variant)] shadow-2xs cursor-pointer"
          >
            <ArrowLeftRight
              className="h-4 w-4 transition-transform duration-200"
              style={{
                transform: `rotate(${swapTurns * 180}deg)`,
                transitionTimingFunction: "var(--m3-ease-out)",
              }}
            />
          </button>

          <button
            type="button"
            onClick={() => setLangPicker("target")}
            className="m3-press flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-2 text-[0.875rem] font-semibold text-[var(--m3-primary)] cursor-pointer"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-primary)]" />
            <span className="truncate">{getLanguageLabel(targetLang)}</span>
          </button>
        </div>

        {/* HERO MOMENT: Interactive Tactile Archival Folio Specimen Card */}
        <section className="m3-stagger-2 m3-folio-card rounded-[24px] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-[var(--m3-on-surface-variant)]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--m3-vermilion)]" />
                <span>一译四排</span>
              </div>
              <h1 className="m3-editorial-title mt-1.5 text-[1.28rem] leading-[1.3] font-semibold text-[var(--m3-on-surface)]">
                原版保留，
                <br />
                双语对照
              </h1>
              <p className="mt-1 text-[0.75rem] leading-snug text-[var(--m3-on-surface-variant)]">
                一次翻译，切排不重扣
              </p>
            </div>

            <FolioSpecimenVisual mode={specimenMode} />
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--m3-outline-variant)]/45 pt-3">
            <div className="flex flex-wrap gap-1.5">
              {SPECIMEN_TABS.map((t) => {
                const active = specimenMode === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSpecimenMode(t.id)}
                    className={cn(
                      "m3-press min-h-[28px] rounded-full px-2.5 py-1 text-[0.72rem] font-medium whitespace-nowrap cursor-pointer",
                      active
                        ? "bg-[var(--m3-primary)] text-[var(--m3-on-primary)]"
                        : "bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => void handlePick("demo://Folio-Architecture-Paper.md")}
              className="m3-press inline-flex min-h-[28px] items-center gap-1 text-[0.75rem] font-semibold whitespace-nowrap text-[var(--m3-primary)] cursor-pointer"
            >
              试读
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>

        {/* Active Background Jobs (when running) */}
        {activeJobs.length > 0 && (
          <section className="space-y-2">
            <div className="px-1 text-[12.5px] font-medium text-[var(--m3-on-surface-variant)]">
              正在翻译 ({activeJobs.length})
            </div>
            {activeJobs.map((job) => (
              <button
                key={job.jobId}
                type="button"
                onClick={() => onFocusJob(job.jobId)}
                className="m3-press w-full rounded-[20px] bg-[var(--m3-primary-container)]/55 p-4 text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[14.5px] font-medium text-[var(--m3-on-surface)]">
                    {job.meta.fileName}
                  </span>
                  <span className="shrink-0 font-mono text-[13px] font-semibold text-[var(--m3-primary)] tabular-nums">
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

        {/* Asymmetric Editorial Format Bento (zero orphan lines, scales cleanly with font size) */}
        <section className="m3-stagger-3 space-y-2.5">
          <div className="px-1 text-[0.78rem] font-medium text-[var(--m3-on-surface-variant)]">
            导入文档
          </div>

          <button
            type="button"
            onClick={() => void handlePick()}
            className="m3-press flex w-full items-center gap-3.5 rounded-[20px] bg-[var(--m3-surface-container-low)] px-4 py-3.5 text-left active:bg-[var(--m3-surface-container-high)] cursor-pointer"
          >
            <PdfArtIcon className="h-10 w-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[0.95rem] font-semibold text-[var(--m3-on-surface)]">
                PDF 论文与文档
              </div>
              <div className="mt-0.5 text-[0.78rem] leading-snug text-[var(--m3-on-surface-variant)]">
                保留公式、图表与多栏版式
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-[var(--m3-on-surface-variant)]/60" />
          </button>

          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => void handlePick()}
              className="m3-press flex flex-col items-start rounded-[18px] bg-[var(--m3-surface-container-low)] p-3.5 text-left active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <WordArtIcon className="h-8 w-8 shrink-0" />
              <span className="mt-2.5 text-[0.875rem] font-semibold text-[var(--m3-on-surface)]">
                Word
              </span>
              <span className="mt-0.5 text-[0.7rem] text-[var(--m3-on-surface-variant)]">
                文档对照
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handlePick()}
              className="m3-press flex flex-col items-start rounded-[18px] bg-[var(--m3-surface-container-low)] p-3.5 text-left active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <SlidesArtIcon className="h-8 w-8 shrink-0" />
              <span className="mt-2.5 text-[0.875rem] font-semibold text-[var(--m3-on-surface)]">
                PPT
              </span>
              <span className="mt-0.5 text-[0.7rem] text-[var(--m3-on-surface-variant)]">
                逐页对照
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handlePickPhotoDoc()}
              className="m3-press flex flex-col items-start rounded-[18px] bg-[var(--m3-surface-container-low)] p-3.5 text-left active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <ScanArtIcon className="h-8 w-8 shrink-0" />
              <span className="mt-2.5 text-[0.875rem] font-semibold text-[var(--m3-on-surface)]">
                相册图
              </span>
              <span className="mt-0.5 text-[0.7rem] text-[var(--m3-on-surface-variant)]">
                识字翻译
              </span>
            </button>
          </div>
        </section>

        {/* Recent Translated Documents Bookshelf */}
        <section className="m3-stagger-4 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[0.78rem] font-medium text-[var(--m3-on-surface-variant)]">
              {recentDocs.length > 0 ? "最近书架" : "书架"}
            </span>
            {recentDocs.length > 0 && (
              <span className="font-mono text-[0.72rem] text-[var(--m3-on-surface-variant)] tabular-nums">
                {recentDocs.length} 册
              </span>
            )}
          </div>

          {recentDocs.length > 0 ? (
            <div className="divide-y divide-[var(--m3-outline-variant)]/40 overflow-hidden rounded-[20px] bg-[var(--m3-surface-container-low)]">
              {recentDocs.slice(0, 6).map((doc, idx) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onOpenRecentDoc(doc)}
                  className="m3-press flex min-h-[68px] w-full items-center gap-3.5 px-4 py-3 text-left active:bg-[var(--m3-surface-container-high)] cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-[var(--m3-surface-container-lowest)] font-mono text-[10px] font-bold text-[var(--m3-primary)] uppercase shadow-2xs">
                    <span>{doc.format}</span>
                    <span className="text-[8.5px] text-[var(--m3-on-surface-variant)]/60">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="m3-editorial-title truncate text-[0.95rem] font-semibold text-[var(--m3-on-surface)]">
                      {doc.fileName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[0.72rem] text-[var(--m3-on-surface-variant)] tabular-nums">
                      <span>
                        {getLanguageLabel(doc.sourceLang)} → {getLanguageLabel(doc.targetLang)}
                      </span>
                      <span>· {doc.totalSegments} 段</span>
                      <span className="inline-flex items-center gap-0.5">
                        · <Clock className="h-3 w-3" /> {formatRelativeTime(doc.createdAt)}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[var(--m3-on-surface-variant)]/55" />
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handlePick("demo://Folio-Architecture-Paper.md")}
              className="m3-press flex w-full items-center gap-3.5 rounded-[20px] border border-dashed border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-low)]/60 px-4 py-3.5 text-left cursor-pointer"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--m3-surface-container-lowest)] font-mono text-[12px] font-bold text-[var(--m3-primary)]">
                01
              </span>
              <div className="min-w-0 flex-1">
                <div className="m3-editorial-title truncate text-[0.95rem] font-semibold text-[var(--m3-on-surface)]">
                  示例论文 · Architecture Paper
                </div>
                <div className="mt-0.5 text-[0.75rem] leading-snug text-[var(--m3-on-surface-variant)]">
                  点此体验双语对照与排版导出
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[var(--m3-primary)]" />
            </button>
          )}
        </section>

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
        className="m3-fab-shadow m3-press absolute right-4 bottom-4 z-20 inline-flex h-14 items-center gap-2.5 rounded-[16px] bg-[var(--m3-primary)] px-5 text-[14.5px] font-semibold text-[var(--m3-on-primary)] cursor-pointer"
      >
        <FolderPlus className="h-5 w-5" strokeWidth={2} />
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
