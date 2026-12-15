import { t, setLanguage } from "./locale.js";
export const palettes = {
  dark: {
    background: "#242025",
    text: "#e3ddd9",
    heading: "#f0bfd5",
    link: "#eabdd2",
    muted: "#c4acb9",
    position: "#805b77",
  },
  light: {
    background: "#faf5f3",
    text: "#42343e",
    heading: "#78445f",
    link: "#75445f",
    muted: "#765e6f",
    position: "#ebcde2",
  },
  warm: {
    background: "#f2e8dd",
    text: "#43382e",
    heading: "#705a48",
    link: "#724634",
    muted: "#6f5743",
    position: "#f3cd9f",
  },
};
export function contrast(a, b) {
  const lum = (c) =>
    c
      .slice(1)
      .match(/../g)
      .reduce((sum, h, i) => {
        const v = parseInt(h, 16) / 255;
        return (
          sum +
          [0.2126, 0.7152, 0.0722][i] *
            (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function appearance(v) {
  const html = document.documentElement;
  const theme =
    v.theme === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : v.theme;
  html.dataset.theme = theme;
  const selected = v.readingTheme === "global" ? theme : v.readingTheme;
  const custom = v.themes.find((x) => x.name === selected);
  const base = palettes[selected] ?? palettes[theme];
  const colors = { ...base, ...custom };
  for (const key of ["text", "heading", "link", "muted", "noun", "verb"]) {
    const color =
      v[key] ?? colors[key] ?? (key === "noun" ? "#82cddd" : "#f2b594");
    const alternatives =
      key === "verb"
        ? ["#904019", "#ffcca8"]
        : key === "noun"
          ? ["#125a78", "#93dbfc"]
          : ["#ffffff", "#171519"];
    colors[key] = [color, ...alternatives, "#ffffff", "#000000"].find(
      (c) => contrast(colors.background, c) >= 4.5,
    );
  }
  for (const [key, value] of Object.entries(colors))
    if (key !== "name") html.style.setProperty("--read-" + key, value);
  setLanguage(v.language);
  document.querySelector("#original").dispatchEvent(new Event("rrc-layout"));
}
export function themeEditor(parent, v, add, button, save) {
  const panel = add(parent, "details");
  add(panel, "summary", t("个人阅读主题"));
  const title = add(panel, "input");
  title.placeholder = t("主题名称");
  title.maxLength = 60;
  const preview = add(panel, "article");
  const inputs = {};
  for (const [key, label] of Object.entries({
    background: "背景",
    text: "正文",
    heading: "标题",
    link: "链接",
    muted: "辅助",
    position: "阅读位置",
  })) {
    const input = add(add(panel, "label", t(label)), "input");
    input.type = "color";
    input.oninput = paint;
    inputs[key] = input;
  }
  function values() {
    return Object.fromEntries(
      Object.entries(inputs).map(([k, i]) => [k, i.value]),
    );
  }
  function paint() {
    const c = values();
    preview.style.background = c.background;
    preview.style.color = c.text;
    preview.textContent =
      "Read. Reflect. Connect. · " +
      contrast(c.background, c.text).toFixed(2) +
      ":1";
    if (contrast(c.background, c.text) < 4.5)
      preview.textContent += " · " + t("对比度不足");
  }
  function edit(theme, name) {
    title.value = name;
    for (const [k, i] of Object.entries(inputs))
      i.value = theme[k] ?? palettes.dark[k];
    paint();
  }
  edit(
    v.themes.find((x) => x.name === v.readingTheme) ??
      palettes[v.readingTheme] ??
      palettes.dark,
    "",
  );
  button(panel, "保存并应用", async () => {
    const name = title.value.trim(),
      colors = values();
    if (!name || ["dark", "light", "warm", "global", "system"].includes(name))
      throw Error(t("请使用其他名称"));
    if (contrast(colors.background, colors.text) < 4.5)
      throw Error(t("对比度不足"));
    if (v.themes.some((x) => x.name === name) && !confirm(t("覆盖同名主题？")))
      return;
    await save({
      themes: [...v.themes.filter((x) => x.name !== name), { name, ...colors }],
      readingTheme: name,
    });
  });
  for (const theme of v.themes) {
    const r = add(panel, "div", theme.name);
    button(r, "编辑", () => edit(theme, theme.name));
    button(r, "复制", () => edit(theme, theme.name + " 2"));
    button(r, "删除", async () => {
      if (confirm(t("删除主题？")))
        await save({
          themes: v.themes.filter((x) => x.name !== theme.name),
          readingTheme:
            v.readingTheme === theme.name ? "global" : v.readingTheme,
        });
    });
  }
}
