export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export type AccentColor =
  | "blue"
  | "indigo"
  | "violet"
  | "emerald"
  | "rose"
  | "amber";

export interface AccentOption {
  id: AccentColor;
  label: string;
  main: string;
  hover: string;
  soft: string;
}

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  {
    id: "blue",
    label: "Meta 蓝",
    main: "#0064d4",
    hover: "#004eab",
    soft: "rgba(0, 100, 212, 0.06)",
  },
  {
    id: "indigo",
    label: "靛蓝",
    main: "#4F46E5",
    hover: "#4338CA",
    soft: "#EEF2FF",
  },
  {
    id: "violet",
    label: "紫罗兰",
    main: "#7C3AED",
    hover: "#6D28D9",
    soft: "#F5F3FF",
  },
  {
    id: "emerald",
    label: "翠绿",
    main: "#059669",
    hover: "#047857",
    soft: "#ECFDF5",
  },
  {
    id: "rose",
    label: "玫瑰红",
    main: "#E11D48",
    hover: "#BE123C",
    soft: "#FFF1F2",
  },
  {
    id: "amber",
    label: "琥珀",
    main: "#D97706",
    hover: "#B45309",
    soft: "#FFFBEB",
  },
];

const STORAGE_KEY = "muse.theme";
const ACCENT_STORAGE_KEY = "muse.accent";

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

function isAccent(value: string | null): value is AccentColor {
  return ACCENT_OPTIONS.some((option) => option.id === value);
}

/**
 * Meta Muse's default appearance is a clean, luminous light theme. Dark mode
 * and system following are strictly opt-in, so the first run always renders
 * the bright Muse surface.
 */
export function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isTheme(stored)) return stored;
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
  return "light";
}

export function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme !== "system") return theme;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function applyTheme(theme: Theme): ResolvedTheme {
  const resolved = resolveTheme(theme);
  if (typeof document === "undefined") return resolved;
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = theme;
  document.documentElement.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", resolved === "dark" ? "#111112" : "#fcfcfc");
  return resolved;
}

export function persistTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures; the theme still applies for this session.
  }
}

export function getInitialAccent(): AccentColor {
  if (typeof window === "undefined") return "blue";
  try {
    const stored = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    if (isAccent(stored)) return stored;
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
  return "blue";
}

export function applyAccent(accent: AccentColor): void {
  if (typeof document === "undefined") return;
  const option =
    ACCENT_OPTIONS.find((entry) => entry.id === accent) ?? ACCENT_OPTIONS[0]!;
  const root = document.documentElement;
  root.dataset.accent = option.id;
  root.style.setProperty("--accent", option.main);
  root.style.setProperty("--accent-hover", option.hover);
  root.style.setProperty("--accent-soft", option.soft);
}

export function persistAccent(accent: AccentColor): void {
  try {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, accent);
  } catch {
    // Ignore storage failures; the accent still applies for this session.
  }
}
