import { lookupLimit } from "../quick-translation.js";
import { t } from "./locale.js";

export function menuPosition(rect, size, viewport) {
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
  const x = viewport.left + 8,
    y = viewport.top + 8;
  const bottom = viewport.top + viewport.height - size.height - 8;
  const above = rect.top - size.height - 10;
  return {
    left: clamp(
      (rect.left + rect.right - size.width) / 2,
      x,
      viewport.left + viewport.width - size.width - 8,
    ),
    top: clamp(above >= y ? above : rect.bottom + 10, y, bottom),
  };
}

export function selectionMenu({
  left,
  signal,
  capture,
  lookup,
  preview,
  clearSelection,
  source,
  defaults,
  mark,
  actions,
  status,
}) {
  const box = document.createElement("div");
  box.className = "selection-menu";
  box.hidden = true;
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", t("选区操作"));
  const row = document.createElement("div"),
    message = document.createElement("div");
  message.setAttribute("role", "status");
  const panel = document.createElement("section"),
    toggle = document.createElement("button"),
    translation = document.createElement("div");
  panel.className = "lookup-panel";
  translation.setAttribute("aria-live", "polite");
  toggle.type = "button";
  panel.append(translation, toggle);
  row.className = "selection-actions";
  box.append(panel, row, message);
  let task, delay;
  function cancel() {
    clearTimeout(delay);
    task?.abort();
  }
  function showLookup() {
    cancel();
    task = new AbortController();
    const active = task.signal;
    const text = getSelection().toString().trim();
    const { exact, context, language } = preview(text);
    const eligible = text.length > 0 && text.length <= lookupLimit;
    const local = exact || (context ? t("对应句译文") + " · " + context : "");
    function display(value) {
      if (active.aborted) return;
      translation.textContent = value;
      toggle.textContent = t(lookup.enabled ? "关闭滑词翻译" : "开启滑词翻译");
      toggle.hidden = !eligible && !lookup.enabled;
      toggle.disabled = false;
      panel.hidden = !value && toggle.hidden;
      place();
    }
    display(local || (!eligible ? t("选区过长，请使用翻译选区") : ""));
    const error = (e) => {
      if (!active.aborted) display(t(e.message));
    };
    toggle.onclick = async () => {
      if (active.aborted) return;
      toggle.disabled = true;
      try {
        if (lookup.enabled) lookup.disable();
        else await lookup.enable(active);
        if (!active.aborted) showLookup();
      } catch (e) {
        error(e);
      }
    };
    if (!lookup.enabled || !eligible || exact) return;
    delay = setTimeout(async () => {
      display(local || t("正在查词…"));
      try {
        const result = await lookup.read(text, language, active);
        if (result) display(result);
      } catch (e) {
        error(e);
      }
    }, 250);
  }
  document.body.append(box);
  let timer,
    range,
    anchor,
    dragging = false,
    saving = false,
    attempt;
  function hide() {
    cancel();
    clearTimeout(timer);
    box.hidden = true;
    range = anchor = attempt = null;
  }
  function place() {
    if (!range || box.hidden) return;
    const view = window.visualViewport;
    const viewport = {
      left: view?.offsetLeft ?? 0,
      top: view?.offsetTop ?? 0,
      width: view?.width ?? innerWidth,
      height: view?.height ?? innerHeight,
    };
    const pane = left.getBoundingClientRect();
    const rect = [...range.getClientRects()].find(
      (r) =>
        r.width &&
        r.height &&
        r.bottom > Math.max(pane.top, viewport.top) &&
        r.top < Math.min(pane.bottom, viewport.top + viewport.height),
    );
    if (!rect) return hide();
    const { left: x, top: y } = menuPosition(
      rect,
      box.getBoundingClientRect(),
      viewport,
    );
    box.style.left = x + "px";
    box.style.top = y + "px";
  }
  function button(label, action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t(label);
    b.onclick = async () => {
      if (!anchor || saving || signal.aborted) return;
      try {
        await action();
      } catch (e) {
        if (signal.aborted) return;
        status(t(e.message));
        if (!box.hidden) {
          message.textContent = t(e.message);
          place();
        }
      }
    };
    row.append(b);
    return b;
  }
  async function quick(style) {
    const color = picker.value;
    if (!attempt || attempt.style !== style || attempt.color !== color)
      attempt = {
        style,
        color,
        source: anchor,
        operationId: crypto.randomUUID(),
      };
    const submitted = attempt;
    saving = true;
    box.setAttribute("aria-busy", "true");
    message.textContent = t("保存中…");
    try {
      const result = await mark(submitted);
      if (signal.aborted || submitted !== attempt) return;
      hide();
      getSelection()?.removeAllRanges();
      clearSelection();
      status(result);
    } finally {
      saving = false;
      box.removeAttribute("aria-busy");
    }
  }
  button("高亮", () => quick("highlight")).className = "mark-highlight";
  button("下划线", () => quick("solid")).className = "mark-solid";
  const label = document.createElement("label"),
    picker = document.createElement("input");
  picker.type = "color";
  picker.setAttribute("aria-label", t("颜色"));
  label.append(picker, t("颜色"));
  row.append(label);
  picker.oninput = () => box.style.setProperty("--mark-color", picker.value);
  for (const [name, action] of Object.entries(actions))
    button(name, () => {
      const selected = anchor;
      hide();
      return action(selected, picker.value);
    });
  button("×", hide).setAttribute("aria-label", t("关闭"));
  function show() {
    if (signal.aborted || dragging || saving) return;
    const picked = capture();
    if (!picked) return hide();
    range = picked.cloneRange();
    message.textContent = "";
    attempt = null;
    try {
      anchor = source();
    } catch (e) {
      anchor = null;
      message.textContent = t(e.message);
    }
    row.hidden = !anchor;
    picker.value = defaults.color;
    picker.oninput();
    box.hidden = false;
    showLookup();
  }
  function schedule() {
    clearTimeout(timer);
    if (dragging || saving || box.contains(document.activeElement)) return;
    const selection = getSelection();
    if (
      !selection?.rangeCount ||
      selection.isCollapsed ||
      !left.contains(selection.getRangeAt(0).commonAncestorContainer)
    )
      return hide();
    cancel();
    timer = setTimeout(show, 90);
  }
  box.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) e.preventDefault();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (box.contains(e.target)) return;
      hide();
      dragging = left.contains(e.target);
    },
    { signal, capture: true },
  );
  function release() {
    if (!dragging) return;
    dragging = false;
    schedule();
  }
  document.addEventListener("pointerup", release, { signal });
  document.addEventListener("pointercancel", release, { signal });
  document.addEventListener("selectionchange", schedule, { signal });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") hide();
      else if (e.altKey && e.key === "F10" && !box.hidden) {
        e.preventDefault();
        row.querySelector("button")?.focus();
      }
    },
    { signal },
  );
  left.addEventListener("scroll", place, { signal, passive: true });
  window.addEventListener("resize", place, { signal });
  window.visualViewport?.addEventListener("resize", place, { signal });
  signal.addEventListener(
    "abort",
    () => {
      hide();
      box.remove();
    },
    { once: true },
  );
}
