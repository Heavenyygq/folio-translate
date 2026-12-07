import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Droplets,
  FileText,
  Languages,
  Loader2,
  Moon,
  PanelLeftClose,
  Plus,
  ScrollText,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import type {
  AppConfig,
  BilingualDocumentArtifact,
  DocumentMeta,
  DocumentTranslateRequest,
  JobProgressEvent,
  LocalLlmPresetId,
  LocalLlmProgressEvent,
  SegmentBatchEvent,
  TextTranslateResponse,
} from "@/types/ipc";
import {
  cancelDocumentTranslation,
  cancelLocalLlmDownload,
  deployLocalLlm,
  getAppConfig,
  isMacPlatform,
  isMobileRuntime,
  saveAppConfig,
  startDocumentTranslation,
  subscribeDocumentEvents,
  subscribeLocalLlmEvents,
  subscribeMacosMenuEvents,
} from "@/lib/ipc";
import type { ActiveDocumentJob } from "@/lib/jobs";
import {
  cn,
  formatRelativeTime,
  getActiveModelName,
  getLanguageLabel,
  getProviderLabel,
} from "@/lib/utils";
import {
  applyTheme,
  loadTheme,
  THEME_OPTIONS,
  type AppTheme,
} from "@/lib/theme";
import {
  applyAppearance,
  loadAllAppearances,
  saveThemeAppearance,
  type AppearanceSettings,
  type ThemeAppearanceMap,
} from "@/lib/appearance";
import {
  addDocumentHistory,
  addTextHistory,
  clearAllHistory,
  deleteHistoryEntry,
  loadHistory,
  type DocumentHistoryEntry,
  type HistoryEntry,
  type TextHistoryEntry,
} from "@/lib/history";
import { DocumentWorkbench } from "@/components/DocumentWorkbench";
import { TextTranslator } from "@/components/TextTranslator";
import { TitleBar } from "@/components/TitleBar";
import { CommandPalette } from "@/components/CommandPalette";
import { hasSeenOnboarding, OnboardingModal } from "@/components/OnboardingModal";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { HifiThemeIcon, PosterThemeIcon, ThemeFolioMark } from "@/components/ui/RetroGraphics";

const SettingsDialog = lazy(() =>
  import("@/components/SettingsDialog").then((m) => ({ default: m.SettingsDialog }))
);

const THEME_ICONS: Record<AppTheme, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  "liquid-glass": Droplets,
  parchment: ScrollText,
  "dark-glass": Moon,
  "retro-poster": PosterThemeIcon,
  "retro-hifi": HifiThemeIcon,
};

type HistoryFilter = "all" | "document" | "text";

const SIDEBAR_WIDTH_KEY = "folio-sidebar-width-v1";
const DEFAULT_SIDEBAR_WIDTH = 272;

function loadSidebarWidth(): number {
  if (typeof window === "undefined") return DEFAULT_SIDEBAR_WIDTH;
  try {
    const n = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (!Number.isNaN(n) && n >= 220 && n <= 380) return n;
  } catch {
    // ignore
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

export function App() {
  const [tab, setTab] = useState<"documents" | "text">(() =>
    isMobileRuntime() || (typeof window !== "undefined" && window.innerWidth < 768)
      ? "text"
      : "documents"
  );
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      const saved = window.localStorage.getItem("folio-theme-v1");
      if (!saved && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        return "dark-glass";
      }
    } catch {
      // ignore
    }
    return loadTheme();
  });
  const [appearances, setAppearances] = useState<ThemeAppearanceMap>(() => loadAllAppearances());
  const currentAppearance = appearances[theme];
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => loadSidebarWidth());
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => !hasSeenOnboarding());

  const [docResetSeq, setDocResetSeq] = useState(0);
  const [textResetSeq, setTextResetSeq] = useState(0);
  const [activeJobs, setActiveJobs] = useState<Record<string, ActiveDocumentJob>>({});
  const [streamingArtifacts, setStreamingArtifacts] = useState<
    Record<string, BilingualDocumentArtifact>
  >({});
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);
  const [completedOpenRequest, setCompletedOpenRequest] = useState<{
    artifact: BilingualDocumentArtifact;
    seq: number;
  } | null>(null);
  const [bgToast, setBgToast] = useState<{
    title: string;
    artifact: BilingualDocumentArtifact;
  } | null>(null);
  const [bgModelDownload, setBgModelDownload] = useState<{
    presetId: LocalLlmPresetId;
    progress: LocalLlmProgressEvent;
  } | null>(null);
  const [bgModelReady, setBgModelReady] = useState<{
    modelId: string;
    baseUrl: string;
  } | null>(null);
  const [reopenDocRequest, setReopenDocRequest] = useState<{
    entry: DocumentHistoryEntry;
    seq: number;
  } | null>(null);
  const [restoreTextRequest, setRestoreTextRequest] = useState<{
    entry: TextHistoryEntry;
    seq: number;
  } | null>(null);

  const focusedJobIdRef = useRef<string | null>(null);
  focusedJobIdRef.current = focusedJobId;
  const tabRef = useRef<"documents" | "text">("documents");
  tabRef.current = tab;
  const pendingProgressRef = useRef<Map<string, JobProgressEvent>>(new Map());
  const completedJobIdsRef = useRef<Set<string>>(new Set());

  const handleJobProgress = useCallback((ev: JobProgressEvent) => {
    setActiveJobs((prev) => {
      const existing = prev[ev.jobId];
      if (!existing) {
        pendingProgressRef.current.set(ev.jobId, ev);
        return prev;
      }
      return {
        ...prev,
        [ev.jobId]: {
          ...existing,
          progress: ev,
        },
      };
    });
  }, []);

  const handleJobParsed = useCallback((artifact: BilingualDocumentArtifact) => {
    setStreamingArtifacts((prev) => ({ ...prev, [artifact.jobId]: artifact }));
  }, []);

  const handleSegmentBatch = useCallback((ev: SegmentBatchEvent) => {
    setStreamingArtifacts((prev) => {
      const current = prev[ev.jobId];
      if (!current) return prev;
      const byId = new Map(ev.updates.map((u) => [u.id, u]));
      const nextSegments = current.segments.map((seg) => {
        const hit = byId.get(seg.id);
        return hit ? { ...seg, targetText: hit.targetText, cached: hit.cached } : seg;
      });
      return {
        ...prev,
        [ev.jobId]: {
          ...current,
          segments: nextSegments,
          cacheHits: ev.cacheHits,
        },
      };
    });
  }, []);

  const handleJobCompleted = useCallback((artifact: BilingualDocumentArtifact) => {
    if (completedJobIdsRef.current.has(artifact.jobId)) return;
    completedJobIdsRef.current.add(artifact.jobId);
    pendingProgressRef.current.delete(artifact.jobId);

    setActiveJobs((prev) => {
      if (!(artifact.jobId in prev)) return prev;
      const next = { ...prev };
      delete next[artifact.jobId];
      return next;
    });
    setStreamingArtifacts((prev) => {
      if (!(artifact.jobId in prev)) return prev;
      const next = { ...prev };
      delete next[artifact.jobId];
      return next;
    });

    const nextHistory = addDocumentHistory(artifact);
    setHistory(nextHistory);

    if (tabRef.current === "documents" && focusedJobIdRef.current === artifact.jobId) {
      setFocusedJobId(null);
      setActiveHistoryId(`doc-${artifact.jobId}`);
      setCompletedOpenRequest({ artifact, seq: Date.now() });
    } else {
      setBgToast({
        title: `「${artifact.meta.fileName}」后台翻译已完成`,
        artifact,
      });
    }
  }, []);

  const handleJobError = useCallback((ev: { jobId: string; message: string }) => {
    pendingProgressRef.current.delete(ev.jobId);
    setStreamingArtifacts((prev) => {
      if (!(ev.jobId in prev)) return prev;
      const next = { ...prev };
      delete next[ev.jobId];
      return next;
    });
    setActiveJobs((prev) => {
      const existing = prev[ev.jobId];
      if (!existing) return prev;
      return {
        ...prev,
        [ev.jobId]: {
          ...existing,
          error: ev.message,
          progress: {
            ...existing.progress,
            stage: "error",
            message: ev.message,
          },
        },
      };
    });
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void subscribeDocumentEvents({
      onParsed: handleJobParsed,
      onSegmentBatch: handleSegmentBatch,
      onProgress: handleJobProgress,
      onCompleted: handleJobCompleted,
      onError: handleJobError,
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [handleJobParsed, handleSegmentBatch, handleJobProgress, handleJobCompleted, handleJobError]);

  useEffect(() => {
    if (!bgToast) return;
    const t = window.setTimeout(() => setBgToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [bgToast]);

  useEffect(() => {
    void getAppConfig().then(setConfig);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void subscribeLocalLlmEvents((ev) => {
      if (ev.stage === "ready" || ev.stage === "error" || ev.stage === "cancelled") {
        setBgModelDownload(null);
      } else {
        setBgModelDownload((prev) =>
          prev ? { ...prev, progress: ev } : null
        );
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const handleStartBackgroundModelDownload = useCallback((presetId: LocalLlmPresetId) => {
    setBgModelReady(null);
    setBgModelDownload({
      presetId,
      progress: {
        stage: "model",
        percent: 1,
        downloadedBytes: 0,
        totalBytes: 0,
        message: `正在后台准备下载 ${presetId}...`,
      },
    });
    void deployLocalLlm(presetId)
      .then((status) => {
        setBgModelDownload(null);
        if (status.running && status.baseUrl) {
          setBgModelReady({
            modelId: status.activeModelId ?? presetId,
            baseUrl: status.baseUrl,
          });
        }
      })
      .catch(() => {
        setBgModelDownload(null);
      });
  }, []);

  const handleThemeChange = useCallback(
    (next: AppTheme) => {
      setTheme(next);
      applyTheme(next);
      applyAppearance(appearances[next], next);
    },
    [appearances]
  );

  const handleAppearanceChange = useCallback(
    (next: AppearanceSettings) => {
      setAppearances((prev) => saveThemeAppearance(prev, theme, next));
    },
    [theme]
  );

  // Tag macOS host for Apple HIG system font stack & native menu bar command bridge
  useEffect(() => {
    if (isMacPlatform()) {
      document.documentElement.setAttribute("data-macos", "true");
    }
    let unlisten: (() => void) | undefined;
    void subscribeMacosMenuEvents((action) => {
      if (action === "settings") {
        setSettingsOpen(true);
      } else if (action === "new-doc" || action === "open-doc") {
        setTab("documents");
        setFocusedJobId(null);
        setDocResetSeq((n) => n + 1);
      } else if (action === "quick-text") {
        setTab("text");
      } else if (action === "toggle-sidebar") {
        setSidebarCollapsed((v) => !v);
      } else if (action === "command-palette") {
        setPaletteOpen((v) => !v);
      } else if (action === "zoom-in") {
        setAppearances((prev) => {
          const cur = prev[theme];
          return saveThemeAppearance(prev, theme, {
            ...cur,
            uiScale: Math.min(120, (cur.uiScale ?? 100) + 5),
          });
        });
      } else if (action === "zoom-out") {
        setAppearances((prev) => {
          const cur = prev[theme];
          return saveThemeAppearance(prev, theme, {
            ...cur,
            uiScale: Math.max(85, (cur.uiScale ?? 100) - 5),
          });
        });
      } else if (action === "zoom-reset") {
        setAppearances((prev) => {
          const cur = prev[theme];
          return saveThemeAppearance(prev, theme, { ...cur, uiScale: 100 });
        });
      } else if (action === "guide") {
        setOnboardingOpen(true);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
      document.documentElement.removeAttribute("data-macos");
    };
  }, [theme]);

  // Global flagship shortcuts: ⌘/Ctrl+K Command Palette, ⌘/Ctrl+, Settings, ⌘/Ctrl+B Sidebar, ⌘/Ctrl+N New Doc, ⌘/Ctrl+T Text, ⌘/Ctrl+/-/0 Scale
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (key === ",") {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (key === "b") {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      } else if (key === "n") {
        e.preventDefault();
        setTab("documents");
        setFocusedJobId(null);
        setDocResetSeq((n) => n + 1);
      } else if (key === "t") {
        e.preventDefault();
        setTab("text");
      } else if (key === "=" || key === "+") {
        e.preventDefault();
        const cur = currentAppearance.uiScale ?? 100;
        handleAppearanceChange({ ...currentAppearance, uiScale: Math.min(120, cur + 5) });
      } else if (key === "-") {
        e.preventDefault();
        const cur = currentAppearance.uiScale ?? 100;
        handleAppearanceChange({ ...currentAppearance, uiScale: Math.max(85, cur - 5) });
      } else if (key === "0") {
        e.preventDefault();
        handleAppearanceChange({ ...currentAppearance, uiScale: 100 });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentAppearance, handleAppearanceChange]);

  const handleStartSidebarResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sidebarWidth;
      setIsResizingSidebar(true);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      let latest = startW;
      function onMove(ev: PointerEvent) {
        latest = Math.max(220, Math.min(380, Math.round(startW + (ev.clientX - startX))));
        setSidebarWidth(latest);
      }
      function onUp() {
        setIsResizingSidebar(false);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        try {
          window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(latest));
        } catch {
          // ignore
        }
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      }
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [sidebarWidth]
  );

  const handleStartDocumentJob = useCallback(
    async (req: DocumentTranslateRequest, meta: DocumentMeta): Promise<ActiveDocumentJob> => {
      const started = await startDocumentTranslation(
        req,
        handleJobProgress,
        handleJobCompleted
      );
      const buffered = pendingProgressRef.current.get(started.jobId);
      pendingProgressRef.current.delete(started.jobId);

      const job: ActiveDocumentJob = {
        jobId: started.jobId,
        meta: started.meta ?? meta,
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        provider: req.provider ?? config?.activeProvider ?? "free_builtin",
        startedAt: Date.now(),
        progress: buffered ?? {
          jobId: started.jobId,
          stage: "parsing",
          percent: 6,
          completedSegments: 0,
          totalSegments: (started.meta ?? meta).segmentEstimate,
          cacheHits: 0,
          engine: meta.format === "pdf" ? "PDF 保排版" : "文档翻译",
          message: "正在解析文档并检查本地缓存...",
        },
      };
      setActiveJobs((prev) => ({ ...prev, [job.jobId]: job }));
      setFocusedJobId(job.jobId);
      setActiveHistoryId(null);
      return job;
    },
    [config?.activeProvider, handleJobCompleted, handleJobProgress]
  );

  const handleCancelDocumentJob = useCallback(async (jobId: string) => {
    try {
      await cancelDocumentTranslation(jobId);
    } catch {
      // ignore if already finished/cancelled
    }
    pendingProgressRef.current.delete(jobId);
    setActiveJobs((prev) => {
      if (!(jobId in prev)) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    setFocusedJobId((curr) => (curr === jobId ? null : curr));
  }, []);

  const handleDismissJobError = useCallback((jobId: string) => {
    setActiveJobs((prev) => {
      if (!(jobId in prev)) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    setFocusedJobId((curr) => (curr === jobId ? null : curr));
  }, []);

  const handleFocusActiveJob = useCallback((jobId: string) => {
    setTab("documents");
    setFocusedJobId(jobId);
    setActiveHistoryId(null);
    setMobileDrawerOpen(false);
  }, []);

  const handleTextTranslated = useCallback(
    (payload: {
      sourceText: string;
      sourceLang: string;
      targetLang: string;
      response: TextTranslateResponse;
    }) => {
      const next = addTextHistory({
        sourceText: payload.sourceText,
        translatedText: payload.response.translatedText,
        sourceLang: payload.sourceLang,
        targetLang: payload.targetLang,
        provider: payload.response.provider,
        model: payload.response.model,
        cached: payload.response.cached,
        elapsedMs: payload.response.elapsedMs,
      });
      setHistory(next);
      if (next[0]) setActiveHistoryId(next[0].id);
    },
    []
  );

  const handleNewTranslation = useCallback(() => {
    setActiveHistoryId(null);
    setFocusedJobId(null);
    if (tab === "documents") {
      setDocResetSeq((n) => n + 1);
    } else {
      setTextResetSeq((n) => n + 1);
    }
  }, [tab]);

  const handleSelectHistory = useCallback((entry: HistoryEntry) => {
    setActiveHistoryId(entry.id);
    setFocusedJobId(null);
    setMobileDrawerOpen(false);
    if (entry.kind === "document") {
      setReopenDocRequest({ entry, seq: Date.now() });
      setTab("documents");
    } else {
      setRestoreTextRequest({ entry, seq: Date.now() });
      setTab("text");
    }
  }, []);

  const activeJobsList = useMemo(
    () => Object.values(activeJobs).sort((a, b) => b.startedAt - a.startedAt),
    [activeJobs]
  );

  const runningJobsCount = useMemo(
    () => activeJobsList.filter((j) => !j.error).length,
    [activeJobsList]
  );

  const filteredActiveJobs = useMemo(() => {
    if (historyFilter === "text") return [];
    const q = historyQuery.trim().toLowerCase();
    if (!q) return activeJobsList;
    return activeJobsList.filter((job) => job.meta.fileName.toLowerCase().includes(q));
  }, [activeJobsList, historyFilter, historyQuery]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return history.filter((item) => {
      if (historyFilter !== "all" && item.kind !== historyFilter) return false;
      if (!q) return true;
      if (item.kind === "document") {
        return (
          item.fileName.toLowerCase().includes(q) ||
          item.excerpt.toLowerCase().includes(q)
        );
      }
      return (
        item.sourceText.toLowerCase().includes(q) ||
        item.translatedText.toLowerCase().includes(q)
      );
    });
  }, [history, historyFilter, historyQuery]);

  if (!config) {
    return (
      <div className="flex h-screen items-center justify-center bg-vellum text-[15px] text-ink-muted">
        正在载入 Folio Translate...
      </div>
    );
  }

  const providerConnected =
    config.activeProvider === "free_builtin" || config.activeProvider === "offline_tiny"
      ? true
      : config.activeProvider === "chatgpt_oauth"
        ? config.chatgptOAuth.connected
        : config.activeProvider === "local_openai"
          ? Boolean(config.credentials.localBaseUrl)
          : config.activeProvider === "custom_openai"
            ? Boolean(config.credentials.customBaseUrl?.trim())
            : config.activeProvider === "gemini"
              ? Boolean(config.credentials.geminiApiKey)
              : Boolean(config.credentials.openaiApiKey);

  const activeProviderLabel = getProviderLabel(
    config.activeProvider,
    config.credentials.customLabel
  );
  const activeModelName = getActiveModelName(config);

  return (
    <div className="relative flex h-[100dvh] w-screen flex-col overflow-hidden text-ink">
      {/* Independent Frosted Background Layer (supports mesh presets & custom wallpaper blur) */}
      <div className="folio-bg-layer" aria-hidden="true" />

      {/* Seamless Frameless Windows 11 / macOS / Mobile Integrated Title Bar */}
      <TitleBar
        sidebarCollapsed={sidebarCollapsed}
        activeTabLabel={tab === "documents" ? "文档翻译" : "随手快译"}
        activeProvider={config.activeProvider}
        activeProviderLabel={activeProviderLabel}
        onExpandSidebar={() => setSidebarCollapsed(false)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenOnboarding={() => setOnboardingOpen(true)}
      />

      {/* Mobile Slide-Over Backdrop */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-xs md:hidden"
          onClick={() => setMobileDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden px-0 pb-1 md:px-3 md:pb-3">
        {/* ==================== ZERO-REFLOW SMOOTH COLLAPSIBLE & RESIZABLE SIDEBAR (DRAWER ON MOBILE) ==================== */}
        <div
          style={{ width: sidebarCollapsed ? 0 : sidebarWidth }}
          className={cn(
            "relative h-full shrink-0 overflow-hidden will-change-[width]",
            "max-md:fixed max-md:inset-y-2 max-md:left-2 max-md:z-40 max-md:!w-[286px] max-md:transition-transform max-md:duration-250",
            mobileDrawerOpen ? "max-md:translate-x-0" : "max-md:-translate-x-[115%]",
            !isResizingSidebar && "md:transition-[width] md:duration-[280ms] md:ease-[cubic-bezier(0.22,1,0.36,1)]"
          )}
        >
          <aside
            style={{ width: sidebarWidth }}
            className={cn(
              "acrylic-rail flex h-full flex-col overflow-hidden rounded-[var(--radius-shell)] text-ink transition-[transform,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform",
              sidebarCollapsed
                ? "-translate-x-4 scale-[0.98] opacity-0 pointer-events-none"
                : "translate-x-0 scale-100 opacity-100"
            )}
          >
        {/* Top Fixed: Brand + New Translation + Collapse + Mode Segmented Control */}
        <div className="shrink-0 space-y-3 border-b border-rule px-3.5 pt-4 pb-3">
          <div className="flex items-center justify-between gap-2 select-none">
            <div className="flex items-center gap-2.5">
              <ThemeFolioMark theme={theme} />
              <span className="font-editorial text-[20px] font-bold leading-none tracking-[-0.02em] text-ink">
                Folio
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleNewTranslation}
                title={tab === "documents" ? "新建文档翻译" : "新建文本翻译"}
                className="inline-flex items-center gap-1 rounded-full border border-rule bg-sheet/75 px-2.5 py-1 text-[12px] font-semibold text-ink transition-[background-color,border-color,transform] duration-150 hover:border-rule-strong hover:bg-sheet active:scale-[0.97] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                新建
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="收起侧边栏（宽屏阅读）"
                className="rounded-full p-1.5 text-ink-muted transition-colors hover:bg-sheet/80 hover:text-ink cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>
          </div>

          {/* 2-Way Mode Switcher */}
          <div
            role="tablist"
            aria-label="主导航"
            className="grid grid-cols-2 gap-1 rounded-full border border-rule bg-linen/70 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "documents"}
              onClick={() => setTab("documents")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[12.5px] font-semibold transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                tab === "documents"
                  ? "bg-sheet text-lapis shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              )}
            >
              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
              文档翻译
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "text"}
              onClick={() => setTab("text")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[12.5px] font-semibold transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                tab === "text"
                  ? "bg-sheet text-verdigris shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              )}
            >
              <Languages className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
              文本翻译
            </button>
          </div>
        </div>

        {/* Middle Flexible: Scrollable History Feed (just like Codex sidebar) */}
        <div className="flex min-h-0 flex-1 flex-col">
          {/* History Header + Filter + Search Toggle */}
          <div className="shrink-0 px-3.5 pt-3 pb-2">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-muted">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>历史记录</span>
                {history.length > 0 && (
                  <span className="tabular-nums opacity-75">({history.length})</span>
                )}
                {runningJobsCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-lapis-tonal px-1.5 py-0.5 text-[10.5px] font-semibold text-lapis-on-tonal tabular-nums">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    {runningJobsCount} 进行中
                  </span>
                )}
              </div>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen((v) => !v);
                    if (searchOpen) setHistoryQuery("");
                  }}
                  title="搜索历史"
                  className={cn(
                    "rounded-md p-1 text-ink-muted transition-colors hover:bg-sheet/80 hover:text-ink cursor-pointer",
                    searchOpen && "bg-sheet text-lapis"
                  )}
                >
                  <Search className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear((v) => !v)}
                    title="清空历史记录"
                    className="rounded-md p-1 text-ink-muted transition-colors hover:bg-vermilion-tint hover:text-vermilion cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  </button>
                )}
              </div>
            </div>

            {/* Inline Clear Confirm */}
            {confirmClear && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-vermilion-rule bg-vermilion-tint px-2.5 py-1.5 text-[11.5px]">
                <span className="font-medium text-vermilion">清空全部历史？</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHistory(clearAllHistory());
                      setActiveHistoryId(null);
                      setConfirmClear(false);
                    }}
                    className="rounded bg-vermilion-solid px-2 py-0.5 font-semibold text-white cursor-pointer"
                  >
                    清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded px-1.5 py-0.5 text-ink-secondary hover:bg-sheet/60 cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {/* Expandable Search Input */}
            {searchOpen && (
              <div className="relative mt-2">
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="搜索文件名或译文..."
                  autoFocus
                  className="h-8 w-full rounded-lg border border-rule bg-sheet/85 pl-2.5 pr-7 text-[12.5px] text-ink placeholder:text-ink-muted/70 focus:border-lapis focus:outline-none"
                />
                {historyQuery && (
                  <button
                    type="button"
                    onClick={() => setHistoryQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Compact Filter Pills */}
            {history.length > 0 && (
              <div className="mt-2 flex items-center gap-1 text-[11.5px]">
                {(
                  [
                    { id: "all", label: "全部" },
                    { id: "document", label: "文档" },
                    { id: "text", label: "文本" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFilter(f.id)}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer",
                      historyFilter === f.id
                        ? "bg-lapis-tonal text-lapis-on-tonal font-semibold"
                        : "text-ink-muted hover:bg-sheet/65 hover:text-ink"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scrollable Thread List (Running Background Tasks + Completed History) */}
          <div className="flex-1 overflow-y-auto px-2.5 pb-3">
            {filteredActiveJobs.length === 0 && filteredHistory.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-rule px-3.5 py-5 text-center">
                <Clock className="mx-auto h-5 w-5 text-ink-muted/55" strokeWidth={1.5} />
                <p className="mt-2 text-[0.76rem] leading-relaxed text-ink-muted">
                  {history.length === 0 && activeJobsList.length === 0
                    ? "翻译历史与后台任务将显示在这里"
                    : "没有匹配的历史记录"}
                </p>
              </div>
            ) : (
              <ul className="space-y-1">
                {/* Live Running / Errored Background Document Jobs */}
                {filteredActiveJobs.map((job) => {
                  const isFocused = tab === "documents" && focusedJobId === job.jobId;
                  const pct = Math.max(4, Math.min(99, Math.round(job.progress.percent)));
                  return (
                    <li key={`active-${job.jobId}`} className="group relative">
                      <button
                        type="button"
                        onClick={() => handleFocusActiveJob(job.jobId)}
                        className={cn(
                          "flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 pr-7 text-left transition-[background-color,border-color,color] duration-150 cursor-pointer",
                          job.error
                            ? "border-vermilion-rule bg-vermilion-tint/60 text-vermilion"
                            : isFocused
                              ? "border-lapis-rule bg-lapis-tonal text-lapis-on-tonal"
                              : "border-lapis-rule/50 bg-lapis-tint/45 text-ink hover:bg-lapis-tint/75"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md",
                            job.error
                              ? "bg-vermilion-tint text-vermilion"
                              : "bg-lapis-tonal text-lapis"
                          )}
                        >
                          {job.error ? (
                            <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
                          ) : (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-[13px] font-semibold leading-snug text-ink">
                              {job.meta.fileName}
                            </span>
                            {!job.error && (
                              <span className="shrink-0 text-[11px] font-bold text-lapis tabular-nums">
                                {pct}%
                              </span>
                            )}
                          </div>

                          {!job.error && (
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-sheet/85">
                              <div
                                className="motion-shimmer h-full rounded-full bg-lapis transition-[width] duration-300 ease-out"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}

                          <div className="mt-1 flex items-center justify-between gap-1.5 text-[10.5px] text-ink-muted">
                            <span className="truncate">
                              {job.error ? `失败：${job.error}` : job.progress.message}
                            </span>
                            <span className="shrink-0 opacity-80">
                              {getLanguageLabel(job.sourceLang)} → {getLanguageLabel(job.targetLang)}
                            </span>
                          </div>
                        </div>
                      </button>

                      {/* Explicit Cancel / Dismiss button for this specific background job */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (job.error) {
                            handleDismissJobError(job.jobId);
                          } else {
                            void handleCancelDocumentJob(job.jobId);
                          }
                        }}
                        title={job.error ? "移除此错误提示" : "取消此后台任务"}
                        className="absolute right-1.5 top-2 rounded-md p-1 text-ink-muted opacity-100 transition-opacity duration-150 md:opacity-0 md:group-hover:opacity-100 hover:bg-vermilion-tint hover:text-vermilion cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.9} />
                      </button>
                    </li>
                  );
                })}

                {filteredHistory.map((entry) => {
                  const isActive = activeHistoryId === entry.id;
                  const title =
                    entry.kind === "document"
                      ? entry.fileName
                      : entry.sourceText.replace(/\s+/g, " ").trim();
                  return (
                    <li key={entry.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => handleSelectHistory(entry)}
                        className={cn(
                          "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 pr-7 text-left transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                          isActive
                            ? "bg-lapis-tonal text-lapis-on-tonal shadow-[inset_0_1px_0_var(--surface-panel-rim)]"
                            : "text-ink-secondary hover:bg-sheet/75 hover:text-ink"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md",
                            entry.kind === "document"
                              ? "bg-lapis-tint text-lapis"
                              : "bg-verdigris-tint text-verdigris"
                          )}
                        >
                          {entry.kind === "document" ? (
                            <FileText className="h-3.5 w-3.5" strokeWidth={1.8} />
                          ) : (
                            <Languages className="h-3.5 w-3.5" strokeWidth={1.8} />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              "truncate text-[13px] leading-snug",
                              isActive ? "font-semibold text-lapis-on-tonal" : "font-medium text-ink"
                            )}
                          >
                            {title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-muted">
                            <ProviderIcon provider={entry.provider} className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {getLanguageLabel(entry.sourceLang)} → {getLanguageLabel(entry.targetLang)}
                            </span>
                            <span className="shrink-0 tabular-nums opacity-80">
                              · {formatRelativeTime(entry.createdAt)}
                            </span>
                          </div>
                        </div>
                      </button>

                      {/* Hover Quick Delete */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHistory(deleteHistoryEntry(entry.id));
                          if (activeHistoryId === entry.id) setActiveHistoryId(null);
                        }}
                        title="删除此记录"
                        className="absolute right-1.5 top-2 rounded-md p-1 text-ink-muted opacity-100 transition-opacity duration-150 md:opacity-0 md:group-hover:opacity-100 hover:bg-vermilion-tint hover:text-vermilion cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Bottom Fixed: Theme Switcher & Active AI Provider Card */}
        <div className="shrink-0 space-y-2.5 border-t border-rule px-3.5 py-3">
          {/* 5-Style Balanced Material Theme Switcher (3 modern/paper + 2 retro) */}
          <div
            role="radiogroup"
            aria-label="界面主题切换"
            className="space-y-1 rounded-[var(--radius-card)] border border-rule bg-linen/70 p-1"
          >
            <div className="grid grid-cols-3 gap-1">
              {THEME_OPTIONS.slice(0, 3).map((opt) => {
                const Icon = THEME_ICONS[opt.id];
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleThemeChange(opt.id)}
                    title={opt.desc}
                    className={cn(
                      "flex items-center justify-center gap-1 rounded-[var(--radius-control)] py-1 text-[11px] font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                      active
                        ? "bg-sheet text-ink font-semibold shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    )}
                  >
                    <Icon className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                    <span className="truncate">{opt.shortLabel}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {THEME_OPTIONS.slice(3).map((opt) => {
                const Icon = THEME_ICONS[opt.id];
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleThemeChange(opt.id)}
                    title={opt.desc}
                    className={cn(
                      "flex items-center justify-center gap-1 rounded-[var(--radius-control)] py-1 text-[11px] font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer",
                      active
                        ? "bg-sheet text-ink font-semibold shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    )}
                  >
                    <Icon className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                    <span className="truncate">{opt.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active AI Provider Card with Authentic Brand Icon */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full rounded-xl border border-rule bg-rail-raised px-3 py-2.5 text-left transition-[background-color,border-color,transform] duration-150 hover:border-rule-strong hover:bg-sheet active:scale-[0.99] cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink">
                <ProviderIcon provider={config.activeProvider} className="h-4 w-4 shrink-0" />
                <span className="truncate">{activeProviderLabel}</span>
              </span>
              <Settings2 className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.6} />
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-ink-muted">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    providerConnected ? "bg-verdigris-solid" : "bg-ochre-solid"
                  )}
                />
                <span className="truncate">
                  {providerConnected ? activeModelName : "点击配置或登录"}
                </span>
              </span>
              <span className={cn("shrink-0", config.enableCache ? "text-verdigris" : "text-ink-muted")}>
                {config.enableCache ? "缓存已开" : "缓存已关"}
              </span>
            </div>
          </button>
        </div>
          </aside>
        </div>

        {/* Interactive Drag-Resize Gutter (desktop only; double-click resets width) */}
        {!sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整侧边栏宽度（双击恢复默认）"
            title="拖动调整侧边栏宽度（双击恢复默认）"
            onPointerDown={handleStartSidebarResize}
            onDoubleClick={() => {
              setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
              try {
                window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(DEFAULT_SIDEBAR_WIDTH));
              } catch {
                // ignore
              }
            }}
            className="group hidden w-3 shrink-0 cursor-col-resize items-center justify-center select-none md:flex"
          >
            <span
              className={cn(
                "h-10 w-1 rounded-full transition-[background-color,height,opacity] duration-150",
                isResizingSidebar
                  ? "h-16 bg-lapis opacity-100"
                  : "bg-rule-strong/50 opacity-0 group-hover:opacity-100 group-hover:bg-lapis/65"
              )}
            />
          </div>
        )}

      {/* ==================== RIGHT WORKSPACE ==================== */}
      <main className="min-w-0 flex-1 overflow-hidden rounded-[var(--radius-shell)]">
        {tab === "documents" ? (
          <DocumentWorkbench
            config={config}
            providerConnected={providerConnected}
            onOpenSettings={() => setSettingsOpen(true)}
            focusedJob={focusedJobId ? activeJobs[focusedJobId] ?? null : null}
            streamingArtifact={focusedJobId ? streamingArtifacts[focusedJobId] ?? null : null}
            onStartJob={handleStartDocumentJob}
            onCancelJob={handleCancelDocumentJob}
            onClearFocusedJob={() => setFocusedJobId(null)}
            completedOpenRequest={completedOpenRequest}
            reopenRequest={reopenDocRequest}
            resetSeq={docResetSeq}
            theme={theme}
          />
        ) : (
          <TextTranslator
            config={config}
            onOpenSettings={() => setSettingsOpen(true)}
            onTextTranslated={handleTextTranslated}
            restoreRequest={restoreTextRequest}
            resetSeq={textResetSeq}
          />
        )}
      </main>
      </div>

      {/* Native-Feel Mobile Bottom Navigation Bar (Android / iOS / narrow screens) */}
      <nav
        aria-label="移动端底部导航"
        className="mica-surface safe-bottom grid shrink-0 grid-cols-4 gap-1 border-t border-rule px-2 pt-1.5 pb-1.5 md:hidden"
      >
        <button
          type="button"
          onClick={() => {
            setTab("text");
            setMobileDrawerOpen(false);
          }}
          className={cn(
            "flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] py-1 text-[11px] font-medium transition-colors cursor-pointer",
            tab === "text" && !mobileDrawerOpen && !settingsOpen
              ? "bg-lapis-tonal/70 text-lapis font-semibold"
              : "text-ink-muted"
          )}
        >
          <Languages className="h-4 w-4" strokeWidth={2} />
          <span>快译</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("documents");
            setMobileDrawerOpen(false);
          }}
          className={cn(
            "flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] py-1 text-[11px] font-medium transition-colors cursor-pointer",
            tab === "documents" && !mobileDrawerOpen && !settingsOpen
              ? "bg-lapis-tonal/70 text-lapis font-semibold"
              : "text-ink-muted"
          )}
        >
          <FileText className="h-4 w-4" strokeWidth={2} />
          <span>文档</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen((v) => !v)}
          className={cn(
            "relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] py-1 text-[11px] font-medium transition-colors cursor-pointer",
            mobileDrawerOpen ? "bg-lapis-tonal/70 text-lapis font-semibold" : "text-ink-muted"
          )}
        >
          <Clock className="h-4 w-4" strokeWidth={2} />
          <span>历史</span>
          {runningJobsCount > 0 && (
            <span className="absolute top-0.5 right-3 flex h-4 min-w-4 items-center justify-center rounded-full bg-lapis px-1 text-[9.5px] font-bold text-white">
              {runningJobsCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileDrawerOpen(false);
            setSettingsOpen(true);
          }}
          className={cn(
            "flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] py-1 text-[11px] font-medium transition-colors cursor-pointer",
            settingsOpen ? "bg-lapis-tonal/70 text-lapis font-semibold" : "text-ink-muted"
          )}
        >
          <Settings2 className="h-4 w-4" strokeWidth={2} />
          <span>设置</span>
        </button>
      </nav>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        history={history}
        activeTheme={theme}
        onNewDocument={() => {
          setTab("documents");
          setActiveHistoryId(null);
          setFocusedJobId(null);
          setDocResetSeq((n) => n + 1);
        }}
        onSwitchTab={setTab}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenOnboarding={() => setOnboardingOpen(true)}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        onSelectTheme={handleThemeChange}
        onSelectHistory={handleSelectHistory}
      />

      {/* Background Local LLM Download Compact Pill */}
      {bgModelDownload && (
        <div className="motion-toast acrylic-modal fixed right-5 bottom-5 z-50 flex w-[300px] flex-col gap-1.5 rounded-2xl border border-lapis-rule px-3.5 py-2.5 shadow-xl">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-lapis" />
              <span className="truncate">{bgModelDownload.progress.message}</span>
            </span>
            <span className="shrink-0 font-bold text-lapis tabular-nums">
              {Math.round(bgModelDownload.progress.percent)}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-linen">
            <div
              className="motion-shimmer h-full rounded-full bg-lapis transition-[width] duration-200"
              style={{ width: `${Math.max(4, Math.min(100, bgModelDownload.progress.percent))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-ink-muted">
            <span>后台下载中，可先用免费 AI</span>
            <button
              type="button"
              onClick={() => void cancelLocalLlmDownload(true)}
              className="font-semibold text-vermilion hover:underline cursor-pointer"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* Background Local Model Ready Toast */}
      {bgModelReady && !bgModelDownload && (
        <div className="motion-toast acrylic-modal fixed right-5 bottom-5 z-50 flex items-center gap-3 rounded-2xl border border-verdigris-rule px-4 py-3 shadow-xl">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-verdigris" strokeWidth={2} />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-ink">
              本地模型 {bgModelReady.modelId} 已就绪
            </div>
            <div className="text-[11.5px] text-ink-muted">
              点击即可切换为纯本地离线翻译
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!config) return;
              const next: AppConfig = {
                ...config,
                activeProvider: "local_openai",
                credentials: {
                  ...config.credentials,
                  localBaseUrl: bgModelReady.baseUrl,
                  localModel: bgModelReady.modelId,
                },
              };
              void saveAppConfig(next).then((saved) => {
                setConfig(saved);
                setBgModelReady(null);
              });
            }}
            className="shrink-0 rounded-lg bg-lapis px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-lapis-hover cursor-pointer"
          >
            立即切换
          </button>
          <button
            type="button"
            onClick={() => setBgModelReady(null)}
            aria-label="关闭提示"
            className="rounded-md p-1 text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <OnboardingModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        theme={theme}
        onSelectTheme={handleThemeChange}
        onOpenSettings={() => setSettingsOpen(true)}
        onStartBackgroundModelDownload={handleStartBackgroundModelDownload}
      />

      {bgToast && (
        <div className="acrylic-modal motion-toast fixed right-3 bottom-20 left-3 z-50 flex items-center justify-between gap-2 rounded-[var(--radius-card)] border border-verdigris-rule px-3.5 py-2.5 text-[13px] text-ink shadow-lg md:right-5 md:bottom-5 md:left-auto md:px-4 md:py-3">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-verdigris" strokeWidth={2} />
          <span className="font-medium">{bgToast.title}</span>
          <button
            type="button"
            onClick={() => {
              const art = bgToast.artifact;
              setBgToast(null);
              setTab("documents");
              setFocusedJobId(null);
              setActiveHistoryId(`doc-${art.jobId}`);
              setCompletedOpenRequest({ artifact: art, seq: Date.now() });
            }}
            className="rounded-[var(--radius-control)] bg-lapis px-2.5 py-1 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 cursor-pointer"
          >
            立即查看
          </button>
          <button
            type="button"
            onClick={() => setBgToast(null)}
            aria-label="关闭通知"
            className="rounded p-0.5 text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            config={config}
            onConfigSaved={setConfig}
            theme={theme}
            onThemeChange={handleThemeChange}
            appearance={currentAppearance}
            onAppearanceChange={handleAppearanceChange}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
