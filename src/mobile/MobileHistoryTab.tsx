import { useMemo, useState } from "react";
import { Check, Clock, Copy, FileText, Languages, Search, Trash2, X } from "lucide-react";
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
  const [filter, setFilter] = useState<"all" | "document" | "text">("all");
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
    <div className="flex h-full flex-col bg-[var(--m3-surface)]">
      {/* M3 Top App Bar (64dp + safe inset) */}
      <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
        <div className="flex h-16 items-center justify-between px-4">
          <span className="m3-editorial-title text-[23px] leading-7 font-semibold text-[var(--m3-on-surface)]">
            历史记录
          </span>
          {history.length > 0 &&
            (confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="h-9 rounded-full bg-[var(--m3-error)] px-3.5 text-[12.5px] font-medium text-white cursor-pointer"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="h-9 rounded-full bg-[var(--m3-surface-container-high)] px-3 text-[12.5px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-high)] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                清空
              </button>
            ))}
        </div>
      </header>

      {/* M3 Search Bar (56dp pill) + Segmented Filter Chips */}
      <div className="shrink-0 space-y-3 px-4 pb-3">
        <div className="flex h-13 items-center gap-3 rounded-full bg-[var(--m3-surface-container-high)] px-4">
          <Search className="h-5 w-5 shrink-0 text-[var(--m3-on-surface-variant)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索文档名、原文或译文"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-variant)]/70 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          )}
        </div>

        <div className="flex gap-2">
          {(
            [
              { id: "all", label: `全部 (${history.length})` },
              { id: "document", label: "文档" },
              { id: "text", label: "快译" },
            ] as const
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={cn(
                  "inline-flex h-8 items-center rounded-lg px-3.5 text-[13px] font-medium transition-colors cursor-pointer",
                  active
                    ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                    : "border border-[var(--m3-outline-variant)] bg-transparent text-[var(--m3-on-surface-variant)]"
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* History List */}
      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center pb-12 text-center text-[var(--m3-on-surface-variant)]">
            <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--m3-surface-container-high)]">
              <Clock className="h-7 w-7 opacity-60" />
            </span>
            <div className="text-[15px] font-medium text-[var(--m3-on-surface)]">
              {history.length === 0 ? "暂无翻译记录" : "未找到匹配内容"}
            </div>
            <div className="mt-1 text-[13px]">
              {history.length === 0 ? "文档与快译记录会自动保存在本地" : "尝试换个关键词搜索"}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                onClick={() => onSelectEntry(entry)}
                className="rounded-[20px] bg-[var(--m3-surface-container-low)] p-4 active:bg-[var(--m3-surface-container-high)] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        entry.kind === "document"
                          ? "bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]"
                          : "bg-[var(--m3-tertiary-container)] text-[var(--m3-on-tertiary-container)]"
                      )}
                    >
                      {entry.kind === "document" ? (
                        <FileText className="h-4 w-4" />
                      ) : (
                        <Languages className="h-4 w-4" />
                      )}
                    </span>
                    <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--m3-on-surface-variant)]">
                      <ProviderIcon provider={entry.provider} className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {getLanguageLabel(entry.sourceLang)} → {getLanguageLabel(entry.targetLang)}
                      </span>
                      <span className="shrink-0">· {formatRelativeTime(entry.createdAt)}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                    {entry.kind === "text" && (
                      <button
                        type="button"
                        onClick={() => void copyText(entry.id, entry.translatedText)}
                        aria-label="复制译文"
                        className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
                      >
                        {copiedId === entry.id ? (
                          <Check className="h-4 w-4 text-[var(--m3-tertiary)]" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.id)}
                      aria-label="删除"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {entry.kind === "document" ? (
                  <div className="mt-2.5">
                    <div className="truncate text-[15px] font-medium text-[var(--m3-on-surface)]">
                      {entry.fileName}
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--m3-on-surface-variant)]">
                      {entry.format.toUpperCase()} · {entry.totalSegments} 段双语内容
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1">
                    <div className="line-clamp-2 text-[13.5px] text-[var(--m3-on-surface-variant)]">
                      {entry.sourceText}
                    </div>
                    <div className="line-clamp-2 text-[15px] font-medium text-[var(--m3-on-surface)]">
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
