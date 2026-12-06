import { Check } from "lucide-react";
import { LANGUAGES, TARGET_LANGUAGES, cn } from "@/lib/utils";
import { useMobileBackHandler } from "@/mobile/backStack";

/**
 * Editorial Material Design 3 Modal Bottom Sheet:
 * - 28dp top corners, 32dp x 4dp centered drag handle
 * - Uses m3-sheet-enter (320ms cubic-bezier(0.32, 0.72, 0, 1)) & m3-scrim-enter
 */
export function MobileLanguageSheet({
  open,
  mode,
  selectedCode,
  onSelect,
  onClose,
}: {
  open: boolean;
  mode: "source" | "target";
  selectedCode: string;
  onSelect: (code: string) => void;
  onClose: () => void;
}) {
  useMobileBackHandler(open, onClose);
  if (!open) return null;
  const list = mode === "source" ? LANGUAGES : TARGET_LANGUAGES;

  return (
    <div
      className="m3-scrim-enter fixed inset-0 z-50 flex items-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "source" ? "选择源语言" : "选择目标语言"}
      onClick={onClose}
    >
      <div
        className="m3-sheet-enter m3-sheet-shadow m3-safe-bottom flex max-h-[76dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-4 pb-3">
          <span className="h-1 w-8 rounded-full bg-[var(--m3-outline)]/40" />
        </div>

        <div className="flex items-center gap-2 px-6 pb-3">
          <span
            className="h-2 w-2 rounded-full"
            style={{
              backgroundColor: mode === "source" ? "var(--m3-vermilion)" : "var(--m3-primary)",
            }}
          />
          <span className="m3-editorial-title text-[1.2rem] font-semibold text-[var(--m3-on-surface)]">
            {mode === "source" ? "原文语言" : "译文语言"}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {list.map((lang) => {
            const active = selectedCode === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  onSelect(lang.code);
                  onClose();
                }}
                className={cn(
                  "m3-press flex min-h-[52px] w-full items-center justify-between rounded-2xl px-4 py-2.5 text-left text-[0.95rem] cursor-pointer",
                  active
                    ? "bg-[var(--m3-primary-container)] font-semibold text-[var(--m3-on-primary-container)]"
                    : "font-normal text-[var(--m3-on-surface)] active:bg-[var(--m3-surface-container-high)]"
                )}
              >
                <span>{lang.label}</span>
                {active && <Check className="h-5 w-5" strokeWidth={2.2} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
