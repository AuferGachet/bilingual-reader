import { t, localize, resetLanguage } from "./locale.js";
const $ = (s) => document.querySelector(s);
export function workspace({
  signal,
  study,
  safety,
  showLibrary,
  fitPDF,
  resumeDocument,
  resumeTitle,
  status,
}) {
  const root = document.documentElement,
    body = document.body;
  root.classList.add("rrc");
  const created = [];
  function el(tag, parent, text, cls) {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    parent.append(e);
    if (!parent.classList.contains("desk") && !parent.closest(".desk"))
      created.push(e);
    return e;
  }
  function btn(parent, label, fn, cls) {
    const b = el("button", parent, label, cls);
    b.type = "button";
    b.onclick = async () => {
      try {
        await fn();
      } catch (e) {
        if (!signal.aborted) status(e.message);
      }
    };
    return b;
  }
  const header = $("header"),
    brand = $(".brand"),
    nav = el("div", header, null, "spaces");
  brand.after(nav);
  const initial = brand.innerHTML;
  brand.textContent = "rrc.";
  const desk = el("section", body, null, "desk");
  desk.hidden = true;
  let pendingTitle;
  function showDesk() {
    study.hide();
    desk.hidden = false;
    desk.replaceChildren();
    $("main").inert = true;
    el("small", desk, "01    /    YOUR PRIVATE DESK");
    el("h1", desk, "Read. Reflect. Connect.");
    const resume = el("article", desk);
    el("small", resume, t("继续阅读"));
    const name = el("h2", resume, $("#title").textContent);
    if (!name.textContent)
      (pendingTitle ??= resumeTitle().finally(() => {
        pendingTitle = null;
      }))
        .then((title) => {
          if (!signal.aborted && name.isConnected) name.textContent = title;
        })
        .catch(() => {});
    btn(resume, t("打开工作台") + "   ↗", read);
    btn(resume, t("我的文档库"), () => showLibrary());
    const recent = el("article", desk);
    el("small", recent, t("最近笔记"));
    for (const n of study.recent())
      btn(
        recent,
        n.title ||
          n.body.slice(0, 70) ||
          n.references[0]?.anchor.quoteSnapshot.slice(0, 70),
        () => {
          dismiss();
          study.enter("library", n.id);
        },
        "private-title",
      );
    btn(recent, t("随手记") + "   ＋", quick);
  }
  function read() {
    dismiss();
    return resumeDocument();
  }
  function dismiss() {
    desk.hidden = true;
    $("main").inert = false;
    study.hide();
  }
  function enter(mode) {
    dismiss();
    return study.enter(mode);
  }
  function quick() {
    dismiss();
    return study.quick();
  }
  brand.onclick = (e) => {
    e.preventDefault();
    showDesk();
  };
  const mobile = matchMedia("(max-width: 760px)");
  const dock = el("div", body, null, "dock");
  for (const container of [nav, dock]) {
    btn(container, "Read", read);
    btn(container, "Reflect", () =>
      enter(mobile.matches ? "review" : "library"),
    );
    btn(container, "Connect", () => enter("graph"));
    btn(container, "随手记", quick);
  }
  const actions = $(".header-actions");
  const toggle = btn(actions, "◐", () =>
    safety.save({ theme: root.dataset.theme === "dark" ? "light" : "dark" }),
  );
  toggle.setAttribute("aria-label", "切换主题");
  btn(actions, "中 / EN", () =>
    safety.save({ language: root.lang === "en" ? "zh-CN" : "en" }).then(() => {
      if (!desk.hidden && !signal.aborted) showDesk();
    }),
  );
  btn(actions, "设置", async () => {
    showLibrary();
    await safety.showSettings();
  });
  const bar = $(".view-controls"),
    columns = $(".columns"),
    panes = [...columns.children];
  const switches = el("div", $("main"), null, "pane-switch");
  bar.before(switches);
  let active = 0;
  const keys = ["source", "translation", "notes"];
  const handles = [];
  function layout() {
    const v = safety.layout;
    let shown = keys.map((k) => v[k] !== false);
    if (!shown.some(Boolean)) shown[0] = true;
    if (mobile.matches) shown = keys.map((_, i) => active === i);
    const shares = [
      v.columns ?? 50,
      100 - (v.columns ?? 50),
      (100 * (v.notesWidth ?? 26)) / (100 - (v.notesWidth ?? 26)),
    ];
    panes.forEach((p, i) => {
      p.classList.toggle("off", !shown[i]);
      p.hidden = !shown[i];
      switches.children[i].setAttribute("aria-pressed", shown[i]);
    });
    columns.style.gridTemplateColumns = shares
      .filter((_, i) => shown[i])
      .map((x) => "minmax(0," + x + "fr)")
      .join(" ");
    handles.forEach(
      (h, i) => (h.hidden = !shown[i] || !shown.slice(i + 1).some(Boolean)),
    );
    $("#original").dispatchEvent(new Event("rrc-layout"));
    requestAnimationFrame(fitPDF);
  }
  function activate(i) {
    active = i;
    if (!mobile.matches && safety.layout[keys[i]] === false)
      safety.resize({ [keys[i]]: true });
    layout();
  }
  for (const [i, name] of ["原文", "译文", "笔记"].entries()) {
    btn(switches, name, () => {
      if (mobile.matches) return activate(i);
      const key = keys[i],
        on = safety.layout[key] !== false;
      if (on && !keys.some((k) => k !== key && safety.layout[k] !== false))
        return;
      safety.resize({ [key]: !on });
    });
    if (i === 2) continue;
    const h = el("div", panes[i], null, "splitter");
    handles.push(h);
    h.tabIndex = 0;
    h.setAttribute("role", "separator");
    h.setAttribute("aria-orientation", "vertical");
    h.setAttribute("aria-label", name);
    function resize(x) {
      const box = columns.getBoundingClientRect(),
        ratio = (x - box.left) / box.width;
      const first = i === 0 && !panes[1].hidden;
      const n = first
        ? (ratio * 100) /
          (panes[2].hidden ? 1 : 1 - (safety.layout.notesWidth ?? 26) / 100)
        : (1 - ratio) * 100;
      const value = Math.max(
        first ? 24 : 20,
        Math.min(first ? 76 : 52, Math.round(n)),
      );
      h.setAttribute("aria-valuenow", value);
      safety.resize({ [first ? "columns" : "notesWidth"]: value });
    }
    h.onpointerdown = (e) => {
      h.setPointerCapture(e.pointerId);
    };
    h.onpointermove = (e) => {
      if (h.hasPointerCapture(e.pointerId)) resize(e.clientX);
    };
    h.onkeydown = (e) => {
      if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        resize(
          h.getBoundingClientRect().left + (e.key === "ArrowLeft" ? -18 : 24),
        );
      }
    };
  }
  const zoom = el("select", switches, null, "zoom");
  for (const [id, label] of [
    ["1", "适宽"],
    ["page", "整页"],
    ["1.25", "125%"],
    ["1.5", "150%"],
    ["2", "200%"],
  ])
    zoom.add(new Option(label, id));
  zoom.onchange = () => {
    $("#original").dataset.zoom = zoom.value;
    fitPDF();
  };
  btn(switches, "专注", () => body.classList.toggle("focus"));
  btn(switches, "工具", () => body.classList.toggle("tools"));
  btn(bar, "我的 API", () => $("#settings").click(), "phone-tool");
  btn(bar, "导出双语", () => $("#export").click(), "phone-tool");
  btn(bar, "AI 解读", () => study.analyze());
  const append = btn(bar, "追加到笔记", () => study.appendSelection());
  $("#quote-note").after(append);
  header.addEventListener(
    "click",
    (e) => {
      if (e.target.closest(".notes-trigger")) {
        $("main").inert = false;
        desk.hidden = true;
      }
    },
    { signal },
  );
  document.addEventListener("rrc-open-document", dismiss, { signal });
  $("#file").addEventListener("change", dismiss, { signal });
  document.addEventListener(
    "rrc-show-library",
    () => {
      dismiss();
      showLibrary();
    },
    { signal },
  );
  document.addEventListener("rrc-selected", () => body.classList.add("tools"), {
    signal,
  });
  document.addEventListener("rrc-device", layout, { signal });
  mobile.addEventListener("change", layout, { signal });
  document.addEventListener("rrc-edit", () => activate(2), { signal });
  document.addEventListener("rrc-read", () => activate(0), { signal });
  const viewport = window.visualViewport;
  function height() {
    root.style.setProperty("--vv", (viewport?.height ?? innerHeight) + "px");
    root.style.setProperty("--offset", (viewport?.offsetTop ?? 0) + "px");
  }
  viewport?.addEventListener("resize", height, { signal });
  viewport?.addEventListener("scroll", height, { signal });
  height();
  zoom.hidden = true;
  document.addEventListener(
    "rrc-ready",
    () => {
      desk.hidden = true;
      $("main").inert = false;
      zoom.hidden = !$("#original").classList.contains("pdf");
      layout();
    },
    { signal },
  );
  localize(signal);
  layout();
  signal.addEventListener(
    "abort",
    () => {
      $("main").inert = false;
      resetLanguage();
      brand.innerHTML = initial;
      brand.onclick = null;
      root.classList.remove("rrc");
      body.classList.remove("focus", "tools");
      columns.style.gridTemplateColumns = "";
      for (const pane of panes) {
        pane.hidden = false;
        pane.classList.remove("off");
      }
      for (const e of created) e.remove();
    },
    { once: true },
  );
  return async function start() {
    const home = safety.home ?? "auto";
    if (["last", "example"].includes(home)) {
      document.documentElement.removeAttribute("data-starting");
      return read();
    }
    await safety.ready;
    if (signal.aborted) return;
    if (home === "auto" ? mobile.matches : home === "review")
      return enter("review");
    if (["library", "graph"].includes(home)) return enter(home);
    showDesk();
    study.ready.then(() => {
      if (!signal.aborted && !desk.hidden) showDesk();
    });
  };
}
