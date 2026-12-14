import { styles } from "./mark-styles.js";
const hex = (v) => typeof v === "string" && /^#[a-f\d]{6}$/i.test(v);
export const accountDefaults = {
  theme: "system",
  language: "zh-CN",
  target: "zh-CN",
  readingTheme: "global",
  themes: [],
  style: "highlight",
  color: "#c28140",
  palette: ["#c28140", "#537963", "#b95176"],
};
export function validPreferences(v) {
  return (
    v &&
    Object.keys(v).every((k) => Object.hasOwn(accountDefaults, k)) &&
    ["system", "light", "dark"].includes(v.theme) &&
    ["en", "zh-CN"].includes(v.language) &&
    ["en", "zh-CN"].includes(v.target) &&
    typeof v.style === "string" &&
    Object.hasOwn(styles, v.style) &&
    hex(v.color) &&
    Array.isArray(v.palette) &&
    v.palette.length <= 32 &&
    v.palette.every(hex) &&
    Array.isArray(v.themes) &&
    v.themes.length <= 20 &&
    v.themes.every(
      (t) =>
        t &&
        Object.keys(t).every((k) =>
          ["name", "background", "text"].includes(k),
        ) &&
        typeof t.name === "string" &&
        t.name.trim() &&
        !["global", "light", "dark"].includes(t.name) &&
        t.name.length <= 60 &&
        hex(t.background) &&
        hex(t.text),
    ) &&
    new Set(v.themes.map((t) => t.name)).size === v.themes.length &&
    (["global", "light", "dark"].includes(v.readingTheme) ||
      v.themes.some((t) => t.name === v.readingTheme))
  );
}
export function deviceLayout(owner, storage = localStorage) {
  const key = "reader:layout:" + owner;
  const defaults = {
    font: 16,
    line: 1.95,
    gap: 20,
    width: 100,
    columns: 50,
    notes: true,
    translation: true,
    home: "last",
    cards: "default",
    review: "time",
  };
  return {
    read() {
      return { ...defaults, ...JSON.parse(storage.getItem(key) || "{}") };
    },
    save(layout) {
      storage.setItem(
        key,
        JSON.stringify(
          Object.fromEntries(
            Object.keys(defaults).map((k) => [k, layout[k] ?? defaults[k]]),
          ),
        ),
      );
    },
    reset() {
      storage.removeItem(key);
      return { ...defaults };
    },
  };
}
