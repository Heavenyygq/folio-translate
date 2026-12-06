import { cn } from "@/lib/utils";

/**
 * Signature Folio Translate dual-leaf emblem:
 * Vermilion dot = Original source leaf; Ultramarine leaf = Translated layout.
 */
export function FolioSealMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Back original leaf (warm parchment + vermilion seal) */}
      <rect
        x="4"
        y="6"
        width="17"
        height="23"
        rx="4"
        fill="var(--m3-surface-container-highest)"
        stroke="var(--m3-on-surface)"
        strokeOpacity="0.16"
        strokeWidth="1.2"
      />
      <circle cx="10.5" cy="12" r="2.2" fill="var(--m3-vermilion)" />
      <path
        d="M8.5 18H14M8.5 22H13"
        stroke="var(--m3-on-surface-variant)"
        strokeOpacity="0.45"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Front translated leaf (ultramarine ink + crisp ivory lines) */}
      <rect
        x="14"
        y="8"
        width="18"
        height="23"
        rx="4.5"
        fill="var(--m3-primary)"
      />
      <path
        d="M18.5 14.5H27.5M18.5 19H26M18.5 23.5H23.5"
        stroke="var(--m3-on-primary)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Custom architectural dual-tone icons for document formats */
export function PdfArtIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="3" width="16" height="21" rx="3.5" fill="var(--m3-vermilion-soft)" stroke="var(--m3-vermilion)" strokeWidth="1.6" />
      <path d="M8 9.5H16M8 13.5H14" stroke="var(--m3-vermilion)" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="12" y="15.5" width="12" height="9" rx="2.5" fill="var(--m3-vermilion)" />
      <path d="M15 20H21" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function WordArtIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="3" width="20" height="22" rx="4" fill="var(--m3-primary-container)" stroke="var(--m3-primary)" strokeWidth="1.6" />
      <path d="M9 10H19M9 14.5H19M9 19H15" stroke="var(--m3-primary)" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="19" cy="19" r="1.5" fill="var(--m3-vermilion)" />
    </svg>
  );
}

export function SlidesArtIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="5" width="22" height="15" rx="3.5" fill="var(--m3-warm-container)" stroke="var(--m3-on-warm-container)" strokeWidth="1.5" />
      <rect x="7" y="9" width="6" height="7" rx="1.5" fill="var(--m3-on-warm-container)" fillOpacity="0.25" />
      <path d="M15.5 10.5H21M15.5 14H19.5M14 20V24M10.5 24H17.5" stroke="var(--m3-on-warm-container)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function ScanArtIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 9.5V6.5C4 5.1 5.1 4 6.5 4H9.5M18.5 4H21.5C22.9 4 24 5.1 24 6.5V9.5M24 18.5V21.5C24 22.9 22.9 24 21.5 24H18.5M9.5 24H6.5C5.1 24 4 22.9 4 21.5V18.5"
        stroke="var(--m3-tertiary)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <rect x="8" y="8" width="12" height="12" rx="2.5" fill="var(--m3-tertiary-container)" />
      <path d="M10.5 12H17.5M10.5 15.5H15.5" stroke="var(--m3-tertiary)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export type SpecimenPreviewMode = "top_bottom" | "side_by_side" | "translated_only";

/**
 * Interactive tactile Folio Specimen Artwork:
 * Visually morphs twin archival paper sheets using GPU transforms when user toggles preview modes.
 */
export function FolioSpecimenVisual({
  mode,
  className,
}: {
  mode: SpecimenPreviewMode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative h-[108px] w-[124px] shrink-0 select-none",
        className
      )}
      aria-hidden="true"
    >
      {/* Subtle architectural corner registration marks */}
      <span className="pointer-events-none absolute -top-1 -left-1 h-2.5 w-2.5 border-t border-l border-[var(--m3-outline)]/35" />
      <span className="pointer-events-none absolute -right-1 -bottom-1 h-2.5 w-2.5 border-r border-b border-[var(--m3-outline)]/35" />

      {/* Sheet A: Original Source Leaf (Vermilion signature) */}
      <div
        className={cn(
          "m3-specimen-sheet absolute rounded-[12px] border border-[var(--m3-outline-variant)]/70 bg-[var(--m3-surface-container-lowest)] p-2.5 shadow-sm",
          mode === "top_bottom" && "inset-x-1 top-0.5 h-[48px] translate-x-0 translate-y-0 scale-100 opacity-100",
          mode === "side_by_side" && "top-1.5 bottom-1.5 left-0 w-[58px] translate-x-0 translate-y-0 scale-100 opacity-100",
          mode === "translated_only" && "inset-x-2 top-2 h-[88px] -translate-x-2 scale-[0.94] opacity-25"
        )}
      >
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--m3-vermilion)]" />
          <span className="text-[8.5px] font-semibold tracking-wide text-[var(--m3-vermilion)]">
            ORIG
          </span>
        </div>
        <div className="mt-1.5 space-y-1">
          <div className="h-1.5 w-[88%] rounded-full bg-[var(--m3-on-surface)]/20" />
          <div className="h-1.5 w-[64%] rounded-full bg-[var(--m3-on-surface)]/14" />
          {mode === "side_by_side" && (
            <>
              <div className="h-1.5 w-[80%] rounded-full bg-[var(--m3-on-surface)]/14" />
              <div className="h-1.5 w-[55%] rounded-full bg-[var(--m3-on-surface)]/12" />
            </>
          )}
        </div>
      </div>

      {/* Sheet B: Translated Folio Leaf (Ultramarine signature) */}
      <div
        className={cn(
          "m3-specimen-sheet absolute rounded-[12px] border border-[var(--m3-primary)]/30 bg-[var(--m3-primary-container)] p-2.5 shadow-sm",
          mode === "top_bottom" && "inset-x-1 bottom-0.5 h-[50px] translate-x-0 translate-y-0 scale-100 opacity-100",
          mode === "side_by_side" && "top-1.5 right-0 bottom-1.5 w-[60px] translate-x-0 translate-y-0 scale-100 opacity-100",
          mode === "translated_only" && "inset-x-1 top-1 bottom-1 translate-x-0 translate-y-0 scale-100 opacity-100"
        )}
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--m3-primary)]" />
            <span className="text-[8.5px] font-bold tracking-wide text-[var(--m3-on-primary-container)]">
              译文
            </span>
          </span>
          <span className="font-mono text-[8px] text-[var(--m3-on-primary-container)]/65">01</span>
        </div>
        <div className="mt-1.5 space-y-1.5">
          <div className="h-1.5 w-[92%] rounded-full bg-[var(--m3-primary)]/75" />
          <div className="h-1.5 w-[74%] rounded-full bg-[var(--m3-primary)]/45" />
          {mode !== "top_bottom" && (
            <>
              <div className="h-1.5 w-[86%] rounded-full bg-[var(--m3-primary)]/45" />
              <div className="h-1.5 w-[62%] rounded-full bg-[var(--m3-primary)]/35" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
