import { selectionMenu } from "./experience/selection-menu.js";
import { assistant } from "./experience/assistant.js";
import {
  matchesMark,
  languageLayer,
  markdownTools,
} from "./experience/reading.js";
import { share } from "./experience/share.js";
import { t } from "./experience/locale.js";
import { knowledgeSpace } from "./features/knowledge/space.js";
import { submitEdit } from "./study-submit.js";
import { localDrafts } from "./local-drafts.js";
import { styles } from "./mark-styles.js";
import { studyLayer } from "./study-layer.js";

function element(tag, parent, value) {
  const el = document.createElement(tag);
  if (value !== undefined) el.textContent = value;
  parent.append(el);
  return el;
}
const title = (n) =>
  n.title?.trim() ||
  n.body?.trim().split("\n")[0].slice(0, 60) ||
  n.references?.[0]?.anchor.quoteSnapshot.slice(0, 60) ||
  t("未命名");
const types = {
  note: "笔记",
  annotation: "批注",
  tag: "标签",
  relation: "知识关系",
  relationType: "关系类型",
  category: "分类",
};
const kinds = {
  note: "notes",
  annotation: "annotations",
  tag: "tags",
  relation: "relations",
  relationType: "relationTypes",
  category: "categories",
};
const change = (kind, row, action = "save", more = {}) => ({
  kind,
  id: row?.id,
  revision: row?.revision ?? 0,
  action,
  ...more,
});

export function studyPanel({
  safety,
  api,
  owner,
  signal,
  markdown,
  status,
  navigate,
  reveal,
}) {
  const root = document.createElement("section");
  root.className = "study-panel";
  document.querySelector(".notes-pane").prepend(root);
  const toolbar = element("div", root),
    notice = element("small", root),
    editor = element("div", root),
    list = element("div", root);
  notice.setAttribute("role", "status");
  const visible = document.querySelector("#show-annotations");
  let page,
    layer,
    data = { notes: [], annotations: [], categories: [], tags: [] },
    sequence = 0,
    filter = "",
    styleFilter = "",
    colorFilter = "",
    showRefs = true,
    focused;
  let drafts,
    draft,
    pending = null,
    saving = false,
    unsafe = false;
  const defaults = safety.defaults;
  try {
    drafts = localDrafts(owner);
  } catch {
    notice.textContent = t("无法访问本地草稿，请勿离开。");
  }
  signal.addEventListener("abort", () => {
    root.remove();
    page = null;
    layer = null;
  });
  function warn(e) {
    if (signal.aborted) return;
    notice.textContent = t(e.message);
    status(t(e.message));
  }
  function button(parent, label, fn) {
    const b = element("button", parent, label);
    b.type = "button";
    b.onclick = async () => {
      if (signal.aborted || saving) return;
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        warn(e);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function currentSource() {
    if (!page) throw Error(t("请打开文档并选择原文"));
    return { documentId: page.id, ...page.selection() };
  }
  const matches = (m) => matchesMark(m, filter, styleFilter, colorFilter);
  function draw() {
    layer?.(
      visible.checked ? data.annotations.filter(matches) : [],
      showRefs
        ? [...data.notes.flatMap((n) => n.references), ...(data.hints ?? [])]
        : [],
      focused,
    );
  }
  visible.addEventListener("change", draw, { signal });
  async function refresh() {
    const token = ++sequence;
    const result = await api(
      "/v2/study" + (page ? "/" + page.id : "") + "?sidebar=1",
    );
    if (token !== sequence || signal.aborted) return;
    if (space.visible()) {
      result.index = [];
      let cursor = "";
      do {
        const batch = await api(
          "/v2/notes?after=" + encodeURIComponent(cursor),
        );
        if (token !== sequence || signal.aborted) return;
        result.index.push(...batch.notes);
        cursor = batch.next;
        if (!space.visible()) break;
      } while (cursor && space.requiresIndex(result.index.length));
      result.moreNotes = cursor;
      if (space.needsGraph()) {
        Object.assign(result, await api("/v2/relations"));
        if (token !== sequence || signal.aborted) return;
      }
    }
    data = result;
    render();
  }
  function canLeave() {
    return !unsafe || confirm(t("本地保存失败，离开会丢失未提交内容。继续？"));
  }
  function close() {
    editor.replaceChildren();
    draft = null;
    pending = null;
    unsafe = false;
  }
  function protect(value, snapshot = pending) {
    try {
      draft = drafts.save(value, draft, snapshot);
      pending = snapshot;
      unsafe = false;
      notice.textContent = pending
        ? "上次提交待确认，后续编辑已保存在本机"
        : "仅本机草稿 · 清理浏览器会丢失";
    } catch {
      unsafe = true;
      notice.textContent = "草稿保护失败，请复制内容后再离开。";
    }
  }
  async function commit(value, editing = false) {
    if (saving || signal.aborted) return;
    saving = true;
    notice.textContent =
      pending && editing ? t("正在确认上次提交…") : "保存中…";
    try {
      const send = (body) => api("/v2/study", { method: "POST", body });
      if (editing) {
        await submitEdit(value, pending, {
          send,
          readNote: async (id) => (await api("/v2/notes/" + id)).notes[0],
          checkpoint(payload, snapshot) {
            signal.throwIfAborted();
            protect(payload, snapshot);
            if (unsafe) throw Error(t("无法保护提交快照，请复制内容后重试"));
            if (snapshot) notice.textContent = "保存中…";
          },
        });
      } else await send({ operationId: crypto.randomUUID(), ...value });
      if (signal.aborted) return;
      let cleanupFailed = false;
      if (editing) {
        try {
          drafts?.clear(draft);
        } catch {
          cleanupFailed = true;
        }
        close();
      }
      notice.textContent = cleanupFailed
        ? t("服务器已确认，但本机草稿未清理")
        : "服务器已确认";
      try {
        await refresh();
      } catch (e) {
        warn(Error(t("已提交，列表刷新失败：") + t(e.message)));
      }
    } catch (e) {
      if (signal.aborted) return;
      if ([409, 404].includes(e.status)) {
        try {
          await refresh();
        } catch {
          if (!signal.aborted)
            notice.textContent = t(
              "记录已变化，未能读取最新版本。请联网刷新。",
            );
          return;
        }
        if (signal.aborted) return;
        let latest = data[kinds[value.kind]]?.find(
          (row) => row.id === value.id,
        );
        if (value.kind === "note" && value.id && !latest) {
          try {
            latest = (await api("/v2/notes/" + value.id)).notes[0];
          } catch {
            latest = null;
          }
        }
        if (value.kind === "relation" && value.id) {
          try {
            latest = await api("/v2/relations/" + value.id);
          } catch {
            latest = null;
          }
        }
        if (signal.aborted) return;
        notice.textContent = t(e.message) + t(" · 未覆盖，请核对后重试。");
        if (editing && latest)
          element(
            "blockquote",
            editor,
            t("服务器版本 · ") +
              (value.kind === "relation"
                ? relationSummary(latest)
                : latest.body || latest.name || latest.style || title(latest)),
          );
      } else
        warn(
          Error(
            t("未确认保存：") +
              t(e.message) +
              (editing && !unsafe ? t(" · 草稿已保留") : ""),
          ),
        );
    } finally {
      saving = false;
    }
  }
  function relationSummary(edge) {
    const name = (id) =>
      title((data.index ?? data.notes).find((n) => n.id === id) ?? {});
    return (
      "v" +
      edge.revision +
      " · " +
      name(edge.fromNoteId) +
      (edge.direction === "both" ? " ↔ " : " → ") +
      name(edge.toNoteId) +
      " · " +
      (data.relationTypes?.find((t) => t.id === edge.typeId)?.name ??
        edge.typeId) +
      " · " +
      edge.explanation
    );
  }
  function open(payload, stored) {
    if (saving || signal.aborted || !canLeave()) return;
    close();
    if (!space.visible()) reveal();
    draft = stored;
    pending = stored?.pending ?? null;
    const value = {
      ...payload,
      operationId: payload.operationId ?? crypto.randomUUID(),
    };
    const { kind, action, source } = value;
    element("strong", editor, (stored ? t("恢复草稿 · ") : "") + types[kind]);
    if (source) element("blockquote", editor, source.quoteSnapshot);
    const form = element("fieldset", editor);
    let favorite;
    function changed() {
      value.operationId = crypto.randomUUID();
      protect(value);
    }
    function input(key, label, type = "text", options) {
      const wrap = element("label", form, label);
      const el = element(
        options ? "select" : type === "textarea" ? "textarea" : "input",
        wrap,
      );
      if (options)
        for (const [id, name] of Object.entries(options)) {
          const option = new Option(name, id);
          if (["fromNoteId", "toNoteId", "typeId"].includes(key))
            option.dataset.private = "";
          el.add(option);
        }
      else if (type !== "textarea") el.type = type;
      el.name = key;
      if (type === "checkbox") el.checked = !!value[key];
      else el.value = value[key] ?? "";
      el.oninput = () => {
        value[key] = type === "checkbox" ? el.checked : el.value;
        changed();
      };
      return el;
    }
    function links(key, items) {
      const selected = new Set(value[key] || []);
      for (const item of items) {
        if (item.archived && !selected.has(item.id)) continue;
        const label = element(
          "label",
          form,
          item.name + (item.archived ? t(" · 已归档") : ""),
        );
        const box = element("input", label);
        box.type = "checkbox";
        box.checked = selected.has(item.id);
        box.onchange = () => {
          if (box.checked) selected.add(item.id);
          else selected.delete(item.id);
          value[key] = [...selected];
          changed();
        };
      }
    }
    if (kind === "note") {
      if (action === "save") {
        input("title", "标题（选填）");
        const mode = element("div", form);
        mode.className = "editor-mode control-row";
        mode.setAttribute("role", "group");
        mode.setAttribute("aria-label", t("正文模式"));
        const body = input("body", "Markdown 正文", "textarea");
        markdownTools(body);
        const preview = element("div", form);
        preview.className = "note-preview";
        preview.dataset.private = "";
        preview.tabIndex = 0;
        const edit = button(mode, "编辑", () => toggle(false));
        const view = button(mode, "预览", () => toggle(true));
        function toggle(show) {
          edit.setAttribute("aria-pressed", String(!show));
          view.setAttribute("aria-pressed", String(show));
          body.parentElement.hidden = show;
          preview.hidden = !show;
          if (show) preview.innerHTML = markdown(body.value);
          else preview.replaceChildren();
        }
        toggle(false);
        favorite = input("favorite", "收藏", "checkbox").parentElement;
        links("tags", data.tags);
      }
      if (source || action === "reference" || value.referenceId)
        input("reflection", "摘录思考", "textarea");
    } else {
      if (kind === "relation") {
        const choices = Object.fromEntries(
          (data.index ?? data.notes).map((n) => [n.id, title(n)]),
        );
        const from = input("fromNoteId", "起点", "", choices),
          to = input("toNoteId", "终点", "", choices);
        from.disabled = to.disabled = !!value.id;
        const options = (data.relationTypes ?? []).filter(
          (t) => !t.archived || t.id === value.typeId,
        );
        const type = input(
          "typeId",
          "关系类型",
          "",
          Object.fromEntries(
            options.map((t) => [
              t.id,
              (t.system && document.documentElement.lang === "en"
                ? t.en
                : t.name) +
                (t.direction === "both" ? " ↔" : " →") +
                (t.description ? " · " + t.description : ""),
            ]),
          ),
        );
        const chooseDirection = () => {
          value.direction = options.find((t) => t.id === type.value)?.direction;
        };
        chooseDirection();
        type.addEventListener("input", () => {
          chooseDirection();
          protect(value);
        });
        if (value.id) {
          const reverse = input("reverse", "确认反转方向", "checkbox");
          function direction() {
            reverse.disabled =
              options.find((t) => t.id === type.value)?.direction !== "single";
            if (reverse.disabled) reverse.checked = value.reverse = false;
          }
          type.onchange = () => {
            direction();
            protect(value);
          };
          direction();
        }
        input("explanation", "关系说明", "textarea");
      } else if (kind === "relationType") {
        input("name", "名称");
        input("description", "说明");
        input("direction", "方向", "", { single: "单向 →", both: "双向 ↔" });
        input("archived", "归档，保留已有关系", "checkbox");
      } else {
        if (kind !== "annotation") input("name", "名称");
        if (kind === "category") {
          input("description", "说明");
          input("archived", "归档", "checkbox");
          input("defaultStyle", "分类建议样式", "", styles);
        }
        if (kind === "annotation") {
          input("style", "样式", "", styles);
          links("categories", data.categories);
          button(form, "设为新批注默认样式", async () => {
            await safety.save({ style: value.style, color: value.color });
            notice.textContent = t("账号默认样式已同步，历史批注保持不变");
          });
        }
        input("color", "自定义颜色", "color");
      }
    }
    const actions = element("div", form);
    actions.className = "edit-actions control-row";
    if (favorite) actions.append(favorite);
    button(actions, "关闭", () => {
      if (canLeave()) {
        close();
        render();
      }
    }).className = "text-action";
    button(actions, "保存", async () => {
      form.disabled = true;
      try {
        await commit(value, true);
      } finally {
        form.disabled = false;
      }
    }).className = "primary";
    if (value.id && kind === "note" && action === "save")
      button(form, "另存为新笔记", () => {
        if (confirm(t("仅另存正文、标题和标签，原笔记与引用保持不变？")))
          open(
            change("note", null, "save", {
              body: value.body,
              title: value.title,
              tags: value.tags,
            }),
          );
      });
    form.append(actions);
    if (stored) {
      const row = data[kinds[kind]]?.find((x) => x.id === payload.id);
      notice.textContent = pending
        ? "上次提交待确认，保存时先核对结果"
        : payload.id && row?.revision !== stored.baseRevision
          ? t("原记录已变化或删除，请对照当前记录，保存不会覆盖新版本。")
          : "本地草稿，尚未正式保存";
    } else if (source || (!value.id && value.body)) protect(value);
    else notice.textContent = "输入后自动保护本地草稿";
    editor.scrollIntoView({ block: "nearest" });
  }
  function repair(row, kind, parent) {
    const source = currentSource();
    if (
      row.documentId !== source.documentId ||
      source.quoteSnapshot !== row.anchor.quoteSnapshot
    )
      throw Error(t("请选择原文档内相同摘录"));
    if (!confirm(t("只修复这条记录的位置，保留原摘录？"))) return;
    source.confirm = true;
    return commit(
      parent
        ? change("note", parent, "reference", {
            referenceId: row.id,
            referenceRevision: row.revision,
            source,
          })
        : change(kind, row, "save", { source }),
    );
  }
  async function jump(row) {
    space.hide();
    document.dispatchEvent(new Event("rrc-read"));
    if (page?.id !== row.documentId) await navigate(row.documentId);
    if (signal.aborted || page?.id !== row.documentId) return;
    let latest = [
      ...data.annotations,
      ...data.notes.flatMap((n) => n.references),
    ].find((r) => r.id === row.id);
    if (!latest && row.note)
      latest = (await api("/v2/notes/" + row.note)).notes[0].references.find(
        (r) => r.id === row.id,
      );
    if (signal.aborted || page?.id !== row.documentId) return;
    if (!latest) throw Error(t("来源已变化，请刷新"));
    focused = row.id;
    draw();
    page.reader.preview(latest.target);
  }
  function remove(parent, kind, row) {
    button(parent, "删除" + types[kind], () => {
      const message =
        kind === "note"
          ? "将笔记移入回收站？暂时隐藏 " +
            row.references.length +
            " 条引用和 " +
            row.tags.length +
            " 个标签关联，知识关系暂时隐藏，独立批注保留。"
          : kind === "category"
            ? "删除分类将解除 " + row.impact + " 条关联，批注及其余分类保留。"
            : t("确认删除？其他独立记录会保留。");
      if (confirm(t(message)))
        return commit(
          change(
            kind,
            row,
            "delete",
            kind === "category" ? { impact: row.impact } : {},
          ),
        );
    });
  }
  function render() {
    list.replaceChildren();
    try {
      for (const d of drafts.list()) {
        const row = element("div", list);
        button(
          row,
          "恢复" +
            types[d.payload.kind] +
            "草稿 · " +
            new Date(d.updated).toLocaleString(),
          async () => {
            if (d.payload.kind === "relation")
              await space.show(d.payload.fromNoteId);
            if (!signal.aborted) open(d.payload, d);
          },
        );
        button(row, "丢弃", () => {
          if (confirm(t("丢弃这份本地草稿？"))) {
            drafts.clear(d);
            if (draft?.id === d.id) close();
            render();
          }
        });
      }
    } catch {
      notice.textContent = t("本地草稿不可用，请注意保护输入内容。");
    }
    for (const kind of ["category", "tag"]) {
      const group = element("details", list);
      element("summary", group, kind === "tag" ? "笔记标签" : "批注分类");
      const edit = (row) =>
        open(
          change(kind, row, "save", {
            name: row?.name,
            color: row?.color ?? defaults.color,
            ...(kind === "category"
              ? {
                  description: row?.description,
                  defaultStyle: row?.defaultStyle ?? defaults.style,
                  archived: !!row?.archived,
                }
              : {}),
          }),
        );
      button(group, "新建" + types[kind], () => edit());
      for (const row of data[kinds[kind]]) {
        const item = element(
          "div",
          group,
          row.name + (row.archived ? t(" · 已归档") : ""),
        );
        button(item, "编辑", () => edit(row));
        remove(item, kind, row);
      }
    }
    const select = element("select", list);
    select.setAttribute("aria-label", "筛选批注");
    select.add(new Option("全部批注 · " + data.annotations.length, ""));
    for (const c of data.categories) {
      const option = new Option(c.name, c.id);
      option.dataset.private = "";
      select.add(option);
    }
    select.value = filter;
    filter = select.value;
    select.onchange = () => {
      filter = select.value;
      render();
    };
    for (const [label, options, value, set] of [
      [
        "全部样式",
        Object.entries(styles),
        styleFilter,
        (x) => (styleFilter = x),
      ],
      [
        "全部颜色",
        [...new Set(data.annotations.map((m) => m.color))].map((c) => [c, c]),
        colorFilter,
        (x) => (colorFilter = x),
      ],
    ]) {
      const control = element("select", list);
      control.setAttribute("aria-label", label);
      control.add(new Option(t(label), ""));
      for (const [key, name] of options) control.add(new Option(t(name), key));
      control.value = options.some(([k]) => k === value) ? value : "";
      set(control.value);
      control.onchange = () => {
        set(control.value);
        render();
      };
    }
    for (const a of data.annotations.filter(matches)) {
      const card = element("article", list);
      card.className = "note-card";
      const names = data.categories
        .filter((c) => a.categories.includes(c.id))
        .map((c) => c.name);
      const label = element("strong", card);
      element("span", label, styles[a.style]).className = "mark-label";
      if (names.length) label.append(" · " + names.join(" · "));
      element("blockquote", card, a.anchor.quoteSnapshot);
      button(
        card,
        a.target.resolutionState === "exact" ? "查看标记" : "位置失配",
        () => jump(a),
      );
      button(card, "编辑批注", () =>
        open(
          change("annotation", a, "save", {
            style: a.style,
            color: a.color,
            categories: a.categories,
          }),
        ),
      );
      button(card, "修复", () => repair(a, "annotation"));
      button(card, "调整范围", () => {
        const source = currentSource();
        if (source.documentId !== a.documentId)
          throw Error(t("请在原文档内重新选择文字"));
        if (
          !confirm(
            t("只调整这条批注的范围？\n原摘录：") +
              a.anchor.quoteSnapshot +
              t("\n新摘录：") +
              source.quoteSnapshot,
          )
        )
          return;
        return commit(
          change("annotation", a, "adjustRange", {
            source: { ...source, confirm: true },
          }),
        );
      });
      remove(card, "annotation", a);
    }
    element(
      "h4",
      list,
      t("最近笔记") + " · " + (data.count ?? data.notes.length),
    );
    if (data.count > data.notes.length)
      button(list, "查看全部", () => space.enter("library"));
    for (const n of data.notes) noteCard(list, n);
    draw();
    space.render();
  }
  function noteCard(parent, n) {
    const card = element("article", parent);
    card.className = "note-card";
    element("strong", card, (n.favorite ? "★ " : "") + title(n));
    const body = element("div", card);
    body.dataset.private = "";
    body.innerHTML = markdown(n.body);
    for (const tag of data.tags.filter((t) => n.tags.includes(t.id)))
      element("small", card, "#" + tag.name + " ");
    button(card, "编辑笔记", () =>
      open(
        change("note", n, "save", {
          title: n.title,
          body: n.body,
          favorite: n.favorite,
          tags: n.tags,
        }),
      ),
    );
    if (parent === list) button(card, "查看关联", () => space.show(n.id));
    if (parent === list)
      button(card, "追加选区", () => {
        const source = currentSource();
        const duplicate = n.references.some(
          (r) =>
            r.documentId === source.documentId &&
            r.anchor.parseId === source.parseId &&
            JSON.stringify(r.anchor.ranges) === JSON.stringify(source.ranges),
        );
        if (duplicate && !confirm(t("该位置已引用，仍要追加？"))) return;
        open(
          change("note", n, "append", { source, confirmDuplicate: duplicate }),
        );
      });
    button(card, "分享", () => share(n, data.tags, signal));
    button(card, t("AI 解读"), () => analyze({ note: n }));
    button(card, t("查看 AI 来源"), () =>
      analyze({ page: "provenance", asset: { kind: "note", id: n.id } }),
    );
    remove(card, "note", n);
    n.references.forEach((r, i) => {
      const key = { referenceId: r.id, referenceRevision: r.revision };
      const quote = element("blockquote", card, r.anchor.quoteSnapshot);
      if (["unavailable", "deleted"].includes(r.target.resolutionState))
        element(
          "small",
          quote,
          r.source +
            (r.target.resolutionState === "deleted"
              ? t(" · 来源已永久删除")
              : t(" · 来源在回收站")),
        );
      else
        button(
          quote,
          r.source +
            " · " +
            (r.target.resolutionState === "exact"
              ? "回到原文"
              : r.target.resolutionState),
          () => jump(r),
        );
      element("div", card).innerHTML = markdown(r.reflection);
      button(card, "编辑思考", () =>
        open(
          change("note", n, "reference", {
            ...key,
            reflection: r.reflection,
          }),
        ),
      );
      if (i)
        button(card, "上移", () => {
          const order = n.references.map((v) => v.id);
          [order[i - 1], order[i]] = [order[i], order[i - 1]];
          return commit(change("note", n, "order", { order }));
        });
      button(card, t("修复引用"), () => repair(r, "note", n));
      button(card, "移除引用", () => {
        const thought =
          r.reflection.trim() &&
          confirm(t("将引用思考保留到正文？取消后可选择放弃思考。"))
            ? "keep"
            : "discard";
        if (
          confirm(
            t(
              thought === "discard" && r.reflection
                ? "移除这条引用及思考？"
                : "移除这条引用？",
            ),
          )
        )
          return commit(change("note", n, "remove", { ...key, thought }));
      });
    });
  }
  const launch = assistant({
    owner,
    api,
    signal,
    refresh,
    async go(source) {
      if (source.kind === "note") return space.enter("library", source.id);
      space.hide();
      document.dispatchEvent(new Event("rrc-read"));
      if (page?.id !== source.documentId) await navigate(source.documentId);
      if (
        page?.id === source.documentId &&
        source.ranges &&
        page.parse.id === source.parseId
      )
        page.reader.preview({ ...source, resolutionState: "exact" });
    },
  });
  function analyze(options = {}) {
    let selection;
    if (!options.note && !options.page)
      try {
        selection = currentSource();
      } catch {}
    return launch({ documentId: page?.id, selection, ...options });
  }
  const space = knowledgeSpace({
    analyze,
    owner,
    api,
    signal,
    button,
    element,
    open,
    change,
    remove,
    refresh,
    editor,
    notice,
    toolbar,
    title,
    noteCard,
    resume: () => drafts?.list().filter((d) => d.payload.kind === "note") ?? [],
    read: () => data,
  });
  button(toolbar, "新建笔记", () => open(change("note")));
  button(toolbar, "刷新", refresh);
  const toggle = button(toolbar, "隐藏引用提示", () => {
    showRefs = !showRefs;
    toggle.textContent = showRefs ? "隐藏引用提示" : "显示引用提示";
    draw();
  });
  document.addEventListener(
    "rrc-frameworks",
    () => analyze({ page: "frames" }),
    { signal },
  );
  const ready = refresh().catch(warn);
  return {
    ready,
    analyze,
    recent: () => data.notes.slice(0, 3),
    enter: space.enter,
    hide: space.hide,
    quick: space.quick,
    async appendSelection() {
      const source = currentSource();
      await space.pick(source, async (id) => {
        const n = (await api("/v2/notes/" + id)).notes[0];
        const duplicate = n.references.some(
          (r) =>
            r.documentId === source.documentId &&
            r.anchor.parseId === source.parseId &&
            JSON.stringify(r.anchor.ranges) === JSON.stringify(source.ranges),
        );
        if (duplicate && !confirm(t("该位置已引用，仍要追加？"))) return;
        open(
          change("note", n, "append", { source, confirmDuplicate: duplicate }),
        );
        element("small", editor, t("追加到") + " · " + title(n));
      });
    },
    canLeave,
    refresh,
    unprotected: () => unsafe,
    quote: () =>
      open(change("note", null, "save", { source: currentSource() })),
    annotate: () =>
      open(
        change("annotation", null, "save", {
          source: currentSource(),
          ...defaults,
        }),
      ),
    async attach(context) {
      page = context;
      languageLayer(context, document.querySelector(".view-controls"));
      layer = studyLayer(context);
      selectionMenu({
        ...context,
        defaults,
        status,
        source: currentSource,
        async mark(payload) {
          if (saving) throw Error(t("正在保存，请稍后重试"));
          saving = true;
          try {
            await api("/v2/study", {
              method: "POST",
              body: change("annotation", null, "save", payload),
            });
            context.signal.throwIfAborted();
            try {
              await refresh();
            } catch {
              return t("批注已保存，请刷新列表");
            }
            return !visible.checked || !matches({ ...payload, categories: [] })
              ? t("批注已保存，当前显示设置已隐藏该标记")
              : t("批注已保存");
          } finally {
            saving = false;
          }
        },
        actions: {
          写想法: (source) => open(change("note", null, "save", { source })),
          翻译: (source) => context.reader.translateSelection(source.ranges),
          "AI 解读": (source) => analyze({ selection: source }),
          更多: (source, color) =>
            open(
              change("annotation", null, "save", {
                source,
                ...defaults,
                color,
              }),
            ),
        },
      });
      context.signal.addEventListener("abort", () => {
        if (page === context) {
          page = null;
          layer = null;
          sequence++;
          data.annotations = [];
          render();
        }
      });
      await refresh();
    },
  };
}
