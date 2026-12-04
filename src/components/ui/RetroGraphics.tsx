import type { AppTheme } from "@/lib/theme";

/**
 * Bespoke theme-specific brand emblems, nav icons, and upload graphics for:
 * - parchment:    Tactile Kraft Paper Envelope & Crimson Wax Seal
 * - retro-poster: 1985 HK/JP Risograph Editorial Stamp & Print Block
 * - retro-hifi:   1988 Braun / Sony Walkman Dual-Reel Cassette & Tape Deck
 */

export function ThemeFolioMark({
  theme,
  className = "h-7 w-7 shrink-0",
}: {
  theme: AppTheme;
  className?: string;
}) {
  if (theme === "parchment") {
    // Tactile Kraft Notebook + Crimson Wax Seal Emblem
    return (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
        <rect x="2.5" y="2.5" width="23" height="23" rx="4" fill="#b89868" stroke="#6b4e2e" strokeWidth="1.5" />
        <rect x="4.5" y="4.5" width="19" height="19" rx="2.5" fill="#ebd9b7" stroke="#8a6a42" strokeWidth="1" strokeDasharray="2 1.5" />
        <path d="M8 9.5h12M8 13.5h8" stroke="#5a4128" strokeWidth="1.4" strokeLinecap="round" />
        {/* Wax seal */}
        <circle cx="18.5" cy="18.5" r="5" fill="#9e2b20" stroke="#6b1a12" strokeWidth="1.2" />
        <circle cx="18.5" cy="18.5" r="3" fill="none" stroke="#f4d8c8" strokeWidth="0.9" strokeDasharray="1.5 1" />
        <path d="M17.2 18.5h2.6M18.5 17.2v2.6" stroke="#f9ead8" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (theme === "retro-poster") {
    // 1985 HK/JP Editorial Risograph Stamp Emblem
    return (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
        <rect x="3" y="3" width="23" height="23" rx="3" fill="#161412" />
        <rect x="1.5" y="1.5" width="22" height="22" rx="2.5" fill="#f5ebd6" stroke="#161412" strokeWidth="2" />
        <rect x="4.5" y="4.5" width="7.5" height="16" fill="#d63626" />
        <rect x="13" y="4.5" width="7.5" height="16" fill="#1b499c" />
        <circle cx="12.5" cy="12.5" r="4.2" fill="#e5a922" stroke="#161412" strokeWidth="1.6" />
        <path d="M10.8 12.5h3.4M12.5 10.8v3.4" stroke="#161412" strokeWidth="1.5" />
      </svg>
    );
  }

  if (theme === "retro-hifi") {
    // 1988 Braun / Walkman Dual-Reel Cassette Emblem
    return (
      <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" className={className}>
        <rect x="1.5" y="4" width="25" height="20" rx="3.5" fill="#2b2a27" stroke="#1b1a18" strokeWidth="1.5" />
        <rect x="3.5" y="6" width="21" height="10.5" rx="1.8" fill="#e84e1b" />
        <rect x="5.5" y="8.2" width="17" height="6" rx="1" fill="#c7d3b4" stroke="#2b2a27" strokeWidth="1.1" />
        <circle cx="9.8" cy="11.2" r="2.1" fill="#2b2a27" />
        <circle cx="9.8" cy="11.2" r="0.8" fill="#ede7d9" />
        <circle cx="18.2" cy="11.2" r="2.1" fill="#2b2a27" />
        <circle cx="18.2" cy="11.2" r="0.8" fill="#ede7d9" />
        <path d="M7.5 22l1.8-3.5h9.4L20.5 22" fill="#d8d2c5" stroke="#1b1a18" strokeWidth="1" />
      </svg>
    );
  }

  // Default modern Folio book mark (liquid-glass & dark-glass)
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true" className="shrink-0">
      <rect x="2" y="3" width="10.5" height="22" rx="2.5" fill="var(--color-vermilion-solid)" />
      <path d="M4.5 9h5.5M4.5 13.5h5.5M4.5 18h3.5" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="13.25" y="3" width="1.5" height="22" rx="0.75" fill="var(--color-ochre-solid)" />
      <rect x="15.5" y="3" width="10.5" height="22" rx="2.5" fill="var(--color-lapis)" />
      <path d="M18 9h5.5M18 13.5h5.5M18 18h3.5" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function PosterThemeIcon({ className = "h-3.5 w-3.5 shrink-0" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      <rect x="4" y="4" width="4" height="8" fill="#d63626" />
      <rect x="9" y="4" width="3" height="4" fill="#1b499c" />
      <circle cx="10.5" cy="10.5" r="1.6" fill="#e5a922" />
    </svg>
  );
}

export function HifiThemeIcon({ className = "h-3.5 w-3.5 shrink-0" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <rect x="1.5" y="3.5" width="13" height="9" rx="1.8" stroke="currentColor" strokeWidth="1.5" />
      <rect x="3.5" y="5.5" width="9" height="4" rx="0.8" fill="currentColor" fillOpacity="0.18" />
      <circle cx="5.8" cy="7.5" r="1.1" fill="currentColor" />
      <circle cx="10.2" cy="7.5" r="1.1" fill="currentColor" />
      <path d="M4.5 12.5l1-2h5l1 2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function ThemeUploadGraphic({
  theme,
  className = "h-16 w-16",
}: {
  theme: AppTheme;
  className?: string;
}) {
  if (theme === "parchment") {
    // Kraft Paper Manuscript Envelope with Twine & Crimson Wax Seal
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        {/* Back kraft envelope */}
        <rect x="8" y="16" width="48" height="36" rx="4" fill="#c9ab7c" stroke="#6b4e2e" strokeWidth="2" />
        {/* Manuscript sheet peeking out */}
        <rect x="14" y="9" width="36" height="26" rx="2" fill="#fbf4e4" stroke="#7d5f3c" strokeWidth="1.8" />
        <path d="M20 15h16M20 20h24M20 25h18" stroke="#6b4e2e" strokeWidth="1.8" strokeLinecap="round" />
        {/* Envelope front fold */}
        <path d="M8 24l24 15 24-15v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V24z" fill="#dfc79e" stroke="#6b4e2e" strokeWidth="2" />
        {/* Stitched border accent */}
        <path d="M12 48h40" stroke="#8a6a42" strokeWidth="1.2" strokeDasharray="3 3" />
        {/* Crimson Wax Seal */}
        <circle cx="32" cy="39" r="8" fill="#9e2b20" stroke="#5e150e" strokeWidth="1.8" />
        <circle cx="32" cy="39" r="5" fill="none" stroke="#f5d5c6" strokeWidth="1" strokeDasharray="2 1.5" />
        <path d="M32 35.5v7M29 38.5l3-3 3 3" stroke="#fff4e6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (theme === "retro-poster") {
    // 1985 Risograph Editorial Print & Vintage Stamp Graphic
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect x="13" y="15" width="40" height="42" rx="3" fill="#161412" />
        <rect x="9" y="11" width="40" height="42" rx="3" fill="#fffaf0" stroke="#161412" strokeWidth="2.5" />
        <rect x="9" y="11" width="40" height="11" rx="2" fill="#d63626" stroke="#161412" strokeWidth="2.5" />
        <rect x="14" y="15" width="18" height="3" fill="#fffaf0" />
        <rect x="14" y="27" width="14" height="18" fill="#1b499c" stroke="#161412" strokeWidth="2" />
        <path d="M32 28h12M32 34h12M32 40h8" stroke="#161412" strokeWidth="2.4" strokeLinecap="square" />
        <circle cx="48" cy="46" r="10" fill="#e5a922" stroke="#161412" strokeWidth="2.5" />
        <path d="M48 41v10M44 45l4-4 4 4" stroke="#161412" strokeWidth="2.4" strokeLinecap="square" />
      </svg>
    );
  }

  if (theme === "retro-hifi") {
    // 1988 Braun / Walkman Tape Deck + Signal Orange Eject Graphic
    return (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
        <rect x="8" y="10" width="48" height="44" rx="6" fill="#d8d2c5" stroke="#2c2a26" strokeWidth="2.2" />
        <rect x="14" y="16" width="36" height="16" rx="2" fill="#c7d3b4" stroke="#2c2a26" strokeWidth="1.8" />
        <circle cx="23" cy="24" r="4.2" fill="#2c2a26" />
        <circle cx="23" cy="24" r="1.5" fill="#ede7d9" />
        <circle cx="41" cy="24" r="4.2" fill="#2c2a26" />
        <circle cx="41" cy="24" r="1.5" fill="#ede7d9" />
        <rect x="29" y="21.5" width="6" height="5" fill="#445238" />
        <rect x="14" y="38" width="11" height="10" rx="2" fill="#e84e1b" stroke="#2c2a26" strokeWidth="1.8" />
        <path d="M19.5 41l3 3.5h-6l3-3.5z" fill="#ffffff" />
        <rect x="27" y="38" width="10" height="10" rx="2" fill="#1e6b52" stroke="#2c2a26" strokeWidth="1.8" />
        <rect x="39" y="38" width="11" height="10" rx="2" fill="#ede7d9" stroke="#2c2a26" strokeWidth="1.8" />
        <circle cx="44.5" cy="43" r="2" fill="#2c2a26" />
      </svg>
    );
  }

  return null;
}
