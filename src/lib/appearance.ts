import type { AppTheme } from "@/lib/theme";

export type BackgroundPresetId =
  | "default"
  | "sky-aurora"
  | "violet-prism"
  | "sunset-amber"
  | "emerald-mist"
  | "pure-minimal";

export type AccentPresetId =
  | "default"
  | "apple-blue"
  | "ultramarine"
  | "vermilion"
  | "emerald"
  | "amber"
  | "violet";

export type MotionLevel = "vivid" | "standard" | "reduced";

export type FontPresetId = "rounded" | "sans" | "serif" | "retro" | "system";

export type DiscreteLevel = 1 | 2 | 3 | 4 | 5;

export const GLASS_OPACITY_LEVELS: {
  level: DiscreteLevel;
  label: string;
  shortLabel: string;
  opacity: number;
  blur: number;
}[] = [
  { level: 1, label: "1 档 · 通透", shortLabel: "1 档", opacity: 36, blur: 20 },
  { level: 2, label: "2 档 · 轻透", shortLabel: "2 档", opacity: 48, blur: 28 },
  { level: 3, label: "3 档 · 均衡", shortLabel: "3 档", opacity: 62, blur: 34 },
  { level: 4, label: "4 档 · 浓磨砂", shortLabel: "4 档", opacity: 78, blur: 40 },
  { level: 5, label: "5 档 · 实感", shortLabel: "5 档", opacity: 92, blur: 46 },
];

export const BG_FROST_LEVELS: {
  level: DiscreteLevel;
  label: string;
  shortLabel: string;
  blur: number;
}[] = [
  { level: 1, label: "1 档 · 清晰", shortLabel: "1 档", blur: 0 },
  { level: 2, label: "2 档 · 轻雾", shortLabel: "2 档", blur: 6 },
  { level: 3, label: "3 档 · 柔和", shortLabel: "3 档", blur: 14 },
  { level: 4, label: "4 档 · 浓雾", shortLabel: "4 档", blur: 24 },
  { level: 5, label: "5 档 · 极柔", shortLabel: "5 档", blur: 36 },
];

export const FONT_PRESETS: {
  id: FontPresetId;
  label: string;
  sample: string;
  stack: string;
}[] = [
  {
    id: "rounded",
    label: "圆润现代",
    sample: "Folio 优雅阅读",
    stack:
      '"SF Pro Rounded", "Nunito", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", "Segoe UI", sans-serif',
  },
  {
    id: "sans",
    label: "极简无衬线",
    sample: "Folio 优雅阅读",
    stack:
      '"Inter", "PingFang SC", "Noto Sans SC", "Segoe UI Variable", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: "serif",
    label: "书卷宋体",
    sample: "Folio 复古译本",
    stack: '"EB Garamond", "Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
  },
  {
    id: "retro",
    label: "复古机械",
    sample: "FOLIO 1988 译本",
    stack: '"Share Tech Mono", "Noto Sans SC", "Courier New", monospace',
  },
  {
    id: "system",
    label: "系统原生",
    sample: "Folio 优雅阅读",
    stack:
      '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif',
  },
];

export interface AppearanceSettings {
  backgroundPreset: BackgroundPresetId;
  customBgImage?: string;
  bgFrostLevel: DiscreteLevel; // 1 - 5
  glassLevel: DiscreteLevel; // 1 - 5
  accentPreset: AccentPresetId;
  fontPreset: FontPresetId;
  uiScale: number; // 90 - 115 (%)
  motionLevel: MotionLevel;
}

/**
 * Locked, flagship rounded-rectangle geometry per theme so corners stay
 * crisp, cohesive, and unmistakable across every surface.
 */
export const THEME_CORNER_GEOMETRY: Record<
  AppTheme,
  { shell: number; card: number; control: number }
> = {
  "liquid-glass": { shell: 20, card: 14, control: 10 },
  parchment: { shell: 10, card: 8, control: 6 },
  "dark-glass": { shell: 20, card: 14, control: 10 },
  "retro-poster": { shell: 6, card: 4, control: 3 },
  "retro-hifi": { shell: 10, card: 8, control: 6 },
};

/**
 * Distinct, curated default design profile for each theme so switching themes
 * genuinely transforms the entire visual language.
 */
export const THEME_DEFAULT_APPEARANCE: Record<AppTheme, AppearanceSettings> = {
  "liquid-glass": {
    backgroundPreset: "default",
    customBgImage: undefined,
    bgFrostLevel: 2,
    glassLevel: 2,
    accentPreset: "default",
    fontPreset: "rounded",
    uiScale: 100,
    motionLevel: "vivid",
  },
  parchment: {
    backgroundPreset: "default",
    customBgImage: undefined,
    bgFrostLevel: 1,
    glassLevel: 5,
    accentPreset: "default",
    fontPreset: "serif",
    uiScale: 100,
    motionLevel: "standard",
  },
  "dark-glass": {
    backgroundPreset: "default",
    customBgImage: undefined,
    bgFrostLevel: 3,
    glassLevel: 3,
    accentPreset: "default",
    fontPreset: "rounded",
    uiScale: 100,
    motionLevel: "vivid",
  },
  "retro-poster": {
    backgroundPreset: "default",
    customBgImage: undefined,
    bgFrostLevel: 1,
    glassLevel: 5,
    accentPreset: "default",
    fontPreset: "serif",
    uiScale: 100,
    motionLevel: "standard",
  },
  "retro-hifi": {
    backgroundPreset: "default",
    customBgImage: undefined,
    bgFrostLevel: 1,
    glassLevel: 5,
    accentPreset: "default",
    fontPreset: "retro",
    uiScale: 100,
    motionLevel: "standard",
  },
};

export type ThemeAppearanceMap = Record<AppTheme, AppearanceSettings>;

export const BACKGROUND_PRESETS: {
  id: BackgroundPresetId;
  label: string;
  preview: string;
  mesh: string;
}[] = [
  {
    id: "default",
    label: "主题默认",
    preview: "linear-gradient(135deg, #b8dcff 0%, #e4d8ff 52%, #c9f2eb 100%)",
    mesh: "",
  },
  {
    id: "sky-aurora",
    label: "天青晨雾",
    preview: "linear-gradient(135deg, #6bb8ff 0%, #c8e6ff 48%, #9be7e8 100%)",
    mesh: "radial-gradient(circle at 12% 16%, rgba(64, 168, 255, 0.72) 0%, transparent 48%), radial-gradient(circle at 86% 20%, rgba(110, 212, 245, 0.6) 0%, transparent 48%), radial-gradient(circle at 60% 88%, rgba(164, 232, 224, 0.56) 0%, transparent 50%), linear-gradient(135deg, #cfe8ff 0%, #e8f5ff 55%, #d6f4f2 100%)",
  },
  {
    id: "violet-prism",
    label: "极光幻紫",
    preview: "linear-gradient(135deg, #8b7bff 0%, #e0b8ff 50%, #9ad8ff 100%)",
    mesh: "radial-gradient(circle at 14% 18%, rgba(132, 108, 255, 0.65) 0%, transparent 46%), radial-gradient(circle at 84% 18%, rgba(235, 134, 216, 0.52) 0%, transparent 46%), radial-gradient(circle at 52% 88%, rgba(92, 186, 255, 0.56) 0%, transparent 48%), linear-gradient(135deg, #dedbff 0%, #f1e4ff 52%, #d8efff 100%)",
  },
  {
    id: "sunset-amber",
    label: "暖霞琥珀",
    preview: "linear-gradient(135deg, #ffb07c 0%, #ffe0b5 50%, #f5b8d0 100%)",
    mesh: "radial-gradient(circle at 16% 14%, rgba(255, 152, 92, 0.62) 0%, transparent 48%), radial-gradient(circle at 84% 22%, rgba(246, 146, 178, 0.52) 0%, transparent 46%), radial-gradient(circle at 46% 90%, rgba(255, 212, 134, 0.58) 0%, transparent 48%), linear-gradient(135deg, #ffe5d1 0%, #fff0dc 52%, #fae0ea 100%)",
  },
  {
    id: "emerald-mist",
    label: "翠影林泉",
    preview: "linear-gradient(135deg, #52c99b 0%, #c4f0df 50%, #98d8f5 100%)",
    mesh: "radial-gradient(circle at 16% 18%, rgba(56, 198, 142, 0.56) 0%, transparent 48%), radial-gradient(circle at 84% 20%, rgba(96, 192, 240, 0.52) 0%, transparent 48%), radial-gradient(circle at 54% 88%, rgba(154, 232, 186, 0.54) 0%, transparent 50%), linear-gradient(135deg, #d2f3e6 0%, #e8f8f2 52%, #d8effc 100%)",
  },
  {
    id: "pure-minimal",
    label: "极简净面",
    preview: "linear-gradient(135deg, #eef2f7 0%, #f8fafc 100%)",
    mesh: "linear-gradient(160deg, #eef2f8 0%, #f6f8fb 100%)",
  },
];

export const ACCENT_PRESETS: {
  id: AccentPresetId;
  label: string;
  swatch: string;
  lapis: string;
  hover: string;
  tonal: string;
  onTonal: string;
  tint: string;
  rule: string;
}[] = [
  {
    id: "default",
    label: "随主题",
    swatch: "conic-gradient(from 90deg, #0071e3, #7b61ff, #19945b, #d99018, #0071e3)",
    lapis: "",
    hover: "",
    tonal: "",
    onTonal: "",
    tint: "",
    rule: "",
  },
  {
    id: "apple-blue",
    label: "晴空蓝",
    swatch: "#0071e3",
    lapis: "#0071e3",
    hover: "#005ec0",
    tonal: "rgba(0, 113, 227, 0.15)",
    onTonal: "#0056ad",
    tint: "rgba(224, 240, 255, 0.72)",
    rule: "rgba(0, 113, 227, 0.3)",
  },
  {
    id: "ultramarine",
    label: "群青蓝",
    swatch: "#254682",
    lapis: "#254682",
    hover: "#1c3769",
    tonal: "rgba(37, 70, 130, 0.15)",
    onTonal: "#1b3564",
    tint: "rgba(225, 234, 248, 0.74)",
    rule: "rgba(37, 70, 130, 0.3)",
  },
  {
    id: "violet",
    label: "极光紫",
    swatch: "#6d4aff",
    lapis: "#6d4aff",
    hover: "#5835e8",
    tonal: "rgba(109, 74, 255, 0.15)",
    onTonal: "#4c2cd1",
    tint: "rgba(238, 233, 255, 0.74)",
    rule: "rgba(109, 74, 255, 0.3)",
  },
  {
    id: "emerald",
    label: "翡翠绿",
    swatch: "#168454",
    lapis: "#168454",
    hover: "#116b44",
    tonal: "rgba(22, 132, 84, 0.15)",
    onTonal: "#0f5e3b",
    tint: "rgba(224, 247, 236, 0.74)",
    rule: "rgba(22, 132, 84, 0.3)",
  },
  {
    id: "vermilion",
    label: "朱砂红",
    swatch: "#c83c2b",
    lapis: "#c83c2b",
    hover: "#aa2f21",
    tonal: "rgba(200, 60, 43, 0.15)",
    onTonal: "#9a271a",
    tint: "rgba(254, 234, 231, 0.74)",
    rule: "rgba(200, 60, 43, 0.3)",
  },
  {
    id: "amber",
    label: "琥珀金",
    swatch: "#c47c12",
    lapis: "#c47c12",
    hover: "#a6670c",
    tonal: "rgba(196, 124, 18, 0.16)",
    onTonal: "#8d5608",
    tint: "rgba(255, 244, 218, 0.76)",
    rule: "rgba(196, 124, 18, 0.32)",
  },
];

const STORAGE_KEY = "folio-appearance-by-theme-v3";

function clampLevel(n: unknown, fallback: DiscreteLevel): DiscreteLevel {
  const num = Number(n);
  if (num === 1 || num === 2 || num === 3 || num === 4 || num === 5) return num;
  return fallback;
}

export function loadAllAppearances(): ThemeAppearanceMap {
  const defaults: ThemeAppearanceMap = {
    "liquid-glass": { ...THEME_DEFAULT_APPEARANCE["liquid-glass"] },
    parchment: { ...THEME_DEFAULT_APPEARANCE.parchment },
    "dark-glass": { ...THEME_DEFAULT_APPEARANCE["dark-glass"] },
    "retro-poster": { ...THEME_DEFAULT_APPEARANCE["retro-poster"] },
    "retro-hifi": { ...THEME_DEFAULT_APPEARANCE["retro-hifi"] },
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<AppTheme, Partial<AppearanceSettings>>>;
    const merge = (t: AppTheme): AppearanceSettings => {
      const p = parsed[t] ?? {};
      return {
        ...defaults[t],
        ...p,
        bgFrostLevel: clampLevel(p.bgFrostLevel, defaults[t].bgFrostLevel),
        glassLevel: clampLevel(p.glassLevel, defaults[t].glassLevel),
      };
    };
    return {
      "liquid-glass": merge("liquid-glass"),
      parchment: merge("parchment"),
      "dark-glass": merge("dark-glass"),
      "retro-poster": merge("retro-poster"),
      "retro-hifi": merge("retro-hifi"),
    };
  } catch {
    return defaults;
  }
}

export function saveThemeAppearance(
  all: ThemeAppearanceMap,
  theme: AppTheme,
  next: AppearanceSettings
): ThemeAppearanceMap {
  const updated: ThemeAppearanceMap = {
    ...all,
    [theme]: next,
  };
  applyAppearance(next, theme);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      try {
        const { customBgImage: _drop, ...rest } = next;
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...all, [theme]: rest })
        );
      } catch {
        // ignore
      }
    }
  }
  return updated;
}

export function applyAppearance(settings: AppearanceSettings, theme?: AppTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const style = root.style;
  const activeTheme =
    theme ?? ((root.getAttribute("data-theme") as AppTheme | null) || "liquid-glass");

  // 1. Locked theme-native rounded-rectangle geometry
  const geom = THEME_CORNER_GEOMETRY[activeTheme] ?? THEME_CORNER_GEOMETRY["liquid-glass"];
  style.setProperty("--radius-shell", `${geom.shell}px`);
  style.setProperty("--radius-card", `${geom.card}px`);
  style.setProperty("--radius-control", `${geom.control}px`);

  // 2. 5-level discrete glass transparency & blur
  const glassStep =
    GLASS_OPACITY_LEVELS.find((g) => g.level === settings.glassLevel) ?? GLASS_OPACITY_LEVELS[1];
  style.setProperty("--user-glass-blur", `${glassStep.blur}px`);
  style.setProperty("--user-glass-alpha", `${(glassStep.opacity / 100).toFixed(2)}`);

  // 3. Motion intensity
  root.setAttribute("data-motion", settings.motionLevel);

  // 4. 5-level discrete background frost blur + custom image or mesh preset
  const frostStep =
    BG_FROST_LEVELS.find((f) => f.level === settings.bgFrostLevel) ?? BG_FROST_LEVELS[0];
  style.setProperty("--user-bg-frost", `${frostStep.blur}px`);

  if (settings.customBgImage) {
    style.setProperty("--user-custom-bg", `url("${settings.customBgImage}")`);
    root.setAttribute("data-custom-bg", "image");
  } else if (settings.backgroundPreset !== "default") {
    const preset = BACKGROUND_PRESETS.find((p) => p.id === settings.backgroundPreset);
    if (preset?.mesh) {
      style.setProperty("--user-custom-bg", preset.mesh);
      root.setAttribute("data-custom-bg", "preset");
    } else {
      style.removeProperty("--user-custom-bg");
      root.removeAttribute("data-custom-bg");
    }
  } else {
    style.removeProperty("--user-custom-bg");
    root.removeAttribute("data-custom-bg");
  }

  // 5. Accent color override
  const accent = ACCENT_PRESETS.find((a) => a.id === settings.accentPreset);
  if (accent && accent.id !== "default") {
    style.setProperty("--color-lapis", accent.lapis);
    style.setProperty("--color-lapis-hover", accent.hover);
    style.setProperty("--color-lapis-tonal", accent.tonal);
    style.setProperty("--color-lapis-on-tonal", accent.onTonal);
    style.setProperty("--color-lapis-tint", accent.tint);
    style.setProperty("--color-lapis-rule", accent.rule);
  } else {
    style.removeProperty("--color-lapis");
    style.removeProperty("--color-lapis-hover");
    style.removeProperty("--color-lapis-tonal");
    style.removeProperty("--color-lapis-on-tonal");
    style.removeProperty("--color-lapis-tint");
    style.removeProperty("--color-lapis-rule");
  }

  // 6. Unified font family across headings, body, and form controls
  const font = FONT_PRESETS.find((f) => f.id === settings.fontPreset) ?? FONT_PRESETS[0];
  style.setProperty("--font-sans", font.stack);
  style.setProperty("--font-display", font.stack);

  // 7. Global UI scale
  const scale = Math.max(85, Math.min(120, settings.uiScale ?? 100));
  style.setProperty("--ui-scale", `${(scale / 100).toFixed(2)}`);
  style.fontSize = `${((15 * scale) / 100).toFixed(2)}px`;
}

export async function compressWallpaperFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("解析图片失败"));
      img.onload = () => {
        const maxDim = 1920;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
