import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import type { AppConfig } from "@/types/ipc";
import { translateText } from "@/lib/ipc";
import { cn, getLanguageLabel } from "@/lib/utils";
import { useMobileBackHandler } from "@/mobile/backStack";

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

const LANG_TO_BCP47: Record<string, string> = {
  zh: "zh-CN",
  en: "en-US",
  ja: "ja-JP",
  ko: "ko-KR",
  fr: "fr-FR",
  de: "de-DE",
  es: "es-ES",
  ru: "ru-RU",
};

interface TurnBubble {
  id: string;
  side: "me" | "other";
  original: string;
  translated: string;
}

/**
 * Face-to-Face 180° Split-Screen Bilingual Conversation Mode (phone-native killer feature):
 * - Top half is rotated 180° so the person sitting across the table reads & speaks naturally.
 * - Bottom half faces you.
 */
export function MobileConversationMode({
  open,
  onClose,
  config,
  myLang,
  otherLang,
}: {
  open: boolean;
  onClose: () => void;
  config: AppConfig;
  myLang: string;
  otherLang: string;
}) {
  const effectiveMyLang = myLang === "auto" ? "zh" : myLang;
  const effectiveOtherLang = otherLang === effectiveMyLang ? (effectiveMyLang === "zh" ? "en" : "zh") : otherLang;

  const [myInput, setMyInput] = useState("");
  const [otherInput, setOtherInput] = useState("");
  const [lastTurn, setLastTurn] = useState<TurnBubble | null>(null);
  const [busySide, setBusySide] = useState<"me" | "other" | null>(null);
  const [listeningSide, setListeningSide] = useState<"me" | "other" | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const speechAvailable = Boolean(getSpeechCtor());

  useMobileBackHandler(open, onClose);

  useEffect(() => {
    if (!open) {
      recRef.current?.stop();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    }
  }, [open]);

  if (!open) return null;

  function speakText(text: string, lang: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = LANG_TO_BCP47[lang] ?? (/[\u4e00-\u9fff]/.test(text) ? "zh-CN" : "en-US");
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  }

  async function sendTurn(side: "me" | "other", overrideText?: string) {
    const raw = (overrideText ?? (side === "me" ? myInput : otherInput)).trim();
    if (!raw) return;
    setBusySide(side);
    setError(null);
    const src = side === "me" ? effectiveMyLang : effectiveOtherLang;
    const tgt = side === "me" ? effectiveOtherLang : effectiveMyLang;
    try {
      const res = await translateText({
        text: raw,
        sourceLang: src,
        targetLang: tgt,
        provider: config.activeProvider,
      });
      setLastTurn({
        id: String(Date.now()),
        side,
        original: raw,
        translated: res.translatedText,
      });
      if (side === "me") setMyInput("");
      else setOtherInput("");
      speakText(res.translatedText, tgt);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySide(null);
    }
  }

  function toggleVoice(side: "me" | "other") {
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    if (listeningSide === side) {
      recRef.current?.stop();
      setListeningSide(null);
      return;
    }
    recRef.current?.stop();
    try {
      const rec = new Ctor();
      rec.lang = LANG_TO_BCP47[side === "me" ? effectiveMyLang : effectiveOtherLang] ?? "zh-CN";
      rec.interimResults = true;
      rec.continuous = false;
      let latest = "";
      rec.onresult = (ev) => {
        latest = "";
        for (let i = 0; i < ev.results.length; i += 1) {
          latest += ev.results[i]?.[0]?.transcript ?? "";
        }
        if (side === "me") setMyInput(latest);
        else setOtherInput(latest);
      };
      rec.onerror = () => setListeningSide(null);
      rec.onend = () => {
        setListeningSide(null);
        if (latest.trim()) {
          void sendTurn(side, latest.trim());
        }
      };
      recRef.current = rec;
      setListeningSide(side);
      rec.start();
    } catch {
      setListeningSide(null);
    }
  }

  const otherDisplayText =
    lastTurn?.side === "me"
      ? lastTurn.translated
      : lastTurn?.side === "other"
        ? lastTurn.original
        : "";
  const myDisplayText =
    lastTurn?.side === "other"
      ? lastTurn.translated
      : lastTurn?.side === "me"
        ? lastTurn.original
        : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="面对面双语对话"
      className="m3-safe-top m3-safe-bottom fixed inset-0 z-50 flex flex-col bg-[var(--m3-surface)] text-[var(--m3-on-surface)]"
    >
      {/* Top Half: Rotated 180° for the other person */}
      <section className="flex flex-1 rotate-180 flex-col justify-between bg-lapis-tint/35 p-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sheet/85 px-3 py-1 text-[12.5px] font-bold text-lapis">
            对方 · {getLanguageLabel(effectiveOtherLang)}
          </span>
          {otherDisplayText && (
            <button
              type="button"
              onClick={() => speakText(otherDisplayText, effectiveOtherLang)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-sheet/85 text-lapis active:scale-90 cursor-pointer"
            >
              {speaking ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          )}
        </div>

        <div className="my-3 flex flex-1 items-center overflow-y-auto px-1">
          {busySide === "me" ? (
            <div className="flex items-center gap-2 text-[15px] font-medium text-lapis">
              <Loader2 className="h-5 w-5 animate-spin" />
              正在翻译给对方...
            </div>
          ) : otherDisplayText ? (
            <p className="font-editorial text-[24px] leading-snug font-bold text-ink">
              {otherDisplayText}
            </p>
          ) : (
            <p className="text-[15px] text-ink-muted">
              对方可在此输入或说话，将自动翻译为{getLanguageLabel(effectiveMyLang)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={otherInput}
            onChange={(e) => setOtherInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void sendTurn("other")}
            placeholder={`用${getLanguageLabel(effectiveOtherLang)}输入...`}
            className="h-11 min-w-0 flex-1 rounded-full border border-rule bg-sheet px-4 text-[16px] text-ink focus:border-lapis focus:outline-none"
          />
          {speechAvailable && (
            <button
              type="button"
              onClick={() => toggleVoice("other")}
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border cursor-pointer",
                listeningSide === "other"
                  ? "border-vermilion-rule bg-vermilion-solid text-white"
                  : "border-rule bg-sheet text-lapis"
              )}
            >
              {listeningSide === "other" ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
          )}
          <button
            type="button"
            disabled={busySide !== null || !otherInput.trim()}
            onClick={() => void sendTurn("other")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lapis text-white disabled:opacity-40 active:scale-90 cursor-pointer"
          >
            <Send className="h-4.5 w-4.5" />
          </button>
        </div>
      </section>

      {/* Center Divider Bar */}
      <div className="flex items-center justify-between border-y border-rule bg-sheet px-4 py-2">
        <span className="text-[12.5px] font-bold text-ink-secondary">
          面对面双语对话 · {getLanguageLabel(effectiveMyLang)} ⇄ {getLanguageLabel(effectiveOtherLang)}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-vermilion-tint px-3 text-[12.5px] font-semibold text-vermilion active:scale-95 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
          退出对话
        </button>
      </div>

      {error && (
        <div className="bg-vermilion-tint px-4 py-1.5 text-center text-[12px] font-medium text-vermilion">
          {error}
        </div>
      )}

      {/* Bottom Half: Facing You */}
      <section className="flex flex-1 flex-col justify-between bg-sheet/85 p-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-vermilion-tint px-3 py-1 text-[12.5px] font-bold text-vermilion">
            我 · {getLanguageLabel(effectiveMyLang)}
          </span>
          {myDisplayText && (
            <button
              type="button"
              onClick={() => speakText(myDisplayText, effectiveMyLang)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-linen text-ink-secondary active:scale-90 cursor-pointer"
            >
              {speaking ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          )}
        </div>

        <div className="my-3 flex flex-1 items-center overflow-y-auto px-1">
          {busySide === "other" ? (
            <div className="flex items-center gap-2 text-[15px] font-medium text-vermilion">
              <Loader2 className="h-5 w-5 animate-spin" />
              正在翻译对方的话...
            </div>
          ) : myDisplayText ? (
            <p className="font-editorial text-[24px] leading-snug font-bold text-ink">
              {myDisplayText}
            </p>
          ) : (
            <p className="text-[15px] text-ink-muted">
              你在这里输入或说话，上方会倒转 180° 实时显示给对面看并朗读
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={myInput}
            onChange={(e) => setMyInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void sendTurn("me")}
            placeholder={`用${getLanguageLabel(effectiveMyLang)}输入...`}
            className="h-11 min-w-0 flex-1 rounded-full border border-rule bg-sheet px-4 text-[16px] text-ink focus:border-vermilion focus:outline-none"
          />
          {speechAvailable && (
            <button
              type="button"
              onClick={() => toggleVoice("me")}
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border cursor-pointer",
                listeningSide === "me"
                  ? "border-vermilion-rule bg-vermilion-solid text-white"
                  : "border-rule bg-sheet text-vermilion"
              )}
            >
              {listeningSide === "me" ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
          )}
          <button
            type="button"
            disabled={busySide !== null || !myInput.trim()}
            onClick={() => void sendTurn("me")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vermilion-solid text-white disabled:opacity-40 active:scale-90 cursor-pointer"
          >
            <Send className="h-4.5 w-4.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
