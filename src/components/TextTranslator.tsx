import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Database,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  RotateCw,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { AppConfig, TextTranslateResponse } from "@/types/ipc";
import type { TextHistoryEntry } from "@/lib/history";
import { translateImageBytes, translateText } from "@/lib/ipc";
import { getActiveModelName, getProviderLabel, LANGUAGES, TARGET_LANGUAGES } from "@/lib/utils";
import { Button } from "@/components/ui/primitives";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { cn } from "@/lib/utils";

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
  {
    label: "旅行点餐",
    sourceLang: "zh",
    targetLang: "en",
    text: "请问这里最推荐的招牌菜是什么？我对花生过敏，麻烦不要放坚果。",
  },
];

async function compressImageFileToBase64(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewUrl: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        const rawBase64 = dataUrl.split(",")[1] ?? "";
        resolve({ base64: rawBase64, mimeType: file.type || "image/jpeg", previewUrl: dataUrl });
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL("image/jpeg", 0.84);
      resolve({
        base64: compressed.split(",")[1] ?? "",
        mimeType: "image/jpeg",
        previewUrl: compressed,
      });
    };
    img.onerror = () => reject(new Error("图片解码失败，请换一张 JPG/PNG 图片重试"));
    img.src = dataUrl;
  });
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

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
  const [loadingLabel, setLoadingLabel] = useState("正在翻译");
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [swapTurns, setSwapTurns] = useState(0);
  const [speakingPane, setSpeakingPane] = useState<"source" | "target" | null>(null);
  const [listening, setListening] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenFlipped, setFullscreenFlipped] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      recognitionRef.current?.stop();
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

  function handleToggleVoice() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      const langMap: Record<string, string> = {
        zh: "zh-CN",
        en: "en-US",
        ja: "ja-JP",
        ko: "ko-KR",
        fr: "fr-FR",
        de: "de-DE",
        es: "es-ES",
      };
      rec.lang = langMap[sourceLang] ?? "zh-CN";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (ev) => {
        let transcript = "";
        for (let i = 0; i < ev.results.length; i += 1) {
          transcript += ev.results[i]?.[0]?.transcript ?? "";
        }
        if (transcript.trim()) {
          setSourceText(transcript.trim());
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }

  useEffect(() => {
    if (resetSeq === 0) return;
    setSourceText("");
    setResult(null);
    setPhotoPreview(null);
    setError(null);
  }, [resetSeq]);

  useEffect(() => {
    if (!restoreRequest) return;
    const { entry } = restoreRequest;
    setSourceLang(entry.sourceLang);
    setTargetLang(entry.targetLang);
    setSourceText(entry.sourceText);
    setPhotoPreview(null);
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
    setLoadingLabel("正在翻译");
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

  async function handlePasteAndTranslate() {
    setError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setError("剪贴板为空，请先复制一段文字再试");
        return;
      }
      setPhotoPreview(null);
      setSourceText(clip);
      void handleTranslate(clip, sourceLang, targetLang);
    } catch {
      setError("无法自动读取剪贴板，请长按输入框手动粘贴");
    }
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLoading(true);
    setLoadingLabel("正在识图并翻译");
    setError(null);
    try {
      const { base64, mimeType, previewUrl } = await compressImageFileToBase64(file);
      setPhotoPreview(previewUrl);
      const res = await translateImageBytes({
        imageBase64: base64,
        mimeType,
        sourceLang,
        targetLang,
        provider: config.activeProvider,
      });
      const extracted = res.extractedText.trim() || `[图片翻译 · ${file.name}]`;
      setSourceText(extracted);
      const normalized: TextTranslateResponse = {
        translatedText: res.translatedText,
        provider: res.provider,
        model: res.model,
        cached: false,
        elapsedMs: res.elapsedMs,
      };
      setResult(normalized);
      onTextTranslated?.({
        sourceText: extracted,
        sourceLang,
        targetLang,
        response: normalized,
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

  async function handleShare() {
    if (!result?.translatedText) return;
    if (canShare) {
      try {
        await navigator.share({
          text: result.translatedText,
          title: "Folio Translate 译文",
        });
        setShared(true);
        window.setTimeout(() => setShared(false), 1600);
        return;
      } catch {
        // user cancelled share sheet
        return;
      }
    }
    await handleCopy();
  }

  return (
    <div className="motion-enter mx-auto flex h-full w-full max-w-[1200px] min-w-0 flex-col gap-3 overflow-y-auto px-3 py-2.5 md:gap-3.5 md:overflow-hidden md:px-6 md:py-4">
      {/* Hidden native Camera & Gallery inputs for instant mobile visual translation */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePhotoSelected(e)}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handlePhotoSelected(e)}
        className="hidden"
      />

      {/* Top Toolbar: Mobile Full-Width Language Bar + Desktop Unified Bar */}
      <div className="mica-surface flex shrink-0 flex-col gap-2.5 rounded-[var(--radius-card)] border px-3 py-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:px-4">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:gap-2.5">
          {/* Unified Language Pair Pill (full-width 3-col on mobile for thumb comfort) */}
          <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-full border border-rule bg-sheet/80 px-2 py-1 md:inline-flex md:w-auto md:px-1.5">
            <div className="relative flex items-center justify-center md:justify-start">
              <span className="pointer-events-none ml-1.5 h-2 w-2 shrink-0 rounded-full bg-vermilion-solid md:ml-2" />
              <select
                aria-label="源语言"
                value={sourceLang}
                onChange={(e) => setSourceLang(e.target.value)}
                className="folio-select h-9 w-full appearance-none bg-transparent pl-2 pr-6 text-center text-[14px] font-semibold text-ink focus:outline-none cursor-pointer md:h-7 md:w-auto md:text-left md:text-[13px]"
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
              className="flex h-9 w-9 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-linen hover:text-ink disabled:opacity-35 cursor-pointer md:h-7 md:w-7"
            >
              <ArrowLeftRight
                className="h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:h-3.5 md:w-3.5"
                style={{ transform: `rotate(${swapTurns * 180}deg)` }}
                strokeWidth={1.8}
              />
            </button>

            <div className="relative flex items-center justify-center md:justify-start">
              <span className="pointer-events-none ml-1.5 h-2 w-2 shrink-0 rounded-full bg-lapis" />
              <select
                aria-label="目标语言"
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                className="folio-select h-9 w-full appearance-none bg-transparent pl-2 pr-6 text-center text-[14px] font-semibold text-lapis focus:outline-none cursor-pointer md:h-7 md:w-auto md:text-left md:text-[13px]"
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

          {/* Mobile Core Quick Actions: Camera Translate / Photo Translate / Paste & Translate */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 md:hidden">
            <button
              type="button"
              disabled={loading}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-lapis-rule bg-lapis-tint/80 px-3 py-1.5 text-[12.5px] font-semibold text-lapis active:scale-95 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5" strokeWidth={1.9} />
              拍照译
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rule bg-sheet/85 px-3 py-1.5 text-[12.5px] font-semibold text-ink active:scale-95 cursor-pointer"
            >
              <ImageIcon className="h-3.5 w-3.5 text-ochre" strokeWidth={1.9} />
              相册译
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handlePasteAndTranslate()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rule bg-sheet/85 px-3 py-1.5 text-[12.5px] font-semibold text-ink active:scale-95 cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-verdigris" strokeWidth={1.9} />
              粘贴即译
            </button>
            {speechSupported && (
              <button
                type="button"
                onClick={handleToggleVoice}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-semibold active:scale-95 cursor-pointer",
                  listening
                    ? "border-vermilion-rule bg-vermilion-tint text-vermilion"
                    : "border-rule bg-sheet/85 text-ink"
                )}
              >
                {listening ? (
                  <MicOff className="h-3.5 w-3.5" strokeWidth={1.9} />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-vermilion" strokeWidth={1.9} />
                )}
                {listening ? "停止听写" : "语音"}
              </button>
            )}
          </div>

          <div className="hidden h-4 w-px bg-rule xl:block" />

          {/* Sample Chips: single-row scroll on mobile, inline on desktop */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto md:flex-wrap">
            {SAMPLE_SNIPPETS.map((sample) => (
              <Button
                key={sample.label}
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  setSourceLang(sample.sourceLang);
                  setTargetLang(sample.targetLang);
                  setPhotoPreview(null);
                  setSourceText(sample.text);
                  void handleTranslate(sample.text, sample.sourceLang, sample.targetLang);
                }}
              >
                {sample.label}
              </Button>
            ))}
          </div>
        </div>

        {/* Desktop Right Action Controls */}
        <div className="hidden items-center gap-2.5 md:flex">
          <button
            type="button"
            disabled={loading}
            onClick={() => galleryInputRef.current?.click()}
            title="导入图片或截图直接识图翻译"
            className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-sheet/80 px-3 py-1.5 text-[12.5px] font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:bg-sheet hover:text-ink cursor-pointer"
          >
            <ImageIcon className="h-3.5 w-3.5 text-lapis" strokeWidth={1.8} />
            <span>识图翻译</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="点击切换模型或配置自定义 API"
            className="hidden items-center gap-1.5 rounded-full border border-rule bg-sheet/80 px-3 py-1.5 text-[12.5px] font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:bg-sheet hover:text-ink xl:inline-flex cursor-pointer"
          >
            <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5 shrink-0" />
            <span className="font-semibold text-ink whitespace-nowrap">
              {getProviderLabel(config.activeProvider, config.credentials.customLabel)}
            </span>
            <span className="hidden max-w-[140px] truncate text-ink-muted 2xl:inline">
              · {getActiveModelName(config)}
            </span>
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

      {/* Captured Photo Preview Banner (when using Camera / Photo Translate) */}
      {photoPreview && (
        <div className="mica-surface flex shrink-0 items-center justify-between gap-3 rounded-[var(--radius-card)] border border-lapis-rule/60 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={photoPreview}
              alt="识图原图"
              className="h-12 w-12 shrink-0 rounded-lg border border-rule object-cover"
            />
            <div className="min-w-0">
              <div className="text-[0.8rem] font-semibold text-ink">图片识字模式</div>
              <div className="truncate text-[0.72rem] text-ink-muted">
                已提取图中文字并翻译，可直接修改原文重译
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPhotoPreview(null)}
            aria-label="移除图片预览"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-sheet hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Dual-Pane Canvas: Stacked on Narrow Windows, Split-Pane on Wide Desktop */}
      <div className="mica-sheet grid min-h-0 flex-1 grid-cols-1 overflow-y-auto rounded-[var(--radius-shell)] border border-rule lg:grid-cols-2 lg:overflow-hidden">
        {/* Source Pane */}
        <div className="flex min-h-[180px] flex-col border-b border-rule lg:min-h-0 lg:border-r lg:border-b-0">
          <div className="flex items-center justify-between border-b border-rule/80 px-4 py-2.5 text-[13px] md:px-5 md:py-3">
            <span className="inline-flex items-center gap-2 font-semibold text-ink-secondary">
              <span className="h-2 w-2 rounded-full bg-vermilion-solid" />
              原文
            </span>
            <div className="flex items-center gap-1">
              {!sourceText.trim() && (
                <button
                  type="button"
                  onClick={() => void handlePasteAndTranslate()}
                  className="inline-flex items-center gap-1 rounded-full border border-rule bg-sheet/80 px-2.5 py-1 text-[11.5px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <ClipboardPaste className="h-3 w-3" strokeWidth={1.8} />
                  粘贴
                </button>
              )}
              {sourceText.trim() && (
                <button
                  type="button"
                  onClick={() => handleSpeak("source", sourceText, sourceLang)}
                  title={speakingPane === "source" ? "停止朗读" : "朗读原文"}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-linen hover:text-ink cursor-pointer md:h-7 md:w-7"
                >
                  {speakingPane === "source" ? (
                    <VolumeX className="h-4 w-4 text-lapis md:h-3.5 md:w-3.5" strokeWidth={1.8} />
                  ) : (
                    <Volume2 className="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={1.8} />
                  )}
                </button>
              )}
              {sourceText && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceText("");
                    setResult(null);
                    setPhotoPreview(null);
                  }}
                  title="清空原文"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-vermilion-tint hover:text-vermilion cursor-pointer md:h-7 md:w-7"
                >
                  <Trash2 className="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={1.7} />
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
            placeholder="输入或粘贴原文，Ctrl + Enter 立即翻译..."
            className="min-h-[120px] flex-1 resize-none bg-transparent p-4 text-[1.03rem] leading-[1.82] text-ink placeholder:text-ink-muted/65 focus:outline-none md:min-h-0 md:p-7"
          />

          {/* Bottom Status Bar */}
          <div className="flex items-center justify-between gap-3 border-t border-rule/70 px-4 py-2.5 text-[12px] text-ink-muted tabular-nums md:px-5">
            <span className="hidden items-center gap-1.5 whitespace-nowrap md:inline-flex">
              <kbd className="keycap">Ctrl</kbd> + <kbd className="keycap">Enter</kbd> 快速翻译
            </span>
            <span className="whitespace-nowrap md:ml-auto">{sourceText.length} 字</span>
            <Button
              variant="brand"
              size="sm"
              disabled={loading || !sourceText.trim()}
              onClick={() => void handleTranslate()}
              className="px-4 md:hidden"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              开始翻译
            </Button>
          </div>
        </div>

        {/* Translation Pane */}
        <div className="flex min-h-[188px] flex-col bg-lapis-tint/10 md:min-h-0">
          <div className="flex items-center justify-between border-b border-rule/80 px-4 py-2.5 text-[13px] md:px-5 md:py-3">
            <span className="inline-flex items-center gap-2 font-semibold text-lapis">
              <span className="h-2 w-2 rounded-full bg-lapis" />
              译文
            </span>
            {result?.translatedText && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSpeak("target", result.translatedText, targetLang)}
                  title={speakingPane === "target" ? "停止朗读" : "朗读译文"}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sheet hover:text-lapis cursor-pointer md:h-7 md:w-7"
                >
                  {speakingPane === "target" ? (
                    <VolumeX className="h-4 w-4 text-lapis md:h-3.5 md:w-3.5" strokeWidth={1.8} />
                  ) : (
                    <Volume2 className="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={1.8} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFullscreenFlipped(false);
                    setFullscreenOpen(true);
                  }}
                  title="全屏大字展示（方便递给对方看）"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sheet hover:text-lapis cursor-pointer md:h-7 md:w-7"
                >
                  <Maximize2 className="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={1.8} />
                </button>
                {canShare && (
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    title="分享译文"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sheet hover:text-lapis cursor-pointer md:h-7 md:w-7"
                  >
                    {shared ? (
                      <Check className="h-4 w-4 text-verdigris md:h-3.5 md:w-3.5" strokeWidth={2.2} />
                    ) : (
                      <Share2 className="h-4 w-4 md:h-3.5 md:w-3.5" strokeWidth={1.8} />
                    )}
                  </button>
                )}
                <Button variant="outline" size="sm" onClick={() => void handleCopy()}>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-verdigris" strokeWidth={2.2} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                  )}
                  {copied ? "已复制" : "复制"}
                </Button>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-auto p-4 text-[1.03rem] leading-[1.84] whitespace-pre-wrap text-ink md:p-7">
            {loading ? (
              <div className="space-y-3 pt-1">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-medium text-lapis">
                  <Loader2 className="h-4 w-4 animate-spin text-lapis" />
                  {loadingLabel}
                </div>
                <div className="space-y-2.5">
                  <div className="motion-shimmer h-3.5 w-[88%] rounded-full bg-lapis-tonal/80" />
                  <div className="motion-shimmer h-3.5 w-[74%] rounded-full bg-lapis-tonal/70" />
                  <div className="motion-shimmer h-3.5 w-[56%] rounded-full bg-lapis-tonal/60" />
                </div>
              </div>
            ) : result?.translatedText ? (
              <div key={result.translatedText} className="motion-enter select-text">
                {result.translatedText}
              </div>
            ) : (
              <span className="text-ink-muted/65">译文将显示在此处，支持朗读、全屏大字展示与一键分享</span>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-rule/70 px-4 py-2 text-[12px] tabular-nums md:px-5 md:py-2.5">
            {result?.cached ? (
              <span className="motion-pop inline-flex items-center gap-1.5 font-medium text-verdigris">
                <Database className="h-3.5 w-3.5" strokeWidth={1.6} />
                命中缓存 · {result.elapsedMs}ms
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
        <div className="shrink-0 rounded-md border border-vermilion-rule bg-vermilion-tint px-4 py-2.5 text-[13.5px] text-vermilion">
          {error}
        </div>
      )}

      {/* Fullscreen Large-Type Card (Show to someone across the table, with 180° flip + TTS) */}
      {fullscreenOpen && result?.translatedText && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="全屏大字展示译文"
          className="motion-overlay fixed inset-0 z-50 flex flex-col bg-sheet text-ink safe-top safe-bottom"
        >
          <div className="flex items-center justify-between border-b border-rule px-4 py-3">
            <span className="text-[13px] font-semibold text-ink-muted">全屏大字展示</span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSpeak("target", result.translatedText, targetLang)}
              >
                {speakingPane === "target" ? (
                  <VolumeX className="h-4 w-4 text-lapis" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
                朗读
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setFullscreenFlipped((v) => !v)}
              >
                <RotateCw className="h-4 w-4" />
                翻转 180°
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setFullscreenOpen(false)}>
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>

          <div
            className={cn(
              "flex flex-1 flex-col justify-center overflow-y-auto px-6 py-8 transition-transform duration-300",
              fullscreenFlipped && "rotate-180"
            )}
          >
            <div className="font-editorial text-[30px] leading-[1.45] font-bold whitespace-pre-wrap text-ink sm:text-[38px]">
              {result.translatedText}
            </div>
            {sourceText.trim() && (
              <div className="mt-6 border-t border-rule pt-4 text-[15px] leading-relaxed text-ink-muted">
                {sourceText}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
