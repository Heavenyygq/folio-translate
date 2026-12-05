import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, HelpCircle, Menu, Minus, PanelLeftOpen, Search, Square, X } from "lucide-react";
import { isTauriRuntime } from "@/lib/ipc";
import { cn } from "@/lib/utils";

function detectHostChrome(): "macos" | "mobile" | "windows" {
  if (typeof navigator === "undefined") return "windows";
  const ua = navigator.userAgent || "";
  const plat = navigator.platform || "";
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return "mobile";
  if (/Mac/i.test(plat) || /Macintosh/i.test(ua)) return "macos";
  return "windows";
}

/**
 * Flagship unified frameless titlebar (macOS Tahoe / Linear / Arc style):
 * - Full drag region across empty chrome
 * - Left: sidebar restore button + crisp breadcrumb
 * - Center: Liquid Glass Command Palette pill (Ctrl + K)
 * - Right: integrated window controls
 */
export function TitleBar({
  sidebarCollapsed,
  activeTabLabel,
  onExpandSidebar,
  onOpenMobileDrawer,
  onOpenCommandPalette,
  onOpenOnboarding,
}: {
  sidebarCollapsed: boolean;
  activeTabLabel: string;
  onExpandSidebar: () => void;
  onOpenMobileDrawer?: () => void;
  onOpenCommandPalette: () => void;
  onOpenOnboarding: () => void;
}) {
  const [maximized, setMaximized] = useState(false);
  const inTauri = isTauriRuntime();
  const hostChrome = detectHostChrome();
  const showWindowControls = hostChrome === "windows";

  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => {});
    let unlisten: (() => void) | undefined;
    void win
      .onResized(() => {
        void win.isMaximized().then(setMaximized).catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, [inTauri]);

  function handleMinimize() {
    if (!inTauri) return;
    void getCurrentWindow().minimize();
  }

  function handleToggleMaximize() {
    if (!inTauri) return;
    void getCurrentWindow().toggleMaximize();
  }

  function handleClose() {
    if (!inTauri) return;
    void getCurrentWindow().close();
  }

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={showWindowControls || hostChrome === "macos" ? handleToggleMaximize : undefined}
      className={cn(
        "folio-titlebar safe-top grid min-h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3.5 select-none",
        hostChrome === "macos" && inTauri && "pl-[78px]"
      )}
    >
      {/* Left: Mobile Drawer Button / Desktop Expand Sidebar + Breadcrumb */}
      <div data-tauri-drag-region className="flex items-center gap-2">
        {onOpenMobileDrawer && (
          <button
            type="button"
            onClick={onOpenMobileDrawer}
            aria-label="打开历史与菜单"
            className="mica-surface inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border text-ink md:hidden cursor-pointer"
          >
            <Menu className="h-4 w-4" strokeWidth={1.8} />
          </button>
        )}
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={onExpandSidebar}
            title="展开侧边栏与历史记录"
            className="mica-surface hidden h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium text-ink transition-transform duration-150 hover:scale-105 active:scale-95 md:inline-flex cursor-pointer"
          >
            <PanelLeftOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
            <span>侧栏</span>
          </button>
        )}
        <div data-tauri-drag-region className="folio-titlebar-title flex items-center gap-1.5 text-[12.5px]">
          <span data-tauri-drag-region className="font-semibold text-ink/85">
            Folio Translate
          </span>
          <span data-tauri-drag-region className="text-ink-muted/50">
            /
          </span>
          <span data-tauri-drag-region className="text-ink-muted">
            {activeTabLabel}
          </span>
        </div>
      </div>

      {/* Center: Flagship Command Palette Trigger Pill */}
      <button
        type="button"
        onClick={onOpenCommandPalette}
        title="打开快捷指令面板 (Ctrl+K)"
        className="folio-titlebar-cmd mica-surface hidden h-7.5 w-[280px] items-center justify-between gap-2 rounded-full border px-3 text-[12px] text-ink-muted transition-[transform,border-color,color] duration-150 hover:scale-[1.015] hover:border-rule-strong hover:text-ink active:scale-[0.985] md:flex cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Search className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.8} />
          <span className="truncate">搜索历史或执行命令...</span>
        </span>
        <kbd className="rounded bg-linen/90 px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-secondary">
          Ctrl K
        </kbd>
      </button>

      {/* Right: Guide Button + Integrated Glass Window Controls */}
      <div data-tauri-drag-region className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={onOpenOnboarding}
          title="查看功能介绍与使用引导"
          className="folio-win-btn mr-1 inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] font-medium text-ink-secondary transition-[background-color,color,transform] duration-150 hover:bg-sheet/75 hover:text-ink active:scale-95 cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
          <span className="hidden sm:inline">引导</span>
        </button>
        {showWindowControls && (
          <div className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              onClick={handleMinimize}
              aria-label="最小化窗口"
              title="最小化"
              className="folio-win-btn flex h-7 w-8 items-center justify-center rounded-lg text-ink-secondary transition-[background-color,color,transform] duration-150 hover:bg-sheet/75 hover:text-ink active:scale-90 cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              aria-label={maximized ? "还原窗口" : "最大化窗口"}
              title={maximized ? "还原" : "最大化"}
              className="folio-win-btn flex h-7 w-8 items-center justify-center rounded-lg text-ink-secondary transition-[background-color,color,transform] duration-150 hover:bg-sheet/75 hover:text-ink active:scale-90 cursor-pointer"
            >
              {maximized ? (
                <Copy className="h-3 w-3 rotate-90" strokeWidth={1.8} />
              ) : (
                <Square className="h-3 w-3" strokeWidth={1.8} />
              )}
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭窗口"
              title="关闭"
              className="folio-win-btn folio-win-close flex h-7 w-8 items-center justify-center rounded-lg text-ink-secondary transition-[background-color,color,transform] duration-150 hover:bg-vermilion-solid hover:text-white active:scale-90 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
