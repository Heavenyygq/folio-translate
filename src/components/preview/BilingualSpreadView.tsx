import { useState, type CSSProperties } from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type {
  BilingualDocumentArtifact,
  BilingualOrder,
  BilingualSegment,
  LayoutMode,
} from "@/types/ipc";

function segmentToMarkdown(seg: BilingualSegment, useTarget: boolean): string {
  const text = useTarget ? seg.targetText || seg.sourceText : seg.sourceText;
  if (seg.blockType === "heading") return `## ${text}`;
  if (seg.blockType === "quote") return `> ${text}`;
  if (seg.blockType === "list_item") return `- ${text}`;
  if (seg.blockType === "code") return `\`\`\`\n${text}\n\`\`\``;
  if (seg.blockType === "figure") return `> **[图片文字]** ${text}`;
  return text;
}

export type ReaderFontScale = "normal" | "comfortable" | "large";

const FONT_SIZE_MAP: Record<ReaderFontScale, string> = {
  normal: "15px",
  comfortable: "16.5px",
  large: "18px",
};


export function BilingualSpreadView({
  artifact,
  layoutMode,
  order,
  fontScale = "comfortable",
  onCopySegment,
}: {
  artifact: BilingualDocumentArtifact;
  layoutMode: LayoutMode;
  order: BilingualOrder;
  fontScale?: ReaderFontScale;
  onCopySegment?: (feedback: string) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopyText(id: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onCopySegment?.(label);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1600);
    } catch {
      onCopySegment?.("复制失败，请手动选中文本");
    }
  }
  const pair = <T,>(source: T, target: T): [T, T] =>
    order === "source_first" ? [source, target] : [target, source];

  const readerStyle = {
    "--reader-font-size": FONT_SIZE_MAP[fontScale],
  } as CSSProperties;

  const pagesMap = new Map<number, BilingualSegment[]>();
  for (const seg of artifact.segments) {
    const list = pagesMap.get(seg.pageIndex) ?? [];
    list.push(seg);
    pagesMap.set(seg.pageIndex, list);
  }
  const pages = Array.from(pagesMap.entries()).sort((a, b) => a[0] - b[0]);

  if (layoutMode === "translated_only") {
    return (
      <div style={readerStyle} className="mx-auto max-w-[780px] space-y-6 pb-16">
        {pages.map(([pageIdx, segs]) => (
          <article
            id={`folio-page-${pageIdx}`}
            key={pageIdx}
            className="mica-sheet overflow-hidden rounded-[var(--radius-card)] border border-rule"
          >
            <header className="flex items-center justify-between border-b border-rule bg-lapis-tint/65 px-9 py-3 text-[13px]">
              <span className="inline-flex items-center gap-2 font-medium text-lapis">
                <span className="h-2 w-2 bg-lapis" />
                仅译文版 · 目标译文
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      `page-${pageIdx}`,
                      segs.map((s) => s.targetText || s.sourceText).join("\n\n"),
                      `已复制第 ${pageIdx + 1} 页译文`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-lapis-rule/80 bg-sheet/80 px-2.5 py-0.5 text-[12px] font-medium text-lapis transition-colors hover:bg-sheet cursor-pointer"
                >
                  {copiedId === `page-${pageIdx}` ? (
                    <Check className="h-3 w-3 text-verdigris" strokeWidth={2.2} />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.7} />
                  )}
                  {copiedId === `page-${pageIdx}` ? "已复制" : "复制本页"}
                </button>
                <span className="text-[13px] font-medium text-ink-muted tabular-nums">
                  第 {pageIdx + 1} / {pages.length} 页
                </span>
              </div>
            </header>
            <div className="folio-prose px-10 py-9 sm:px-12">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {segs.map((s) => segmentToMarkdown(s, true)).join("\n\n")}
              </ReactMarkdown>
            </div>
          </article>
        ))}
      </div>
    );
  }

  if (layoutMode === "side_by_side") {
    const [leftCol, rightCol] = pair(
      { title: "原文 · 原稿", isTarget: false },
      { title: "译文 · 目标语言", isTarget: true }
    );
    return (
      <div style={readerStyle} className="mx-auto max-w-[1160px] space-y-6 pb-16">
        {pages.map(([pageIdx, segs]) => (
          <section
            id={`folio-page-${pageIdx}`}
            key={pageIdx}
            className="mica-sheet overflow-hidden rounded-[var(--radius-card)] border border-rule"
          >
            <header className="grid grid-cols-1 border-b border-rule text-[13px] font-medium md:grid-cols-2">
              <div
                className={`flex items-baseline justify-between px-8 py-3 md:border-r md:border-rule ${
                  leftCol.isTarget
                    ? "bg-lapis-tint/75 text-lapis"
                    : "bg-vermilion-tint/75 text-vermilion"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <span
                    className={`h-2 w-2 ${
                      leftCol.isTarget ? "bg-lapis" : "bg-vermilion-solid"
                    }`}
                  />
                  {leftCol.title}
                </span>
                <span className="text-[12.5px] font-medium opacity-80 tabular-nums">
                  第 {pageIdx + 1} 页
                </span>
              </div>
              <div
                className={`hidden items-baseline justify-between px-8 py-3 md:flex ${
                  rightCol.isTarget
                    ? "bg-lapis-tint/75 text-lapis"
                    : "bg-vermilion-tint/75 text-vermilion"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <span
                    className={`h-2 w-2 ${
                      rightCol.isTarget ? "bg-lapis" : "bg-vermilion-solid"
                    }`}
                  />
                  {rightCol.title}
                </span>
                <span className="text-[12.5px] font-medium opacity-80 tabular-nums">
                  第 {pageIdx + 1} 页
                </span>
              </div>
            </header>

            <div className="divide-y divide-rule">
              {segs.map((seg) => {
                const [leftBlock, rightBlock] = pair(
                  { md: segmentToMarkdown(seg, false), raw: seg.sourceText, isTarget: false },
                  {
                    md: segmentToMarkdown(seg, true),
                    raw: seg.targetText || seg.sourceText,
                    isTarget: true,
                  }
                );
                return (
                  <div
                    key={seg.id}
                    className="group grid grid-cols-1 transition-colors duration-150 hover:bg-ochre-tint/25 md:grid-cols-2"
                  >
                    {[leftBlock, rightBlock].map((block, bIdx) => {
                      const copyKey = `${seg.id}-${block.isTarget ? "tgt" : "src"}`;
                      return (
                        <div
                          key={bIdx}
                          className={`folio-prose relative px-4 py-4 md:px-8 md:py-6 ${
                            bIdx === 0 ? "md:border-r md:border-rule" : ""
                          } ${
                            block.isTarget
                              ? "bg-lapis-tint/20 text-ink"
                              : "bg-vermilion-tint/15 text-ink-secondary"
                          }`}
                        >
                          {block.isTarget && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyText(copyKey, block.raw, "已复制该段译文")
                              }
                              title="复制该段译文"
                              className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-lapis-rule/80 bg-sheet/95 px-2 py-0.5 text-[11.5px] font-medium text-lapis opacity-100 shadow-xs transition-opacity duration-150 md:right-3 md:top-3 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-sheet cursor-pointer"
                            >
                              {copiedId === copyKey ? (
                                <Check className="h-3 w-3 text-verdigris" strokeWidth={2.2} />
                              ) : (
                                <Copy className="h-3 w-3" strokeWidth={1.7} />
                              )}
                              {copiedId === copyKey ? "已复制" : "复制"}
                            </button>
                          )}
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{block.md}</ReactMarkdown>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    );
  }

  if (layoutMode === "top_bottom") {
    return (
      <div style={readerStyle} className="mx-auto max-w-[820px] space-y-6 pb-16">
        {pages.map(([pageIdx, segs]) => (
          <section
            id={`folio-page-${pageIdx}`}
            key={pageIdx}
            className="mica-sheet overflow-hidden rounded-[var(--radius-card)] border border-rule"
          >
            <header className="flex items-baseline justify-between border-b border-rule bg-linen/65 px-4 py-2.5 text-[12.5px] md:px-9 md:py-3 md:text-[13px]">
              <span className="font-medium text-ink">
                上下逐段对照 · {order === "source_first" ? "原文在上，译文在下" : "译文在上，原文在下"}
              </span>
              <span className="shrink-0 text-[12px] font-medium text-ink-muted tabular-nums md:text-[13px]">
                第 {pageIdx + 1} / {pages.length} 页
              </span>
            </header>

            <div className="divide-y divide-rule px-3.5 py-2 sm:px-8 md:px-11">
              {segs.map((seg) => {
                const [top, bottom] = pair(
                  {
                    label: "原文 · 原稿",
                    md: segmentToMarkdown(seg, false),
                    raw: seg.sourceText,
                    isTarget: false,
                  },
                  {
                    label: "译文 · 目标语言",
                    md: segmentToMarkdown(seg, true),
                    raw: seg.targetText || seg.sourceText,
                    isTarget: true,
                  }
                );
                return (
                  <div key={seg.id} className="group space-y-4 py-6">
                    {[top, bottom].map((item, idx) => {
                      const copyKey = `${seg.id}-tb-${item.isTarget ? "tgt" : "src"}`;
                      return (
                        <div
                          key={idx}
                          className={
                            item.isTarget
                              ? "relative border-l-2 border-lapis bg-lapis-tint/35 px-5 py-3.5 transition-colors group-hover:bg-lapis-tint/50"
                              : "relative border-l-2 border-vermilion-solid bg-vermilion-tint/35 px-5 py-3.5 transition-colors group-hover:bg-vermilion-tint/50"
                          }
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <div
                              className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${
                                item.isTarget ? "text-lapis" : "text-vermilion"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 ${
                                  item.isTarget ? "bg-lapis" : "bg-vermilion-solid"
                                }`}
                              />
                              {item.label}
                            </div>
                            {item.isTarget && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(copyKey, item.raw, "已复制该段译文")
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-lapis-rule/80 bg-sheet/90 px-2 py-0.5 text-[11.5px] font-medium text-lapis opacity-100 transition-opacity duration-150 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-sheet cursor-pointer"
                              >
                                {copiedId === copyKey ? (
                                  <Check className="h-3 w-3 text-verdigris" strokeWidth={2.2} />
                                ) : (
                                  <Copy className="h-3 w-3" strokeWidth={1.7} />
                                )}
                                {copiedId === copyKey ? "已复制" : "复制"}
                              </button>
                            )}
                          </div>
                          <div
                            className={`folio-prose ${
                              item.isTarget ? "text-ink" : "text-ink-secondary"
                            }`}
                          >
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.md}</ReactMarkdown>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    );
  }

  // alternating_pages: full original leaf followed by full translated leaf
  return (
    <div style={readerStyle} className="mx-auto max-w-[780px] space-y-6 pb-16">
      {pages.map(([pageIdx, segs]) => {
        const srcSheet = {
          key: `${pageIdx}-src`,
          label: `第 ${pageIdx + 1} 页 · 原文页`,
          isTarget: false,
          md: segs.map((s) => segmentToMarkdown(s, false)).join("\n\n"),
        };
        const tgtSheet = {
          key: `${pageIdx}-tgt`,
          label: `第 ${pageIdx + 1} 页 · 译文页`,
          isTarget: true,
          md: segs.map((s) => segmentToMarkdown(s, true)).join("\n\n"),
        };
        const [firstSheet, secondSheet] = pair(srcSheet, tgtSheet);

        return (
          <div id={`folio-page-${pageIdx}`} key={pageIdx} className="space-y-4">
            {[firstSheet, secondSheet].map((sheet, idx) => (
              <article
                key={sheet.key}
                className={`mica-sheet overflow-hidden rounded-[var(--radius-card)] border border-rule ${
                  sheet.isTarget ? "border-t-2 border-t-lapis" : "border-t-2 border-t-vermilion-solid"
                }`}
              >
                <header
                  className={`flex items-baseline justify-between border-b border-rule px-9 py-3 text-[13px] ${
                    sheet.isTarget
                      ? "bg-lapis-tint/75 text-lapis"
                      : "bg-vermilion-tint/75 text-vermilion"
                  }`}
                >
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span
                      className={`h-2 w-2 ${
                        sheet.isTarget ? "bg-lapis" : "bg-vermilion-solid"
                      }`}
                    />
                    {sheet.label}
                  </span>
                  <span className="font-editorial text-[15px] font-semibold text-ochre tabular-nums">
                    页序 {pageIdx * 2 + idx + 1}
                  </span>
                </header>
                <div className="folio-prose px-4 py-5 sm:px-10 sm:py-8 md:px-12">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{sheet.md}</ReactMarkdown>
                </div>
              </article>
            ))}
          </div>
        );
      })}
    </div>
  );
}
