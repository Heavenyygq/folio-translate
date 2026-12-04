import type {
  BilingualDocumentArtifact,
  DocumentFormat,
  ProviderKind,
} from "@/types/ipc";

export interface DocumentHistoryEntry {
  id: string;
  kind: "document";
  createdAt: string;
  jobId: string;
  fileName: string;
  filePath: string;
  format: DocumentFormat;
  sourceLang: string;
  targetLang: string;
  provider: ProviderKind;
  model: string;
  pageCount: number;
  totalSegments: number;
  cacheHits: number;
  excerpt: string;
}

export interface TextHistoryEntry {
  id: string;
  kind: "text";
  createdAt: string;
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  provider: ProviderKind;
  model: string;
  cached: boolean;
  elapsedMs: number;
}

export type HistoryEntry = DocumentHistoryEntry | TextHistoryEntry;

const STORAGE_KEY = "folio-history-v1";
const MAX_HISTORY_ENTRIES = 60;

export function loadHistory(): HistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as HistoryEntry[];
  } catch {
    return [];
  }
}

function saveHistory(entries: HistoryEntry[]): HistoryEntry[] {
  const trimmed = entries.slice(0, MAX_HISTORY_ENTRIES);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // If localStorage is full, drop oldest half and retry
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(trimmed.slice(0, Math.max(10, Math.floor(trimmed.length / 2))))
        );
      } catch {
        // ignore
      }
    }
  }
  return trimmed;
}

export function addDocumentHistory(artifact: BilingualDocumentArtifact): HistoryEntry[] {
  const firstSeg = artifact.segments.find((s) => s.targetText?.trim()) ?? artifact.segments[0];
  const excerpt = (firstSeg?.targetText || firstSeg?.sourceText || "").slice(0, 140);
  const entry: DocumentHistoryEntry = {
    id: `doc-${artifact.jobId}`,
    kind: "document",
    createdAt: artifact.createdAt || new Date().toISOString(),
    jobId: artifact.jobId,
    fileName: artifact.meta.fileName,
    filePath: artifact.originalPath || artifact.meta.filePath,
    format: artifact.meta.format,
    sourceLang: artifact.sourceLang,
    targetLang: artifact.targetLang,
    provider: artifact.provider,
    model: artifact.model,
    pageCount: artifact.meta.pageCount,
    totalSegments: artifact.totalSegments,
    cacheHits: artifact.cacheHits,
    excerpt,
  };
  const current = loadHistory().filter((item) => item.id !== entry.id);
  return saveHistory([entry, ...current]);
}

export function addTextHistory(params: {
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  provider: ProviderKind;
  model: string;
  cached: boolean;
  elapsedMs: number;
}): HistoryEntry[] {
  const normalizedSource = params.sourceText.trim();
  const entry: TextHistoryEntry = {
    id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: "text",
    createdAt: new Date().toISOString(),
    sourceText: normalizedSource,
    translatedText: params.translatedText,
    sourceLang: params.sourceLang,
    targetLang: params.targetLang,
    provider: params.provider,
    model: params.model,
    cached: params.cached,
    elapsedMs: params.elapsedMs,
  };
  const current = loadHistory().filter(
    (item) =>
      !(
        item.kind === "text" &&
        item.sourceLang === entry.sourceLang &&
        item.targetLang === entry.targetLang &&
        item.sourceText === entry.sourceText
      )
  );
  return saveHistory([entry, ...current]);
}

export function deleteHistoryEntry(id: string): HistoryEntry[] {
  const next = loadHistory().filter((item) => item.id !== id);
  return saveHistory(next);
}

export function clearAllHistory(): HistoryEntry[] {
  return saveHistory([]);
}
