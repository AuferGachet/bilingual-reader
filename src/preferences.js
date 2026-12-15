import { styles } from "./mark-styles.js";
const hex = (v) => typeof v === "string" && /^#[a-f\d]{6}$/i.test(v);
export const accountDefaults = {
  theme: "dark",
  language: "zh-CN",
  target: "zh-CN",
  readingTheme: "global",
  themes: [],
  style: "highlight",
  color: "#c28140",
  noun: "#82cddd",
  verb: "#f2b594",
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
    ["noun", "verb"].every((k) => v[k] === undefined || hex(v[k])) &&
    Array.isArray(v.palette) &&
    v.palette.length <= 32 &&
    v.palette.every(hex) &&
    Array.isArray(v.themes) &&
    v.themes.length <= 20 &&
    v.themes.every(
      (t) =>
        t &&
        Object.keys(t).every((k) =>
          [
            "name",
            "background",
            "text",
            "heading",
            "muted",
            "link",
            "position",
          ].includes(k),
        ) &&
        typeof t.name === "string" &&
        t.name.trim() &&
        !["global", "light", "dark", "warm", "system"].includes(t.name) &&
        t.name.length <= 60 &&
        hex(t.background) &&
        hex(t.text) &&
        Object.entries(t).every(([k, v]) => k === "name" || hex(v)),
    ) &&
    new Set(v.themes.map((t) => t.name)).size === v.themes.length &&
    (["global", "light", "dark", "warm", "system"].includes(v.readingTheme) ||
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
    home: "auto",
    family: "serif",
    targetFont: 16,
    targetLine: 1.95,
    targetFamily: "serif",
    targetGap: 20,
    targetWidth: 100,
    source: true,
    notesWidth: 26,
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
