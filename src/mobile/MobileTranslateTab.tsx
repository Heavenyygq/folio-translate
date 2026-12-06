import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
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
import type { AppTheme } from "@/lib/theme";
import { ThemeFolioMark } from "@/components/ui/RetroGraphics";
import { ProviderIcon } from "@/components/ui/ProviderIcon";
import { MobileLanguageSheet } from "@/mobile/MobileLanguageSheet";
import { MobileConversationMode } from "@/mobile/MobileConversationMode";

const QUICK_PHRASES = [
  { label: "点餐询问", src: "zh", tgt: "en", text: "请问这里最推荐的招牌菜是什么？我对花生过敏。" },
  { label: "问路出行", src: "zh", tgt: "en", text: "请问去最近的地铁站怎么走？大概需要几分钟？" },
  { label: "英文示例", src: "en", tgt: "zh", text: "Translate once into a structured bilingual artifact, then read anywhere on your phone." },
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
  theme,
  onOpenSettings,
  onTextTranslated,
  restoreRequest,
}: {
  config: AppConfig;
  theme: AppTheme;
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
    <div className="flex h-full flex-col overflow-hidden">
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

      {/* Native Mobile Header */}
      <header className="safe-top flex shrink-0 items-center justify-between px-4 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <ThemeFolioMark theme={theme} className="h-7 w-7" />
          <span className="font-editorial text-[20px] font-bold tracking-[-0.02em] text-ink">
            Folio
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="mica-surface inline-flex h-8 max-w-[168px] items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold text-ink active:scale-95 cursor-pointer"
        >
          <ProviderIcon provider={config.activeProvider} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{providerLabel}</span>
        </button>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 pt-1 pb-6">
        {/* Big Native Language Switcher Bar (opens bottom sheet, no ugly <select>) */}
        <div className="mica-surface grid grid-cols-[1fr_auto_1fr] items-center gap-1 rounded-[20px] border p-1.5">
          <button
            type="button"
            onClick={() => setLangPickerMode("source")}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] px-2 text-[15px] font-bold text-ink active:bg-sheet/80 cursor-pointer"
          >
            <span className="h-2 w-2 rounded-full bg-vermilion-solid" />
            <span className="truncate">{getLanguageLabel(sourceLang)}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          </button>

          <button
            type="button"
            onClick={handleSwapLang}
            aria-label="互换语言"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-sheet/85 text-ink-secondary shadow-xs active:scale-90 cursor-pointer"
          >
            <ArrowLeftRight
              className="h-4 w-4 transition-transform duration-300"
              style={{ transform: `rotate(${swapTurns * 180}deg)` }}
              strokeWidth={2}
            />
          </button>

          <button
            type="button"
            onClick={() => setLangPickerMode("target")}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] px-2 text-[15px] font-bold text-lapis active:bg-sheet/80 cursor-pointer"
          >
            <span className="h-2 w-2 rounded-full bg-lapis" />
            <span className="truncate">{getLanguageLabel(targetLang)}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-lapis/75" />
          </button>
        </div>

        {/* 3 Signature Phone Core Feature Tiles: Camera / Photo / Face-to-Face */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => cameraRef.current?.click()}
            className="mica-surface flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-[18px] border px-2 py-2.5 text-ink active:scale-[0.97] cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-lapis-tint text-lapis">
              <Camera className="h-4 w-4" strokeWidth={2} />
            </span>
            <span className="text-[12.5px] font-bold">拍照翻译</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => galleryRef.current?.click()}
            className="mica-surface flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-[18px] border px-2 py-2.5 text-ink active:scale-[0.97] cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ochre-tint text-ochre">
              <ImageIcon className="h-4 w-4" strokeWidth={2} />
            </span>
            <span className="text-[12.5px] font-bold">相册识图</span>
          </button>

          <button
            type="button"
            onClick={() => setConversationOpen(true)}
            className="mica-surface flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-[18px] border px-2 py-2.5 text-ink active:scale-[0.97] cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-verdigris-tint text-verdigris">
              <MessagesSquare className="h-4 w-4" strokeWidth={2} />
            </span>
            <span className="text-[12.5px] font-bold">面对面聊</span>
          </button>
        </div>

        {/* Photo Thumbnail Banner */}
        {photoPreview && (
          <div className="mica-surface flex items-center justify-between gap-3 rounded-[16px] border border-lapis-rule/60 p-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src={photoPreview}
                alt="拍照预览"
                className="h-12 w-12 shrink-0 rounded-xl border border-rule object-cover"
              />
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-ink">已识别图片文字</div>
                <div className="truncate text-[11.5px] text-ink-muted">可在下方直接修改原文或重译</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPhotoPreview(null)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sheet/80 text-ink-muted cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Source Input Card */}
        <div className="mica-sheet overflow-hidden rounded-[22px] border border-rule">
          <div className="flex items-center justify-between px-4 pt-3 pb-1">
            <span className="text-[12.5px] font-bold text-vermilion">
              {getLanguageLabel(sourceLang)}
            </span>
            <div className="flex items-center gap-1">
              {speechAvailable && (
                <button
                  type="button"
                  onClick={toggleVoice}
                  aria-label={listening ? "停止语音输入" : "语音输入"}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-full cursor-pointer",
                    listening ? "bg-vermilion-solid text-white" : "text-ink-muted active:bg-linen"
                  )}
                >
                  {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              )}
              {sourceText.trim() && (
                <button
                  type="button"
                  onClick={() => speak("source", sourceText, sourceLang)}
                  aria-label="朗读原文"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted active:bg-linen cursor-pointer"
                >
                  {speakingPane === "source" ? (
                    <VolumeX className="h-4 w-4 text-lapis" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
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
                  className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted active:bg-vermilion-tint active:text-vermilion cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="点此输入要翻译的文字..."
            rows={4}
            className="w-full resize-none bg-transparent px-4 py-2 text-[16px] leading-[1.68] text-ink placeholder:text-ink-muted/60 focus:outline-none"
          />

          {/* Bottom Bar inside Input Card: Paste-and-Translate + Primary Translate Button */}
          <div className="flex items-center justify-between gap-2 border-t border-rule/60 px-3.5 py-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handlePasteAndTranslate()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-rule bg-sheet px-3.5 text-[13px] font-semibold text-ink active:scale-95 cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-verdigris" strokeWidth={2} />
              粘贴即译
            </button>

            <button
              type="button"
              disabled={loading || !sourceText.trim()}
              onClick={() => void runTranslate()}
              className="btn-3d-brand inline-flex h-10 min-w-[112px] items-center justify-center gap-1.5 rounded-full px-5 text-[14.5px] font-bold text-white disabled:opacity-45 active:scale-95 cursor-pointer"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {loading ? "翻译中" : "立即翻译"}
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="rounded-[16px] border border-vermilion-rule bg-vermilion-tint px-4 py-3 text-[13.5px] font-medium text-vermilion">
            {error}
          </div>
        )}

        {/* Translation Result Card */}
        {(loading || result) && (
          <div className="motion-enter mica-sheet overflow-hidden rounded-[22px] border border-lapis-rule/60 bg-lapis-tint/20">
            <div className="flex items-center justify-between border-b border-rule/60 px-4 py-2.5">
              <span className="text-[12.5px] font-bold text-lapis">
                {getLanguageLabel(targetLang)}
              </span>
              {result && !loading && (
                <span className="text-[11.5px] text-ink-muted tabular-nums">
                  {result.cached ? `缓存秒出 · ${result.elapsedMs}ms` : `${result.elapsedMs}ms`}
                </span>
              )}
            </div>

            <div className="px-4 py-4">
              {loading ? (
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 text-[14px] font-semibold text-lapis">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {loadingHint}
                  </div>
                  <div className="space-y-2">
                    <div className="motion-shimmer h-3.5 w-[90%] rounded-full bg-lapis-tonal" />
                    <div className="motion-shimmer h-3.5 w-[72%] rounded-full bg-lapis-tonal/80" />
                  </div>
                </div>
              ) : (
                <div className="select-text text-[18px] leading-[1.7] font-medium whitespace-pre-wrap text-ink">
                  {result?.translatedText}
                </div>
              )}
            </div>

            {result?.translatedText && !loading && (
              <div className="grid grid-cols-4 gap-1 border-t border-rule/60 bg-sheet/55 p-2">
                <button
                  type="button"
                  onClick={() => speak("target", result.translatedText, targetLang)}
                  className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-ink-secondary active:bg-sheet cursor-pointer"
                >
                  {speakingPane === "target" ? (
                    <VolumeX className="h-4 w-4 text-lapis" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                  朗读
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFullscreenFlipped(false);
                    setFullscreenOpen(true);
                  }}
                  className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-ink-secondary active:bg-sheet cursor-pointer"
                >
                  <Maximize2 className="h-4 w-4" />
                  大字展示
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-ink-secondary active:bg-sheet cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-verdigris" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {copied ? "已复制" : "复制"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-ink-secondary active:bg-sheet cursor-pointer"
                >
                  <Share2 className="h-4 w-4" />
                  分享
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quick Phrases Strip (when idle) */}
        {!sourceText && !result && (
          <div className="pt-1">
            <div className="mb-2 px-1 text-[12px] font-semibold text-ink-muted">常用场景一键试译</div>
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
                  className="mica-surface shrink-0 rounded-full border px-3.5 py-2 text-[13px] font-semibold text-ink-secondary active:scale-95 cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Native Bottom-Sheet Language Picker */}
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

      {/* Face-to-Face 180° Split-Screen Conversation Mode */}
      <MobileConversationMode
        open={conversationOpen}
        onClose={() => setConversationOpen(false)}
        config={config}
        myLang={sourceLang}
        otherLang={targetLang}
      />

      {/* Fullscreen Large-Type Display Modal (with 180° flip) */}
      {fullscreenOpen && result?.translatedText && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="全屏大字展示"
          className="fixed inset-0 z-50 flex flex-col bg-sheet text-ink safe-top safe-bottom"
        >
          <div className="flex items-center justify-between border-b border-rule px-4 py-3">
            <span className="text-[14px] font-bold text-ink-secondary">全屏大字展示</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => speak("target", result.translatedText, targetLang)}
                className="inline-flex h-9 items-center gap-1 rounded-full border border-rule px-3 text-[13px] font-semibold cursor-pointer"
              >
                <Volume2 className="h-4 w-4" />
                朗读
              </button>
              <button
                type="button"
                onClick={() => setFullscreenFlipped((v) => !v)}
                className="inline-flex h-9 items-center gap-1 rounded-full border border-rule px-3 text-[13px] font-semibold cursor-pointer"
              >
                <RotateCw className="h-4 w-4" />
                翻转
              </button>
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-linen text-ink cursor-pointer"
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
            <div className="font-editorial text-[32px] leading-[1.42] font-bold whitespace-pre-wrap text-ink">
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
