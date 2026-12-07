import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronDown,
  Database,
  Download,
  FileUp,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AppConfig,
  BilingualDocumentArtifact,
  BilingualOrder,
  ComposedOutput,
  DocumentMeta,
  DocumentTranslateRequest,
  JobProgressEvent,
  LayoutMode,
} from "@/types/ipc";
import {
  composePreview,
  exportComposedDocument,
  getDocumentArtifact,
  inspectDocument,
  isMobileRuntime,
  isTauriRuntime,
  pickDocumentFile,
  pickImageFile,
  prioritizeDocumentPage,
} from "@/lib/ipc";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { DocumentHistoryEntry } from "@/lib/history";
import type { ActiveDocumentJob } from "@/lib/jobs";
import type { AppTheme } from "@/lib/theme";
import { ThemeUploadGraphic } from "@/components/ui/RetroGraphics";
import {
  cn,
  formatBytes,
  getActiveModelName,
  getProviderLabel,
  LANGUAGES,
  TARGET_LANGUAGES,
} from "@/lib/utils";
import { Button } from "@/components/ui/primitives";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import {
  BilingualSpreadView,
  type ReaderFontScale,
} from "@/components/preview/BilingualSpreadView";

const PdfPreview = lazy(() =>
  import("@/components/preview/PdfPreview").then((m) => ({ default: m.PdfPreview }))
);
const PdfOverlayPreview = lazy(() =>
  import("@/components/preview/PdfOverlayPreview").then((m) => ({ default: m.PdfOverlayPreview }))
);
const DocxPreview = lazy(() =>
  import("@/components/preview/DocxPreview").then((m) => ({ default: m.DocxPreview }))
);
const PptxPreview = lazy(() =>
  import("@/components/preview/PptxPreview").then((m) => ({ default: m.PptxPreview }))
);

function LayoutWireframe({ mode, order }: { mode: LayoutMode; order: BilingualOrder }) {
  const targetFirst = order === "target_first";
  const firstFill = targetFirst ? "var(--color-lapis-tint)" : "var(--color-vermilion-tint)";
  const firstStroke = targetFirst ? "var(--color-lapis)" : "var(--color-vermilion-solid)";
  const secondFill = targetFirst ? "var(--color-vermilion-tint)" : "var(--color-lapis-tint)";
  const secondStroke = targetFirst ? "var(--color-vermilion-solid)" : "var(--color-lapis)";

  if (mode === "translated_only") {
    return (
      <svg width="40" height="30" viewBox="0 0 40 30" fill="none" className="shrink-0">
        <rect x="0.75" y="0.75" width="38.5" height="28.5" rx="1.5" fill="var(--color-lapis-tint)" stroke="var(--color-lapis)" strokeWidth="1.4" />
        <path d="M7 8.5h26M7 13.5h26M7 18.5h21M7 23.5h15" stroke="var(--color-lapis)" strokeWidth="1.5" />
      </svg>
    );
  }
  if (mode === "side_by_side") {
    return (
      <svg width="40" height="30" viewBox="0 0 40 30" fill="none" className="shrink-0">
        <rect x="0.75" y="0.75" width="18" height="28.5" rx="1.5" fill={firstFill} stroke={firstStroke} strokeWidth="1.4" />
        <path d="M4.5 8.5h10.5M4.5 13.5h10.5M4.5 18.5h7.5" stroke={firstStroke} strokeWidth="1.5" />
        <rect x="21.25" y="0.75" width="18" height="28.5" rx="1.5" fill={secondFill} stroke={secondStroke} strokeWidth="1.4" />
        <path d="M25 8.5h10.5M25 13.5h10.5M25 18.5h7.5" stroke={secondStroke} strokeWidth="1.5" />
      </svg>
    );
  }
  if (mode === "top_bottom") {
    return (
      <svg width="40" height="30" viewBox="0 0 40 30" fill="none" className="shrink-0">
        <rect x="0.75" y="0.75" width="38.5" height="12.5" rx="1.5" fill={firstFill} stroke={firstStroke} strokeWidth="1.4" />
        <path d="M6 5.5h28M6 9.5h18" stroke={firstStroke} strokeWidth="1.5" />
        <rect x="0.75" y="16.75" width="38.5" height="12.5" rx="1.5" fill={secondFill} stroke={secondStroke} strokeWidth="1.4" />
        <path d="M6 21.5h28M6 25.5h20" stroke={secondStroke} strokeWidth="1.5" />
      </svg>
    );
  }
  return (
    <svg width="40" height="30" viewBox="0 0 40 30" fill="none" className="shrink-0">
      <rect x="1.5" y="2.5" width="21" height="23" rx="1.5" fill={firstFill} stroke={firstStroke} strokeWidth="1.4" />
      <path d="M5.5 9.5h12M5.5 14.5h9" stroke={firstStroke} strokeWidth="1.5" />
      <rect x="17.5" y="5.5" width="21" height="23" rx="1.5" fill={secondFill} stroke={secondStroke} strokeWidth="1.4" />
      <path d="M21.5 12.5h13M21.5 17.5h13M21.5 22.5h8" stroke={secondStroke} strokeWidth="1.5" />
    </svg>
  );
}

const LAYOUT_CARDS: {
  id: LayoutMode;
  title: string;
  desc: string;
}[] = [
  { id: "translated_only", title: "仅译文", desc: "单语阅读" },
  { id: "side_by_side", title: "左右对照", desc: "双栏并排" },
  { id: "top_bottom", title: "上下对照", desc: "逐段交错" },
  { id: "alternating_pages", title: "交替页排", desc: "一页原一页译" },
];

const SUPPORTED_FORMATS = [
  {
    code: "PDF",
    name: "PDF",
    detail: "公式与多栏",
    swatch: "bg-vermilion-solid",
  },
  {
    code: "Word",
    name: "Word",
    detail: "样式与表格",
    swatch: "bg-lapis",
  },
  {
    code: "PPT",
    name: "PPT",
    detail: "逐页幻灯片",
    swatch: "bg-ochre-solid",
  },
  {
    code: "Markdown",
    name: "Markdown",
    detail: "代码与表格",
    swatch: "bg-verdigris-solid",
  },
  {
    code: "Image",
    name: "图片",
    detail: "离线识字译",
    swatch: "bg-lapis",
  },
];


export function DocumentWorkbench({
  config,
  providerConnected,
  onOpenSettings,
  onStepChange,
  focusedJob = null,
  streamingArtifact = null,
  onStartJob,
  onCancelJob,
  onClearFocusedJob,
  completedOpenRequest,
  reopenRequest,
  resetSeq = 0,
  theme = "liquid-glass",
}: {
  config: AppConfig;
  providerConnected: boolean;
  onOpenSettings: () => void;
  onStepChange?: (step: 1 | 2 | 3) => void;
  focusedJob?: ActiveDocumentJob | null;
  streamingArtifact?: BilingualDocumentArtifact | null;
  onStartJob: (req: DocumentTranslateRequest, meta: DocumentMeta) => Promise<ActiveDocumentJob>;
  onCancelJob: (jobId: string) => Promise<void>;
  onClearFocusedJob?: () => void;
  completedOpenRequest?: { artifact: BilingualDocumentArtifact; seq: number } | null;
  reopenRequest?: { entry: DocumentHistoryEntry; seq: number } | null;
  resetSeq?: number;
  theme?: AppTheme;
}) {
  const [sourceLang, setSourceLang] = useState(config.defaultSourceLang);
  const [targetLang, setTargetLang] = useState(config.defaultTargetLang);
  const [translateImages, setTranslateImages] = useState(true);

  const [selectedMeta, setSelectedMeta] = useState<DocumentMeta | null>(null);
  const [startingProgress, setStartingProgress] = useState<JobProgressEvent | null>(null);
  const [artifact, setArtifact] = useState<BilingualDocumentArtifact | null>(null);

  const isNarrowViewport =
    typeof window !== "undefined" ? window.innerWidth < 768 : isMobileRuntime();

  const [layoutMode, setLayoutMode] = useState<LayoutMode>(
    isNarrowViewport ? "top_bottom" : "side_by_side"
  );
  const [order, setOrder] = useState<BilingualOrder>("source_first");
  const [swapTurns, setSwapTurns] = useState(0);
  const [langSwapTurns, setLangSwapTurns] = useState(0);
  const [fontScale, setFontScale] = useState<ReaderFontScale>("comfortable");
  const [composed, setComposed] = useState<ComposedOutput | null>(null);
  const [composing, setComposing] = useState(false);
  const [previewEngine, setPreviewEngine] = useState<"native" | "spread">(
    isNarrowViewport ? "spread" : "native"
  );
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [composerCollapsed, setComposerCollapsed] = useState(isNarrowViewport);
  const [composerWidth, setComposerWidth] = useState(296);
  const [isResizingComposer, setIsResizingComposer] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const readerScrollRef = useRef<HTMLDivElement | null>(null);

  const activeJobId = focusedJob?.jobId ?? null;
  const activeArtifact = artifact ?? streamingArtifact;
  const isStreaming = Boolean(!artifact && streamingArtifact);
  const progress = startingProgress ?? (focusedJob && !focusedJob.error ? focusedJob.progress : null);
  const displayMeta = focusedJob?.meta ?? selectedMeta;

  function showFeedback(msg: string) {
    setToast(msg);
  }

  const currentStep: 1 | 2 | 3 = activeArtifact ? 3 : displayMeta ? 2 : 1;

  useEffect(() => {
    onStepChange?.(currentStep);
  }, [currentStep, onStepChange]);

  // Sync workbench view when user clicks a running/errored background job in sidebar
  useEffect(() => {
    if (!focusedJob) return;
    setSelectedMeta(focusedJob.meta);
    setSourceLang(focusedJob.sourceLang);
    setTargetLang(focusedJob.targetLang);
    setArtifact(null);
    setComposed(null);
    setStartingProgress(null);
    setError(focusedJob.error ?? null);
    setPreviewEngine(focusedJob.meta.format === "md" || !isTauriRuntime() ? "spread" : "native");
  }, [focusedJob?.jobId, focusedJob?.error]);

  // Open freshly completed artifact (auto-open when watching, or clicked from background toast)
  useEffect(() => {
    if (!completedOpenRequest) return;
    const { artifact: art } = completedOpenRequest;
    setSelectedMeta(art.meta);
    setArtifact(art);
    setSourceLang(art.sourceLang);
    setTargetLang(art.targetLang);
    setStartingProgress(null);
    setError(null);
    setPreviewEngine(art.meta.format === "md" || !isTauriRuntime() ? "spread" : "native");
  }, [completedOpenRequest]);

  // Reset to Step 1 when clicking "+ 新建" in the sidebar (NEVER cancels running background jobs)
  useEffect(() => {
    if (resetSeq === 0) return;
    handleReset();
  }, [resetSeq]);

  // Restore document from History panel
  useEffect(() => {
    if (!reopenRequest) return;
    let cancelled = false;
    const { entry } = reopenRequest;
    setError(null);
    setStartingProgress(null);
    void getDocumentArtifact(entry.jobId).then((art) => {
      if (cancelled) return;
      if (art) {
        setSelectedMeta(art.meta);
        setArtifact(art);
        setSourceLang(art.sourceLang);
        setTargetLang(art.targetLang);
        setPreviewEngine(art.meta.format === "md" || !isTauriRuntime() ? "spread" : "native");
        showFeedback(`已恢复「${art.meta.fileName}」的排版预览`);
      } else {
        setSourceLang(entry.sourceLang);
        setTargetLang(entry.targetLang);
        void handlePickFile(entry.filePath);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reopenRequest]);

  useEffect(() => {
    if (!progress) {
      setElapsedSec(0);
      return;
    }
    const startedAt = focusedJob?.startedAt ?? Date.now();
    setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusedJob?.jobId, focusedJob?.startedAt, Boolean(progress)]);

  const usesDecoupledPdfOverlay =
    Boolean(activeArtifact) &&
    activeArtifact?.meta.format === "pdf" &&
    !activeArtifact.translatedMonoPath &&
    isTauriRuntime() &&
    !activeArtifact.jobId.startsWith("demo-") &&
    Boolean(activeArtifact.segments.some((s) => Array.isArray(s.bbox) && s.bbox.length === 4));

  useEffect(() => {
    if (!artifact || usesDecoupledPdfOverlay) {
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
  }, [artifact, usesDecoupledPdfOverlay, layoutMode, order]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Scroll-spy for Step 3 page directory
  useEffect(() => {
    if (!artifact || currentStep !== 3) return;
    const root = readerScrollRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[id^='folio-page-']"));
    if (nodes.length === 0) return;

    setActivePageIndex(0);
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length > 0) {
          const idx = Number(visible[0].target.id.replace("folio-page-", ""));
          if (!Number.isNaN(idx)) setActivePageIndex(idx);
        }
      },
      { root, rootMargin: "-10% 0px -55% 0px", threshold: [0.1, 0.35, 0.65] }
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [artifact, currentStep, layoutMode, order]);

  // Keyboard shortcuts in Step 3: 1-4 switch layout, S swaps order
  useEffect(() => {
    if (currentStep !== 3 || !activeArtifact) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const idx = ["1", "2", "3", "4"].indexOf(e.key);
      if (idx !== -1) {
        const card = LAYOUT_CARDS[idx];
        if (card) {
          setLayoutMode(card.id);
          showFeedback(`已切换为「${card.title}」· 不消耗额度`);
        }
        return;
      }
      if ((e.key === "s" || e.key === "S") && layoutMode !== "translated_only") {
        const nextOrder: BilingualOrder =
          order === "source_first" ? "target_first" : "source_first";
        setOrder(nextOrder);
        setSwapTurns((n) => n + 1);
        showFeedback(
          nextOrder === "target_first"
            ? "已互换顺序：译文在前 · 原文在后"
            : "已互换顺序：原文在前 · 译文在后"
        );
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentStep, activeArtifact, layoutMode, order]);

  const orderDescription = useMemo(() => {
    if (layoutMode === "side_by_side") {
      return {
        first: order === "source_first" ? "左栏 · 原文" : "左栏 · 译文",
        second: order === "source_first" ? "右栏 · 译文" : "右栏 · 原文",
        firstIsTarget: order !== "source_first",
        short: order === "source_first" ? "左原右译" : "左译右原",
      };
    }
    if (layoutMode === "top_bottom") {
      return {
        first: order === "source_first" ? "上段 · 原文" : "上段 · 译文",
        second: order === "source_first" ? "下段 · 译文" : "下段 · 原文",
        firstIsTarget: order !== "source_first",
        short: order === "source_first" ? "上原下译" : "上译下原",
      };
    }
    if (layoutMode === "alternating_pages") {
      return {
        first: order === "source_first" ? "前页 · 原文" : "前页 · 译文",
        second: order === "source_first" ? "后页 · 译文" : "后页 · 原文",
        firstIsTarget: order !== "source_first",
        short: order === "source_first" ? "原页在前" : "译页在前",
      };
    }
    return { first: "仅译文", second: "", firstIsTarget: true, short: "仅译文" };
  }, [layoutMode, order]);

  const pageToc = useMemo(() => {
    if (!activeArtifact) return [];
    const seen = new Map<number, string>();
    for (const seg of activeArtifact.segments) {
      if (!seen.has(seg.pageIndex)) {
        seen.set(seg.pageIndex, seg.targetText || seg.sourceText);
      }
    }
    return Array.from(seen.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([pageIndex, title]) => ({ pageIndex, title }));
  }, [activeArtifact]);

  const activeLayoutTitle =
    LAYOUT_CARDS.find((c) => c.id === layoutMode)?.title ?? "双语排版";

  async function handlePickFile(demoPath?: string) {
    setError(null);
    const path = demoPath ?? (await pickDocumentFile());
    if (!path) return;
    try {
      const meta = await inspectDocument(path);
      onClearFocusedJob?.();
      setSelectedMeta(meta);
      setArtifact(null);
      setComposed(null);
      setStartingProgress(null);
      setPreviewEngine(
        meta.format === "md" || isMobileRuntime() || !isTauriRuntime() ? "spread" : "native"
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePickImage() {
    setError(null);
    const path = await pickImageFile();
    if (!path) return;
    await handlePickFile(path);
  }

  async function handleStartTranslation() {
    if (!displayMeta) return;
    setError(null);
    setStartingProgress({
      jobId: "__starting__",
      stage: "parsing",
      percent: 4,
      completedSegments: 0,
      totalSegments: displayMeta.segmentEstimate,
      cacheHits: 0,
      engine: displayMeta.format === "pdf" ? "PDF 保排版" : "文档翻译",
      message: "正在启动翻译引擎...",
    });
    try {
      let preExtractedSegments: DocumentTranslateRequest["preExtractedSegments"];
      if (
        displayMeta.format === "pdf" &&
        isTauriRuntime() &&
        !displayMeta.filePath.startsWith("demo://")
      ) {
        try {
          const { extractPdfLayoutSegments } = await import("@/lib/pdfLayoutExtractor");
          const extracted = await extractPdfLayoutSegments(displayMeta.filePath);
          if (extracted.length > 0) {
            preExtractedSegments = extracted;
          }
        } catch {
          // Gracefully fall back to Rust built-in extractor
        }
      }
      await onStartJob(
        {
          filePath: displayMeta.filePath,
          sourceLang,
          targetLang,
          provider: config.activeProvider,
          useBabeldocForPdf: true,
          translateImages,
          preExtractedSegments,
        },
        displayMeta
      );
      setStartingProgress(null);
    } catch (err) {
      setStartingProgress(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    await onCancelJob(activeJobId);
    setStartingProgress(null);
  }

  async function handleExport() {
    if (!artifact) return;
    setExporting(true);
    setError(null);
    try {
      const res = await exportComposedDocument(artifact, layoutMode, order);
      if (res) {
        setToast(`已导出 ${res.destinationPath}（${formatBytes(res.byteSize)}）`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  function handleReset() {
    onClearFocusedJob?.();
    setSelectedMeta(null);
    setArtifact(null);
    setComposed(null);
    setStartingProgress(null);
    setError(null);
  }

  function handleSwapLanguages() {
    if (sourceLang === "auto") return;
    setSourceLang(targetLang);
    setTargetLang(sourceLang);
    setLangSwapTurns((n) => n + 1);
  }

  function handleDropFile(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["pdf", "docx", "pptx", "md", "markdown", "png", "jpg", "jpeg", "webp", "bmp"].includes(ext)) {
      setError(`暂不支持 .${ext || "未知"} 格式，请选择 PDF、Word、PPT、Markdown 或图片（PNG/JPG/WEBP）`);
      return;
    }
    const fileWithPath = file as File & { path?: string };
    void handlePickFile(fileWithPath.path || `demo://${file.name}`);
  }

  function handleStartComposerResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = composerWidth;
    setIsResizingComposer(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    function onMove(ev: PointerEvent) {
      setComposerWidth(Math.max(248, Math.min(380, Math.round(startW + (ev.clientX - startX)))));
    }
    function onUp() {
      setIsResizingComposer(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const canRenderNativeBinary =
    usesDecoupledPdfOverlay ||
    (Boolean(composed) &&
      isTauriRuntime() &&
      Boolean(activeArtifact) &&
      !activeArtifact!.jobId.startsWith("demo-") &&
      activeArtifact!.meta.format !== "md" &&
      activeArtifact!.meta.format !== "image");

  // Native Tauri v2 OS file drag-and-drop (works anywhere on the document workbench with real local paths)
  const handlePickFileRef = useRef(handlePickFile);
  handlePickFileRef.current = handlePickFile;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (disposed) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setIsDragging(true);
        } else if (payload.type === "leave") {
          setIsDragging(false);
        } else if (payload.type === "drop") {
          setIsDragging(false);
          const droppedPath = payload.paths?.[0];
          if (!droppedPath) return;
          const ext = droppedPath.split(".").pop()?.toLowerCase() ?? "";
          if (!["pdf", "docx", "pptx", "md", "markdown", "png", "jpg", "jpeg", "webp", "bmp"].includes(ext)) {
            setError(`暂不支持 .${ext || "未知"} 格式，请拖入 PDF、Word、PPT、Markdown 或图片文件`);
            return;
          }
          void handlePickFileRef.current(droppedPath);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return (
    <div
      onDragOver={(e) => {
        if (isTauriRuntime()) return;
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (isTauriRuntime()) return;
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        if (isTauriRuntime()) return;
        handleDropFile(e);
      }}
      className="relative flex h-full flex-col overflow-hidden"
    >
      {/* Global Drag-Drop Overlay when dragging files over Step 2 / Step 3 */}
      {isDragging && currentStep !== 1 && (
        <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-[var(--radius-shell)] border-2 border-dashed border-lapis bg-sheet/88 backdrop-blur-md">
          <FileUp className="h-9 w-9 text-lapis" strokeWidth={1.8} />
          <div className="text-[16px] font-bold text-ink">松开鼠标即可导入并打开新文档</div>
          <div className="text-[12.5px] text-ink-muted">
            支持 PDF · Word (.docx) · PPT (.pptx) · Markdown · 图片 (PNG/JPG/WEBP)
          </div>
        </div>
      )}

      {/* ==================== STEP 1: FLAGSHIP HERO DROPZONE LANDING ==================== */}
      {currentStep === 1 && (
        <div
          key="step-1"
          className="motion-enter flex flex-1 flex-col overflow-y-auto px-4 py-4 md:px-8 md:py-6"
        >
          <div className="mx-auto my-auto w-full max-w-[880px] space-y-3.5 md:space-y-4">
            {/* Top Floating Utility Strip: Language Pair Pill + Active Engine Pill */}
            <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-3">
              <div className="mica-surface grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-full border px-2 py-1.5 md:inline-flex md:w-auto">
                <div className="relative flex items-center justify-center md:justify-start">
                  <span className="pointer-events-none ml-1.5 h-2 w-2 shrink-0 rounded-full bg-vermilion-solid md:ml-2.5" />
                  <select
                    aria-label="源语言"
                    value={sourceLang}
                    onChange={(e) => setSourceLang(e.target.value)}
                    className="folio-select h-9 w-full appearance-none bg-transparent pl-2 pr-6 text-center text-[14px] font-semibold text-ink focus:outline-none cursor-pointer md:h-8 md:w-auto md:pr-7 md:text-left md:text-[13.5px]"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-ink-muted" />
                </div>

                <button
                  type="button"
                  disabled={sourceLang === "auto"}
                  onClick={handleSwapLanguages}
                  title={sourceLang === "auto" ? "请先指定源语言后再互换" : "互换源语言与目标语言"}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-ink-secondary transition-[background-color,color,transform] duration-150 hover:bg-sheet/80 hover:text-ink disabled:opacity-35 cursor-pointer md:h-7 md:w-7"
                >
                  <ArrowLeftRight
                    className="h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:h-3.5 md:w-3.5"
                    style={{ transform: `rotate(${langSwapTurns * 180}deg)` }}
                    strokeWidth={1.8}
                  />
                </button>

                <div className="relative flex items-center justify-center md:justify-start">
                  <span className="pointer-events-none ml-1.5 h-2 w-2 shrink-0 rounded-full bg-lapis md:ml-2" />
                  <select
                    aria-label="目标语言"
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="folio-select h-9 w-full appearance-none bg-transparent pl-2 pr-6 text-center text-[14px] font-semibold text-lapis focus:outline-none cursor-pointer md:h-8 md:w-auto md:pr-7 md:text-left md:text-[13.5px]"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-lapis/75" />
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenSettings}
                title="切换 AI 引擎或配置自定义 API"
                className="mica-surface hidden items-center gap-2 rounded-full border px-3.5 py-2 text-[12.5px] font-medium text-ink-secondary transition-[transform,border-color,color] duration-150 hover:-translate-y-0.5 hover:border-rule-strong hover:text-ink active:scale-95 md:inline-flex cursor-pointer"
              >
                <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5" />
                <span className="font-semibold text-ink">
                  {getProviderLabel(config.activeProvider, config.credentials.customLabel)}
                </span>
                <span className="text-ink-muted">· {getActiveModelName(config)}</span>
              </button>
            </div>

            {/* Hero Surface (Mobile Action Card vs Desktop Dropzone) */}
            <div
              className={cn(
                "mica-surface relative overflow-hidden rounded-[var(--radius-shell)] border p-4 sm:p-8 md:p-10 transition-[transform,box-shadow,border-color] duration-200",
                isDragging && "scale-[1.01] border-lapis ring-4 ring-lapis/20"
              )}
            >
              <div
                className={cn(
                  "flex flex-col items-center justify-center rounded-[var(--radius-card)] px-4 py-6 text-center transition-colors duration-200 md:border-2 md:border-dashed md:px-6 md:py-10",
                  isDragging
                    ? "border-lapis bg-lapis-tint/55"
                    : "border-rule-strong/55 bg-sheet/40 hover:border-lapis/55 hover:bg-sheet/55"
                )}
              >
                {theme === "parchment" || theme === "retro-poster" || theme === "retro-hifi" ? (
                  <ThemeUploadGraphic theme={theme} className="h-14 w-14 md:h-16 md:w-16" />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-lapis-tonal text-lapis shadow-xs md:h-14 md:w-14">
                    <FileUp className="h-5 w-5 md:h-6 md:w-6" strokeWidth={1.7} />
                  </div>
                )}

                <h1 className="font-editorial mt-4 text-[1.35rem] font-bold tracking-[-0.02em] text-ink md:mt-5 md:text-[1.65rem]">
                  <span className="md:hidden">导入文档或图片</span>
                  <span className="hidden md:inline">
                    {isDragging ? "松开鼠标载入文档" : "拖放文档，保留原版双语对照"}
                  </span>
                </h1>
                <p className="mt-2 max-w-lg text-[0.875rem] leading-relaxed text-ink-muted">
                  一次翻译，四种排版即时切换，不重复消耗额度
                </p>

                <div className="mt-6 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-center md:mt-7 md:gap-3">
                  <Button
                    variant="brand"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => void handlePickFile()}
                  >
                    <FolderOpen className="h-4 w-4" strokeWidth={1.8} />
                    选择文档
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => void handlePickImage()}
                  >
                    <ImageIcon className="h-4 w-4" strokeWidth={1.8} />
                    导入图片
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => void handlePickFile("demo://Folio-Architecture-Paper.md")}
                  >
                    <Sparkles className="h-4 w-4" strokeWidth={1.8} />
                    示例文档
                  </Button>
                </div>

                {/* Auto-Fit Format Capability Grid (5 cols on wide desktop, clean wrap on narrow panes) */}
                <div className="mt-7 grid w-full max-w-[720px] grid-cols-[repeat(auto-fit,minmax(112px,1fr))] gap-2 md:mt-8">
                  {SUPPORTED_FORMATS.map((fmt) => (
                    <button
                      key={fmt.code}
                      type="button"
                      onClick={() =>
                        void (fmt.code === "Image" ? handlePickImage() : handlePickFile())
                      }
                      className="flex min-w-0 flex-col items-start rounded-[var(--radius-control)] border border-rule bg-sheet/75 px-3 py-2.5 text-left transition-[border-color,background-color,transform] duration-150 hover:-translate-y-0.5 hover:border-rule-strong hover:bg-sheet cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[0.8rem] font-semibold text-ink">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${fmt.swatch}`} />
                        {fmt.name}
                      </span>
                      <span className="mt-0.5 whitespace-nowrap text-[0.7rem] text-ink-muted">{fmt.detail}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Single-Line Account Status Bar (only if not connected) */}
              {!providerConnected && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-ochre-rule bg-ochre-tint/75 px-4 py-2.5">
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-ochre">
                    <ProviderIcon provider={config.activeProvider} className="h-4 w-4" />
                    {getProviderLabel(config.activeProvider, config.credentials.customLabel)} · 尚未配置密钥或登录
                  </span>
                  <Button variant="outline" size="sm" onClick={onOpenSettings}>
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.6} />
                    前往配置
                  </Button>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-[var(--radius-control)] border border-vermilion-rule bg-vermilion-tint px-4 py-3 text-[13.5px] text-vermilion">
                {error}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== STEP 2: CONFIRM & TRANSLATE ==================== */}
      {currentStep === 2 && displayMeta && (
        <div
          key="step-2"
          className="motion-enter flex flex-1 items-start justify-center overflow-y-auto px-3 py-3 md:items-center md:px-8 md:py-8"
        >
          <div className="mica-surface w-full max-w-2xl rounded-[var(--radius-shell)] border p-4 md:p-8">
            <div className="flex items-start justify-between gap-3 border-b border-rule pb-4 md:gap-4 md:pb-5">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-ochre md:text-[13px]">
                  第二步 · 确认文件并开始翻译
                </div>
                <h2 className="font-editorial mt-1 truncate text-[20px] font-bold text-ink md:text-[24px]">
                  {displayMeta.fileName}
                </h2>
                <p className="mt-1 text-[13px] text-ink-muted tabular-nums md:text-[13.5px]">
                  {displayMeta.format.toUpperCase()} · {formatBytes(displayMeta.sizeBytes)} · 约{" "}
                  {displayMeta.pageCount} 页 / {displayMeta.segmentEstimate} 段内容
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleReset}
                title={activeJobId ? "转入后台运行并新建任务" : "更换文档"}
              >
                <X className="h-4 w-4" strokeWidth={1.6} />
              </Button>
            </div>

            <div className="mt-5 grid grid-cols-1 overflow-hidden rounded-md border border-rule sm:grid-cols-2">
              <div className="border-b border-rule bg-vermilion-tint/45 p-4 sm:border-r sm:border-b-0">
                <div className="text-[12.5px] font-medium text-vermilion">翻译方向</div>
                <div className="mt-2 flex items-center gap-2">
                  <select
                    value={sourceLang}
                    disabled={Boolean(activeJobId)}
                    onChange={(e) => setSourceLang(e.target.value)}
                    className="rounded-[4px] border border-rule bg-sheet px-2.5 py-1.5 text-[13.5px] font-medium text-ink focus:border-vermilion focus:outline-none"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <ArrowRight className="h-4 w-4 text-ink-muted" strokeWidth={1.6} />
                  <select
                    value={targetLang}
                    disabled={Boolean(activeJobId)}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="rounded-[4px] border border-rule bg-sheet px-2.5 py-1.5 text-[13.5px] font-semibold text-ink focus:border-lapis focus:outline-none"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="bg-verdigris-tint/60 p-4">
                <div className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-verdigris">
                  <span>翻译引擎与防中断</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-verdigris-rule bg-sheet/80 px-2 py-0.5 text-[11.5px] text-ink">
                    <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5" />
                    {getProviderLabel(config.activeProvider, config.credentials.customLabel)}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2 text-[0.84rem] text-ink-secondary">
                  <Database className="h-4 w-4 shrink-0 text-verdigris" strokeWidth={1.6} />
                  <span>断点续传 · 自动限流防报错</span>
                </div>
              </div>
            </div>

            {/* PDF Embedded Image OCR Toggle OR Standalone Image Thumbnail */}
            {displayMeta.format === "pdf" && (
              <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-control)] border border-rule bg-sheet/75 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <ImageIcon className="h-4 w-4 shrink-0 text-lapis" strokeWidth={1.8} />
                  <div>
                    <div className="text-[0.84rem] font-semibold text-ink">
                      同时识别 PDF 插图与扫描件文字
                    </div>
                    <div className="text-[0.75rem] text-ink-muted">
                      离线 OCR 提取图中文字并按页附带译文
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={translateImages}
                  disabled={Boolean(activeJobId)}
                  onChange={(e) => setTranslateImages(e.target.checked)}
                  className="h-4 w-4 accent-lapis cursor-pointer"
                />
              </label>
            )}

            {displayMeta.format === "image" && isTauriRuntime() && !displayMeta.filePath.startsWith("demo://") && (
              <div className="mt-4 overflow-hidden rounded-[var(--radius-card)] border border-rule bg-sheet/80 p-3">
                <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink-muted">
                  <ImageIcon className="h-3.5 w-3.5 text-lapis" />
                  原图预览（将自动识别图中文字并翻译）
                </div>
                <img
                  src={convertFileSrc(displayMeta.filePath)}
                  alt={displayMeta.fileName}
                  className="mx-auto max-h-56 rounded-[var(--radius-control)] object-contain"
                />
              </div>
            )}

            {progress ? (
              <div className="mt-6 space-y-3 rounded-md border border-lapis-rule bg-lapis-tint/65 p-5">
                <div className="flex items-center justify-between gap-3 text-[14px]">
                  <span className="flex min-w-0 items-center gap-2 font-medium text-ink">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-lapis" />
                    <span className="truncate">{progress.message}</span>
                  </span>
                  <span className="shrink-0 font-semibold text-lapis tabular-nums">
                    {elapsedSec > 0 ? `${elapsedSec}s · ` : ""}
                    {Math.round(progress.percent)}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-sheet">
                  <div
                    className="motion-shimmer h-full rounded-full bg-lapis transition-[width] duration-300 ease-out"
                    style={{ width: `${Math.max(8, Math.min(100, progress.percent))}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-secondary tabular-nums">
                  <span>
                    已完成 {progress.completedSegments} / {progress.totalSegments} 段（复用历史译文{" "}
                    {progress.cacheHits} 段）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={handleReset}>
                      后台运行 · 新建任务
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void handleCancel()}>
                      取消翻译
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between md:mt-7 md:gap-3">
                <Button variant="outline" className="w-full sm:w-auto" onClick={handleReset}>
                  更换文档
                </Button>
                <Button
                  variant="brand"
                  size="lg"
                  className="w-full sm:w-auto"
                  onClick={() => void handleStartTranslation()}
                >
                  开始翻译并预览排版
                </Button>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-md border border-vermilion-rule bg-vermilion-tint px-4 py-3 text-[13.5px] text-vermilion">
                {error}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== STEP 3: INTERACTIVE COMPOSER + READER ==================== */}
      {currentStep === 3 && activeArtifact && (
        <div key="step-3" className="motion-enter relative flex flex-1 overflow-hidden">
          {/* Mobile Bottom-Sheet Backdrop for Composer */}
          {!composerCollapsed && (
            <div
              onClick={() => setComposerCollapsed(true)}
              aria-hidden="true"
              className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] md:hidden"
            />
          )}

          {/* Mobile Slide-Up Sheet / Desktop Collapsible & Resizable Composer Column */}
          <div
            style={
              typeof window !== "undefined" && window.innerWidth >= 768
                ? { width: composerCollapsed ? 0 : composerWidth }
                : undefined
            }
            className={cn(
              "will-change-[width]",
              composerCollapsed
                ? "hidden md:relative md:block md:h-full md:shrink-0 md:overflow-hidden"
                : "fixed inset-x-0 bottom-0 z-50 max-h-[82dvh] md:static md:inset-auto md:z-auto md:h-full md:max-h-none md:shrink-0 md:overflow-hidden",
              !isResizingComposer &&
                "md:transition-[width] md:duration-[280ms] md:ease-[cubic-bezier(0.22,1,0.36,1)]"
            )}
          >
            <aside
              style={
                typeof window !== "undefined" && window.innerWidth >= 768
                  ? { width: composerWidth }
                  : undefined
              }
              className={cn(
                "acrylic-rail motion-sheet safe-bottom flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-[24px] rounded-b-none border-t border-rule md:h-full md:max-h-none md:rounded-[var(--radius-shell)] md:border-t-0 md:transition-[transform,opacity] md:duration-[240ms] md:ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform",
                composerCollapsed
                  ? "md:-translate-x-4 md:scale-[0.98] md:opacity-0 md:pointer-events-none"
                  : "translate-x-0 scale-100 opacity-100"
              )}
            >
            {/* Mobile Bottom Sheet Handle & Header */}
            <div className="flex flex-col items-center border-b border-rule px-4 pt-2.5 pb-2.5 md:hidden">
              <span className="mb-2 h-1 w-10 rounded-full bg-rule-strong/60" />
              <div className="flex w-full items-center justify-between">
                <span className="text-[14px] font-bold text-ink">排版、顺序与目录</span>
                <button
                  type="button"
                  onClick={() => setComposerCollapsed(true)}
                  aria-label="收起排版抽屉"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-sheet hover:text-ink cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 divide-y divide-rule overflow-y-auto">
              {/* Compact Status Strip */}
              <div className="flex items-center justify-between bg-verdigris-tint/75 px-5 py-3 text-[13px] font-semibold text-verdigris tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="motion-pop h-4 w-4 shrink-0" strokeWidth={2.2} />
                  共 {activeArtifact.totalSegments} 段
                </span>
                <span className="font-medium">复用 {activeArtifact.cacheHits} 段</span>
              </div>

              {/* 1. 4 Layout Cards with Tactile Feedback */}
              <div className="p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[0.75rem] font-semibold tracking-[0.04em] text-ink-muted">
                    排版模式
                  </span>
                  <span className="text-[0.7rem] text-ink-muted/80">1–4 切换</span>
                </div>
                <div className="space-y-1.5">
                  {LAYOUT_CARDS.map((card, cardIdx) => {
                    const active = layoutMode === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => {
                          setLayoutMode(card.id);
                          showFeedback(`已切换为「${card.title}」· 不消耗额度`);
                        }}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-[background-color,border-color,transform,box-shadow] duration-150 active:scale-[0.985] cursor-pointer",
                          active
                            ? "border-lapis-rule bg-lapis-tint/90 shadow-[inset_0_1px_0_rgba(255,252,245,0.85),0_2px_8px_rgba(35,64,112,0.14)]"
                            : "border-rule bg-sheet/65 hover:border-rule-strong hover:bg-sheet"
                        )}
                      >
                        <LayoutWireframe mode={card.id} order={order} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                "text-[14px] font-semibold",
                                active ? "text-lapis" : "text-ink"
                              )}
                            >
                              {card.title}
                            </span>
                            {active ? (
                              <Check
                                key={layoutMode}
                                className="motion-pop h-4 w-4 text-lapis"
                                strokeWidth={2.2}
                              />
                            ) : (
                              <kbd className="keycap opacity-60">{cardIdx + 1}</kbd>
                            )}
                          </div>
                          <div className="mt-0.5 text-[12px] leading-snug text-ink-muted">
                            {card.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Animated Order Swap Section */}
              {layoutMode !== "translated_only" && (
                <div className="p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[0.75rem] font-semibold tracking-[0.04em] text-ink-muted">
                      原译顺序
                    </span>
                    <kbd className="keycap opacity-70">S</kbd>
                  </div>
                  <div
                    key={order}
                    className="motion-pop flex items-center justify-between gap-2 text-[12.5px] font-semibold"
                  >
                    <span
                      className={cn(
                        "flex-1 rounded-lg border px-2.5 py-2 text-center transition-colors",
                        orderDescription.firstIsTarget
                          ? "border-lapis-rule bg-lapis-tint text-lapis"
                          : "border-vermilion-rule bg-vermilion-tint text-vermilion"
                      )}
                    >
                      {orderDescription.first}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.6} />
                    <span
                      className={cn(
                        "flex-1 rounded-lg border px-2.5 py-2 text-center transition-colors",
                        !orderDescription.firstIsTarget
                          ? "border-lapis-rule bg-lapis-tint text-lapis"
                          : "border-vermilion-rule bg-vermilion-tint text-vermilion"
                      )}
                    >
                      {orderDescription.second}
                    </span>
                  </div>

                  <Button
                    variant="secondary"
                    className="mt-3 w-full"
                    onClick={() => {
                      const nextOrder: BilingualOrder =
                        order === "source_first" ? "target_first" : "source_first";
                      setOrder(nextOrder);
                      setSwapTurns((n) => n + 1);
                      showFeedback(
                        nextOrder === "target_first"
                          ? "已互换顺序：译文在前 · 原文在后"
                          : "已互换顺序：原文在前 · 译文在后"
                      );
                    }}
                  >
                    {layoutMode === "top_bottom" ? (
                      <ArrowUpDown
                        className="h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        style={{ transform: `rotate(${swapTurns * 180}deg)` }}
                        strokeWidth={1.7}
                      />
                    ) : (
                      <ArrowLeftRight
                        className="h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        style={{ transform: `rotate(${swapTurns * 180}deg)` }}
                        strokeWidth={1.7}
                      />
                    )}
                    一键互换顺序
                  </Button>
                </div>
              )}

              {/* 3. Page Directory with Flash Highlight Feedback */}
              {pageToc.length > 0 && (
                <div className="p-4">
                  <div className="mb-2 text-[0.75rem] font-semibold tracking-[0.04em] text-ink-muted">
                    文档目录
                  </div>
                  <div className="space-y-1">
                    {pageToc.map((item) => {
                      const isActive = activePageIndex === item.pageIndex;
                      return (
                        <button
                          key={item.pageIndex}
                          type="button"
                          onClick={() => {
                            setActivePageIndex(item.pageIndex);
                            const el = document.getElementById(`folio-page-${item.pageIndex}`);
                            if (el) {
                              el.scrollIntoView({ behavior: "smooth", block: "start" });
                              el.classList.remove("page-flash");
                              void el.offsetWidth;
                              el.classList.add("page-flash");
                            }
                            showFeedback(`已定位到第 ${item.pageIndex + 1} 页`);
                          }}
                          className={cn(
                            "relative flex w-full items-baseline gap-2.5 rounded-md border px-2.5 py-2 text-left text-[13px] transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] cursor-pointer",
                            isActive
                              ? "border-ochre-rule bg-ochre-tint/90 font-semibold text-ink"
                              : "border-transparent text-ink-secondary hover:bg-ochre-tint/55 hover:text-ink"
                          )}
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-ochre-solid"
                            />
                          )}
                          <span className="w-7 shrink-0 text-[12.5px] font-semibold text-ochre tabular-nums">
                            P{item.pageIndex + 1}
                          </span>
                          <span className="truncate">{item.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Pinned 3D Export Action */}
            <div className="space-y-2 border-t border-rule bg-vellum/75 p-4 backdrop-blur-md">
              <Button
                variant="brand"
                size="lg"
                className="w-full"
                disabled={exporting || composing || isStreaming}
                onClick={() => void handleExport()}
              >
                {exporting || isStreaming ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" strokeWidth={1.8} />
                )}
                {isStreaming
                  ? `流式翻译中（${Math.round(progress?.percent ?? 0)}%）`
                  : `导出（${activeLayoutTitle} · ${orderDescription.short}）`}
              </Button>
              <Button variant="ghost" size="sm" className="w-full" onClick={handleReset}>
                关闭并翻译其他文档
              </Button>
            </div>
            </aside>
          </div>

          {/* Drag-Resize Gutter for Step 3 Composer */}
          {!composerCollapsed && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整排版栏宽度（双击恢复默认）"
              title="拖动调整排版栏宽度（双击恢复默认）"
              onPointerDown={handleStartComposerResize}
              onDoubleClick={() => setComposerWidth(296)}
              className="group hidden w-3 shrink-0 cursor-col-resize items-center justify-center select-none md:flex"
            >
              <span
                className={cn(
                  "h-10 w-1 rounded-full transition-[background-color,height,opacity] duration-150",
                  isResizingComposer
                    ? "h-16 bg-lapis opacity-100"
                    : "bg-rule-strong/50 opacity-0 group-hover:opacity-100 group-hover:bg-lapis/65"
                )}
              />
            </div>
          )}

          {/* Right Frosted Reading Stage */}
          <div className="flex min-w-0 flex-1 flex-col gap-2 overflow-hidden md:gap-3">
            <div className="mica-surface flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border px-3 py-2 md:gap-3 md:px-4 md:py-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-2.5">
                <button
                  type="button"
                  onClick={() => setComposerCollapsed((v) => !v)}
                  title={composerCollapsed ? "展开排版与目录栏" : "收起排版与目录栏（专注阅读）"}
                  className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-full border border-rule bg-sheet/80 px-2.5 text-[12px] font-semibold text-ink transition-colors hover:bg-sheet md:w-8 md:border-0 md:bg-transparent md:px-0 md:text-ink-secondary cursor-pointer"
                >
                  {composerCollapsed ? (
                    <PanelLeftOpen className="h-4 w-4" strokeWidth={1.8} />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" strokeWidth={1.8} />
                  )}
                  <span className="md:hidden">排版</span>
                </button>
                <span className="font-editorial truncate text-[15px] font-bold text-ink md:text-[17px]">
                  {activeArtifact.meta.fileName}
                </span>
                <span className="hidden text-[13px] text-ink-muted sm:inline">
                  {activeLayoutTitle} · {orderDescription.short}
                </span>
              </div>

              <div className="flex items-center gap-1.5 md:gap-3">
                {/* Mobile 1-Tap Order Swap & Export */}
                {layoutMode !== "translated_only" && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextOrder: BilingualOrder =
                        order === "source_first" ? "target_first" : "source_first";
                      setOrder(nextOrder);
                      setSwapTurns((n) => n + 1);
                      showFeedback(
                        nextOrder === "target_first" ? "已切换：译文在前" : "已切换：原文在前"
                      );
                    }}
                    title="互换原文译文顺序"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-rule bg-sheet/80 text-ink-secondary md:hidden cursor-pointer"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.8} />
                  </button>
                )}
                <button
                  type="button"
                  disabled={exporting || composing}
                  onClick={() => void handleExport()}
                  title="导出文档"
                  className="flex h-8 items-center gap-1 rounded-full bg-lapis px-2.5 text-[12px] font-semibold text-white md:hidden cursor-pointer"
                >
                  {exporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" strokeWidth={1.9} />
                  )}
                  <span>导出</span>
                </button>

                {/* 3D-feel Segmented Font Size Control */}
                <div className="hidden overflow-hidden rounded-full border border-rule-strong bg-sheet/90 text-[12.5px] shadow-[0_1.5px_0_var(--color-rule)] sm:inline-flex">
                  {(
                    [
                      { id: "normal", label: "标准" },
                      { id: "comfortable", label: "舒适" },
                      { id: "large", label: "大字" },
                    ] as const
                  ).map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setFontScale(item.id);
                        showFeedback(`阅读字号已切换为「${item.label}」`);
                      }}
                      className={cn(
                        "px-3 py-1 font-medium transition-colors cursor-pointer",
                        idx > 0 && "border-l border-rule",
                        fontScale === item.id
                          ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                          : "bg-transparent text-ink-secondary hover:bg-vellum/70 hover:text-ink"
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {canRenderNativeBinary && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setPreviewEngine((m) => (m === "native" ? "spread" : "native"))
                    }
                  >
                    <BookOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                    {previewEngine === "native" ? "双语阅读视图" : "原文档排版视图"}
                  </Button>
                )}
              </div>
            </div>

            {error && (
              <div className="mx-6 mt-4 rounded-md border border-vermilion-rule bg-vermilion-tint px-4 py-2.5 text-[13.5px] text-vermilion">
                {error}
              </div>
            )}

            <div ref={readerScrollRef} className="flex-1 overflow-y-auto px-2.5 pt-2.5 md:px-7 md:pt-6">
              {composing && (
                <div className="mb-4 flex items-center justify-center gap-2 text-[13.5px] text-ink-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-lapis" />
                  正在刷新排版预览
                </div>
              )}

              <div key={usesDecoupledPdfOverlay ? "dual-layer" : `${layoutMode}-${order}`} className="motion-enter">
                {activeArtifact.meta.format === "image" &&
                  isTauriRuntime() &&
                  !activeArtifact.jobId.startsWith("demo-") && (
                    <div className="mica-sheet mx-auto mb-5 max-w-[960px] overflow-hidden rounded-[var(--radius-card)] border border-rule p-4">
                      <div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-secondary">
                        <ImageIcon className="h-4 w-4 text-lapis" />
                        原图对照
                      </div>
                      <img
                        src={convertFileSrc(activeArtifact.originalPath)}
                        alt={activeArtifact.meta.fileName}
                        className="mx-auto max-h-[420px] rounded-[var(--radius-control)] object-contain"
                      />
                    </div>
                  )}
                {usesDecoupledPdfOverlay && previewEngine === "native" ? (
                  <Suspense
                    fallback={
                      <div className="flex h-64 items-center justify-center gap-2 text-[13.5px] text-ink-muted">
                        <Loader2 className="h-4 w-4 animate-spin text-lapis" />
                        正在加载双层实时 PDF 引擎...
                      </div>
                    }
                  >
                    <div className="mx-auto h-full max-w-6xl">
                      <PdfOverlayPreview
                        artifact={activeArtifact}
                        layoutMode={layoutMode}
                        order={order}
                        streaming={isStreaming}
                        streamingPercent={progress?.percent}
                        onVisiblePageChange={(pageIdx) => {
                          setActivePageIndex(pageIdx);
                          if (isStreaming) {
                            void prioritizeDocumentPage(activeArtifact.jobId, pageIdx);
                          }
                        }}
                        onCopyText={(label) => showFeedback(label)}
                      />
                    </div>
                  </Suspense>
                ) : canRenderNativeBinary && previewEngine === "native" && composed ? (
                  <Suspense
                    fallback={
                      <div className="flex h-64 items-center justify-center gap-2 text-[13.5px] text-ink-muted">
                        <Loader2 className="h-4 w-4 animate-spin text-lapis" />
                        正在加载原文档预览引擎...
                      </div>
                    }
                  >
                    <div className="mx-auto h-full max-w-5xl">
                      {activeArtifact.meta.format === "pdf" && <PdfPreview previewPath={composed.previewPath} />}
                      {activeArtifact.meta.format === "docx" && <DocxPreview previewPath={composed.previewPath} />}
                      {activeArtifact.meta.format === "pptx" && <PptxPreview previewPath={composed.previewPath} />}
                    </div>
                  </Suspense>
                ) : (
                  <BilingualSpreadView
                    artifact={activeArtifact}
                    layoutMode={layoutMode}
                    order={order}
                    fontScale={fontScale}
                    onCopySegment={(label) => showFeedback(label)}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Floating Frosted Acrylic Feedback Toast */}
          {toast && (
            <div
              key={toast}
              className="motion-toast acrylic-modal pointer-events-none fixed bottom-20 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-full px-4 py-2 text-[13px] font-semibold text-ink md:bottom-6 md:px-5 md:py-2.5 md:text-[13.5px]"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-verdigris-solid text-white">
                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
              {toast}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
