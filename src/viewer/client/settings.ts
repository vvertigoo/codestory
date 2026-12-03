// Viewer settings. The browser keeps them in localStorage, per origin: every review opened at the same address shares them.

export const THEMES = [
  { id: "default", label: "Default" },
  { id: "catppuccin-mocha", label: "Catppuccin Mocha" },
] as const;
export type Theme = (typeof THEMES)[number]["id"];
export type Settings = { theme: Theme };

const KEY = "codestory.settings";
const DEFAULTS: Settings = { theme: "default" };

/** The stored settings; a value that is missing, unreadable or unknown takes its default. */
export function loadSettings(): Settings {
  let v: { theme?: unknown } | null = null;
  try { v = JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { /* storage is blocked, or holds something that is not JSON */ }
  return { theme: THEMES.find((t) => t.id === v?.theme)?.id ?? DEFAULTS.theme };
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage is blocked or full: the settings hold for this page only */ }
}

/** styles.css keys the colours of each theme on this attribute. */
export function applySettings(s: Settings): void {
  document.documentElement.dataset.theme = s.theme;
}
