import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Clock,
  Copy,
  Database,
  FileText,
  Languages,
  Search,
  Trash2,
} from "lucide-react";
import type {
  DocumentHistoryEntry,
  HistoryEntry,
  TextHistoryEntry,
} from "@/lib/history";
import { cn, formatRelativeTime, getLanguageLabel, getProviderLabel } from "@/lib/utils";
import { Button, Input } from "@/components/ui/primitives";
import { ProviderIcon } from "@/components/ui/ProviderIcon";

type FilterKind = "all" | "document" | "text";

const FORMAT_BADGE: Record<string, { label: string; dot: string }> = {
  pdf: { label: "PDF", dot: "bg-vermilion-solid" },
  docx: { label: "Word", dot: "bg-lapis" },
  pptx: { label: "PPT", dot: "bg-ochre-solid" },
  md: { label: "Markdown", dot: "bg-verdigris-solid" },
};

export function HistoryPanel({
  entries,
  onOpenDocument,
  onOpenText,
  onDeleteEntry,
  onClearAll,
}: {
  entries: HistoryEntry[];
  onOpenDocument: (entry: DocumentHistoryEntry) => void;
  onOpenText: (entry: TextHistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
}) {
  const [filter, setFilter] = useState<FilterKind>("all");
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const counts = useMemo(() => {
    let doc = 0;
    let text = 0;
    for (const e of entries) {
      if (e.kind === "document") doc += 1;
      else text += 1;
    }
    return { all: entries.length, document: doc, text };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (filter !== "all" && item.kind !== filter) return false;
      if (!q) return true;
      if (item.kind === "document") {
        return (
          item.fileName.toLowerCase().includes(q) ||
          item.excerpt.toLowerCase().includes(q) ||
          item.model.toLowerCase().includes(q)
        );
      }
      return (
        item.sourceText.toLowerCase().includes(q) ||
        item.translatedText.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q)
      );
    });
  }, [entries, filter, query]);

  async function handleCopy(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
    }, 1600);
  }

  return (
    <div className="motion-enter mx-auto flex h-full max-w-[1120px] flex-col px-8 py-7">
      {/* Header & Filter Strip */}
      <div className="mica-surface mb-5 rounded-md border border-rule border-t-2 border-t-ochre-solid px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-[24px] font-bold tracking-[-0.02em] text-ink">
              翻译历史记录
            </h1>
            <p className="mt-0.5 text-[13px] text-ink-muted tabular-nums">
              共保存 {counts.all} 条记录（文档 {counts.document} · 文本 {counts.text}），点击可直接恢复阅读或编辑
            </p>
          </div>

          {entries.length > 0 && (
            <div className="flex items-center gap-2">
              {confirmClear ? (
                <>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                  >
                    确认清空全部
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
                    取消
                  </Button>
                </>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)}>
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                  清空历史
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Search + Filter Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3.5">
          <div className="relative min-w-[240px] flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              strokeWidth={1.6}
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文件名、原文、译文或模型..."
              className="h-9 pl-9 text-[13.5px]"
            />
          </div>

          <div
            role="tablist"
            aria-label="历史类型筛选"
            className="inline-flex overflow-hidden rounded-full border border-rule-strong bg-sheet/80 text-[12.5px]"
          >
            {(
              [
                { id: "all", label: `全部 (${counts.all})` },
                { id: "document", label: `文档 (${counts.document})` },
                { id: "text", label: `文本 (${counts.text})` },
              ] as const
            ).map((tabItem, idx) => (
              <button
                key={tabItem.id}
                type="button"
                role="tab"
                aria-selected={filter === tabItem.id}
                onClick={() => setFilter(tabItem.id)}
                className={cn(
                  "px-3.5 py-1.5 font-medium transition-colors tabular-nums cursor-pointer",
                  idx > 0 && "border-l border-rule",
                  filter === tabItem.id
                    ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                    : "text-ink-secondary hover:bg-vellum/60 hover:text-ink"
                )}
              >
                {tabItem.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scrollable History List */}
      <div className="flex-1 overflow-y-auto pr-1 pb-8">
        {filtered.length === 0 ? (
          <div className="mica-sheet flex flex-col items-center justify-center rounded-md border border-rule px-8 py-16 text-center">
            <Clock className="h-9 w-9 text-ink-muted/60" strokeWidth={1.4} />
            <div className="mt-3 font-editorial text-[18px] font-semibold text-ink">
              {entries.length === 0 ? "暂无翻译历史" : "未找到匹配的历史记录"}
            </div>
            <p className="mt-1 max-w-sm text-[13.5px] text-ink-muted">
              {entries.length === 0
                ? "完成文档翻译或文本翻译后，记录会自动保存在本地，随时可以一键恢复排版或复制译文。"
                : "尝试更换搜索关键词，或切换上方的文档 / 文本筛选标签。"}
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filtered.map((entry) => {
              if (entry.kind === "document") {
                const fmt = FORMAT_BADGE[entry.format] ?? {
                  label: entry.format.toUpperCase(),
                  dot: "bg-ink-muted",
                };
                return (
                  <article
                    key={entry.id}
                    className="mica-sheet rounded-md border border-rule border-l-[3px] border-l-lapis p-5 transition-[border-color,transform] duration-150 hover:border-rule-strong"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
                          <span className="inline-flex items-center gap-1.5 rounded-xs border border-rule bg-vellum/80 px-2 py-0.5 font-semibold text-ink">
                            <span className={cn("h-2 w-2 rounded-xs", fmt.dot)} />
                            {fmt.label}
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-ink-secondary">
                            {getLanguageLabel(entry.sourceLang)}
                            <ArrowRight className="h-3 w-3 text-ink-muted" />
                            {getLanguageLabel(entry.targetLang)}
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-sheet px-2.5 py-0.5 text-ink-secondary">
                            <ProviderIcon provider={entry.provider} className="h-3.5 w-3.5" />
                            <span>{getProviderLabel(entry.provider)}</span>
                            <span className="text-ink-muted">· {entry.model}</span>
                          </span>
                          <span className="tabular-nums">{formatRelativeTime(entry.createdAt)}</span>
                        </div>

                        <h2 className="font-editorial mt-2 flex items-center gap-2 truncate text-[18px] font-bold text-ink">
                          <FileText className="h-4 w-4 shrink-0 text-lapis" strokeWidth={1.7} />
                          <span className="truncate">{entry.fileName}</span>
                        </h2>

                        {entry.excerpt && (
                          <p className="mt-1.5 line-clamp-2 text-[13.5px] leading-relaxed text-ink-secondary">
                            {entry.excerpt}
                          </p>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[12px] text-ink-muted tabular-nums">
                          <span>共 {entry.pageCount} 页 / {entry.totalSegments} 段</span>
                          {entry.cacheHits > 0 && (
                            <span className="inline-flex items-center gap-1 text-verdigris">
                              <Database className="h-3 w-3" strokeWidth={1.7} />
                              复用缓存 {entry.cacheHits} 段
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => onOpenDocument(entry)}>
                          <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                          继续排版
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onDeleteEntry(entry.id)}
                          title="删除该条记录"
                        >
                          <Trash2 className="h-4 w-4 text-ink-muted hover:text-vermilion" strokeWidth={1.6} />
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              }

              // Text history card
              return (
                <article
                  key={entry.id}
                  className="mica-sheet rounded-md border border-rule border-l-[3px] border-l-verdigris-solid p-5 transition-[border-color,transform] duration-150 hover:border-rule-strong"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
                      <span className="inline-flex items-center gap-1 rounded-xs border border-verdigris-rule bg-verdigris-tint px-2 py-0.5 font-semibold text-verdigris">
                        <Languages className="h-3 w-3" strokeWidth={1.8} />
                        文本
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-ink-secondary">
                        {getLanguageLabel(entry.sourceLang)}
                        <ArrowRight className="h-3 w-3 text-ink-muted" />
                        {getLanguageLabel(entry.targetLang)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-sheet px-2.5 py-0.5 text-ink-secondary">
                        <ProviderIcon provider={entry.provider} className="h-3.5 w-3.5" />
                        <span>{getProviderLabel(entry.provider)}</span>
                        <span className="text-ink-muted">· {entry.model}</span>
                      </span>
                      {entry.cached && (
                        <span className="inline-flex items-center gap-1 text-verdigris">
                          <Database className="h-3 w-3" strokeWidth={1.7} />
                          命中缓存
                        </span>
                      )}
                      <span className="tabular-nums">{formatRelativeTime(entry.createdAt)}</span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopy(entry.id, entry.translatedText)}
                      >
                        {copiedId === entry.id ? (
                          <Check className="h-3.5 w-3.5 text-verdigris" strokeWidth={2.2} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                        )}
                        {copiedId === entry.id ? "已复制" : "复制译文"}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => onOpenText(entry)}>
                        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
                        载入编辑
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onDeleteEntry(entry.id)}
                        title="删除该条记录"
                      >
                        <Trash2 className="h-4 w-4 text-ink-muted hover:text-vermilion" strokeWidth={1.6} />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-[4px] border border-vermilion-rule/70 bg-vermilion-tint/35 px-3.5 py-2.5">
                      <div className="mb-1 text-[11.5px] font-medium text-vermilion">原文</div>
                      <p className="line-clamp-3 text-[13.5px] leading-relaxed text-ink-secondary whitespace-pre-wrap">
                        {entry.sourceText}
                      </p>
                    </div>
                    <div className="rounded-[4px] border border-lapis-rule/70 bg-lapis-tint/35 px-3.5 py-2.5">
                      <div className="mb-1 text-[11.5px] font-medium text-lapis">译文</div>
                      <p className="line-clamp-3 text-[13.5px] leading-relaxed text-ink whitespace-pre-wrap">
                        {entry.translatedText}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
