import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, FileText, Languages, Loader2, Settings, X } from "lucide-react";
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
  isIosRuntime,
  saveAppConfig,
  startDocumentTranslation,
  subscribeDocumentEvents,
  subscribeLocalLlmEvents,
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
import { installMobileBackBridge, useMobileBackHandler } from "@/mobile/backStack";
import { FolioSealMark } from "@/mobile/FolioIcons";
import { MobileTranslateTab } from "@/mobile/MobileTranslateTab";
import { MobileDocumentTab } from "@/mobile/MobileDocumentTab";
import { MobileHistoryTab } from "@/mobile/MobileHistoryTab";
import { MobileSettingsTab } from "@/mobile/MobileSettingsTab";
import { MobileOnboardingSheet } from "@/mobile/MobileOnboardingSheet";
import { hasSeenOnboarding } from "@/components/OnboardingModal";

type MobileTab = "documents" | "translate" | "history" | "settings";

const NAV_TABS: { id: MobileTab; label: string; icon: typeof FileText }[] = [
  { id: "documents", label: "文档", icon: FileText },
  { id: "translate", label: "快译", icon: Languages },
  { id: "history", label: "历史", icon: Clock },
  { id: "settings", label: "设置", icon: Settings },
];

export function MobileApp() {
  const [tab, setTab] = useState<MobileTab>("documents");
  const tabStackRef = useRef<MobileTab[]>([]);
  const [docReadingMode, setDocReadingMode] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const isIos = isIosRuntime();
  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      const saved = window.localStorage.getItem("folio-theme-v1");
      if (!saved) {
        if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
          return "dark-glass";
        }
        return "liquid-glass";
      }
    } catch {
      // ignore
    }
    return loadTheme();
  });
  const [appearances, setAppearances] = useState<ThemeAppearanceMap>(() => loadAllAppearances());
  const currentAppearance = appearances[theme];

  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [activeJobs, setActiveJobs] = useState<Record<string, ActiveDocumentJob>>({});
  const [streamingArtifacts, setStreamingArtifacts] = useState<
    Record<string, BilingualDocumentArtifact>
  >({});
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
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => !hasSeenOnboarding());
  const [bgModelDownload, setBgModelDownload] = useState<{
    presetId: LocalLlmPresetId;
    progress: LocalLlmProgressEvent;
  } | null>(null);
  const [bgModelReady, setBgModelReady] = useState<{
    modelId: string;
    baseUrl: string;
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const pendingProgressRef = useRef<Map<string, JobProgressEvent>>(new Map());
  const completedJobIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const uninstallBack = installMobileBackBridge();
    const root = document.documentElement;
    root.setAttribute("data-mobile", "true");
    if (isIos) {
      root.setAttribute("data-ios", "true");
    }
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
      uninstallBack();
      root.removeAttribute("data-mobile");
      root.removeAttribute("data-ios");
      root.style.removeProperty("--m3-root-font-size");
    };
  }, [isIos]);

  const navigateTab = useCallback(
    (next: MobileTab) => {
      if (next === tab) return;
      if (next === "documents") {
        tabStackRef.current = [];
      } else {
        tabStackRef.current = [...tabStackRef.current.filter((t) => t !== next), tab].slice(-4);
      }
      setTab(next);
    },
    [tab]
  );

  const handleBackTab = useCallback(() => {
    const prev = tabStackRef.current;
    if (prev.length === 0) {
      setTab("documents");
      return;
    }
    const last = prev[prev.length - 1];
    tabStackRef.current = prev.slice(0, -1);
    setTab(last);
  }, []);

  useMobileBackHandler(tab !== "documents", handleBackTab);

  useEffect(() => {
    const scale = currentAppearance?.uiScale ?? 100;
    const rootPx = scale <= 92 ? "14.5px" : scale >= 110 ? "18px" : "16px";
    document.documentElement.style.setProperty("--m3-root-font-size", rootPx);
  }, [currentAppearance?.uiScale]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    void getAppConfig().then(setConfig);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void subscribeLocalLlmEvents((ev) => {
      if (ev.stage === "ready" || ev.stage === "error" || ev.stage === "cancelled") {
        setBgModelDownload(null);
      } else {
        setBgModelDownload((prev) => (prev ? { ...prev, progress: ev } : null));
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const handleStartBgModelDownload = useCallback(
    (presetId: LocalLlmPresetId) => {
      setBgModelReady(null);
      setBgModelDownload({
        presetId,
        progress: {
          stage: "model",
          percent: 2,
          downloadedBytes: 0,
          totalBytes: 0,
          message: `后台下载 ${presetId}...`,
        },
      });
      showToast("已转入后台下载，当前可先用免费 AI");
      void deployLocalLlm(presetId)
        .then((st) => {
          setBgModelDownload(null);
          if (st.running && st.baseUrl) {
            setBgModelReady({
              modelId: st.activeModelId ?? presetId,
              baseUrl: st.baseUrl,
            });
          }
        })
        .catch(() => {
          setBgModelDownload(null);
        });
    },
    [showToast]
  );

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
      setStreamingArtifacts((prev) => {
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
        [ev.jobId]: { ...existing, error: ev.message },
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
      onAuthUpdated: (info) => {
        setConfig((prev) => (prev ? { ...prev, chatgptOAuth: info } : prev));
      },
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [handleJobParsed, handleSegmentBatch, handleJobProgress, handleJobCompleted, handleJobError]);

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
    setStreamingArtifacts((prev) => {
      if (!(jobId in prev)) return prev;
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
      navigateTab("translate");
    } else {
      setReopenDocRequest({ entry, seq: Date.now() });
      navigateTab("documents");
    }
  }

  if (!config) {
    return (
      <div className="flex h-[100dvh] w-screen flex-col items-center justify-center gap-3.5 bg-[var(--m3-surface)] text-[var(--m3-on-surface)]">
        <FolioSealMark className="h-12 w-12" />
        <span className="m3-editorial-title text-[20px] font-semibold text-[var(--m3-on-surface)]">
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
  const activeTabIdx = Math.max(
    0,
    NAV_TABS.findIndex((t) => t.id === tab)
  );

  return (
    <div className="relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-[var(--m3-surface)] text-[var(--m3-on-surface)]">
      {/* Main Full-Screen Tab Container */}
      <main className="relative min-h-0 flex-1 overflow-hidden">
        {tab === "documents" && (
          <MobileDocumentTab
            config={config}
            onOpenSettings={() => navigateTab("settings")}
            recentDocs={recentDocs}
            onOpenRecentDoc={handleSelectHistory}
            activeJobs={activeJobsList}
            focusedJob={focusedJobId ? activeJobs[focusedJobId] ?? null : null}
            streamingArtifact={focusedJobId ? streamingArtifacts[focusedJobId] ?? null : null}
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
            onOpenSettings={() => navigateTab("settings")}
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
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onToast={showToast}
          />
        )}
      </main>

      {/* Platform Navigation Bar: Apple HIG Floating Liquid Glass Tab Bar on iOS vs Material 3 Bar on Android */}
      {showNavBar && isIos ? (
        <nav
          aria-label="底部导航"
          className="ios-tabbar-wrap m3-safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-2"
        >
          <div className="ios-liquid-tabbar pointer-events-auto relative grid h-[62px] w-full max-w-[400px] grid-cols-4 items-center rounded-full p-1">
            <div
              aria-hidden="true"
              className="m3-nav-pill-track pointer-events-none absolute inset-y-1 left-1 w-[calc(25%-2px)] rounded-full bg-[var(--m3-primary-container)]/85"
              style={{ transform: `translate3d(${activeTabIdx * 100}%, 0, 0)` }}
            />
            {NAV_TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const badge = item.id === "documents" ? runningJobsCount : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => navigateTab(item.id)}
                  className="m3-press relative z-10 flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full select-none cursor-pointer"
                >
                  <span
                    className={cn(
                      "relative flex items-center justify-center transition-colors duration-150",
                      active
                        ? "text-[var(--m3-primary)]"
                        : "text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.2 : 1.7} />
                    {badge > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--m3-vermilion)] px-1 text-[10px] font-bold text-white tabular-nums">
                        {badge}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[10.5px] leading-tight transition-colors duration-150",
                      active
                        ? "font-semibold text-[var(--m3-primary)]"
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
      ) : showNavBar ? (
        <nav
          aria-label="底部导航"
          className="m3-safe-bottom shrink-0 border-t border-[var(--m3-outline-variant)]/50 bg-[var(--m3-surface-container)]"
        >
          <div className="relative mx-2 grid h-20 grid-cols-4 items-center">
            {/* GPU Sliding Pill Track */}
            <div
              aria-hidden="true"
              className="m3-nav-pill-track pointer-events-none absolute top-[14px] left-0 flex w-1/4 justify-center"
              style={{ transform: `translate3d(${activeTabIdx * 100}%, 0, 0)` }}
            >
              <span className="h-8 w-16 rounded-full bg-[var(--m3-primary-container)]" />
            </div>

            {NAV_TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              const badge = item.id === "documents" ? runningJobsCount : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className="m3-press relative z-10 flex h-full flex-col items-center justify-center gap-1 select-none cursor-pointer"
                >
                  <span
                    className={cn(
                      "relative flex h-8 w-16 items-center justify-center rounded-full transition-colors duration-200",
                      active
                        ? "text-[var(--m3-on-primary-container)]"
                        : "text-[var(--m3-on-surface-variant)]"
                    )}
                  >
                    <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.1 : 1.7} />
                    {badge > 0 && (
                      <span className="absolute -top-0.5 right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--m3-vermilion)] px-1 text-[10px] font-bold text-white tabular-nums">
                        {badge}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[12px] leading-4 tracking-[0.02em] transition-colors duration-200",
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
      ) : null}

      {/* Compact Floating Background Model Download Capsule */}
      {bgModelDownload && (
        <div className="m3-enter fixed right-4 bottom-24 left-4 z-40 mx-auto flex max-w-md flex-col gap-1.5 rounded-2xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 py-2.5 shadow-lg">
          <div className="flex items-center justify-between gap-2 text-[0.76rem]">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--m3-on-surface)]">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--m3-primary)]" />
              <span className="truncate">{bgModelDownload.progress.message}</span>
            </span>
            <span className="shrink-0 font-semibold text-[var(--m3-primary)] tabular-nums">
              {Math.round(bgModelDownload.progress.percent)}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface-container-highest)]">
            <div
              className="h-full rounded-full bg-[var(--m3-primary)] transition-[width] duration-200"
              style={{ width: `${Math.max(4, Math.min(100, bgModelDownload.progress.percent))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[0.7rem] text-[var(--m3-on-surface-variant)]">
            <span>后台下载中，不影响免费 AI 翻译</span>
            <button
              type="button"
              onClick={() => void cancelLocalLlmDownload(true)}
              className="font-semibold text-[var(--m3-vermilion)] cursor-pointer"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* Background Model Ready Banner */}
      {bgModelReady && !bgModelDownload && (
        <div className="m3-enter fixed right-4 bottom-24 left-4 z-40 mx-auto flex max-w-md items-center gap-2.5 rounded-2xl border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3.5 py-2.5 shadow-lg">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--m3-primary)]" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[0.8rem] font-semibold text-[var(--m3-on-surface)]">
              {bgModelReady.modelId} 已就绪
            </div>
            <div className="text-[0.7rem] text-[var(--m3-on-surface-variant)]">
              点击切换本地离线翻译
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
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
                showToast("已切换为手机本地离线模型");
              });
            }}
            className="shrink-0 rounded-full bg-[var(--m3-primary)] px-3 py-1.5 text-[0.74rem] font-semibold text-[var(--m3-on-primary)] cursor-pointer"
          >
            立即切换
          </button>
          <button
            type="button"
            onClick={() => setBgModelReady(null)}
            aria-label="关闭"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <MobileOnboardingSheet
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        theme={theme}
        onThemeChange={handleThemeChange}
        onStartBackgroundDownload={handleStartBgModelDownload}
      />

      {/* Quiet Editorial M3 Snackbar */}
      {toast && (
        <div
          key={toast}
          className="m3-enter pointer-events-none fixed right-4 bottom-24 left-4 z-50 mx-auto flex max-w-md items-center gap-2.5 rounded-2xl bg-[#1d1c1a] px-4 py-3 text-[13.5px] font-medium text-[#f5f2eb] shadow-lg"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-vermilion)]" />
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  );
}

export default MobileApp;
