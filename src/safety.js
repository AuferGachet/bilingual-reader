import { t } from "./experience/locale.js";
import { appearance, themeEditor } from "./experience/themes.js";
import { accountDefaults, deviceLayout } from "./preferences.js";
import { styles } from "./mark-styles.js";
import { hash } from "./snapshot.js";
const $ = (s) => document.querySelector(s);
function add(parent, tag, label) {
  const e = document.createElement(tag);
  if (label !== undefined) e.textContent = label;
  parent.append(e);
  return e;
}
export function notesMarkdown(notes) {
  return notes
    .map((n) =>
      [
        "# " + (n.title || "未命名笔记"),
        n.body,
        ...n.references.flatMap((r) => [
          "来源 · " + r.source,
          "> " + r.quote.replaceAll("\n", "\n> "),
          r.reflection,
        ]),
      ].join("\n\n"),
    )
    .join("\n\n---\n\n");
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function effects(row) {
  return row.kind === "note"
    ? row.references +
        t(" 条引用、") +
        row.tags.length +
        t(" 个标签关联、") +
        row.relations.length +
        t(" 条知识关系，独立批注保留")
    : row.annotations +
        t(" 条批注、") +
        row.translations +
        t(" 条译文、") +
        row.anchors +
        t(" 个定位、") +
        row.positions +
        t(" 条进度。保留 ") +
        row.references +
        t(" 条独立摘录");
}
export function safetyPanel({
  owner,
  api,
  signal,
  status,
  updateColumns,
  onChange,
}) {
  const root = document.createElement("section");
  root.className = "safety-panel";
  $("#library").querySelector("h2").after(root);
  const bar = add(root, "div"),
    message = add(root, "small"),
    view = add(root, "div");
  message.setAttribute("role", "status");
  let account,
    device,
    layout,
    mode,
    sequence = 0,
    writing = false;
  const defaults = {
    style: accountDefaults.style,
    color: accountDefaults.color,
  };
  const feedback = (msg) => {
    if (!signal.aborted) {
      message.textContent = msg;
      status(msg);
    }
  };
  function button(parent, title, fn) {
    const b = add(parent, "button", title);
    b.type = "button";
    b.onclick = async () => {
      if (signal.aborted || writing) return;
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        feedback(t(e.message));
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function applyDevice() {
    $("#show-notes").checked = layout.notes;
    $("#show-translation").checked = layout.translation;
    const container = $(".columns");
    container.classList.add("device-layout");
    for (const [k, v] of Object.entries({
      font: layout.font + "px",
      line: layout.line,
      gap: layout.gap + "px",
      width: layout.width + "%",
      family: layout.family === "sans" ? "system-ui" : "Georgia, serif",
      "target-family":
        layout.targetFamily === "sans" ? "system-ui" : "Georgia, serif",
      "target-font": layout.targetFont + "px",
      "target-line": layout.targetLine,
      "target-gap": layout.targetGap + "px",
      "target-width": layout.targetWidth + "%",
      "left-share": layout.columns + "fr",
      "right-share": 100 - layout.columns + "fr",
    }))
      container.style.setProperty("--reader-" + k, v);
    updateColumns();
    document.dispatchEvent(new Event("rrc-device"));
  }
  function panels() {
    if (!device) return;
    layout = {
      ...layout,
      notes: $("#show-notes").checked,
      translation: $("#show-translation").checked,
    };
    try {
      device.save(layout);
    } catch {
      feedback(t("本机布局未保存"));
    }
  }
  try {
    device = deviceLayout(owner);
    layout = device.read();
    applyDevice();
  } catch {
    feedback(t("无法加载本机布局"));
  }
  for (const selector of ["#show-notes", "#show-translation"])
    $(selector).addEventListener("change", panels, { signal });
  function applyAccount() {
    const v = account.values;
    Object.assign(defaults, { style: v.style, color: v.color });
    appearance(v);
  }
  signal.addEventListener("abort", () => {
    root.remove();
    const c = $(".columns");
    c.classList.remove("device-layout");
    for (const key of [
      "font",
      "line",
      "gap",
      "width",
      "left-share",
      "right-share",
    ])
      c.style.removeProperty("--reader-" + key);
    for (const pane of [$("#original"), $("#translated")]) {
      pane.style.backgroundColor = "";
      pane.style.color = "";
    }
    $("#show-notes").checked = $("#show-translation").checked = true;
    updateColumns();
  });
  async function sync() {
    const remote = await api("/v2/preferences");
    signal.throwIfAborted();
    if (account && remote.revision < account.revision) return;
    if (remote.revision === 0) {
      try {
        const prior = JSON.parse(localStorage.getItem("reader:mark:" + owner));
        if (
          prior &&
          Object.hasOwn(styles, prior.style) &&
          /^#[a-f0-9]{6}$/i.test(prior.color)
        ) {
          remote.values.style = prior.style;
          remote.values.color = prior.color;
        }
      } catch {
        feedback("无法读取本机旧批注偏好");
      }
    }
    account = remote;
    applyAccount();
  }
  const ready = sync().catch(() => feedback(t("账号偏好未同步，请稍后重试")));
  async function save(patch, revision = account?.revision) {
    if (!account || revision !== account.revision)
      throw Error("偏好已变化，请重新读取");
    const values = { ...account.values, ...patch };
    const result = await api("/v2/preferences", {
      method: "PUT",
      body: { revision, values, operationId: crypto.randomUUID() },
    });
    signal.throwIfAborted();
    if (account.revision > result.revision) throw Error("偏好已变化，请刷新");
    account = { revision: result.revision, values };
    applyAccount();
    feedback("账号偏好已同步，下次打开文档时应用默认翻译语言");
  }
  function setting(parent, key, label, value, choices, min, max) {
    const wrap = add(parent, "label", label);
    const input = add(wrap, choices ? "select" : "input");
    input.name = key;
    if (choices)
      for (const [id, name] of Object.entries(choices))
        input.add(new Option(name, id));
    else if (min) {
      input.type = "number";
      input.min = min;
      input.max = max;
      input.step = "any";
    } else input.type = "color";
    input.value = value;
    return input;
  }
  async function settings(token) {
    await sync();
    if (token !== sequence) return;
    button(view, t("个人反思框架"), () =>
      document.dispatchEvent(new Event("rrc-frameworks")),
    );
    const { values: v, revision } = account;
    const lang = { "zh-CN": "中文", en: "English" },
      themes = { light: "浅色", dark: "深色" };
    const a = add(view, "fieldset");
    add(a, "legend", "账号偏好 · 跨设备");
    const fields = [
      setting(a, "noun", "名词", v.noun ?? "#82cddd"),
      setting(a, "verb", "动词", v.verb ?? "#f2b594"),
      setting(a, "target", "默认译文", v.target, lang),
      setting(a, "language", "界面语言偏好", v.language, lang),
      setting(a, "theme", "主题偏好", v.theme, {
        system: "跟随系统",
        ...themes,
      }),
      setting(a, "readingTheme", "阅读配色", v.readingTheme, {
        global: "跟随全局",
        warm: "暖纸",
        ...themes,
        ...Object.fromEntries(v.themes.map((t) => [t.name, t.name])),
      }),
      setting(a, "style", "默认批注", v.style, styles),
      setting(a, "color", "颜色", v.color),
    ];
    button(a, "同步偏好", async () => {
      await save(
        Object.fromEntries(fields.map((f) => [f.name, f.value])),
        revision,
      );
      await show("settings");
    });
    button(a, "重置账号偏好", async () => {
      await save({ ...accountDefaults, themes: v.themes }, revision);
      await show("settings");
    });
    themeEditor(view, v, add, button, async (patch) => {
      await save(patch, revision);
      await show("settings");
    });
    if (!layout) return;
    const d = add(view, "fieldset");
    add(d, "legend", "本机布局 · 不同步");
    const deviceFields = [
      setting(d, "family", "原文字体", layout.family, {
        serif: "衬线",
        sans: "无衬线",
      }),
      setting(d, "targetFamily", "译文字体", layout.targetFamily, {
        serif: "衬线",
        sans: "无衬线",
      }),
      setting(d, "targetFont", "译文字号", layout.targetFont, null, 12, 36),
      setting(d, "targetLine", "译文行距", layout.targetLine, null, 1, 3),
      setting(d, "targetGap", "译文段距", layout.targetGap, null, 0.1, 80),
      setting(
        d,
        "targetWidth",
        "译文宽度 %",
        layout.targetWidth,
        null,
        50,
        100,
      ),
      setting(d, "font", "字号", layout.font, null, 12, 36),
      setting(d, "line", "行距", layout.line, null, 1, 3),
      setting(d, "gap", "段距", layout.gap, null, 0.1, 80),
      setting(d, "width", "阅读宽度 %", layout.width, null, 50, 100),
      setting(d, "columns", "原文占比 %", layout.columns, null, 25, 75),
      setting(d, "home", "启动时", layout.home, {
        auto: "设备默认",
        desk: "私人书桌",
        review: "便签盒",
        library: "笔记库",
        graph: "知识图谱",
        last: "继续上次阅读",
        example: "公开示例",
      }),
    ];
    button(d, "保存本机布局", () => {
      if (deviceFields.some((f) => !f.value || !f.reportValidity())) return;
      const next = {
        ...layout,
        ...Object.fromEntries(
          deviceFields.map((f) => [
            f.name,
            f.type === "number" ? Number(f.value) : f.value,
          ]),
        ),
      };
      device.save(next);
      layout = next;
      applyDevice();
      feedback("布局仅保存在本机");
    });
    button(d, "重置本机布局", async () => {
      layout = device.reset();
      applyDevice();
      await show("settings");
    });
  }
  async function mutate(item, action, extra = {}) {
    writing = true;
    try {
      const targets = Array.isArray(item)
        ? {
            items: item.map(({ id, kind, revision, impactHash }) => ({
              id,
              kind,
              revision,
              impactHash,
            })),
          }
        : { kind: item.kind, id: item.id, revision: item.revision };
      await api("/v2/lifecycle", {
        method: "POST",
        body: {
          ...targets,
          action,
          operationId: crypto.randomUUID(),
          ...extra,
        },
      });
      signal.throwIfAborted();
      feedback("服务器已确认");
      await onChange(item, action);
      if (!signal.aborted) await show("trash");
    } finally {
      writing = false;
    }
  }
  async function recycle(token) {
    const rows = await api("/v2/trash");
    if (token !== sequence) return;
    if (!rows.length) add(view, "p", "回收站为空");
    const selected = new Set();
    if (rows.length) {
      button(view, "恢复所选", () =>
        selected.size
          ? mutate([...selected], "restore")
          : feedback(t("请先选择记录")),
      );
      function purge(batch) {
        if (!batch.length) return feedback(t("请先选择记录"));
        if (
          confirm(
            t("永久删除以下 ") +
              batch.length +
              t(
                " 项？不可撤销。旧备份可能暂存副本，恢复时将重放永久删除记录。\n",
              ) +
              batch.map((r) => r.name + " · " + effects(r)).join("\n"),
          )
        )
          return mutate(batch, "purge", { confirm: true });
      }
      button(view, "永久删除所选", () => purge([...selected]));
      button(view, "清空回收站", () => purge(rows));
    }
    for (const item of rows) {
      const card = add(view, "article");
      const box = add(card, "input");
      box.type = "checkbox";
      box.setAttribute("aria-label", "选择 " + item.name);
      box.onchange = () =>
        box.checked ? selected.add(item) : selected.delete(item);
      add(
        card,
        "strong",
        (item.kind === "note" ? "笔记 · " : "文档 · ") + item.name,
      );
      add(
        card,
        "p",
        new Date(item.deleted).toLocaleString() + " · " + effects(item),
      );
      for (const edge of item.relations ?? [])
        button(
          card,
          "解除关系 " +
            (edge.direction === "both"
              ? "↔"
              : edge.fromNoteId === item.id
                ? "→"
                : "←") +
            edge.name +
            " · " +
            (edge.title || edge.sample || t("未命名")),
          async () => {
            if (!confirm(t("仅解除这条关系？两端笔记均保留。"))) return;
            await api("/v2/study", {
              method: "POST",
              body: {
                kind: "relation",
                action: "delete",
                id: edge.id,
                revision: edge.revision,
                operationId: crypto.randomUUID(),
              },
            });
            signal.throwIfAborted();
            await onChange(item, "unlinkRelation");
            if (!signal.aborted) await show("trash");
          },
        );
      for (const tag of item.tags ?? [])
        button(card, "解除标签 " + tag.name, () =>
          mutate(item, "unlinkTag", { tag: tag.id }),
        );
      button(card, "恢复", () => mutate(item, "restore"));
      button(card, "永久删除", async () => {
        const current = await api("/v2/impact/" + item.kind + "/" + item.id);
        if (current.revision !== item.revision)
          throw Error(t("记录已变化，请刷新"));
        if (
          confirm(
            t("永久删除「") +
              current.name +
              t("」？此操作不可撤销。\n") +
              effects(current) +
              t("\n旧备份可能保留副本，恢复时将重放永久删除记录。"),
          )
        )
          await mutate(current, "purge", {
            impactHash: current.impactHash,
            confirm: true,
          });
      });
    }
  }
  async function exportView(token) {
    const state = await api("/v2/backup-status");
    if (token !== sequence) return;
    add(
      view,
      "p",
      (state.failure ? "最近备份失败 · " + state.failure + " · " : "") +
        "最近成功备份 · " +
        (state.success ?? "尚无记录"),
    );
    add(
      view,
      "p",
      "仅导出本人有效资产，不含回收站、密钥或配置凭证。原件请在文档卡片下单独下载。",
    );
    for (const md of [true, false])
      button(view, md ? "笔记 Markdown" : "个人数据 JSON", async () => {
        const archive = await api("/v2/export");
        if (
          (await hash(
            new TextEncoder().encode(JSON.stringify(archive.data)),
          )) !== archive.manifest.sha256
        )
          throw Error(t("导出校验失败"));
        signal.throwIfAborted();
        download(
          new Blob(
            [md ? notesMarkdown(archive.data.notes) : JSON.stringify(archive)],
            { type: md ? "text/markdown" : "application/json" },
          ),
          md ? "notes.md" : "reader.json",
        );
      });
  }
  async function show(next) {
    mode = next;
    const token = ++sequence;
    view.replaceChildren();
    if (next === "trash") await recycle(token);
    if (next === "settings") await settings(token);
    if (next === "export") await exportView(token);
  }
  for (const [key, label] of [
    ["trash", "回收站"],
    ["settings", "偏好与布局"],
    ["export", "备份与导出"],
  ])
    button(bar, label, () => show(mode === key ? null : key));
  button(bar, "刷新状态", () => show(mode));
  return {
    defaults,
    ready,
    save,
    showSettings: () => show("settings"),
    get values() {
      return account?.values ?? accountDefaults;
    },
    get layout() {
      return layout ?? {};
    },
    resize(patch) {
      layout = { ...layout, ...patch };
      applyDevice();
      try {
        device.save(layout);
      } catch {
        feedback(t("本机布局未保存"));
      }
    },
    get target() {
      return account?.values.target ?? "zh-CN";
    },
    get home() {
      return layout?.home;
    },
    resetView() {
      show(null);
      message.textContent = "";
    },
    controls(parent, d) {
      button(parent, "下载原件", async () => {
        const blob = await api("/v2/documents/" + d.id + "/file", {}, true);
        if ((await hash(await blob.arrayBuffer())) !== d.sha256)
          throw Error(t("原件校验失败"));
        signal.throwIfAborted();
        download(blob, d.name);
      });
      button(parent, "移入回收站", async () => {
        const item = await api("/v2/impact/document/" + d.id);
        if (item.revision !== d.revision) throw Error(t("文档已变化，请刷新"));
        if (
          confirm(
            t("将「") +
              item.name +
              t("」移入回收站？\n") +
              effects(item) +
              t("\n回收期间原件仍占用配额。"),
          )
        )
          await mutate(item, "trash");
      });
    },
  };
}
