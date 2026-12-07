import { useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  CornerDownLeft,
  Droplets,
  FileText,
  HelpCircle,
  Languages,
  Moon,
  PanelLeft,
  Plus,
  ScrollText,
  Search,
  Settings2,
} from "lucide-react";
import type { HistoryEntry } from "@/lib/history";
import { isMacPlatform } from "@/lib/ipc";
import { THEME_OPTIONS, type AppTheme } from "@/lib/theme";
import { cn, formatRelativeTime, getLanguageLabel } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { HifiThemeIcon, PosterThemeIcon } from "@/components/ui/RetroGraphics";

export interface CommandAction {
  id: string;
  group: "快捷操作" | "切换主题" | "最近历史";
  label: string;
  subtitle?: string;
  shortcut?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

const THEME_ICON_MAP: Record<AppTheme, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  "liquid-glass": Droplets,
  parchment: ScrollText,
  "dark-glass": Moon,
  "retro-poster": PosterThemeIcon,
  "retro-hifi": HifiThemeIcon,
};

export function CommandPalette({
  open,
  onClose,
  history,
  activeTheme,
  onNewDocument,
  onSwitchTab,
  onOpenSettings,
  onOpenOnboarding,
  onToggleSidebar,
  onSelectTheme,
  onSelectHistory,
}: {
  open: boolean;
  onClose: () => void;
  history: HistoryEntry[];
  activeTheme: AppTheme;
  onNewDocument: () => void;
  onSwitchTab: (tab: "documents" | "text") => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
  onToggleSidebar: () => void;
  onSelectTheme: (theme: AppTheme) => void;
  onSelectHistory: (entry: HistoryEntry) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [open]);

  const isMac = isMacPlatform();
  const mod = isMac ? "⌘" : "Ctrl+";

  const items = useMemo<CommandAction[]>(() => {
    const base: CommandAction[] = [
      {
        id: "cmd-new-doc",
        group: "快捷操作",
        label: "新建文档翻译",
        subtitle: "上传 PDF、Word、PPT 或 Markdown",
        shortcut: `${mod}N`,
        icon: <Plus className="h-4 w-4 text-lapis" strokeWidth={1.9} />,
        onSelect: () => {
          onNewDocument();
          onClose();
        },
      },
      {
        id: "cmd-tab-doc",
        group: "快捷操作",
        label: "切换到文档翻译工作台",
        icon: <FileText className="h-4 w-4 text-lapis" strokeWidth={1.8} />,
        onSelect: () => {
          onSwitchTab("documents");
          onClose();
        },
      },
      {
        id: "cmd-tab-text",
        group: "快捷操作",
        label: "切换到文本翻译",
        shortcut: `${mod}T`,
        icon: <Languages className="h-4 w-4 text-verdigris" strokeWidth={1.8} />,
        onSelect: () => {
          onSwitchTab("text");
          onClose();
        },
      },
      {
        id: "cmd-settings",
        group: "快捷操作",
        label: "打开设置（AI 连接 / 外观背景 / 引擎）",
        shortcut: `${mod},`,
        icon: <Settings2 className="h-4 w-4 text-ink-secondary" strokeWidth={1.8} />,
        onSelect: () => {
          onOpenSettings();
          onClose();
        },
      },
      {
        id: "cmd-onboarding",
        group: "快捷操作",
        label: "打开新手引导与功能介绍",
        subtitle: "查看核心特性、三步翻译流程、主题试选与快捷键",
        icon: <HelpCircle className="h-4 w-4 text-ochre" strokeWidth={1.8} />,
        onSelect: () => {
          onOpenOnboarding();
          onClose();
        },
      },
      {
        id: "cmd-sidebar",
        group: "快捷操作",
        label: "展开或收起左侧边栏",
        shortcut: `${mod}B`,
        icon: <PanelLeft className="h-4 w-4 text-ink-secondary" strokeWidth={1.8} />,
        onSelect: () => {
          onToggleSidebar();
          onClose();
        },
      },
      ...THEME_OPTIONS.map<CommandAction>((t) => {
        const Icon = THEME_ICON_MAP[t.id];
        return {
          id: `cmd-theme-${t.id}`,
          group: "切换主题",
          label: `切换主题：${t.label}`,
          subtitle: t.id === activeTheme ? "当前使用中" : t.desc,
          icon: <Icon className="h-4 w-4 text-ink-secondary" strokeWidth={1.8} />,
          onSelect: () => {
            onSelectTheme(t.id);
            onClose();
          },
        };
      }),
      ...history.slice(0, 12).map<CommandAction>((entry) => ({
        id: `cmd-hist-${entry.id}`,
        group: "最近历史",
        label:
          entry.kind === "document"
            ? entry.fileName
            : entry.sourceText.replace(/\s+/g, " ").trim().slice(0, 60),
        subtitle: `${getLanguageLabel(entry.sourceLang)} → ${getLanguageLabel(
          entry.targetLang
        )} · ${formatRelativeTime(entry.createdAt)}`,
        icon: <ProviderIcon provider={entry.provider} className="h-4 w-4" />,
        onSelect: () => {
          onSelectHistory(entry);
          onClose();
        },
      })),
    ];

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false) ||
        item.group.includes(q)
    );
  }, [
    query,
    history,
    activeTheme,
    onNewDocument,
    onSwitchTab,
    onOpenSettings,
    onToggleSidebar,
    onSelectTheme,
    onSelectHistory,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === "Enter" && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].onSelect();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, activeIndex, onClose]);

  if (!open) return null;

  const groups = Array.from(new Set(items.map((i) => i.group)));

  return (
    <div
      className="motion-overlay fixed inset-0 z-50 flex items-start justify-center bg-black/24 px-4 pt-[12vh] backdrop-blur-[6px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="快捷指令面板"
        className="motion-dialog acrylic-modal w-full max-w-[540px] overflow-hidden rounded-[var(--radius-shell)]"
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-rule px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.8} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索历史记录、切换主题或执行命令..."
            className="flex-1 bg-transparent text-[14.5px] text-ink placeholder:text-ink-muted/75 focus:outline-none"
          />
          <kbd className="keycap">Esc</kbd>
        </div>

        {/* Results List */}
        <div className="max-h-[54vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center text-[13px] text-ink-muted">
              <Clock className="mb-2 h-5 w-5 opacity-60" strokeWidth={1.5} />
              没有找到匹配的命令或历史记录
            </div>
          ) : (
            groups.map((groupName) => (
              <div key={groupName} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-[11px] font-semibold tracking-[0.04em] text-ink-muted">
                  {groupName}
                </div>
                <div className="space-y-0.5">
                  {items
                    .map((item, globalIdx) => ({ item, globalIdx }))
                    .filter(({ item }) => item.group === groupName)
                    .map(({ item, globalIdx }) => {
                      const active = globalIdx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(globalIdx)}
                          onClick={item.onSelect}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-100 cursor-pointer",
                            active
                              ? "bg-lapis-tonal text-lapis-on-tonal"
                              : "text-ink-secondary hover:bg-sheet/70 hover:text-ink"
                          )}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sheet/80 shadow-xs">
                            {item.icon}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              className={cn(
                                "truncate text-[13.5px]",
                                active ? "font-semibold text-lapis-on-tonal" : "font-medium text-ink"
                              )}
                            >
                              {item.label}
                            </div>
                            {item.subtitle && (
                              <div className="truncate text-[11.5px] text-ink-muted">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                          {active ? (
                            <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-75" />
                          ) : item.shortcut ? (
                            <kbd className="keycap opacity-75">{item.shortcut}</kbd>
                          ) : null}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hint */}
        <div className="flex items-center justify-between border-t border-rule px-4 py-2 text-[11.5px] text-ink-muted">
          <span>↑ ↓ 选择 · Enter 执行</span>
          <span>{isMac ? "⌘K 随时唤起" : "Ctrl + K 随时唤起"}</span>
        </div>
      </div>
    </div>
  );
}
