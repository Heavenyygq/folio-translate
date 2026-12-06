import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MessagesSquare,
  Mic,
  MicOff,
  RotateCw,
  Share2,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { AppConfig, TextTranslateResponse } from "@/types/ipc";
import type { TextHistoryEntry } from "@/lib/history";
import { translateImageBytes, translateText } from "@/lib/ipc";
import { cn, getLanguageLabel, getProviderLabel } from "@/lib/utils";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { useMobileBackHandler } from "@/mobile/backStack";
import { MobileLanguageSheet } from "@/mobile/MobileLanguageSheet";
import { MobileConversationMode } from "@/mobile/MobileConversationMode";

const QUICK_PHRASES = [
  { label: "点餐", src: "zh", tgt: "en", text: "请问这里最推荐的招牌菜是什么？我对花生过敏。" },
  { label: "问路", src: "zh", tgt: "en", text: "请问去最近的地铁站怎么走？大概需要几分钟？" },
  { label: "示例", src: "en", tgt: "zh", text: "Translate once into a structured bilingual artifact, then read anywhere on your phone." },
];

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

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

async function compressPhoto(file: File): Promise<{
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
        resolve({ base64: dataUrl.split(",")[1] ?? "", mimeType: file.type || "image/jpeg", previewUrl: dataUrl });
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
    img.onerror = () => reject(new Error("图片解码失败，请重试"));
    img.src = dataUrl;
  });
}

export function MobileTranslateTab({
  config,
  onOpenSettings,
  onTextTranslated,
  restoreRequest,
}: {
  config: AppConfig;
  onOpenSettings: () => void;
  onTextTranslated: (payload: {
    sourceText: string;
    sourceLang: string;
    targetLang: string;
    response: TextTranslateResponse;
  }) => void;
  restoreRequest?: { entry: TextHistoryEntry; seq: number } | null;
}) {
  const [sourceLang, setSourceLang] = useState(config.defaultSourceLang);
  const [targetLang, setTargetLang] = useState(config.defaultTargetLang);
  const [langPickerMode, setLangPickerMode] = useState<"source" | "target" | null>(null);
  const [swapTurns, setSwapTurns] = useState(0);

  const [sourceText, setSourceText] = useState("");
  const [result, setResult] = useState<TextTranslateResponse | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingHint, setLoadingHint] = useState("正在翻译...");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [speakingPane, setSpeakingPane] = useState<"source" | "target" | null>(null);
  const [listening, setListening] = useState(false);

  const [conversationOpen, setConversationOpen] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenFlipped, setFullscreenFlipped] = useState(false);

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);

  const speechAvailable = Boolean(getSpeechCtor());
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useMobileBackHandler(fullscreenOpen, () => setFullscreenOpen(false));

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      recRef.current?.stop();
    };
  }, []);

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

  function speak(pane: "source" | "target", text: string, lang: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
    if (speakingPane === pane) {
      window.speechSynthesis.cancel();
      setSpeakingPane(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const map: Record<string, string> = {
      zh: "zh-CN",
      en: "en-US",
      ja: "ja-JP",
      ko: "ko-KR",
      fr: "fr-FR",
      de: "de-DE",
      es: "es-ES",
    };
    utter.lang = map[lang] ?? (/[\u4e00-\u9fff]/.test(text) ? "zh-CN" : "en-US");
    utter.onend = () => setSpeakingPane(null);
    utter.onerror = () => setSpeakingPane(null);
    setSpeakingPane(pane);
    window.speechSynthesis.speak(utter);
  }

  function toggleVoice() {
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = sourceLang === "en" ? "en-US" : sourceLang === "ja" ? "ja-JP" : "zh-CN";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (ev) => {
        let txt = "";
        for (let i = 0; i < ev.results.length; i += 1) {
          txt += ev.results[i]?.[0]?.transcript ?? "";
        }
        if (txt.trim()) setSourceText(txt.trim());
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }

  async function runTranslate(overrideText?: string, overrideSrc?: string, overrideTgt?: string) {
    const txt = (overrideText ?? sourceText).trim();
    if (!txt) return;
    const src = overrideSrc ?? sourceLang;
    const tgt = overrideTgt ?? targetLang;
    setLoading(true);
    setLoadingHint("正在翻译...");
    setError(null);
    try {
      const res = await translateText({
        text: txt,
        sourceLang: src,
        targetLang: tgt,
        provider: config.activeProvider,
      });
      setResult(res);
      onTextTranslated({ sourceText: txt, sourceLang: src, targetLang: tgt, response: res });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handlePasteAndTranslate() {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError("剪贴板为空，请先复制需要翻译的内容");
        return;
      }
      setPhotoPreview(null);
      setSourceText(text);
      void runTranslate(text, sourceLang, targetLang);
    } catch {
      setError("无法直接读取剪贴板，请长按输入框粘贴");
    }
  }

  async function handlePhotoPicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLoading(true);
    setLoadingHint("正在识图并翻译...");
    setError(null);
    try {
      const { base64, mimeType, previewUrl } = await compressPhoto(file);
      setPhotoPreview(previewUrl);
      const res = await translateImageBytes({
        imageBase64: base64,
        mimeType,
        sourceLang,
        targetLang,
        provider: config.activeProvider,
      });
      const extracted = res.extractedText.trim() || `[识图翻译 · ${file.name}]`;
      setSourceText(extracted);
      const normalized: TextTranslateResponse = {
        translatedText: res.translatedText,
        provider: res.provider,
        model: res.model,
        cached: false,
        elapsedMs: res.elapsedMs,
      };
      setResult(normalized);
      onTextTranslated({ sourceText: extracted, sourceLang, targetLang, response: normalized });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function handleSwapLang() {
    if (sourceLang === "auto") {
      setSourceLang(targetLang === "zh" ? "en" : "zh");
      setTargetLang(targetLang === "zh" ? "zh" : "en");
      setSwapTurns((n) => n + 1);
      return;
    }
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
    window.setTimeout(() => setCopied(false), 1600);
  }

  async function handleShare() {
    if (!result?.translatedText) return;
    if (canShare) {
      try {
        await navigator.share({ title: "Folio 译文", text: result.translatedText });
        return;
      } catch {
        return;
      }
    }
    await handleCopy();
  }

  const providerLabel = getProviderLabel(config.activeProvider, config.credentials.customLabel);

  return (
    <div className="flex h-full flex-col bg-[var(--m3-surface)]">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePhotoPicked(e)}
        className="hidden"
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handlePhotoPicked(e)}
        className="hidden"
      />

      {/* M3 Top App Bar (64dp + safe inset) */}
      <header className="m3-safe-top shrink-0 bg-[var(--m3-surface)]">
        <div className="flex h-16 items-center justify-between px-4">
          <span className="m3-editorial-title text-[1.4rem] leading-7 font-semibold text-[var(--m3-on-surface)]">
            快译
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="m3-press inline-flex h-8 max-w-[152px] items-center gap-1.5 rounded-full border border-[var(--m3-outline-variant)]/80 bg-[var(--m3-surface-container-lowest)] px-3 text-[12px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
          >
            <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{providerLabel}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-6">
        {/* Signature Bilingual Language Bar */}
        <div className="m3-stagger-1 grid h-[50px] shrink-0 grid-cols-[1fr_auto_1fr] items-center rounded-full border border-[var(--m3-outline-variant)]/50 bg-[var(--m3-surface-container-low)] px-1.5">
          <button
            type="button"
            onClick={() => setLangPickerMode("source")}
            className="m3-press flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-[var(--m3-on-surface)] cursor-pointer"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-vermilion)]" />
            <span className="truncate">{getLanguageLabel(sourceLang)}</span>
          </button>

          <button
            type="button"
            onClick={handleSwapLang}
            aria-label="互换语言"
            className="m3-press flex h-9 w-9 items-center justify-center rounded-full bg-[var(--m3-surface-container-lowest)] text-[var(--m3-on-surface-variant)] shadow-2xs cursor-pointer"
          >
            <ArrowLeftRight
              className="h-4 w-4 transition-transform duration-200"
              style={{
                transform: `rotate(${swapTurns * 180}deg)`,
                transitionTimingFunction: "var(--m3-ease-out)",
              }}
            />
          </button>

          <button
            type="button"
            onClick={() => setLangPickerMode("target")}
            className="m3-press flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-[var(--m3-primary)] cursor-pointer"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--m3-primary)]" />
            <span className="truncate">{getLanguageLabel(targetLang)}</span>
          </button>
        </div>

        {/* Editorial Paper Source Input Card */}
        <div className="m3-stagger-2 m3-folio-card flex min-h-[210px] flex-col rounded-[24px] p-4">
          <div className="flex items-center justify-between pb-1">
            <span className="text-[12.5px] font-medium text-[var(--m3-on-surface-variant)]">
              {getLanguageLabel(sourceLang)}
            </span>
            <div className="flex items-center gap-0.5">
              {speechAvailable && (
                <button
                  type="button"
                  onClick={toggleVoice}
                  aria-label={listening ? "停止语音" : "语音输入"}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-full cursor-pointer",
                    listening
                      ? "bg-[var(--m3-error)] text-white"
                      : "text-[var(--m3-on-surface-variant)]"
                  )}
                >
                  {listening ? <MicOff className="h-4.5 w-4.5" /> : <Mic className="h-4.5 w-4.5" />}
                </button>
              )}
              {sourceText.trim() && (
                <button
                  type="button"
                  onClick={() => speak("source", sourceText, sourceLang)}
                  aria-label="朗读原文"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
                >
                  {speakingPane === "source" ? (
                    <VolumeX className="h-4.5 w-4.5 text-[var(--m3-primary)]" />
                  ) : (
                    <Volume2 className="h-4.5 w-4.5" />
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
                  aria-label="清空"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
                >
                  <Trash2 className="h-4.5 w-4.5" />
                </button>
              )}
            </div>
          </div>

          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="输入或粘贴文本"
            rows={4}
            className="flex-1 resize-none bg-transparent py-1 text-[17px] leading-[1.65] text-[var(--m3-on-surface)] placeholder:text-[var(--m3-on-surface-variant)]/55 focus:outline-none"
          />

          <div className="mt-2 flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handlePasteAndTranslate()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--m3-surface-container-highest)] px-3.5 text-[13px] font-medium text-[var(--m3-on-surface)] active:opacity-80 cursor-pointer"
            >
              <ClipboardPaste className="h-4 w-4 text-[var(--m3-primary)]" />
              粘贴即译
            </button>

            <button
              type="button"
              disabled={loading || !sourceText.trim()}
              onClick={() => void runTranslate()}
              className="inline-flex h-10 min-w-[108px] items-center justify-center gap-1.5 rounded-full bg-[var(--m3-primary)] px-5 text-[14px] font-medium text-[var(--m3-on-primary)] disabled:opacity-40 active:opacity-90 cursor-pointer"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {loading ? "翻译中" : "翻译"}
            </button>
          </div>
        </div>

        {/* Photo Thumbnail Banner */}
        {photoPreview && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--m3-surface-container-low)] p-3">
            <div className="flex min-w-0 items-center gap-3">
              <img src={photoPreview} alt="拍照预览" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--m3-on-surface)]">已识别图片文字</div>
                <div className="truncate text-[12px] text-[var(--m3-on-surface-variant)]">可在上方继续编辑重译</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPhotoPreview(null)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-[var(--m3-error-container)] px-4 py-3 text-[13.5px] text-[var(--m3-on-error-container)]">
            {error}
          </div>
        )}

        {/* Translation Output Card */}
        {(loading || result) && (
          <div className="motion-enter rounded-[24px] bg-[var(--m3-primary-container)]/45 p-4">
            <div className="flex items-center justify-between pb-2">
              <span className="text-[12.5px] font-semibold text-[var(--m3-primary)]">
                {getLanguageLabel(targetLang)}
              </span>
              {result && !loading && (
                <span className="text-[12px] text-[var(--m3-on-surface-variant)] tabular-nums">
                  {result.cached ? `缓存 · ${result.elapsedMs}ms` : `${result.elapsedMs}ms`}
                </span>
              )}
            </div>

            {loading ? (
              <div className="space-y-3 py-2">
                <div className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--m3-primary)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {loadingHint}
                </div>
                <div className="h-3.5 w-[88%] rounded-full bg-[var(--m3-primary-container)]" />
                <div className="h-3.5 w-[68%] rounded-full bg-[var(--m3-primary-container)]/75" />
              </div>
            ) : (
              <div className="select-text py-1 text-[18px] leading-[1.68] font-normal whitespace-pre-wrap text-[var(--m3-on-surface)]">
                {result?.translatedText}
              </div>
            )}

            {result?.translatedText && !loading && (
              <div className="mt-3 flex items-center justify-end gap-1 border-t border-[var(--m3-outline-variant)]/40 pt-2.5">
                <button
                  type="button"
                  onClick={() => speak("target", result.translatedText, targetLang)}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-lowest)] cursor-pointer"
                  aria-label="朗读译文"
                >
                  {speakingPane === "target" ? <VolumeX className="h-5 w-5 text-[var(--m3-primary)]" /> : <Volume2 className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFullscreenFlipped(false);
                    setFullscreenOpen(true);
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-lowest)] cursor-pointer"
                  aria-label="全屏大字展示"
                >
                  <Maximize2 className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-lowest)] cursor-pointer"
                  aria-label="复制译文"
                >
                  {copied ? <Check className="h-5 w-5 text-[var(--m3-tertiary)]" /> : <Copy className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] active:bg-[var(--m3-surface-container-lowest)] cursor-pointer"
                  aria-label="分享译文"
                >
                  <Share2 className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3 M3 Tonal Tool Tiles (Camera / Gallery / Face-to-Face) — positioned in reachable middle/lower zone */}
        <div className="mt-auto space-y-3 pt-2">
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => cameraRef.current?.click()}
              className="flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-[20px] bg-[var(--m3-surface-container-low)] p-3 active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)]">
                <Camera className="h-4.5 w-4.5" />
              </span>
              <span className="text-[0.8rem] font-medium text-[var(--m3-on-surface)]">拍照</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => galleryRef.current?.click()}
              className="m3-press flex min-h-[72px] flex-col items-center justify-center gap-2 rounded-[20px] bg-[var(--m3-surface-container-low)] p-3 active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--m3-warm-container)] text-[var(--m3-on-warm-container)]">
                <ImageIcon className="h-4.5 w-4.5" />
              </span>
              <span className="text-[0.8rem] font-medium text-[var(--m3-on-surface)]">相册</span>
            </button>

            <button
              type="button"
              onClick={() => setConversationOpen(true)}
              className="m3-press flex min-h-[72px] flex-col items-center justify-center gap-2 rounded-[20px] bg-[var(--m3-surface-container-low)] p-3 active:bg-[var(--m3-surface-container-high)] cursor-pointer"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--m3-tertiary-container)] text-[var(--m3-on-tertiary-container)]">
                <MessagesSquare className="h-4.5 w-4.5" />
              </span>
              <span className="text-[0.8rem] font-medium text-[var(--m3-on-surface)]">对话</span>
            </button>
          </div>

          {!sourceText && !result && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {QUICK_PHRASES.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setSourceLang(p.src);
                    setTargetLang(p.tgt);
                    setSourceText(p.text);
                    void runTranslate(p.text, p.src, p.tgt);
                  }}
                  className="shrink-0 rounded-lg border border-[var(--m3-outline-variant)] bg-[var(--m3-surface-container-lowest)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--m3-on-surface-variant)] cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <MobileLanguageSheet
        open={langPickerMode !== null}
        mode={langPickerMode ?? "source"}
        selectedCode={langPickerMode === "target" ? targetLang : sourceLang}
        onSelect={(code) => {
          if (langPickerMode === "target") setTargetLang(code);
          else setSourceLang(code);
        }}
        onClose={() => setLangPickerMode(null)}
      />

      <MobileConversationMode
        open={conversationOpen}
        onClose={() => setConversationOpen(false)}
        config={config}
        myLang={sourceLang}
        otherLang={targetLang}
      />

      {fullscreenOpen && result?.translatedText && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="全屏大字展示"
          className="m3-safe-top m3-safe-bottom fixed inset-0 z-50 flex flex-col bg-[var(--m3-surface)] text-[var(--m3-on-surface)]"
        >
          <div className="flex h-14 items-center justify-between border-b border-[var(--m3-outline-variant)]/40 px-4">
            <span className="text-[15px] font-medium text-[var(--m3-on-surface-variant)]">全屏大字展示</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => speak("target", result.translatedText, targetLang)}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-surface-container-high)] px-3.5 text-[13px] font-medium cursor-pointer"
              >
                <Volume2 className="h-4 w-4" />
                朗读
              </button>
              <button
                type="button"
                onClick={() => setFullscreenFlipped((v) => !v)}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--m3-surface-container-high)] px-3.5 text-[13px] font-medium cursor-pointer"
              >
                <RotateCw className="h-4 w-4" />
                翻转
              </button>
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--m3-surface-container-high)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div
            className={cn(
              "flex flex-1 flex-col justify-center overflow-y-auto px-6 py-8 transition-transform duration-300",
              fullscreenFlipped && "rotate-180"
            )}
          >
            <div className="text-[32px] leading-[1.42] font-semibold whitespace-pre-wrap text-[var(--m3-on-surface)]">
              {result.translatedText}
            </div>
            {sourceText.trim() && (
              <div className="mt-6 border-t border-[var(--m3-outline-variant)]/50 pt-4 text-[15px] leading-relaxed text-[var(--m3-on-surface-variant)]">
                {sourceText}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
