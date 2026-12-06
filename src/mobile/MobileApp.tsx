import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, FileText, Languages, Settings } from "lucide-react";
import type {
  AppConfig,
  BilingualDocumentArtifact,
  DocumentMeta,
  DocumentTranslateRequest,
  JobProgressEvent,
  TextTranslateResponse,
} from "@/types/ipc";
import {
  cancelDocumentTranslation,
  getAppConfig,
  startDocumentTranslation,
  subscribeDocumentEvents,
} from "@/lib/ipc";
import type { ActiveDocumentJob } from "@/lib/jobs";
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
import { applyTheme, loadTheme, type AppTheme } from "@/lib/theme";
import {
  applyAppearance,
  loadAllAppearances,
  saveThemeAppearance,
  type AppearanceSettings,
  type ThemeAppearanceMap,
} from "@/lib/appearance";
import { cn } from "@/lib/utils";
import "./m3.css";
import { MobileTranslateTab } from "@/mobile/MobileTranslateTab";
import { MobileDocumentTab } from "@/mobile/MobileDocumentTab";
import { MobileHistoryTab } from "@/mobile/MobileHistoryTab";
import { MobileSettingsTab } from "@/mobile/MobileSettingsTab";

type MobileTab = "documents" | "translate" | "history" | "settings";

export function MobileApp() {
  const [tab, setTab] = useState<MobileTab>("documents");
  const [docReadingMode, setDocReadingMode] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      const saved = window.localStorage.getItem("folio-theme-v1");
      if (!saved) return "liquid-glass";
    } catch {
      // ignore
    }
    return loadTheme();
  });
  const [appearances, setAppearances] = useState<ThemeAppearanceMap>(() => loadAllAppearances());
  const currentAppearance = appearances[theme];

  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [activeJobs, setActiveJobs] = useState<Record<string, ActiveDocumentJob>>({});
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);
  const [completedOpenRequest, setCompletedOpenRequest] = useState<{
    artifact: BilingualDocumentArtifact;
    seq: number;
  } | null>(null);
  const [reopenDocRequest, setReopenDocRequest] = useState<{
    entry: DocumentHistoryEntry;
    seq: number;
  } | null>(null);
  const [restoreTextRequest, setRestoreTextRequest] = useState<{
    entry: TextHistoryEntry;
    seq: number;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const pendingProgressRef = useRef<Map<string, JobProgressEvent>>(new Map());
  const completedJobIdsRef = useRef<Set<string>>(new Set());

  // Activate M3 mobile scope & sensible Android edge-to-edge fallback insets before MainActivity pushes exact dp
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-mobile", "true");
    const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
    if (isAndroid) {
      if (!root.style.getPropertyValue("--safe-top")) {
        root.style.setProperty("--safe-top", "32px");
      }
      if (!root.style.getPropertyValue("--safe-bottom")) {
        root.style.setProperty("--safe-bottom", "24px");
      }
    }
    return () => {
      root.removeAttribute("data-mobile");
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    void getAppConfig().then(setConfig);
  }, []);

  useEffect(() => {
    applyTheme(theme);
    applyAppearance(appearances[theme], theme);
  }, [theme, appearances]);

  const handleJobProgress = useCallback((ev: JobProgressEvent) => {
    setActiveJobs((prev) => {
      const existing = prev[ev.jobId];
      if (!existing) {
        pendingProgressRef.current.set(ev.jobId, ev);
        return prev;
      }
      return {
        ...prev,
        [ev.jobId]: { ...existing, progress: ev },
      };
    });
  }, []);

  const handleJobCompleted = useCallback(
    (artifact: BilingualDocumentArtifact) => {
      if (completedJobIdsRef.current.has(artifact.jobId)) return;
      completedJobIdsRef.current.add(artifact.jobId);
      pendingProgressRef.current.delete(artifact.jobId);

      setActiveJobs((prev) => {
        if (!(artifact.jobId in prev)) return prev;
        const next = { ...prev };
        delete next[artifact.jobId];
        return next;
      });
      setHistory(addDocumentHistory(artifact));
      setFocusedJobId(null);
      setCompletedOpenRequest({ artifact, seq: Date.now() });
      setTab("documents");
      showToast(`「${artifact.meta.fileName}」翻译完成`);
    },
    [showToast]
  );

  const handleJobError = useCallback((ev: { jobId: string; message: string }) => {
    pendingProgressRef.current.delete(ev.jobId);
    setActiveJobs((prev) => {
      const existing = prev[ev.jobId];
      if (!existing) return prev;
      return {
        ...prev,
        [ev.jobId]: { ...existing, error: ev.message },
      };
    });
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void subscribeDocumentEvents({
      onProgress: handleJobProgress,
      onCompleted: handleJobCompleted,
      onError: handleJobError,
      onAuthUpdated: (info) => {
        setConfig((prev) => (prev ? { ...prev, chatgptOAuth: info } : prev));
      },
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [handleJobProgress, handleJobCompleted, handleJobError]);

  async function handleStartDocumentJob(
    req: DocumentTranslateRequest,
    meta: DocumentMeta
  ): Promise<ActiveDocumentJob> {
    const started = await startDocumentTranslation(req, handleJobProgress, handleJobCompleted);
    const pending = pendingProgressRef.current.get(started.jobId);
    if (pending) pendingProgressRef.current.delete(started.jobId);
    const job: ActiveDocumentJob = {
      jobId: started.jobId,
      meta: started.meta ?? meta,
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      provider: req.provider ?? config?.activeProvider ?? "free_builtin",
      startedAt: Date.now(),
      progress: pending ?? {
        jobId: started.jobId,
        stage: "parsing",
        percent: 6,
        completedSegments: 0,
        totalSegments: meta.segmentEstimate,
        cacheHits: 0,
        engine: "文档引擎",
        message: "正在解析文档内容...",
      },
    };
    setActiveJobs((prev) => ({ ...prev, [job.jobId]: job }));
    setFocusedJobId(job.jobId);
    return job;
  }

  async function handleCancelDocumentJob(jobId: string) {
    await cancelDocumentTranslation(jobId).catch(() => {});
    setActiveJobs((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    setFocusedJobId((cur) => (cur === jobId ? null : cur));
    showToast("已取消文档翻译");
  }

  function handleThemeChange(next: AppTheme) {
    setTheme(next);
    applyTheme(next);
    applyAppearance(appearances[next], next);
  }

  function handleAppearanceChange(next: AppearanceSettings) {
    const updated = saveThemeAppearance(appearances, theme, next);
    setAppearances(updated);
    applyAppearance(next, theme);
  }

  function handleTextTranslated(payload: {
    sourceText: string;
    sourceLang: string;
    targetLang: string;
    response: TextTranslateResponse;
  }) {
    setHistory(
      addTextHistory({
        sourceText: payload.sourceText,
        translatedText: payload.response.translatedText,
        sourceLang: payload.sourceLang,
        targetLang: payload.targetLang,
        provider: payload.response.provider,
        model: payload.response.model,
        cached: payload.response.cached,
        elapsedMs: payload.response.elapsedMs,
      })
    );
  }

  function handleSelectHistory(entry: HistoryEntry) {
    if (entry.kind === "text") {
      setRestoreTextRequest({ entry, seq: Date.now() });
      setTab("translate");
    } else {
      setReopenDocRequest({ entry, seq: Date.now() });
      setTab("documents");
    }
  }

  if (!config) {
    return (
      <div className="flex h-[100dvh] w-screen flex-col items-center justify-center gap-3 bg-[var(--m3-surface)] text-[var(--m3-on-surface)]">
        <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-[var(--m3-primary-container)] border-t-[var(--m3-primary)]" />
        <span className="text-[15px] font-medium text-[var(--m3-on-surface-variant)]">
          Folio Translate
        </span>
      </div>
    );
  }

  const activeJobsList = Object.values(activeJobs).sort((a, b) => b.startedAt - a.startedAt);
  const runningJobsCount = activeJobsList.filter((j) => !j.error).length;
  const recentDocs = history.filter(
    (entry): entry is DocumentHistoryEntry => entry.kind === "document"
  );

  const showNavBar = !(tab === "documents" && docReadingMode);

  return (
    <div className="relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-[var(--m3-surface)] text-[var(--m3-on-surface)]">
      {/* Main Full-Screen Tab Container */}
      <main className="relative min-h-0 flex-1 overflow-hidden">
        {tab === "documents" && (
          <MobileDocumentTab
            config={config}
            onOpenSettings={() => setTab("settings")}
            recentDocs={recentDocs}
            onOpenRecentDoc={handleSelectHistory}
            activeJobs={activeJobsList}
            focusedJob={focusedJobId ? activeJobs[focusedJobId] ?? null : null}
            onStartJob={handleStartDocumentJob}
            onCancelJob={handleCancelDocumentJob}
            onFocusJob={(id) => setFocusedJobId(id)}
            onClearFocusedJob={() => setFocusedJobId(null)}
            completedOpenRequest={completedOpenRequest}
            reopenRequest={reopenDocRequest}
            onReadingModeChange={setDocReadingMode}
            onToast={showToast}
          />
        )}
        {tab === "translate" && (
          <MobileTranslateTab
            config={config}
            onOpenSettings={() => setTab("settings")}
            onTextTranslated={handleTextTranslated}
            restoreRequest={restoreTextRequest}
          />
        )}
        {tab === "history" && (
          <MobileHistoryTab
            history={history}
            onSelectEntry={handleSelectHistory}
            onDeleteEntry={(id) => setHistory(deleteHistoryEntry(id))}
            onClearAll={() => {
              clearAllHistory();
              setHistory([]);
              showToast("历史记录已清空");
            }}
          />
        )}
        {tab === "settings" && (
          <MobileSettingsTab
            config={config}
            onConfigSaved={setConfig}
            theme={theme}
            onThemeChange={handleThemeChange}
            appearance={currentAppearance}
            onAppearanceChange={handleAppearanceChange}
            onToast={showToast}
          />
        )}
      </main>

      {/* Strict Google Material Design 3 Navigation Bar (80dp content + dynamic bottom gesture inset) */}
      {showNavBar && (
        <nav
          aria-label="底部导航"
          className="m3-safe-bottom shrink-0 border-t border-[var(--m3-outline-variant)]/45 bg-[var(--m3-surface-container)]"
        >
          <div className="grid h-20 grid-cols-4 items-center px-2">
            {(
              [
                { id: "documents", label: "文档", icon: FileText, badge: runningJobsCount },
                { id: "translate", label: "快译", icon: Languages },
                { id: "history", label: "历史", icon: Clock },
                { id: "settings", label: "设置", icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className="flex h-full flex-col items-center justify-center gap-1 select-none cursor-pointer"
                >
                  {/* M3 64dp x 32dp Pill Active Indicator */}
                  <span
                    className={cn(
                      "relative flex h-8 w-16 items-center justify-center rounded-full transition-colors duration-200",
                      active
                        ? "bg-[var(--m3-secondary-container)] text-[var(--m3-on-secondary-container)]"
                        : "bg-transparent text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.2 : 1.8} />
                    {"badge" in item && item.badge > 0 && (
                      <span className="absolute -top-0.5 right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--m3-error)] px-1 text-[10px] font-bold text-white">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[12px] leading-4 tracking-[0.02em]",
                      active
                        ? "font-semibold text-[var(--m3-on-surface)]"
                        : "font-medium text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* M3 Snackbar */}
      {toast && (
        <div
          key={toast}
          className="motion-toast pointer-events-none fixed right-4 bottom-24 left-4 z-50 mx-auto flex max-w-md items-center justify-between rounded-xl bg-[#2f3036] px-4 py-3 text-[14px] font-medium text-[#f2f0f4] shadow-lg"
        >
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  );
}

export default MobileApp;
