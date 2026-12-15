import { noteMarkdown } from "../../experience/note-markdown.js";
import {
  neighbor,
  paper,
  restoreRound,
  rememberRound,
} from "../../experience/cards.js";
import { share } from "../../experience/share.js";
import { t } from "../../experience/locale.js";
import "./space.css";
import { searchNotes, project, reconcileRound, prune } from "./query.js";
import { drawMap } from "./map.js";

export function knowledgeSpace({
  analyze,
  owner,
  api,
  resume,
  signal,
  button,
  element: el,
  open,
  change,
  remove,
  refresh,
  editor,
  notice,
  toolbar,
  title,
  noteCard,
  read,
}) {
  const trigger = button(
    document.querySelector(".header-actions"),
    "笔记库",
    () => show(),
  );
  trigger.classList.add("notes-trigger");
  document.querySelector("#library-open").after(trigger);
  const dialog = el("dialog", document.body);
  dialog.className = "knowledge study-panel";
  dialog.setAttribute("aria-label", t("个人知识空间"));
  const nav = el("nav", dialog),
    desk = el("div", dialog),
    body = el("div", dialog);
  body.className = "k-body";
  let mode = "library",
    detail,
    scroll = 0,
    filters = {},
    center,
    selected,
    edgeId,
    global = false,
    list = false,
    depth = 1,
    type = "",
    isolation = "",
    review,
    random = false,
    order = "created",
    limit = 60;
  let saved = restoreRound(owner),
    pickNote,
    previousFilters,
    full,
    loading,
    queryKey,
    queryIds,
    queryTimer,
    roundKey;
  function loadNote(id) {
    if (full?.id === id && full.revision === notes.get(id)?.revision)
      return full;
    if (loading !== id) {
      loading = id;
      api("/v2/notes/" + id)
        .then((r) => {
          if (signal.aborted || loading !== id || !visible()) return;
          loading = null;
          full = r.notes[0];
          if (full.revision !== notes.get(id)?.revision) return refresh();
          render();
        })
        .catch((e) => {
          if (!signal.aborted) {
            loading = null;
            notice.textContent = t(e.message);
            body.textContent = t("读取失败，请刷新重试");
          }
        });
    }
    return null;
  }
  const view = { x: 0, y: 0, zoom: 1 };
  const resetView = () => Object.assign(view, { x: 0, y: 0, zoom: 1 });
  const visible = () => dialog.open;
  function endPick() {
    if (pickNote) filters = previousFilters;
    pickNote = null;
  }
  function hide() {
    if (!visible()) return;
    dialog.close();
    loading = null;
    full = null;
    endPick();
    clearTimeout(queryTimer);
    queryKey = undefined;
    toolbar.after(notice, editor);
    body.replaceChildren();
  }
  dialog.oncancel = (e) => {
    e.preventDefault();
    hide();
  };
  signal.addEventListener(
    "abort",
    () => {
      dialog.remove();
      trigger.remove();
    },
    { once: true },
  );
  function go(next) {
    endPick();
    mode = next;
    detail = null;
    scroll = 0;
    body.scrollTop = 0;
    render();
  }
  async function show(id) {
    if (id) {
      list = false;
      center = selected = id;
      global = false;
      depth = 1;
      filters = {};
      type = isolation = "";
      mode = "graph";
      detail = null;
      review = null;
      resetView();
    }
    desk.append(notice, editor);
    if (!dialog.open) dialog.showModal();
    body.textContent = "正在读取笔记…";
    try {
      await refresh();
    } catch (e) {
      if (!signal.aborted) {
        body.textContent = "读取失败，请刷新重试";
        throw e;
      }
    }
  }
  const tabs = {
    library: "笔记库",
    graph: "知识图谱",
    review: "回顾",
    manage: "标签与关系类型",
  };
  for (const [key, label] of Object.entries(tabs))
    button(nav, label, () => go(key)).dataset.mode = key;
  button(nav, "＋ 新建笔记", () => open(change("note")));
  button(nav, "AI 解读", () => analyze({ page: "library" }));
  button(nav, "分析历史", () => analyze({ page: "history" }));
  button(nav, "刷新", refresh);
  button(nav, "返回阅读", hide);
  const mobile = el("div", dialog);
  mobile.className = "dock";
  for (const [label, fn] of [
    ["Read", hide],
    ["Reflect", () => go("review")],
    ["Connect", () => go("graph")],
    ["随手记", () => quick()],
  ])
    button(mobile, label, fn);
  async function quick() {
    if (!visible()) {
      mode = "library";
      detail = null;
      show().catch((e) => {
        if (!signal.aborted) notice.textContent = t(e.message);
      });
    }
    if (signal.aborted) return;
    let newest;
    try {
      newest = resume().find((d) => !d.payload.id && !d.payload.source);
    } catch {}
    if (newest && confirm(t("恢复上次未提交的随手记？")))
      open(newest.payload, newest);
    else open(change("note"));
    const field = editor.querySelector("textarea");
    field?.focus();
    field?.scrollIntoView({ block: "nearest" });
  }
  function row(parent, cls = "k-row") {
    const r = el("div", parent);
    r.className = cls;
    return r;
  }
  function select(parent, label, value, choices, update) {
    const s = el("select", parent);
    s.setAttribute("aria-label", label);
    for (const [id, text] of choices) {
      const opt = new Option(text, id);
      if (
        (label === "来源" && id && id !== "free") ||
        label === "中心笔记" ||
        String(id).length === 36
      )
        opt.dataset.private = "";
      s.add(opt);
    }
    s.value = value;
    s.onchange = () => {
      update(s.value);
      render();
    };
    return s;
  }
  function toggle(parent, label, value, fn) {
    const b = button(parent, label, fn);
    b.setAttribute("aria-pressed", !!value);
    return b;
  }
  function filterBar(data) {
    const bar = row(body);
    const update = (key, value) => {
      filters[key] = value;
      review = null;
      limit = 60;
      body.scrollTop = 0;
    };
    const q = el("input", bar);
    q.type = "search";
    q.placeholder = "搜索标题、正文、摘录或标签";
    q.value = filters.query ?? "";
    q.oninput = (e) => {
      if (e.isComposing) return;
      const pos = q.selectionStart;
      update("query", q.value);
      render();
      const next = body.querySelector("input");
      if (!next) return;
      next.focus();
      next.setSelectionRange(pos, pos);
    };
    const sources = new Map(
      data.notes.flatMap((n) =>
        n.references.map((r) => [r.documentId, r.source]),
      ),
    );
    select(
      bar,
      "来源",
      filters.source ?? "",
      [["", "全部来源"], ["free", "自由笔记"], ...sources],
      (v) => update("source", v),
    );
    for (const [key, label] of [
      ["favorite", "★ 收藏"],
      ["untagged", "未分类"],
    ])
      toggle(bar, label, filters[key], () => {
        update(key, !filters[key]);
        render();
      });
    if (mode === "library")
      select(
        bar,
        "时间排序",
        filters.sort ?? "updated",
        [
          ["updated", "修改 · 最新"],
          ["updatedAsc", "修改 · 最早"],
          ["created", "创建 · 最新"],
          ["createdAsc", "创建 · 最早"],
        ],
        (v) => update("sort", v),
      );
    button(bar, "清除筛选", () => {
      filters = {};
      type = isolation = "";
      review = null;
      limit = 60;
      render();
    });
    if (data.tags.length) {
      const tags = row(body);
      toggle(
        tags,
        filters.any ? "匹配任一标签" : "匹配全部标签",
        filters.any,
        () => {
          update("any", !filters.any);
          render();
        },
      );
      for (const t of data.tags) {
        const has = filters.tags?.includes(t.id);
        const b = toggle(tags, "# " + t.name, has, () => {
          update(
            "tags",
            has
              ? filters.tags.filter((id) => id !== t.id)
              : [...(filters.tags ?? []), t.id],
          );
          render();
        });
        b.style.borderBottomColor = t.color;
      }
    }
  }
  function inspect(id) {
    if (pickNote) return pickNote(id);
    scroll = body.scrollTop;
    detail = id;
    render();
    body.scrollTop = 0;
  }
  function summary(parent, n) {
    const card = row(parent, "k-summary");
    button(card, title(n), () => inspect(n.id)).className = "k-title";
    el(
      "small",
      card,
      (n.favorite ? "★  " : "") +
        new Date(n.updated).toLocaleString() +
        " · " +
        n.tags.map((id) => "#" + tags.get(id)).join(" "),
    );
    el(
      "p",
      card,
      n.body.slice(0, 140) ||
        n.references[0]?.anchor.quoteSnapshot.slice(0, 140),
    );
    el(
      "small",
      card,
      n.references.map((r) => r.source).join(" · ") || "自由笔记",
    );
    return card;
  }
  let notes, tags, types;
  function edgeName(e) {
    const type = types.get(e.typeId);
    return type?.system ? t(type.name) : (type?.name ?? t("关系"));
  }
  function edgeText(e) {
    return (
      title(notes.get(e.fromNoteId)) +
      " " +
      (e.direction === "both" ? "↔" : "→") +
      " " +
      edgeName(e) +
      " " +
      (e.direction === "both" ? "↔" : "→") +
      " " +
      title(notes.get(e.toNoteId))
    );
  }
  function editEdge(n, e) {
    const next = (read().index ?? read().notes).find((v) => v.id !== n.id);
    if (!next) {
      notice.textContent = t("请先创建另一条笔记");
      return;
    }
    open(
      change("relation", e, "save", {
        fromNoteId: e?.fromNoteId ?? n.id,
        toNoteId: e?.toNoteId ?? next.id,
        typeId: e?.typeId ?? "similar",
        explanation: e?.explanation ?? "",
      }),
    );
  }
  function edgeRow(parent, e) {
    const r = row(parent, "k-edge");
    el("strong", r, edgeText(e));
    if (e.explanation) el("p", r, e.explanation);
    button(r, "编辑关系", () => editEdge(notes.get(e.fromNoteId), e));
    button(r, t("查看 AI 来源"), () =>
      analyze({ page: "provenance", asset: { kind: "relation", id: e.id } }),
    );
    remove(r, "relation", e);
  }
  function manage(data) {
    for (const kind of ["tag", "relationType"]) {
      const tag = kind === "tag";
      el("h3", body, tag ? "笔记标签" : "关系类型");
      const edit = (t) =>
        open(
          change(
            kind,
            t,
            "save",
            tag
              ? { name: t?.name, color: t?.color ?? "#b95176" }
              : {
                  name: t?.name,
                  direction: t?.direction ?? "single",
                  description: t?.description,
                  archived: !!t?.archived,
                },
          ),
        );
      button(body, tag ? "新建标签" : "新建关系类型", () => edit());
      for (const item of tag ? data.tags : data.relationTypes) {
        const r = row(body);
        el(
          "strong",
          r,
          item.name +
            (tag
              ? ""
              : (item.direction === "both" ? " ↔ " : " → ") +
                (item.en ?? "") +
                (item.archived ? t(" · 已归档") : "")),
        );
        if (item.description) el("span", r, item.description);
        if (!item.system) {
          button(r, "编辑", () => edit(item));
          remove(r, kind, item);
        }
      }
    }
  }
  function graph(data, filtered) {
    const bar = row(body);
    const local = () => {
      global = false;
      depth = 1;
      resetView();
      render();
    };
    toggle(bar, "局部", !global, local);
    toggle(bar, "全局", global, () => {
      global = true;
      resetView();
      render();
    });
    toggle(bar, list ? "切换图谱" : "关系列表", list, () => {
      list = !list;
      render();
    });
    if (!filtered.some((n) => n.id === center)) center = filtered[0]?.id;
    if (!global && center) {
      select(
        bar,
        "中心笔记",
        center,
        filtered.map((n) => [n.id, title(n)]),
        (id) => {
          center = selected = id;
          depth = 1;
          resetView();
        },
      );
      button(bar, "展开一层", () => {
        depth++;
        render();
      });
      button(bar, "折叠", () => {
        depth = Math.max(1, depth - 1);
        render();
      });
      button(bar, "回到中心", () => {
        selected = center;
        edgeId = null;
        local();
      });
    }
    select(
      bar,
      t("筛选关系"),
      type,
      [["", "全部关系"], ...data.relationTypes.map((t) => [t.id, t.name])],
      (v) => (type = v),
    );
    select(
      bar,
      "孤立节点",
      isolation,
      [
        ["", "全部节点"],
        ["hide", "隐藏孤立"],
        ["only", "仅孤立"],
      ],
      (v) => (isolation = v),
    );
    const model = project(filtered, data.relations, {
      global,
      center,
      type,
      depth,
      isolation,
    });
    const { nodes, edges } = model;
    el(
      "small",
      body,
      nodes.length +
        " 条笔记 · " +
        edges.length +
        " 条关系" +
        (global ? "" : " · " + depth + " 跳"),
    );
    if (!nodes.length)
      return el("p", body, "没有匹配的笔记，请清除筛选或新建笔记。");
    if (!nodes.some((n) => n.id === selected)) selected = nodes[0].id;
    const layout = row(body, "k-layout"),
      stage = row(layout, "k-stage"),
      side = row(layout, "k-side");
    const choose = (id) => {
      selected = id;
      edgeId = null;
      render();
    };
    const large = nodes.length > 40 || edges.length > 80;
    if (list || large) {
      if (large)
        el(
          "p",
          stage,
          "当前范围较大，已使用分页列表。缩小筛选范围可查看图谱。",
        );
      for (const n of nodes.slice(0, limit))
        toggle(stage, title(n), selected === n.id, () => choose(n.id));
      for (const e of edges.slice(0, limit)) edgeRow(stage, e);
      if (limit < Math.max(nodes.length, edges.length))
        button(stage, "加载更多", () => {
          limit += 60;
          render();
        });
    } else {
      const tools = row(stage);
      for (const [name, factor] of [
        ["放大", 1.3],
        ["缩小", 1 / 1.3],
      ])
        button(tools, name, () => {
          view.zoom = Math.min(3, Math.max(0.1, view.zoom * factor));
          render();
        });
      button(tools, "恢复视图", () => {
        resetView();
        render();
      });
      drawMap(stage, model, {
        title,
        select: choose,
        selected,
        center: global ? nodes[0].id : center,
        edgeLabel: edgeName,
        inspect: (e) => {
          edgeId = e.id;
          selected = e.fromNoteId;
          render();
        },
        view,
      });
    }
    const n = notes.get(selected);
    summary(side, n);
    button(side, "打开笔记", () => inspect(selected));
    button(side, "以此为中心", () => {
      center = selected;
      local();
    });
    button(side, "新建关系", () => editEdge(n));
    const related = edges.filter((e) =>
      [e.fromNoteId, e.toNoteId].includes(selected),
    );
    if (!related.length) el("p", side, "当前范围内暂无关联");
    if (!list && !large)
      for (const e of related.sort(
        (a, b) => Number(b.id === edgeId) - Number(a.id === edgeId),
      ))
        edgeRow(side, e);
  }
  function cards(filtered) {
    const top = row(body);
    select(
      top,
      "回顾顺序",
      random ? "random" : order,
      [
        ["created", "最新优先"],
        ["createdAsc", "最早优先"],
        ["random", "随机回顾"],
      ],
      (v) => {
        random = v === "random";
        if (!random) order = v;
        review = null;
      },
    );
    button(top, random ? "重新打乱" : "新一轮", () => {
      review = null;
      render();
    });
    const key = JSON.stringify([
      filters.tags ?? [],
      filters.source ?? "",
      !!filters.favorite,
      !!filters.untagged,
      !!filters.any,
      filters.query ?? "",
      random,
      order,
    ]);
    if (saved?.key === key) review = saved;
    saved = null;
    if (roundKey && roundKey !== key) review = null;
    roundKey = key;
    review = reconcileRound(review, filtered, random ? Math.random : null);
    if (!rememberRound(owner, review, key))
      notice.textContent = t("本机存储不可用");
    const { ids } = review;
    if (!ids.length)
      return el("p", body, "本轮暂无笔记，请清除筛选或开始新一轮。");
    const round = review;
    const stack = row(body, "k-stack");
    const sheets = new Map(),
      pending = new Set();
    const at = (step) => neighbor(round.index, step, ids.length);
    const current = () => sheets.get(round.index);
    const live = () => stack.isConnected && !signal.aborted && review === round;
    const status = el("span", top);
    status.className = "k-announcement";
    status.setAttribute("role", "status");
    const count = (i) =>
      "Nº " +
      String(i + 1).padStart(2, "0") +
      " / " +
      ids.length +
      (i === ids.length - 1 && ids.length > 1 ? " · " + t("本轮末尾") : "");
    function createSheet(i, n) {
      const card = row(stack, "k-card");
      card.tabIndex = 0;
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", t("按住纸张拖动或使用左右方向键"));
      el("small", card, count(i));
      if (n.title) el("h2", card, n.title).dataset.private = "";
      const content = row(card, "k-content");
      content.dataset.private = "";
      if (n.body.trim()) content.innerHTML = noteMarkdown(n.body);
      else content.textContent = n.references[0]?.anchor.quoteSnapshot ?? "";
      content.tabIndex = 0;
      const actions = row(card);
      button(actions, "查看详情", () => inspect(n.id));
      button(actions, "分享", () => share(n, read().tags, signal));
      sheets.set(i, card);
      card.inert = i !== round.index;
      if (!card.inert) {
        status.textContent = count(i);
        if (
          document.activeElement === document.body ||
          document.activeElement === dialog
        )
          card.focus({ preventScroll: true });
      }
    }
    const windowIndices = () => new Set([round.index, at(1), at(-1)]);
    async function preload(i) {
      if (sheets.has(i) || pending.has(i)) return;
      pending.add(i);
      try {
        const id = ids[i];
        const n =
          full?.id === id && full.revision === notes.get(id)?.revision
            ? full
            : (await api("/v2/notes/" + id)).notes[0];
        if (!live() || !windowIndices().has(i)) return;
        if (n?.revision !== notes.get(id)?.revision) return refresh();
        createSheet(i, n);
      } catch (e) {
        if (live()) notice.textContent = t(e.message);
      } finally {
        pending.delete(i);
      }
    }
    function sync() {
      const wanted = windowIndices();
      for (const [i, card] of sheets) {
        if (!wanted.has(i)) {
          card.remove();
          sheets.delete(i);
        }
      }
      for (const i of wanted) void preload(i);
    }
    function adjacent(step) {
      if (ids.length < 2) return;
      const i = at(step);
      if (!sheets.has(i)) void preload(i);
      return sheets.get(i);
    }
    function commit(step, next) {
      if (!live()) return;
      const old = current(),
        focus = old.contains(document.activeElement);
      old.inert = true;
      old.querySelector(".k-content").scrollTop = 0;
      round.index = at(step);
      next.inert = false;
      status.textContent = count(round.index);
      if (focus) next.focus({ preventScroll: true });
      if (!rememberRound(owner, round, key))
        notice.textContent = t("本机存储不可用");
      sync();
    }
    sync();
    const flip = paper(stack, current, adjacent, commit, () =>
      inspect(ids[round.index]),
    );
    if (ids.length > 1) {
      const alt = el("details", top);
      el("summary", alt, t("辅助翻页"));
      button(alt, "上一张", () => flip(-1));
      button(alt, "下一张", () => flip(1));
    }
  }
  const needsGraph = () =>
    visible() && !!(detail || mode === "graph" || mode === "manage");
  function requiresIndex(size) {
    return (
      mode !== "library" ||
      !!detail ||
      limit > size ||
      !!filters.query ||
      !!filters.source ||
      !!filters.tags?.length ||
      !!filters.untagged ||
      !!filters.favorite ||
      !!(filters.sort && filters.sort !== "updated")
    );
  }
  function render() {
    if (!visible()) return;
    dialog.dataset.mode = detail ? "detail" : mode;
    const current = read();
    if (!current.index) return;
    const data = { ...current, notes: current.index };
    if (current !== queryKey?.current || queryKey.term !== filters.query) {
      clearTimeout(queryTimer);
      queryIds = null;
      const key = (queryKey = { current, term: filters.query });
      if (filters.query?.trim())
        queryTimer = setTimeout(async () => {
          try {
            const ids = await api("/v2/notes/search", {
              method: "POST",
              body: { query: key.term.trim() },
            });
            if (!signal.aborted && queryKey === key && visible()) {
              queryIds = new Set(ids);
              const input = body.querySelector("input[type=search]"),
                pos =
                  input === document.activeElement
                    ? input.selectionStart
                    : null;
              render();
              const next = body.querySelector("input[type=search]");
              if (next && pos !== null) {
                next.focus();
                next.setSelectionRange(pos, pos);
              }
            }
          } catch (e) {
            if (!signal.aborted && queryKey === key && visible())
              notice.textContent = t(e.message);
          }
        }, 220);
    }
    if (
      (needsGraph() && !data.relations) ||
      (current.moreNotes && requiresIndex(current.index.length))
    ) {
      const typing = body.querySelector("input[type=search]");
      const restoreFocus = typing && document.activeElement === typing;
      if (!restoreFocus) body.textContent = t("正在读取笔记…");
      refresh()
        .then(() => {
          if (!signal.aborted && restoreFocus && visible() && filters.query) {
            const q = body.querySelector("input[type=search]");
            q?.focus();
            q?.setSelectionRange(q.value.length, q.value.length);
          }
        })
        .catch((e) => {
          if (!signal.aborted)
            body.textContent = "读取失败，请刷新重试 · " + t(e.message);
        });
      return;
    }
    notes = new Map(data.notes.map((n) => [n.id, n]));
    tags = new Map(data.tags.map((t) => [t.id, t.name]));
    types = new Map((data.relationTypes ?? []).map((t) => [t.id, t]));
    if (review && !current.moreNotes) review = prune(review, notes);
    if (
      filters.source &&
      filters.source !== "free" &&
      !data.notes.some((n) =>
        n.references.some((r) => r.documentId === filters.source),
      )
    )
      filters.source = "";
    filters.tags = filters.tags?.filter((id) => tags.has(id));
    if (!types.has(type)) type = "";
    body.replaceChildren();
    for (const b of nav.querySelectorAll("[data-mode]"))
      b.setAttribute("aria-pressed", b.dataset.mode === mode);
    if (data.next && (detail || mode === "graph")) {
      button(
        body,
        t("继续加载关系") + " · " + data.relations.length,
        async () => {
          const target = read();
          const batch = await api(
            "/v2/relations?after=" + encodeURIComponent(target.next),
          );
          if (target !== read() || signal.aborted) return;
          target.relations.push(...batch.relations);
          target.next = batch.next;
          render();
        },
      );
      el("small", body, t("仅显示已加载的关系，加载完成后可筛选孤立节点"));
      isolation = "";
    }
    if (detail && notes.has(detail)) {
      const n = loadNote(detail);
      if (!n) {
        body.textContent = t("正在读取笔记…");
        return;
      }
      button(body, "← 返回", () => {
        detail = null;
        render();
        body.scrollTop = scroll;
      });
      button(body, "局部图谱", () => {
        center = selected = n.id;
        global = false;
        depth = 1;
        filters = {};
        review = null;
        type = isolation = "";
        resetView();
        go("graph");
      });
      button(body, "新建关系", () => editEdge(n));
      noteCard(body, n);
      for (const e of data.relations)
        if (
          [e.fromNoteId, e.toNoteId].includes(n.id) &&
          notes.has(e.fromNoteId) &&
          notes.has(e.toNoteId)
        )
          edgeRow(body, e);
      return;
    }
    detail = null;
    el(
      "h2",
      body,
      {
        library: "Reflect / 我的笔记",
        graph: "Connect / 知识图谱",
        review: "Reflect / 回顾",
        manage: "组织与管理",
      }[mode],
    );
    if (!pickNote && mode !== "manage") {
      const entry = button(body.querySelector("h2"), t("AI 解读"), () =>
        analyze({ page: "library" }),
      );
      entry.className = "ai-phone-entry";
    }
    if (mode === "manage") return manage(data);
    filterBar(data);
    if (mode === "review" && matchMedia("(max-width:760px)").matches) {
      const fields = body.querySelectorAll(":scope > .k-row");
      const filtersPanel = el("details", body);
      el("summary", filtersPanel, t("筛选与搜索"));
      filtersPanel.append(...fields);
      filtersPanel.open = !!filters.query;
    }
    const scope = queryIds
      ? { ...data, notes: data.notes.filter((n) => queryIds.has(n.id)) }
      : data;
    const filtered = searchNotes(scope, {
      ...filters,
      query: queryIds ? "" : filters.query,
      sort: mode === "review" ? order : filters.sort,
    });
    if (pickNote) el("h3", body, t("选择要追加的笔记"));
    if (mode === "graph") return graph(data, filtered);
    if (mode === "review" && filters.query?.trim() && !queryIds) return;
    if (mode === "review") return cards(filtered);
    el(
      "small",
      body,
      "共 " + (current.moreNotes ? current.count : filtered.length) + " 条笔记",
    );
    if (!filtered.length) el("p", body, "暂无匹配笔记，试试清除筛选。");
    for (const n of filtered.slice(0, limit)) summary(body, n);
    if (filtered.length > limit || current.moreNotes)
      button(body, "加载更多", () => {
        limit += 60;
        render();
      });
  }
  async function enter(next, id) {
    endPick();
    detail = id;
    mode = next;
    if (next === "review" && saved) {
      try {
        const [tags, source, favorite, untagged, any, query, shuffle, sort] =
          JSON.parse(saved.key);
        filters = { tags, source, favorite, untagged, any, query };
        random = shuffle;
        order = sort;
      } catch {
        saved = null;
      }
    }
    await show();
  }
  return {
    show,
    hide,
    visible,
    render,
    needsGraph,
    requiresIndex,
    enter,
    quick,
    async pick(source, fn) {
      previousFilters = filters;
      filters = {};
      mode = "library";
      detail = null;
      pickNote = fn;
      await show();
      if (visible()) body.querySelector("input")?.focus();
    },
  };
}
