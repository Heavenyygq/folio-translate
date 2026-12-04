export type AppTheme =
  | "liquid-glass"
  | "parchment"
  | "dark-glass"
  | "retro-poster"
  | "retro-hifi";

export interface ThemeOption {
  id: AppTheme;
  label: string;
  shortLabel: string;
  desc: string;
  swatchBg: string;
  swatchInk: string;
  swatchAccent: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "liquid-glass",
    label: "液态玻璃",
    shortLabel: "液态玻璃",
    desc: "Apple HIG 透光磨砂浮层与折射高光边",
    swatchBg: "linear-gradient(135deg, #dceeff 0%, #f5f9ff 55%, #e6ecff 100%)",
    swatchInk: "#111827",
    swatchAccent: "#0071e3",
  },
  {
    id: "parchment",
    label: "牛皮纸",
    shortLabel: "牛皮纸",
    desc: "手工牛皮纸纤维肌理、缝线折痕与火漆印章",
    swatchBg: "linear-gradient(135deg, #d8be94 0%, #e8d4b0 55%, #c9ab7c 100%)",
    swatchInk: "#261b12",
    swatchAccent: "#9e2b20",
  },
  {
    id: "dark-glass",
    label: "暗夜玻璃",
    shortLabel: "暗夜玻璃",
    desc: "深邃黑曜石磨砂玻璃与护眼夜读台",
    swatchBg: "linear-gradient(135deg, #131824 0%, #1c2230 60%, #11141c 100%)",
    swatchInk: "#eef2f8",
    swatchAccent: "#5ea3ff",
  },
  {
    id: "retro-poster",
    label: "港风海报",
    shortLabel: "港风海报",
    desc: "80/90 港日印刷海报、粗黑描边撞色与复古宋体",
    swatchBg: "linear-gradient(135deg, #f4ead5 0%, #d63626 50%, #1b499c 100%)",
    swatchInk: "#161412",
    swatchAccent: "#d63626",
  },
  {
    id: "retro-hifi",
    label: "复古随身听",
    shortLabel: "随身听",
    desc: "80/90 奶油机身、信号橙实体键与橄榄绿 LCD 屏",
    swatchBg: "linear-gradient(135deg, #ece6d8 0%, #e84e1b 52%, #1e6b52 100%)",
    swatchInk: "#22211e",
    swatchAccent: "#e84e1b",
  },
];

const STORAGE_KEY = "folio-theme-v3";

export function loadTheme(): AppTheme {
  if (typeof window === "undefined") return "retro-poster";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (
      raw === "liquid-glass" ||
      raw === "parchment" ||
      raw === "dark-glass" ||
      raw === "retro-poster" ||
      raw === "retro-hifi"
    ) {
      return raw;
    }
    if (raw === "retro-90s") return "retro-poster";
  } catch {
    // ignore storage errors
  }
  return "retro-poster";
}

export function applyTheme(theme: AppTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.removeAttribute("data-retro-style");
  document.documentElement.style.colorScheme = theme === "dark-glass" ? "dark" : "light";
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}
