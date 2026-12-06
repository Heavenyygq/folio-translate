import { Check } from "lucide-react";
import { LANGUAGES, TARGET_LANGUAGES, cn } from "@/lib/utils";

/**
 * Strict Material Design 3 Modal Bottom Sheet:
 * - 28dp top corner radius
 * - Centered 32dp x 4dp drag handle
 * - 56dp M3 list items with 16dp horizontal padding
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
  if (!open) return null;
  const list = mode === "source" ? LANGUAGES : TARGET_LANGUAGES;

  return (
    <div
      className="motion-overlay fixed inset-0 z-50 flex items-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "source" ? "选择源语言" : "选择目标语言"}
      onClick={onClose}
    >
      <div
        className="motion-sheet m3-sheet-shadow m3-safe-bottom flex max-h-[76dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-[var(--m3-surface-container-low)] text-[var(--m3-on-surface)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* M3 32dp x 4dp Drag Handle */}
        <div className="flex justify-center pt-4 pb-3">
          <span className="h-1 w-8 rounded-full bg-[var(--m3-outline)]/40" />
        </div>

        <div className="px-6 pb-3 text-[18px] font-medium text-[var(--m3-on-surface)]">
          {mode === "source" ? "选择源语言" : "选择目标语言"}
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
                  "flex h-14 w-full items-center justify-between rounded-2xl px-4 text-left text-[15px] transition-colors cursor-pointer",
                  active
                    ? "bg-[var(--m3-secondary-container)] font-semibold text-[var(--m3-on-secondary-container)]"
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
