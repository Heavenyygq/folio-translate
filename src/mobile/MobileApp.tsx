import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, FileText, Languages, Settings2 } from "lucide-react";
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
import { MobileTranslateTab } from "@/mobile/MobileTranslateTab";
import { MobileDocumentTab } from "@/mobile/MobileDocumentTab";
import { MobileHistoryTab } from "@/mobile/MobileHistoryTab";
import { MobileSettingsTab } from "@/mobile/MobileSettingsTab";

type MobileTab = "documents" | "translate" | "history" | "settings";

export function MobileApp() {
  const [tab, setTab] = useState<MobileTab>("documents");
  const [docReadingMode, setDocReadingMode] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [theme, setTheme] = useState<AppTheme>(() => loadTheme());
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
      <div className="flex h-[100dvh] w-screen items-center justify-center bg-vellum text-ink">
        <span className="font-editorial text-[20px] font-bold">Folio Translate</span>
      </div>
    );
  }

  const activeJobsList = Object.values(activeJobs).sort((a, b) => b.startedAt - a.startedAt);
  const runningJobsCount = activeJobsList.filter((j) => !j.error).length;
  const recentDocs = history.filter(
    (entry): entry is DocumentHistoryEntry => entry.kind === "document"
  );

  return (
    <div className="relative flex h-[100dvh] w-screen flex-col overflow-hidden text-ink">
      <div className="folio-bg-layer" aria-hidden="true" />

      {/* Active Full-Screen Tab Content */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {tab === "documents" && (
          <MobileDocumentTab
            config={config}
            theme={theme}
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
            theme={theme}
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

      {/* Native 4-Tab Mobile Bottom Bar (hidden during full-screen distraction-free document reading) */}
      {!(tab === "documents" && docReadingMode) && (
      <nav
        aria-label="底部导航"
        className="mica-surface safe-bottom grid shrink-0 grid-cols-4 gap-1 border-t border-rule px-2 pt-1.5 pb-1.5"
      >
        {(
          [
            { id: "documents", label: "文档", icon: FileText, badge: runningJobsCount },
            { id: "translate", label: "快译", icon: Languages },
            { id: "history", label: "历史", icon: Clock },
            { id: "settings", label: "我的", icon: Settings2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl py-1 text-[11.5px] font-medium transition-colors active:scale-95 cursor-pointer",
                active ? "bg-lapis-tonal/80 font-bold text-lapis" : "text-ink-muted"
              )}
            >
              <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.2 : 1.9} />
              <span>{item.label}</span>
              {"badge" in item && item.badge > 0 && (
                <span className="absolute top-1 right-4 flex h-4 min-w-4 items-center justify-center rounded-full bg-lapis px-1 text-[9.5px] font-bold text-white">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      )}

      {/* Floating Mobile Toast (cleanly above Bottom Nav) */}
      {toast && (
        <div
          key={toast}
          className="motion-toast acrylic-modal pointer-events-none fixed bottom-22 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full border border-verdigris-rule px-4 py-2 text-[13px] font-semibold text-ink shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-verdigris" />
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  );
}

export default MobileApp;
