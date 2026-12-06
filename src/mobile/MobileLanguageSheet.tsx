import { Check, X } from "lucide-react";
import { LANGUAGES, TARGET_LANGUAGES, cn } from "@/lib/utils";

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
      className="motion-overlay fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "source" ? "选择源语言" : "选择目标语言"}
      onClick={onClose}
    >
      <div
        className="acrylic-modal motion-sheet safe-bottom flex max-h-[75dvh] w-full flex-col overflow-hidden rounded-t-[26px] border-t border-rule"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-rule-strong/60" />
        <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
          <span className="text-[16px] font-bold text-ink">
            {mode === "source" ? "选择源语言" : "选择目标语言"}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-sheet/80 text-ink-secondary active:scale-90 cursor-pointer"
          >
            <X className="h-4.5 w-4.5" strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 divide-y divide-rule/60 overflow-y-auto px-3 py-2">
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
                  "flex min-h-[50px] w-full items-center justify-between rounded-xl px-4 text-left text-[15.5px] transition-colors active:scale-[0.99] cursor-pointer",
                  active ? "bg-lapis-tonal/80 font-bold text-lapis" : "font-medium text-ink"
                )}
              >
                <span>{lang.label}</span>
                {active && <Check className="h-4.5 w-4.5 text-lapis" strokeWidth={2.5} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
