import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Database,
  Loader2,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { AppConfig, TextTranslateResponse } from "@/types/ipc";
import type { TextHistoryEntry } from "@/lib/history";
import { translateText } from "@/lib/ipc";
import { getActiveModelName, getProviderLabel, LANGUAGES, TARGET_LANGUAGES } from "@/lib/utils";
import { Button } from "@/components/ui/primitives";
import { ProviderIcon } from "@/components/ui/ProviderIcon";

const SAMPLE_SNIPPETS = [
  {
    label: "英文示例",
    sourceLang: "en",
    targetLang: "zh",
    text: "Translate once into a structured bilingual artifact, then compose any reading layout locally in milliseconds without spending duplicate tokens.",
  },
  {
    label: "中文示例",
    sourceLang: "zh",
    targetLang: "en",
    text: "支持直接登录 ChatGPT 订阅账号或填写 Gemini、OpenAI 密钥，本地缓存可确保长文档断点续传。",
  },
];

export function TextTranslator({
  config,
  onOpenSettings,
  onTextTranslated,
  restoreRequest,
  resetSeq = 0,
}: {
  config: AppConfig;
  onOpenSettings?: () => void;
  onTextTranslated?: (payload: {
    sourceText: string;
    sourceLang: string;
    targetLang: string;
    response: TextTranslateResponse;
  }) => void;
  restoreRequest?: { entry: TextHistoryEntry; seq: number } | null;
  resetSeq?: number;
}) {
  const [sourceLang, setSourceLang] = useState(config.defaultSourceLang);
  const [targetLang, setTargetLang] = useState(config.defaultTargetLang);
  const [sourceText, setSourceText] = useState("");
  const [result, setResult] = useState<TextTranslateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [swapTurns, setSwapTurns] = useState(0);
  const [speakingPane, setSpeakingPane] = useState<"source" | "target" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function handleSpeak(pane: "source" | "target", text: string, lang: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
    if (speakingPane === pane) {
      window.speechSynthesis.cancel();
      setSpeakingPane(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const langMap: Record<string, string> = {
      zh: "zh-CN",
      en: "en-US",
      ja: "ja-JP",
      ko: "ko-KR",
      fr: "fr-FR",
      de: "de-DE",
      es: "es-ES",
    };
    utter.lang = langMap[lang] ?? (/[\u4e00-\u9fff]/.test(text) ? "zh-CN" : "en-US");
    utter.onend = () => setSpeakingPane(null);
    utter.onerror = () => setSpeakingPane(null);
    setSpeakingPane(pane);
    window.speechSynthesis.speak(utter);
  }

  useEffect(() => {
    if (resetSeq === 0) return;
    setSourceText("");
    setResult(null);
    setError(null);
  }, [resetSeq]);

  useEffect(() => {
    if (!restoreRequest) return;
    const { entry } = restoreRequest;
    setSourceLang(entry.sourceLang);
    setTargetLang(entry.targetLang);
    setSourceText(entry.sourceText);
    setError(null);
    setResult({
      translatedText: entry.translatedText,
      provider: entry.provider,
      model: entry.model,
      cached: entry.cached,
      elapsedMs: entry.elapsedMs,
    });
  }, [restoreRequest]);

  async function handleTranslate(overrideText?: string, overrideSrc?: string, overrideTgt?: string) {
    const txt = overrideText ?? sourceText;
    if (!txt.trim()) return;
    const src = overrideSrc ?? sourceLang;
    const tgt = overrideTgt ?? targetLang;
    setLoading(true);
    setError(null);
    try {
      const res = await translateText({
        text: txt,
        sourceLang: src,
        targetLang: tgt,
        provider: config.activeProvider,
      });
      setResult(res);
      onTextTranslated?.({
        sourceText: txt,
        sourceLang: src,
        targetLang: tgt,
        response: res,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function handleSwap() {
    if (sourceLang === "auto") return;
    setSourceLang(targetLang);
    setTargetLang(sourceLang);
    setSwapTurns((n) => n + 1);
    if (result?.translatedText) {
      setSourceText(result.translatedText);
      setResult(null);
    }
  }

  async function handleCopy() {
    if (!result?.translatedText) return;
    await navigator.clipboard.writeText(result.translatedText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="motion-enter mx-auto flex h-full w-full max-w-[1200px] min-w-0 flex-col gap-3.5 px-4 py-3 sm:px-6 sm:py-4">
      {/* Flagship Unified Top Toolbar */}
      <div className="mica-surface flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Unified Language Pair Pill */}
          <div className="inline-flex items-center gap-1 rounded-full border border-rule bg-sheet/75 px-1.5 py-1">
            <div className="relative flex items-center">
              <span className="pointer-events-none ml-2 h-2 w-2 rounded-full bg-vermilion-solid" />
              <select
                aria-label="源语言"
                value={sourceLang}
                onChange={(e) => setSourceLang(e.target.value)}
                className="h-7 appearance-none bg-transparent pl-2 pr-6 text-[13px] font-semibold text-ink focus:outline-none cursor-pointer"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 text-ink-muted" />
            </div>

            <button
              type="button"
              onClick={handleSwap}
              disabled={sourceLang === "auto"}
              title={sourceLang === "auto" ? "请先指定源语言后再互换" : "互换语言"}
              className="flex h-7 w-7 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-linen hover:text-ink disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeftRight
                className="h-3.5 w-3.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ transform: `rotate(${swapTurns * 180}deg)` }}
                strokeWidth={1.8}
              />
            </button>

            <div className="relative flex items-center">
              <span className="pointer-events-none ml-1.5 h-2 w-2 rounded-full bg-lapis" />
              <select
                aria-label="目标语言"
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                className="h-7 appearance-none bg-transparent pl-2 pr-6 text-[13px] font-semibold text-lapis focus:outline-none cursor-pointer"
              >
                {TARGET_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 text-lapis/75" />
            </div>
          </div>

          <div className="hidden h-4 w-px bg-rule sm:block" />

          <div className="flex flex-wrap items-center gap-1.5">
            {SAMPLE_SNIPPETS.map((sample) => (
              <Button
                key={sample.label}
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSourceLang(sample.sourceLang);
                  setTargetLang(sample.targetLang);
                  setSourceText(sample.text);
                  void handleTranslate(sample.text, sample.sourceLang, sample.targetLang);
                }}
              >
                {sample.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenSettings}
            title="点击切换模型或配置自定义 API"
            className="hidden items-center gap-1.5 rounded-full border border-rule bg-sheet/80 px-3 py-1.5 text-[12.5px] font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:bg-sheet hover:text-ink lg:inline-flex cursor-pointer"
          >
            <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5" />
            <span className="font-semibold text-ink">
              {getProviderLabel(config.activeProvider, config.credentials.customLabel)}
            </span>
            <span className="text-ink-muted">· {getActiveModelName(config)}</span>
          </button>
          <Button
            variant="brand"
            disabled={loading || !sourceText.trim()}
            onClick={() => void handleTranslate()}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            开始翻译
          </Button>
        </div>
      </div>

      {/* Crisp Dual-Pane Reading & Editing Canvas (DeepL / Apple Translate restraint) */}
      <div className="mica-sheet grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-[var(--radius-shell)] border border-rule md:grid-cols-2">
        {/* Source Pane */}
        <div className="flex flex-col border-b border-rule md:border-r md:border-b-0">
          <div className="flex items-center justify-between border-b border-rule/80 px-5 py-3 text-[13px]">
            <span className="inline-flex items-center gap-2 font-semibold text-ink-secondary">
              <span className="h-2 w-2 rounded-full bg-vermilion-solid" />
              原文
            </span>
            <div className="flex items-center gap-1">
              {sourceText.trim() && (
                <button
                  type="button"
                  onClick={() => handleSpeak("source", sourceText, sourceLang)}
                  title={speakingPane === "source" ? "停止朗读" : "朗读原文"}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-linen hover:text-ink cursor-pointer"
                >
                  {speakingPane === "source" ? (
                    <VolumeX className="h-3.5 w-3.5 text-lapis" strokeWidth={1.8} />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                  )}
                </button>
              )}
              {sourceText && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceText("");
                    setResult(null);
                  }}
                  title="清空原文"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-vermilion-tint hover:text-vermilion cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>
              )}
            </div>
          </div>
          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleTranslate();
              }
            }}
            placeholder="输入或粘贴需要翻译的文本..."
            className="flex-1 resize-none bg-transparent p-6 text-[16px] leading-[1.82] text-ink placeholder:text-ink-muted/65 focus:outline-none"
          />
          <div className="flex items-center justify-between border-t border-rule/70 px-5 py-2.5 text-[12px] text-ink-muted tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="keycap">Ctrl</kbd> + <kbd className="keycap">Enter</kbd> 快速翻译
            </span>
            <span>{sourceText.length} 字</span>
          </div>
        </div>

        {/* Translation Pane */}
        <div className="flex flex-col bg-lapis-tint/10">
          <div className="flex items-center justify-between border-b border-rule/80 px-5 py-3 text-[13px]">
            <span className="inline-flex items-center gap-2 font-semibold text-lapis">
              <span className="h-2 w-2 rounded-full bg-lapis" />
              译文
            </span>
            {result?.translatedText && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSpeak("target", result.translatedText, targetLang)}
                  title={speakingPane === "target" ? "停止朗读" : "朗读译文"}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sheet hover:text-lapis cursor-pointer"
                >
                  {speakingPane === "target" ? (
                    <VolumeX className="h-3.5 w-3.5 text-lapis" strokeWidth={1.8} />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                  )}
                </button>
                <Button variant="outline" size="sm" onClick={() => void handleCopy()}>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-verdigris" strokeWidth={2.2} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                  )}
                  {copied ? "已复制" : "复制译文"}
                </Button>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-auto p-6 text-[16px] leading-[1.82] whitespace-pre-wrap text-ink">
            {loading ? (
              <div className="space-y-3 pt-1">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-medium text-lapis">
                  <Loader2 className="h-4 w-4 animate-spin text-lapis" />
                  正在翻译
                </div>
                <div className="space-y-2.5">
                  <div className="motion-shimmer h-3.5 w-[88%] rounded-full bg-lapis-tonal/80" />
                  <div className="motion-shimmer h-3.5 w-[74%] rounded-full bg-lapis-tonal/70" />
                  <div className="motion-shimmer h-3.5 w-[56%] rounded-full bg-lapis-tonal/60" />
                </div>
              </div>
            ) : result?.translatedText ? (
              <div key={result.translatedText} className="motion-enter">
                {result.translatedText}
              </div>
            ) : (
              <span className="text-ink-muted/65">译文将显示在此处</span>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-rule/70 px-5 py-2.5 text-[12px] tabular-nums">
            {result?.cached ? (
              <span className="motion-pop inline-flex items-center gap-1.5 font-medium text-verdigris">
                <Database className="h-3.5 w-3.5" strokeWidth={1.6} />
                命中本地缓存 · {result.elapsedMs}ms
              </span>
            ) : result ? (
              <span className="text-ink-muted">耗时 {result.elapsedMs}ms</span>
            ) : (
              <span className="text-ink-muted" />
            )}
            <span className="text-ink-muted">
              {result?.translatedText ? `${result.translatedText.length} 字` : ""}
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-md border border-vermilion-rule bg-vermilion-tint px-4 py-2.5 text-[13.5px] text-vermilion">
          {error}
        </div>
      )}
    </div>
  );
}
