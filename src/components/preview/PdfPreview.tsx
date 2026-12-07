import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/types/src/display/api";
import { Loader2, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { readBinaryFile } from "@/lib/ipc";
import { PDFJS_ASSETS_BASE } from "@/lib/pdfLayoutExtractor";
import { cn } from "@/lib/utils";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

// Bounded LRU byte cache (avoids repeated multi-MB Tauri IPC reads when toggling views/layouts)
const PDF_BYTES_CACHE = new Map<string, Uint8Array>();
const MAX_PDF_CACHE_ENTRIES = 6;
const MAX_PDF_CACHE_BYTES = 36 * 1024 * 1024;
let pdfCacheTotalBytes = 0;

async function readPdfBytesCached(path: string): Promise<Uint8Array> {
  const hit = PDF_BYTES_CACHE.get(path);
  if (hit) {
    // Refresh LRU order
    PDF_BYTES_CACHE.delete(path);
    PDF_BYTES_CACHE.set(path, hit);
    return hit.slice();
  }
  const fresh = await readBinaryFile(path);
  if (fresh.byteLength <= MAX_PDF_CACHE_BYTES / 2) {
    while (
      PDF_BYTES_CACHE.size >= MAX_PDF_CACHE_ENTRIES ||
      pdfCacheTotalBytes + fresh.byteLength > MAX_PDF_CACHE_BYTES
    ) {
      const oldestKey = PDF_BYTES_CACHE.keys().next().value;
      if (!oldestKey) break;
      const evicted = PDF_BYTES_CACHE.get(oldestKey);
      if (evicted) pdfCacheTotalBytes -= evicted.byteLength;
      PDF_BYTES_CACHE.delete(oldestKey);
    }
    PDF_BYTES_CACHE.set(path, fresh);
    pdfCacheTotalBytes += fresh.byteLength;
    return fresh.slice();
  }
  return fresh;
}

interface PdfPageSlotProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultAspect: number;
  compact: boolean;
  onBecomeVisible?: (pageIndex: number) => void;
}

function PdfPageSlot({
  pdf,
  pageNumber,
  targetWidth,
  defaultAspect,
  compact,
  onBecomeVisible,
}: PdfPageSlotProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [nearViewport, setNearViewport] = useState(pageNumber <= 2);
  const [aspect, setAspect] = useState(defaultAspect);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = slotRef.current;
    if (!el) return;
    const nearObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setNearViewport(entry.isIntersecting);
      },
      { rootMargin: compact ? "520px 0px" : "800px 0px" }
    );
    nearObserver.observe(el);

    const activeObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          onBecomeVisible?.(pageNumber - 1);
        }
      },
      { threshold: 0.35 }
    );
    activeObserver.observe(el);

    return () => {
      nearObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [pageNumber, compact, onBecomeVisible]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!nearViewport) {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      setRendered(false);
      return;
    }

    let cancelled = false;
    let renderTask: RenderTask | null = null;

    async function drawPage() {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1.0 });
        const pageAspect = baseViewport.height / Math.max(baseViewport.width, 1);
        setAspect(pageAspect);

        const scale = Math.max(0.25, targetWidth / Math.max(baseViewport.width, 1));
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const targetCanvas = canvasRef.current;
        if (!targetCanvas || cancelled) return;

        targetCanvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        targetCanvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        targetCanvas.style.width = `${Math.round(viewport.width)}px`;
        targetCanvas.style.height = `${Math.round(viewport.height)}px`;

        const ctx = targetCanvas.getContext("2d", { alpha: false });
        if (!ctx || cancelled) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        renderTask = page.render({ canvasContext: ctx, viewport, canvas: targetCanvas });
        await renderTask.promise;
        if (!cancelled) {
          setRendered(true);
        }
      } catch (err) {
        if (!cancelled && !(err instanceof Error && err.name === "RenderingCancelledException")) {
          // Silently ignore transient cancellation errors during fast scroll/zoom
        }
      }
    }

    void drawPage();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore cancel races
      }
    };
  }, [pdf, pageNumber, targetWidth, nearViewport]);

  const estHeight = Math.max(140, Math.round(targetWidth * aspect));

  return (
    <div
      id={`folio-page-${pageNumber - 1}`}
      ref={slotRef}
      style={{ width: `${Math.round(targetWidth)}px`, minHeight: `${estHeight}px` }}
      className={cn(
        "relative mx-auto overflow-hidden bg-white transition-shadow",
        compact
          ? "mb-3 rounded-[14px] border border-black/10 shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
          : "mb-5 rounded-xl border border-zinc-200/80 shadow-sm"
      )}
    >
      <canvas ref={canvasRef} className="block" />
      {!rendered && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/95 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin opacity-60" />
          <span className="tabular-nums">第 {pageNumber} 页</span>
        </div>
      )}
      <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/45 px-2 py-0.5 font-mono text-[10px] font-medium text-white/95 tabular-nums backdrop-blur-[2px]">
        {pageNumber}
      </span>
    </div>
  );
}

export function PdfPreview({
  previewPath,
  compact = false,
  jumpToPage,
  onPageCountChange,
  onCurrentPageChange,
}: {
  previewPath: string;
  compact?: boolean;
  jumpToPage?: { pageIndex: number; seq: number } | null;
  onPageCountChange?: (count: number) => void;
  onCurrentPageChange?: (pageIndex: number) => void;
}) {
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [defaultAspect, setDefaultAspect] = useState(1.414);
  const [containerWidth, setContainerWidth] = useState(compact ? 360 : 820);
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
      const w = el.clientWidth;
      if (w > 120) {
        setContainerWidth(w);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadedPdf: PDFDocumentProxy | null = null;

    async function loadDocument() {
      setLoading(true);
      setError(null);
      setPdfDoc(null);
      try {
        const bytes = await readPdfBytesCached(previewPath);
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

    void loadDocument();
    return () => {
      cancelled = true;
      if (loadedPdf) {
        void loadedPdf.destroy().catch(() => {});
      }
    };
  }, [previewPath]);

  useEffect(() => {
    if (!jumpToPage) return;
    const el = document.getElementById(`folio-page-${jumpToPage.pageIndex}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [jumpToPage]);

  const baseFitWidth = compact
    ? Math.max(240, containerWidth - 16)
    : Math.min(Math.max(360, containerWidth - 28), 960);
  const targetWidth = Math.round(baseFitWidth * renderZoom);

  return (
    <div className="flex h-full flex-col">
      {/* Unified compact/desktop PDF control bar */}
      <div
        className={cn(
          "flex shrink-0 items-center justify-between gap-2",
          compact
            ? "border-b border-[var(--m3-outline-variant)]/40 bg-[var(--m3-surface-container-low)]/85 px-3 py-1.5"
            : "mb-3 px-1"
        )}
      >
        <span
          className={cn(
            "truncate font-mono text-[11.5px] tabular-nums",
            compact ? "text-[var(--m3-on-surface-variant)]" : "text-zinc-500"
          )}
        >
          {pageCount > 0
            ? `PDF 原版渲染 · 第 ${currentPage + 1} / ${pageCount} 页`
            : "PDF 原版渲染引擎"}
        </span>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomFactor((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            aria-label="缩小"
            title="缩小"
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-full cursor-pointer transition-colors",
              compact
                ? "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)] active:bg-[var(--m3-secondary-container)]"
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
                ? "bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface)] active:bg-[var(--m3-secondary-container)]"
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
          正在渲染 PDF 排版...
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
          PDF 原版预览不可用：{error}
        </div>
      )}

      <div
        ref={scrollWrapRef}
        className={cn(
          "min-h-0 flex-1 overflow-auto",
          compact ? "px-2 pt-2.5 pb-6" : "pb-8"
        )}
      >
        {pdfDoc &&
          Array.from({ length: pageCount }, (_, i) => (
            <PdfPageSlot
              key={`${previewPath}-${i + 1}`}
              pdf={pdfDoc}
              pageNumber={i + 1}
              targetWidth={targetWidth}
              defaultAspect={defaultAspect}
              compact={compact}
              onBecomeVisible={(idx) => {
                setCurrentPage(idx);
                onCurrentPageChange?.(idx);
              }}
            />
          ))}
      </div>
    </div>
  );
}
