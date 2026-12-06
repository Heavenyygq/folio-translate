import { useMemo, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  FileText,
  Languages,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { HistoryEntry } from "@/lib/history";
import { cn, formatRelativeTime, getLanguageLabel } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";

export function MobileHistoryTab({
  history,
  onSelectEntry,
  onDeleteEntry,
  onClearAll,
}: {
  history: HistoryEntry[];
  onSelectEntry: (entry: HistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "text" | "document">("all");
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (filter !== "all" && item.kind !== filter) return false;
      if (!q) return true;
      if (item.kind === "document") {
        return item.fileName.toLowerCase().includes(q);
      }
      return (
        item.sourceText.toLowerCase().includes(q) ||
        item.translatedText.toLowerCase().includes(q)
      );
    });
  }, [history, filter, query]);

  async function copyText(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="safe-top flex shrink-0 items-center justify-between px-4 pt-3 pb-2">
        <span className="font-editorial text-[22px] font-bold tracking-[-0.02em] text-ink">
          翻译记录
        </span>
        {history.length > 0 && (
          confirmClear ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="rounded-full bg-vermilion-solid px-3 py-1.5 text-[12px] font-bold text-white cursor-pointer"
              >
                确认清空
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-full border border-rule bg-sheet px-2.5 py-1.5 text-[12px] font-medium text-ink-secondary cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold text-ink-muted active:bg-vermilion-tint active:text-vermilion cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空
            </button>
          )
        )}
      </header>

      {/* Search & Filter */}
      <div className="shrink-0 space-y-2.5 px-4 pb-2.5">
        <div className="mica-surface flex h-11 items-center gap-2 rounded-full border px-3.5">
          <Search className="h-4 w-4 shrink-0 text-ink-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索历史原文、译文或文档名..."
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-muted/65 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="flex h-7 w-7 items-center justify-center rounded-full text-ink-muted cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-full border border-rule bg-linen/75 p-1">
          {(
            [
              { id: "all", label: `全部 (${history.length})` },
              { id: "text", label: "快译" },
              { id: "document", label: "文档" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "h-8 rounded-full text-[12.5px] font-semibold transition-colors cursor-pointer",
                filter === tab.id ? "bg-sheet text-lapis shadow-xs" : "text-ink-secondary"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* History List */}
      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center text-ink-muted">
            <Clock className="mb-3 h-9 w-9 opacity-35" strokeWidth={1.6} />
            <div className="text-[14.5px] font-semibold text-ink-secondary">
              {history.length === 0 ? "还没有翻译记录" : "没有找到匹配记录"}
            </div>
            <div className="mt-1 text-[12.5px]">
              {history.length === 0 ? "快译、拍照识图与文档翻译都会自动保存在这里" : "换个关键词试试"}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                onClick={() => onSelectEntry(entry)}
                className="mica-sheet rounded-[20px] border border-rule p-4 active:scale-[0.99] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        entry.kind === "document"
                          ? "bg-lapis-tint text-lapis"
                          : "bg-verdigris-tint text-verdigris"
                      )}
                    >
                      {entry.kind === "document" ? (
                        <FileText className="h-4 w-4" />
                      ) : (
                        <Languages className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
                        <ProviderIcon provider={entry.provider} className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {getLanguageLabel(entry.sourceLang)} → {getLanguageLabel(entry.targetLang)}
                        </span>
                        <span>· {formatRelativeTime(entry.createdAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    {entry.kind === "text" && (
                      <button
                        type="button"
                        onClick={() => void copyText(entry.id, entry.translatedText)}
                        aria-label="复制译文"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted active:bg-sheet cursor-pointer"
                      >
                        {copiedId === entry.id ? (
                          <Check className="h-4 w-4 text-verdigris" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.id)}
                      aria-label="删除记录"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted active:bg-vermilion-tint active:text-vermilion cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {entry.kind === "document" ? (
                  <div className="mt-2">
                    <div className="truncate text-[15px] font-bold text-ink">{entry.fileName}</div>
                    <div className="mt-0.5 text-[12px] text-ink-muted">
                      {entry.format.toUpperCase()} · {entry.totalSegments} 段双语内容 · 点此继续阅读
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1">
                    <div className="line-clamp-2 text-[14px] text-ink-secondary">
                      {entry.sourceText}
                    </div>
                    <div className="line-clamp-2 text-[15px] font-semibold text-ink">
                      {entry.translatedText}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
