import { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/types/src/display/api";
import { Check, Copy, Loader2, Maximize2, Sparkles, ZoomIn, ZoomOut } from "lucide-react";
import type {
  BilingualDocumentArtifact,
  BilingualOrder,
  BilingualSegment,
  LayoutMode,
} from "@/types/ipc";
import { readBinaryFile } from "@/lib/ipc";
import { PDFJS_ASSETS_BASE } from "@/lib/pdfLayoutExtractor";
import { cn } from "@/lib/utils";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

// Shared bounded LRU byte cache for original PDFs (0ms reopen / layout switch)
const ORIGINAL_PDF_CACHE = new Map<string, Uint8Array>();
const MAX_ORIG_CACHE_ENTRIES = 4;
const MAX_ORIG_CACHE_BYTES = 40 * 1024 * 1024;
let origCacheTotalBytes = 0;

async function readOriginalPdfBytesCached(path: string): Promise<Uint8Array> {
  const hit = ORIGINAL_PDF_CACHE.get(path);
  if (hit) {
    ORIGINAL_PDF_CACHE.delete(path);
    ORIGINAL_PDF_CACHE.set(path, hit);
    return hit.slice();
  }
  const fresh = await readBinaryFile(path);
  if (fresh.byteLength <= MAX_ORIG_CACHE_BYTES / 2) {
    while (
      ORIGINAL_PDF_CACHE.size >= MAX_ORIG_CACHE_ENTRIES ||
      origCacheTotalBytes + fresh.byteLength > MAX_ORIG_CACHE_BYTES
    ) {
      const oldestKey = ORIGINAL_PDF_CACHE.keys().next().value;
      if (!oldestKey) break;
      const evicted = ORIGINAL_PDF_CACHE.get(oldestKey);
      if (evicted) origCacheTotalBytes -= evicted.byteLength;
      ORIGINAL_PDF_CACHE.delete(oldestKey);
    }
    ORIGINAL_PDF_CACHE.set(path, fresh);
    origCacheTotalBytes += fresh.byteLength;
    return fresh.slice();
  }
  return fresh;
}

interface SampledStyle {
  bg: string;
  fg: string;
}

/**
 * Samples the 8 perimeter pixels around a segment's bbox directly from the rendered PDF canvas
 * so overlays blend seamlessly onto tinted callout boxes, dark headers, or paper backgrounds.
 */
function sampleBoxColors(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  bbox: [number, number, number, number]
): SampledStyle {
  const [nx, ny, nw, nh] = bbox;
  const x0 = Math.max(0, Math.min(canvasW - 1, Math.floor(nx * canvasW) - 2));
  const y0 = Math.max(0, Math.min(canvasH - 1, Math.floor(ny * canvasH) - 2));
  const x1 = Math.max(0, Math.min(canvasW - 1, Math.ceil((nx + nw) * canvasW) + 2));
  const y1 = Math.max(0, Math.min(canvasH - 1, Math.ceil((ny + nh) * canvasH) + 2));
  const xm = Math.floor((x0 + x1) * 0.5);
  const ym = Math.floor((y0 + y1) * 0.5);

  const pts = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
    [xm, y0],
    [xm, y1],
    [x0, ym],
    [x1, ym],
  ];
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  try {
    for (const [px, py] of pts) {
      const d = ctx.getImageData(px, py, 1, 1).data;
      rs.push(d[0]);
      gs.push(d[1]);
      bs.push(d[2]);
    }
  } catch {
    return { bg: "rgba(253, 253, 251, 0.96)", fg: "#15161a" };
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const r = rs[Math.floor(rs.length / 2)] ?? 253;
  const g = gs[Math.floor(gs.length / 2)] ?? 253;
  const b = bs[Math.floor(bs.length / 2)] ?? 251;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return {
    bg: `rgba(${r}, ${g}, ${b}, 0.97)`,
    fg: lum < 132 ? "#f6f5f0" : "#15161a",
  };
}

/** Computes crisp optical font size (px) so translated CJK/Latin text fits inside bbox without clipping. */
function computeOverlayFontPx(
  text: string,
  boxWidthPx: number,
  boxHeightPx: number,
  blockType: BilingualSegment["blockType"]
): number {
  const safeW = Math.max(boxWidthPx - 4, 18);
  const safeH = Math.max(boxHeightPx - 2, 10);
  // Count effective em units (ASCII ~0.55em, CJK ~1.0em)
  let emUnits = 0;
  for (let i = 0; i < text.length; i += 1) {
    emUnits += text.charCodeAt(i) < 128 ? 0.56 : 1.02;
  }
  emUnits = Math.max(emUnits, 1);
  const lineRatio = 1.24;
  // Solve (emUnits * s / safeW) * (s * lineRatio) <= safeH  =>  s <= sqrt(safeW * safeH / (emUnits * lineRatio))
  const areaBound = Math.sqrt((safeW * safeH) / (emUnits * lineRatio));
  const maxByType = blockType === "heading" ? Math.min(safeH * 0.78, 22) : Math.min(safeH * 0.76, 15.5);
  return Math.max(7.5, Math.min(maxByType, areaBound * 0.94));
}

function DualLayerPageCanvas({
  pdf,
  pageNumber,
  targetWidth,
  defaultAspect,
  segments,
  showOverlay,
  streaming,
  badgeLabel,
  compact,
  onCopyText,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultAspect: number;
  segments: BilingualSegment[];
  showOverlay: boolean;
  streaming: boolean;
  badgeLabel?: string;
  compact: boolean;
  onCopyText?: (msg: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState(defaultAspect);
  const [rendered, setRendered] = useState(false);
  const [renderedSize, setRenderedSize] = useState<{ w: number; h: number }>({
    w: targetWidth,
    h: Math.round(targetWidth * defaultAspect),
  });
  const [colorMap, setColorMap] = useState<Record<string, SampledStyle>>({});
  const [peekingId, setPeekingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const bboxSegments = useMemo(
    () => segments.filter((s) => Array.isArray(s.bbox) && s.bbox.length === 4),
    [segments]
  );

  // Render base original PDF page ONCE per (pdf, pageNumber, targetWidth) — ZERO re-renders when translations stream in!
  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    async function drawBasePage() {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1.0 });
        const pageAspect = baseVp.height / Math.max(baseVp.width, 1);
        setAspect(pageAspect);

        const scale = Math.max(0.25, targetWidth / Math.max(baseVp.width, 1));
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const cssW = Math.round(viewport.width);
        const cssH = Math.round(viewport.height);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: showOverlay });
        if (!ctx || cancelled) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        renderTask = page.render({ canvasContext: ctx, viewport, canvas });
        await renderTask.promise;
        if (cancelled) return;

        setRenderedSize({ w: cssW, h: cssH });
        setRendered(true);

        // Sample exact background colors around every bbox directly off the rendered PDF bitmap!
        if (showOverlay && bboxSegments.length > 0) {
          const sampled: Record<string, SampledStyle> = {};
          for (const seg of bboxSegments) {
            if (seg.bbox) {
              sampled[seg.id] = sampleBoxColors(ctx, canvas.width, canvas.height, seg.bbox);
            }
          }
          if (!cancelled) {
            setColorMap(sampled);
          }
        }
      } catch (err) {
        if (!cancelled && !(err instanceof Error && err.name === "RenderingCancelledException")) {
          // ignore transient render cancel races
        }
      }
    }

    void drawBasePage();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdf, pageNumber, targetWidth, showOverlay]);

  async function handleCopySegment(seg: BilingualSegment) {
    try {
      await navigator.clipboard.writeText(seg.targetText || seg.sourceText);
      setCopiedId(seg.id);
      onCopyText?.("已复制该段译文");
      window.setTimeout(() => setCopiedId((cur) => (cur === seg.id ? null : cur)), 1500);
    } catch {
      onCopyText?.("复制失败");
    }
  }

  const estH = rendered ? renderedSize.h : Math.max(140, Math.round(targetWidth * aspect));

  return (
    <div
      style={{ width: `${Math.round(targetWidth)}px`, height: `${estH}px` }}
      className={cn(
        "relative overflow-hidden bg-white select-none",
        compact
          ? "rounded-[14px] border border-black/10 shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
          : "rounded-xl border border-zinc-200/85 shadow-sm"
      )}
    >
      {/* Layer 1: Static Original PDF Bitmap (vector graphics, formulas, charts 100% preserved) */}
      <canvas ref={canvasRef} className="block" />

      {/* Layer 2: Declarative GPU-Composited Scene-Graph Translation Overlay (<1ms incremental updates) */}
      {showOverlay && rendered && (
        <div className="pointer-events-none absolute inset-0">
          {bboxSegments.map((seg) => {
            const bbox = seg.bbox!;
            const [nx, ny, nw, nh] = bbox;
            const hasTarget = Boolean(seg.targetText && seg.targetText.trim().length > 0);
            const peeking = peekingId === seg.id;

            // While still streaming and untranslated: keep original text readable with subtle shimmer rail
            if (!hasTarget) {
              if (!streaming) return null;
              return (
                <div
                  key={seg.id}
                  style={{
                    left: `${nx * 100}%`,
                    top: `${ny * 100}%`,
                    width: `${nw * 100}%`,
                    height: `${nh * 100}%`,
                  }}
                  className="absolute rounded-[3px] border-b-2 border-[#1b4fd8]/35 bg-[#1b4fd8]/[0.04] animate-pulse"
                />
              );
            }

            const boxW = nw * renderedSize.w;
            const boxH = nh * renderedSize.h;
            const fontPx = computeOverlayFontPx(seg.targetText, boxW, boxH, seg.blockType);
            const colors = colorMap[seg.id] ?? { bg: "rgba(253, 253, 251, 0.97)", fg: "#15161a" };

            return (
              <div
                key={seg.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setPeekingId((cur) => (cur === seg.id ? null : seg.id));
                }}
                style={{
                  left: `calc(${nx * 100}% - 2px)`,
                  top: `calc(${ny * 100}% - 1.5px)`,
                  width: `calc(${nw * 100}% + 4px)`,
                  minHeight: `calc(${nh * 100}% + 3px)`,
                  backgroundColor: peeking ? "rgba(27, 79, 216, 0.12)" : colors.bg,
                  color: colors.fg,
                  fontSize: `${fontPx}px`,
                  lineHeight: 1.24,
                }}
                title="点击对比原文 / 复制译文"
                className={cn(
                  "pointer-events-auto absolute overflow-hidden rounded-[3px] px-[2px] py-[0.5px] transition-[opacity,background-color] duration-150 cursor-pointer",
                  seg.blockType === "heading" && "font-semibold",
                  peeking && "z-20 ring-1 ring-[#1b4fd8]/70 backdrop-blur-[1px]"
                )}
              >
                {peeking ? (
                  <div className="flex flex-col gap-1 rounded-[4px] bg-white/96 p-1.5 text-[11px] leading-snug text-zinc-800 shadow-md">
                    <div className="flex items-center justify-between gap-1 border-b border-zinc-200 pb-0.5 text-[10px] font-semibold text-[#1b4fd8]">
                      <span>原文对照</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCopySegment(seg);
                        }}
                        className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] hover:bg-zinc-100 cursor-pointer"
                      >
                        {copiedId === seg.id ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
                        {copiedId === seg.id ? "已复制" : "复制译文"}
                      </button>
                    </div>
                    <div className="select-text text-zinc-600">{seg.sourceText}</div>
                  </div>
                ) : (
                  <span className="block break-words whitespace-pre-wrap select-text">
                    {seg.targetText}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!rendered && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/95 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin opacity-60" />
          <span className="tabular-nums">第 {pageNumber} 页</span>
        </div>
      )}

      <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/48 px-2 py-0.5 font-mono text-[10px] font-medium text-white/95 tabular-nums backdrop-blur-[2px]">
        {badgeLabel ? `${badgeLabel} · P${pageNumber}` : pageNumber}
      </span>
    </div>
  );
}

function VirtualizedPdfPageRow({
  pdf,
  pageNumber,
  layoutMode,
  order,
  singleWidth,
  sideWidth,
  defaultAspect,
  segments,
  streaming,
  compact,
  onBecomeVisible,
  onCopyText,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  layoutMode: LayoutMode;
  order: BilingualOrder;
  singleWidth: number;
  sideWidth: number;
  defaultAspect: number;
  segments: BilingualSegment[];
  streaming: boolean;
  compact: boolean;
  onBecomeVisible?: (pageIndex: number) => void;
  onCopyText?: (msg: string) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(pageNumber <= 2);

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const nearObs = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setNearViewport(entries[0].isIntersecting);
      },
      { rootMargin: compact ? "560px 0px" : "860px 0px" }
    );
    nearObs.observe(el);

    const activeObs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onBecomeVisible?.(pageNumber - 1);
        }
      },
      { threshold: 0.35 }
    );
    activeObs.observe(el);

    return () => {
      nearObs.disconnect();
      activeObs.disconnect();
    };
  }, [pageNumber, compact, onBecomeVisible]);

  const estHeight = Math.max(160, Math.round(singleWidth * defaultAspect));
  const estRowHeight =
    layoutMode === "top_bottom" || layoutMode === "alternating_pages"
      ? estHeight * 2 + 12
      : layoutMode === "side_by_side"
        ? Math.max(160, Math.round(sideWidth * defaultAspect))
        : estHeight;

  const pairOrder: Array<"source" | "target"> =
    order === "source_first" ? ["source", "target"] : ["target", "source"];

  return (
    <div
      id={`folio-page-${pageNumber - 1}`}
      ref={rowRef}
      style={{ minHeight: nearViewport ? undefined : `${estRowHeight}px` }}
      className={cn("mx-auto flex flex-col items-center", compact ? "mb-3.5" : "mb-6")}
    >
      {!nearViewport ? (
        <div
          style={{ width: `${Math.round(singleWidth)}px`, height: `${estRowHeight}px` }}
          className="flex items-center justify-center rounded-xl border border-black/5 bg-white/70 text-xs text-zinc-400 tabular-nums"
        >
          第 {pageNumber} 页
        </div>
      ) : layoutMode === "translated_only" ? (
        <DualLayerPageCanvas
          pdf={pdf}
          pageNumber={pageNumber}
          targetWidth={singleWidth}
          defaultAspect={defaultAspect}
          segments={segments}
          showOverlay
          streaming={streaming}
          compact={compact}
          onCopyText={onCopyText}
        />
      ) : layoutMode === "side_by_side" ? (
        <div className="flex items-start justify-center gap-2.5">
          {pairOrder.map((role) => (
            <DualLayerPageCanvas
              key={role}
              pdf={pdf}
              pageNumber={pageNumber}
              targetWidth={sideWidth}
              defaultAspect={defaultAspect}
              segments={segments}
              showOverlay={role === "target"}
              streaming={streaming}
              badgeLabel={role === "target" ? "译文" : "原文"}
              compact={compact}
              onCopyText={onCopyText}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2.5">
          {pairOrder.map((role) => (
            <DualLayerPageCanvas
              key={role}
              pdf={pdf}
              pageNumber={pageNumber}
              targetWidth={singleWidth}
              defaultAspect={defaultAspect}
              segments={segments}
              showOverlay={role === "target"}
              streaming={streaming}
              badgeLabel={role === "target" ? "译文" : "原文"}
              compact={compact}
              onCopyText={onCopyText}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Decoupled Dual-Layer PDF Compositor (Architecture 2):
 * - Renders the original PDF bitmap ONCE per visible page (zero PDF re-encoding on layout swap!)
 * - Overlays streaming translations with pixel-sampled background colors in <1ms
 * - Reports visible page index to drive Rust's viewport-gravity priority queue
 */
export function PdfOverlayPreview({
  artifact,
  layoutMode,
  order,
  streaming = false,
  streamingPercent,
  compact = false,
  jumpToPage,
  onPageCountChange,
  onVisiblePageChange,
  onCopyText,
}: {
  artifact: BilingualDocumentArtifact;
  layoutMode: LayoutMode;
  order: BilingualOrder;
  streaming?: boolean;
  streamingPercent?: number;
  compact?: boolean;
  jumpToPage?: { pageIndex: number; seq: number } | null;
  onPageCountChange?: (count: number) => void;
  onVisiblePageChange?: (pageIndex: number) => void;
  onCopyText?: (msg: string) => void;
}) {
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [defaultAspect, setDefaultAspect] = useState(1.414);
  const [containerWidth, setContainerWidth] = useState(compact ? 360 : 880);
  const [zoomFactor, setZoomFactor] = useState(1.0);
  const [renderZoom, setRenderZoom] = useState(1.0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (zoomFactor === renderZoom) return;
    const t = window.setTimeout(() => setRenderZoom(zoomFactor), 110);
    return () => window.clearTimeout(t);
  }, [zoomFactor, renderZoom]);

  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 120) setContainerWidth(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load original PDF ONCE per file path (re-uses bytes across all layout/order/segment updates!)
  useEffect(() => {
    let cancelled = false;
    let loadedPdf: PDFDocumentProxy | null = null;

    async function loadOriginal() {
      setLoading(true);
      setError(null);
      setPdfDoc(null);
      try {
        const bytes = await readOriginalPdfBytesCached(artifact.originalPath);
        if (cancelled) return;
        const task = pdfjsLib.getDocument({
          data: bytes,
          cMapUrl: `${PDFJS_ASSETS_BASE}cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${PDFJS_ASSETS_BASE}standard_fonts/`,
        });
        loadedPdf = await task.promise;
        if (cancelled) {
          await loadedPdf.destroy().catch(() => {});
          return;
        }
        const firstPage = await loadedPdf.getPage(1);
        const vp = firstPage.getViewport({ scale: 1.0 });
        if (!cancelled) {
          setDefaultAspect(vp.height / Math.max(vp.width, 1));
          setPageCount(loadedPdf.numPages);
          setCurrentPage(0);
          setPdfDoc(loadedPdf);
          onPageCountChange?.(loadedPdf.numPages);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadOriginal();
    return () => {
      cancelled = true;
      if (loadedPdf) {
        void loadedPdf.destroy().catch(() => {});
      }
    };
  }, [artifact.originalPath]);

  useEffect(() => {
    if (!jumpToPage) return;
    const el = document.getElementById(`folio-page-${jumpToPage.pageIndex}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    onVisiblePageChange?.(jumpToPage.pageIndex);
  }, [jumpToPage, onVisiblePageChange]);

  const segmentsByPage = useMemo(() => {
    const map = new Map<number, BilingualSegment[]>();
    for (const seg of artifact.segments) {
      const arr = map.get(seg.pageIndex) ?? [];
      arr.push(seg);
      map.set(seg.pageIndex, arr);
    }
    return map;
  }, [artifact.segments]);

  const translatedCount = useMemo(
    () => artifact.segments.filter((s) => s.targetText && s.targetText.trim().length > 0).length,
    [artifact.segments]
  );

  const singleFitWidth = compact
    ? Math.max(240, containerWidth - 16)
    : Math.min(Math.max(380, containerWidth - 36), 920);
  const singleWidth = Math.round(singleFitWidth * renderZoom);
  const sideFitWidth = compact
    ? Math.max(150, Math.floor((containerWidth - 26) / 2))
    : Math.min(Math.max(260, Math.floor((containerWidth - 52) / 2)), 580);
  const sideWidth = Math.round(sideFitWidth * renderZoom);

  return (
    <div className="flex h-full flex-col">
      {/* Control Strip with Live Streaming Status */}
      <div
        className={cn(
          "flex shrink-0 items-center justify-between gap-2",
          compact
            ? "border-b border-[var(--m3-outline-variant)]/40 bg-[var(--m3-surface-container-low)]/85 px-3 py-1.5"
            : "mb-3 px-1"
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "truncate font-mono text-[11.5px] tabular-nums",
              compact ? "text-[var(--m3-on-surface-variant)]" : "text-zinc-500"
            )}
          >
            {pageCount > 0
              ? `双层实时渲染 · 第 ${currentPage + 1} / ${pageCount} 页`
              : "双层实时 PDF 渲染"}
          </span>
          {streaming && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1b4fd8]/12 px-2 py-0.5 text-[10.5px] font-semibold text-[#1b4fd8] tabular-nums">
              <Sparkles className="h-2.5 w-2.5 animate-pulse" />
              流式翻译 {translatedCount}/{artifact.segments.length}
              {typeof streamingPercent === "number" ? ` · ${Math.round(streamingPercent)}%` : ""}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            aria-label="缩小"
            title="缩小"
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-full cursor-pointer transition-colors",
              compact
                ? "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)]"
                : "text-zinc-600 hover:bg-zinc-200/70"
            )}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomFactor(1.0)}
            title="适应屏幕宽度"
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full px-2 font-mono text-[11px] font-medium tabular-nums cursor-pointer",
              compact
                ? "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)]"
                : "text-zinc-600 hover:bg-zinc-200/70"
            )}
          >
            {zoomFactor !== 1.0 && <Maximize2 className="h-2.5 w-2.5 opacity-70" />}
            {Math.round(zoomFactor * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
            aria-label="放大"
            title="放大"
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-full cursor-pointer transition-colors",
              compact
                ? "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)]"
                : "text-zinc-600 hover:bg-zinc-200/70"
            )}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {loading && (
        <div
          className={cn(
            "flex items-center justify-center gap-2 py-12 text-sm",
            compact ? "text-[var(--m3-on-surface-variant)]" : "text-zinc-500"
          )}
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          正在载入 PDF 原版底图...
        </div>
      )}

      {error && (
        <div
          className={cn(
            "m-3 rounded-2xl p-4 text-sm leading-relaxed",
            compact
              ? "bg-[var(--m3-error-container)] text-[var(--m3-on-error-container)]"
              : "border border-amber-200 bg-amber-50/70 text-amber-800"
          )}
        >
          双层 PDF 渲染不可用：{error}
        </div>
      )}

      <div
        ref={scrollWrapRef}
        className={cn("min-h-0 flex-1 overflow-auto", compact ? "px-2 pt-2.5 pb-6" : "pb-8")}
      >
        {pdfDoc &&
          Array.from({ length: pageCount }, (_, i) => (
            <VirtualizedPdfPageRow
              key={`${artifact.originalPath}-${i + 1}`}
              pdf={pdfDoc}
              pageNumber={i + 1}
              layoutMode={layoutMode}
              order={order}
              singleWidth={singleWidth}
              sideWidth={sideWidth}
              defaultAspect={defaultAspect}
              segments={segmentsByPage.get(i) ?? []}
              streaming={streaming}
              compact={compact}
              onBecomeVisible={(idx) => {
                setCurrentPage(idx);
                onVisiblePageChange?.(idx);
              }}
              onCopyText={onCopyText}
            />
          ))}
      </div>
    </div>
  );
}
