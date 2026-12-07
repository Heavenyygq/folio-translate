import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { BilingualSegment } from "@/types/ipc";
import { readBinaryFile } from "@/lib/ipc";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export const PDFJS_ASSETS_BASE = import.meta.env.DEV
  ? "/node_modules/pdfjs-dist/"
  : `${import.meta.env.BASE_URL}pdfjs/`;

interface VisualSpan {
  str: string;
  x: number;
  y: number; // top in visual viewport coords
  bottom: number;
  w: number;
  h: number;
  fontSize: number;
}

interface VisualLine {
  text: string;
  x: number;
  right: number;
  y: number;
  bottom: number;
  fontSize: number;
}

function isSkippableNoise(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  // Pure page numbers or isolated punctuation / symbols
  if (/^[\d\s\-–—·•.,:;()[\]/\\|+=*]+$/.test(trimmed) && trimmed.length <= 8) {
    return true;
  }
  return false;
}

function joinLineText(prev: string, next: string): string {
  if (!prev) return next;
  if (!next) return prev;
  if (prev.endsWith("-") && /^[a-zA-Z]/.test(next)) {
    return `${prev.slice(0, -1)}${next}`;
  }
  const prevEnd = prev[prev.length - 1];
  const nextStart = next[0];
  const cjk = /[\u3000-\u9fff\uac00-\ud7af]/;
  if (cjk.test(prevEnd) && cjk.test(nextStart)) {
    return `${prev}${next}`;
  }
  if (/\s/.test(prevEnd) || /\s/.test(nextStart)) {
    return `${prev}${next}`;
  }
  return `${prev} ${next}`;
}

function detectBlockType(text: string, fontSize: number, medianFontSize: number): BilingualSegment["blockType"] {
  const trimmed = text.trim();
  if (/^([•·▪▸\-*]|\d+[.)、]|\(\d+\))\s+/.test(trimmed)) {
    return "list_item";
  }
  if (
    trimmed.length <= 140 &&
    fontSize >= medianFontSize * 1.15 &&
    !trimmed.endsWith(".") &&
    !trimmed.endsWith("。")
  ) {
    return "heading";
  }
  return "paragraph";
}

function buildLinesFromSpans(spans: VisualSpan[], pageWidth: number): VisualLine[] {
  if (spans.length === 0) return [];
  // Sort roughly top-to-bottom then left-to-right
  const sorted = [...spans].sort((a, b) => (Math.abs(a.y - b.y) > 2 ? a.y - b.y : a.x - b.x));

  const rows: VisualSpan[][] = [];
  for (const span of sorted) {
    let matchedRow: VisualSpan[] | null = null;
    for (let i = rows.length - 1; i >= Math.max(0, rows.length - 8); i -= 1) {
      const ref = rows[i][0];
      const yTol = Math.max(Math.min(ref.fontSize, span.fontSize) * 0.48, 3.5);
      if (Math.abs(ref.y - span.y) <= yTol) {
        matchedRow = rows[i];
        break;
      }
    }
    if (matchedRow) {
      matchedRow.push(span);
    } else {
      rows.push([span]);
    }
  }

  const lines: VisualLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    // Split a single visual row when there is a large column gutter gap
    const segments: VisualSpan[][] = [];
    let cur: VisualSpan[] = [];
    for (const span of row) {
      if (cur.length === 0) {
        cur.push(span);
        continue;
      }
      const prev = cur[cur.length - 1];
      const gap = span.x - (prev.x + prev.w);
      const colGapThreshold = Math.max(prev.fontSize * 2.8, pageWidth * 0.048);
      if (gap > colGapThreshold) {
        segments.push(cur);
        cur = [span];
      } else {
        cur.push(span);
      }
    }
    if (cur.length > 0) segments.push(cur);

    for (const seg of segments) {
      let text = "";
      let x = seg[0].x;
      let right = seg[0].x + seg[0].w;
      let y = seg[0].y;
      let bottom = seg[0].bottom;
      let fontWeightSum = 0;
      let fontLenSum = 0;

      for (let i = 0; i < seg.length; i += 1) {
        const s = seg[i];
        if (i > 0) {
          const prev = seg[i - 1];
          const gap = s.x - (prev.x + prev.w);
          const needsSpace = gap > Math.max(prev.fontSize * 0.18, 1.2);
          if (needsSpace && !text.endsWith(" ") && !s.str.startsWith(" ")) {
            text += " ";
          }
        }
        text += s.str;
        x = Math.min(x, s.x);
        right = Math.max(right, s.x + s.w);
        y = Math.min(y, s.y);
        bottom = Math.max(bottom, s.bottom);
        const len = Math.max(1, s.str.trim().length);
        fontWeightSum += s.fontSize * len;
        fontLenSum += len;
      }
      const cleaned = text.replace(/\s+/g, " ").trim();
      if (!cleaned) continue;
      lines.push({
        text: cleaned,
        x,
        right,
        y,
        bottom,
        fontSize: fontLenSum > 0 ? fontWeightSum / fontLenSum : seg[0].fontSize,
      });
    }
  }

  return lines;
}

function orderLinesByColumns(lines: VisualLine[], pageWidth: number): VisualLine[][] {
  if (lines.length === 0) return [];
  const mid = pageWidth * 0.5;
  const leftOnly = lines.filter((l) => l.right <= mid + pageWidth * 0.025 && l.right - l.x < pageWidth * 0.52);
  const rightOnly = lines.filter((l) => l.x >= mid - pageWidth * 0.025 && l.right - l.x < pageWidth * 0.52);

  // Treat as two-column layout only when both left and right columns have substantial lines
  if (leftOnly.length >= 4 && rightOnly.length >= 4) {
    const colTop = Math.min(
      Math.min(...leftOnly.map((l) => l.y)),
      Math.min(...rightOnly.map((l) => l.y))
    );
    const colBottom = Math.max(
      Math.max(...leftOnly.map((l) => l.bottom)),
      Math.max(...rightOnly.map((l) => l.bottom))
    );

    const headerLines: VisualLine[] = [];
    const leftCol: VisualLine[] = [];
    const rightCol: VisualLine[] = [];
    const footerLines: VisualLine[] = [];

    for (const line of lines) {
      const spansCenter = line.x < mid - pageWidth * 0.03 && line.right > mid + pageWidth * 0.03;
      if (spansCenter && line.y <= colTop + 12) {
        headerLines.push(line);
      } else if (spansCenter && line.y >= colBottom - 12) {
        footerLines.push(line);
      } else if (line.right <= mid + pageWidth * 0.03) {
        leftCol.push(line);
      } else if (line.x >= mid - pageWidth * 0.03) {
        rightCol.push(line);
      } else if (line.y < (colTop + colBottom) * 0.5) {
        headerLines.push(line);
      } else {
        footerLines.push(line);
      }
    }

    const byY = (a: VisualLine, b: VisualLine) => a.y - b.y;
    return [headerLines.sort(byY), leftCol.sort(byY), rightCol.sort(byY), footerLines.sort(byY)].filter(
      (group) => group.length > 0
    );
  }

  return [[...lines].sort((a, b) => (Math.abs(a.y - b.y) > 2 ? a.y - b.y : a.x - b.x))];
}

function groupLinesIntoBlocks(
  columnGroups: VisualLine[][],
  pageIndex: number,
  pageWidth: number,
  pageHeight: number,
  medianFontSize: number
): BilingualSegment[] {
  const MAX_BLOCK_CHARS = 780;
  const blocks: BilingualSegment[] = [];
  let blockIndex = 0;

  for (const lines of columnGroups) {
    let curLines: VisualLine[] = [];
    let curText = "";

    const flush = () => {
      if (curLines.length === 0) return;
      const text = curText.trim();
      if (!isSkippableNoise(text)) {
        const minX = Math.min(...curLines.map((l) => l.x));
        const maxR = Math.max(...curLines.map((l) => l.right));
        const minY = Math.min(...curLines.map((l) => l.y));
        const maxB = Math.max(...curLines.map((l) => l.bottom));
        const avgFont =
          curLines.reduce((acc, l) => acc + l.fontSize, 0) / curLines.length;

        const nx = Math.max(0, Math.min(0.98, minX / pageWidth));
        const ny = Math.max(0, Math.min(0.98, minY / pageHeight));
        const nw = Math.max(0.02, Math.min(1 - nx, (maxR - minX) / pageWidth));
        const nh = Math.max(0.008, Math.min(1 - ny, (maxB - minY) / pageHeight));

        blocks.push({
          id: `${pageIndex}:${blockIndex}`,
          pageIndex,
          blockType: detectBlockType(text, avgFont, medianFontSize),
          sourceText: text,
          targetText: "",
          cached: false,
          bbox: [
            Number(nx.toFixed(4)),
            Number(ny.toFixed(4)),
            Number(nw.toFixed(4)),
            Number(nh.toFixed(4)),
          ],
        });
        blockIndex += 1;
      }
      curLines = [];
      curText = "";
    };

    for (const line of lines) {
      if (curLines.length === 0) {
        curLines.push(line);
        curText = line.text;
        continue;
      }
      const prev = curLines[curLines.length - 1];
      const vGap = line.y - prev.bottom;
      const maxGap = Math.max(prev.fontSize * 0.95, 9);
      const fontRatio = line.fontSize / Math.max(prev.fontSize, 1);
      const startsList = /^([•·▪▸\-*]|\d+[.)、]|\(\d+\))\s+/.test(line.text);
      const leftShift = Math.abs(line.x - curLines[0].x);
      const sameRegion = leftShift <= pageWidth * 0.11;
      const tooLong = curText.length + line.text.length + 1 > MAX_BLOCK_CHARS;
      const prevLooksLikeHeading =
        prev.fontSize >= medianFontSize * 1.15 && curLines.length <= 2 && curText.length < 120;

      if (
        vGap > maxGap ||
        vGap < -prev.fontSize * 0.8 ||
        fontRatio < 0.82 ||
        fontRatio > 1.22 ||
        startsList ||
        !sameRegion ||
        tooLong ||
        (prevLooksLikeHeading && line.fontSize < prev.fontSize * 0.92)
      ) {
        flush();
        curLines.push(line);
        curText = line.text;
      } else {
        curLines.push(line);
        curText = joinLineText(curText, line.text);
      }
    }
    flush();
  }

  return blocks;
}

/**
 * Extracts structured, column-aware bilingual segments with normalized visual bounding boxes
 * directly via Mozilla's pdfjs-dist engine (zero Python / zero BabelDOC required).
 */
export async function extractPdfLayoutSegments(
  filePath: string,
  maxPages = 150
): Promise<BilingualSegment[]> {
  const bytes = await readBinaryFile(filePath);
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    cMapUrl: `${PDFJS_ASSETS_BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_ASSETS_BASE}standard_fonts/`,
  });
  const pdf = await loadingTask.promise;
  try {
    const total = Math.min(pdf.numPages, maxPages);
    const pageResults: BilingualSegment[][] = new Array(total);
    const BATCH_SIZE = 6;

    const extractSinglePage = async (pageNum: number): Promise<BilingualSegment[]> => {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const content = await page.getTextContent();
      const spans: VisualSpan[] = [];
      const fontSizes: number[] = [];

      for (const rawItem of content.items) {
        if (!("str" in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
        const fontHeight = Math.max(Math.hypot(tx[2], tx[3]), Math.hypot(tx[0], tx[1]), 6);
        const width = Math.max(Math.abs(rawItem.width || 0) * viewport.scale, fontHeight * 0.3);
        const x = tx[4];
        const baselineY = tx[5];
        const y = baselineY - fontHeight * 0.85;
        const bottom = baselineY + fontHeight * 0.22;
        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          x + width < 0 ||
          x > viewport.width ||
          bottom < 0 ||
          y > viewport.height
        ) {
          continue;
        }
        spans.push({
          str: rawItem.str,
          x: Math.max(0, x),
          y: Math.max(0, y),
          bottom: Math.min(viewport.height, bottom),
          w: Math.min(width, viewport.width - Math.max(0, x)),
          h: Math.max(fontHeight, bottom - y),
          fontSize: fontHeight,
        });
        fontSizes.push(fontHeight);
      }

      if (spans.length === 0) return [];
      fontSizes.sort((a, b) => a - b);
      const medianFontSize = fontSizes[Math.floor(fontSizes.length / 2)] || 10.5;
      const lines = buildLinesFromSpans(spans, viewport.width);
      const columns = orderLinesByColumns(lines, viewport.width);
      return groupLinesIntoBlocks(
        columns,
        pageNum - 1,
        viewport.width,
        viewport.height,
        medianFontSize
      );
    };

    for (let start = 1; start <= total; start += BATCH_SIZE) {
      const end = Math.min(total, start + BATCH_SIZE - 1);
      const jobs: Promise<void>[] = [];
      for (let pageNum = start; pageNum <= end; pageNum += 1) {
        jobs.push(
          extractSinglePage(pageNum).then((blocks) => {
            pageResults[pageNum - 1] = blocks;
          })
        );
      }
      await Promise.all(jobs);
    }

    const allSegments: BilingualSegment[] = [];
    for (const blocks of pageResults) {
      if (blocks && blocks.length > 0) {
        allSegments.push(...blocks);
      }
    }
    return allSegments;
  } finally {
    await pdf.destroy().catch(() => {});
  }
}
