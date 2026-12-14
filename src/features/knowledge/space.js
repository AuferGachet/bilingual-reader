import "./space.css";
import { searchNotes, project, reviewSequence, prune } from "./query.js";
import { drawMap } from "./map.js";

export function knowledgeSpace({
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
  document.querySelector("#library-open").after(trigger);
  const dialog = el("dialog", document.body);
  dialog.className = "knowledge study-panel";
  dialog.setAttribute("aria-label", "个人知识空间");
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
  const view = { x: 0, y: 0, zoom: 1 };
  const resetView = () => Object.assign(view, { x: 0, y: 0, zoom: 1 });
  const visible = () => dialog.open;
  function hide() {
    if (!visible()) return;
    dialog.close();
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
    dialog.showModal();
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
  button(nav, "刷新", refresh);
  button(nav, "返回阅读", hide);
  function row(parent, cls = "k-row") {
    const r = el("div", parent);
    r.className = cls;
    return r;
  }
  function select(parent, label, value, choices, update) {
    const s = el("select", parent);
    s.setAttribute("aria-label", label);
    for (const [id, text] of choices) s.add(new Option(text, id));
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
    return types.get(e.typeId)?.name ?? "关系";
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
    const next = read().notes.find((v) => v.id !== n.id);
    if (!next) {
      notice.textContent = "请先创建另一条笔记";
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
      for (const t of tag ? data.tags : data.relationTypes) {
        const r = row(body);
        el(
          "strong",
          r,
          t.name +
            (tag
              ? ""
              : (t.direction === "both" ? " ↔ " : " → ") +
                (t.en ?? "") +
                (t.archived ? " · 已归档" : "")),
        );
        if (t.description) el("span", r, t.description);
        if (!t.system) {
          button(r, "编辑", () => edit(t));
          remove(r, kind, t);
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
      "筛选关系",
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
    review ??= reviewSequence(filtered, random ? Math.random : null);
    const { ids, index } = review;
    if (!ids.length)
      return el("p", body, "本轮暂无笔记，请清除筛选或开始新一轮。");
    const card = row(body, "k-card");
    card.tabIndex = 0;
    el(
      "small",
      card,
      index +
        1 +
        " / " +
        ids.length +
        " · 拖动卡片或使用左右方向键" +
        (index === ids.length - 1 ? " · 本轮末尾" : ""),
    );
    const n = notes.get(ids[index]);
    el("h2", card, title(n));
    el("p", card, n.body || n.references[0]?.anchor.quoteSnapshot);
    button(card, "查看详情", () => inspect(n.id));
    const flip = (step) => {
      review.index = Math.max(0, Math.min(ids.length - 1, index + step));
      render();
      body.querySelector(".k-card")?.focus();
    };
    card.onkeydown = (e) => {
      if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
        e.preventDefault();
        flip(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    card.onpointerdown = (e) => {
      if (e.target.closest("button")) return;
      card.setPointerCapture(e.pointerId);
      const start = e.clientX;
      card.onpointerup = (p) => {
        if (Math.abs(p.clientX - start) > 45) flip(p.clientX < start ? 1 : -1);
      };
    };
  }
  const needsGraph = () =>
    visible() && !!(detail || mode === "graph" || mode === "manage");
  function render() {
    if (!visible()) return;
    const data = read();
    if (needsGraph() && !data.relations) {
      body.textContent = "正在读取知识关系…";
      refresh().catch((e) => {
        if (!signal.aborted)
          body.textContent = "读取失败，请刷新重试 · " + e.message;
      });
      return;
    }
    notes = new Map(data.notes.map((n) => [n.id, n]));
    tags = new Map(data.tags.map((t) => [t.id, t.name]));
    types = new Map((data.relationTypes ?? []).map((t) => [t.id, t]));
    if (review) review = prune(review, notes);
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
    if (detail && notes.has(detail)) {
      const n = notes.get(detail);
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
    if (mode === "manage") return manage(data);
    filterBar(data);
    const filtered = searchNotes(
      data,
      mode === "review" ? { ...filters, sort: order } : filters,
    );
    if (mode === "graph") return graph(data, filtered);
    if (mode === "review") return cards(filtered);
    el("small", body, "共 " + filtered.length + " 条笔记");
    if (!filtered.length) el("p", body, "暂无匹配笔记，试试清除筛选。");
    for (const n of filtered.slice(0, limit)) summary(body, n);
    if (filtered.length > limit)
      button(body, "加载更多", () => {
        limit += 60;
        render();
      });
  }
  return { show, hide, render, needsGraph };
}
