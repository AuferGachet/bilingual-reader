import { quickTranslation, lookupMessages } from "./quick-translation.js";
import { figureLabels, translationQueue } from "./pdf-figures.js";
import { translationFlow } from "./translation-flow.js";
import {
  OPENAI,
  resetDirect,
  setDirect,
  directInfo,
  browserCompletion,
} from "./browser-model.js";
import { modelChecks } from "./model-checks.js";
import { noteMarkdown } from "./experience/note-markdown.js";
import { safetyPanel } from "./safety.js";
import "./safety.css";
import { studyPanel } from "./study.js";
import "./study.css";
import { accountSession } from "./account-session.js";
import {
  mountReader,
  selectedAnchor,
  displayTranslation,
  bilingualMarkdown,
  parseFile,
  uniqueQuote,
  translationRequest,
} from "./versioned-reader.js";
import { hash } from "./snapshot.js";
import "./style.css";
import "./experience/editorial.css";
import { workspace } from "./experience/workspace.js";
import { t } from "./experience/locale.js";
import {
  flatText,
  textRange,
  selectedOffsets,
  lineAt,
  mappedRanges,
  rawRange,
  paint,
  revealRange,
} from "./precise-highlight.js";
import { demo, demoZh } from "./examples.js";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { originalCache, pdfWindow } from "./pdf-window.js";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { markdownSegments, pdfSegments, mappedScroll } from "./segments.js";
const cache = originalCache();
async function pdfEngine() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs;
}
let windowedPDF = null;
const $ = (s) => document.querySelector(s),
  left = $("#original"),
  right = $("#translated");
let startSpace = null,
  study = null,
  safety = null;
let isolated = false,
  readerSession = null,
  language = "zh-CN";
function detachReader() {
  figures.clear();
  windowedPDF = null;
  readerSession?.abort();
  readerSession = null;
  $("#quote-note").hidden = $("#annotate").hidden = false;
}
let user = null,
  currentDoc = null,
  notes = [],
  quoteDraft = null,
  editingNote = null,
  editorAnchor = null,
  libraryMode = "mine",
  libraryDocs = [];
let segments = [],
  pdfTask = null,
  controller = null,
  opening = null,
  busy = false,
  selected = [],
  activePane = left,
  config = { configured: false };
const safe = (s) =>
  DOMPurify.sanitize(s, {
    FORBID_TAGS: ["img", "iframe", "style", "form", "input", "video", "audio"],
    FORBID_ATTR: ["style"],
  });
const status = (s) => ($("#status").textContent = s);
let figures = new Map();
function block(segment, translation = false) {
  const e = document.createElement("article");
  e.className = "block";
  e.dataset.block = segment.id;
  if (translation) {
    const tag = document.createElement("small");
    tag.textContent = `${String(segments.indexOf(segment) + 1).padStart(2, "0")} / 对应段落`;
    e.append(tag);
    if (segment.partial) tag.textContent += " · " + t("选区译文");
    const content = document.createElement("div");
    content.className = "content";
    if (segment.sourceHash && segment.translation) {
      content.style.whiteSpace = "pre-wrap";
      content.textContent = translationFlow(segment, segment.translation);
    } else if (segment.translation)
      content.innerHTML = safe(marked.parse(segment.translation));
    else {
      content.textContent = figures.has(segment)
        ? segment.text
        : segment.stale
          ? "旧版译文已失效，请重新翻译。"
          : "等待翻译…";
      e.classList.add("pending");
    }
    e.append(content);
    for (const range of segment.otherRanges ?? []) {
      const detail = document.createElement("details"),
        summary = document.createElement("summary");
      summary.textContent = t("选区译文") + " · " + range.range.exact;
      detail.append(
        summary,
        document.createTextNode(translationFlow(segment, range.translation)),
      );
      e.append(detail);
    }
  } else if (segment.sourceHash) {
    if (segment.html) e.innerHTML = safe(segment.html.trim());
    if (!segment.html || (segment.reliable && e.textContent !== segment.text)) {
      e.style.whiteSpace = "pre-wrap";
      e.textContent = segment.text;
    }
  } else e.innerHTML = safe(segment.html || marked.parse(segment.text));
  return e;
}
function drawTranslations() {
  figures = figureLabels(segments);
  let details;
  right.replaceChildren();
  paint("reader-target", []);
  let page = 0;
  for (const s of segments) {
    if (s.page && s.page !== page) {
      page = s.page;
      const h = document.createElement("div");
      h.className = "page-divider";
      h.textContent = `PAGE ${page}`;
      right.append(h);
    }
    const group = figures.get(s);
    if (!group) right.append(block(s, true));
    else {
      if (group.labels[0] === s) {
        details = document.createElement("details");
        details.className = "block figure-labels";
        const summary = document.createElement("summary"),
          label = document.createElement("label"),
          include = document.createElement("input");
        summary.textContent =
          t("图内文字") +
          " · " +
          group.labels.length +
          " · " +
          t("全文翻译默认跳过");
        include.type = "checkbox";
        include.disabled = busy;
        include.onchange = () => {
          group.include = include.checked;
        };
        label.append(include, t("全文翻译时包含这组文字"));
        details.append(summary, label);
        right.append(details);
      }
      details.append(block(s, true));
    }
  }
}
function setBusy(value) {
  busy = value;
  right
    .querySelectorAll(".figure-labels input")
    .forEach((el) => (el.disabled = value));
  document
    .querySelectorAll(".view-controls button,.view-controls select")
    .forEach((el) => (el.disabled = value));
  $("#file").disabled = value;
  $("#translate").disabled = value;
  $("#stop").hidden = !value;
  $("#export").disabled = value;
  $("#pdf-example").disabled = value && !opening;
  $("#library-open").disabled = value && !opening;
  $("#account").disabled = value;
  $("#show-notes").disabled = value;
  $("#show-translation").disabled = value;
  $("#quote-note").disabled = value;
  $("#annotate").disabled = value;
}
let preciseSelection = [];
function highlight(ids, reveal = false) {
  selected = ids;
  renderPrecise(reveal);
}
function renderPrecise(reveal = false) {
  const sourceRanges = [],
    targetRanges = [];
  let missing = false;
  for (const item of preciseSelection) {
    const seg = segments.find((s) => s.id === item.id);
    if (!seg) continue;
    const source = flatText(left, item.id);
    sourceRanges.push(textRange(source, item.start, item.end));
    if (!seg.alignment?.length) {
      missing = true;
      continue;
    }
    for (const unit of mappedRanges(
      left,
      item.id,
      seg.text,
      seg.alignment,
      item.start,
      item.end,
    )) {
      const r = rawRange(
        right,
        item.id,
        seg.translation,
        unit.targetStart,
        unit.targetEnd,
      );
      if (r) {
        if (reveal) {
          const fold =
            r.startContainer.parentElement?.closest(".figure-labels");
          if (fold) fold.open = true;
        }
        targetRanges.push(r);
      }
    }
  }
  const supported = paint("reader-source", sourceRanges);
  paint("reader-target", targetRanges);
  if (reveal && targetRanges.length) {
    activePane = left;
    revealRange(right, targetRanges[0]);
  }
  if (missing)
    status(
      "原文已精确选中。此段旧译文还没有短句对应关系，点击「翻译／补齐对齐」可重新生成。",
    );
  else if (!supported) status("当前浏览器不支持精细高亮，请升级到新版浏览器。");
}
function captureSelection() {
  const selection = getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!left.contains(range.commonAncestorContainer)) return;
  preciseSelection = [];
  const visible = new Set(
    [...left.querySelectorAll("[data-block]")]
      .filter((el) => range.intersectsNode(el))
      .map((el) => el.dataset.block),
  );
  for (const seg of segments) {
    if (!visible.has(seg.id)) continue;
    const offsets = selectedOffsets(flatText(left, seg.id), range);
    if (offsets) preciseSelection.push({ id: seg.id, ...offsets });
  }
  highlight(
    preciseSelection.map((s) => s.id),
    true,
  );
  if (preciseSelection.length) {
    quoteDraft = {
      blockId: preciseSelection[0].id,
      quote: selection.toString().slice(0, 6000),
    };
    $("#selection-hint").textContent = "已选中原文行／文字 · 对应中文短句联动";
    return range;
  }
}
function legacySelection() {
  if (!study) captureSelection();
}
left.addEventListener("mouseup", legacySelection);
left.addEventListener("touchend", () => setTimeout(legacySelection, 80));
for (const pane of [left, right]) {
  pane.addEventListener("click", async (e) => {
    if (!getSelection()?.isCollapsed) return;
    const line = lineAt(pane, e);
    if (!line) return;
    const seg = segments.find((s) => s.id === line.id);
    if (!seg) return;
    if (pane === left) {
      preciseSelection = [{ id: line.id, start: line.start, end: line.end }];
      quoteDraft = {
        blockId: line.id,
        quote: line.flat.text.slice(line.start, line.end),
      };
      highlight([line.id], true);
    } else {
      if (!seg.alignment?.length) return;
      if (windowedPDF) {
        try {
          await windowedPDF.prepare({
            resolutionState: "exact",
            ranges: [{ segmentKey: seg.id }],
          });
        } catch {
          return;
        }
      }
      const reverse = seg.alignment.map((u) => ({
        sourceStart: u.targetStart,
        sourceEnd: u.targetEnd,
        targetStart: u.sourceStart,
        targetEnd: u.sourceEnd,
      }));
      const units = mappedRanges(
        right,
        line.id,
        seg.translation,
        reverse,
        line.start,
        line.end,
      );
      preciseSelection = units
        .map((u) => {
          const r = rawRange(
            left,
            line.id,
            seg.text,
            u.targetStart,
            u.targetEnd,
          );
          return r
            ? { id: line.id, ...selectedOffsets(flatText(left, line.id), r) }
            : null;
        })
        .filter(Boolean);
      highlight([line.id]);
      activePane = right;
      revealRange(
        left,
        preciseSelection.length
          ? textRange(
              flatText(left, line.id),
              preciseSelection[0].start,
              preciseSelection[0].end,
            )
          : null,
      );
    }
  });
  for (const evt of ["wheel", "touchstart", "pointerdown", "keydown"])
    pane.addEventListener(
      evt,
      () => {
        activePane = pane;
      },
      { passive: true },
    );
  pane.addEventListener(
    "scroll",
    () => {
      if (pane !== activePane || !$("#sync").checked) return;
      const target = pane === left ? right : left;
      const from = [],
        to = [];
      const top = (el, container) =>
        el.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop;
      const firstBlocks = (container) => {
        const result = new Map();
        for (const el of container.querySelectorAll("[data-block]"))
          if (!result.has(el.dataset.block)) {
            const folded = el.closest(".figure-labels:not([open])");
            if (!folded || el === folded.querySelector("[data-block]"))
              result.set(el.dataset.block, folded ?? el);
          }
        return result;
      };
      const source = firstBlocks(left),
        translated = firstBlocks(right);
      const pages = new Map(
        [...left.querySelectorAll(".pdf-page")].map((el) => [
          Number(el.dataset.page),
          el,
        ]),
      );
      let prior;
      for (const s of segments) {
        const block = source.get(s.id);
        const origin = block ?? (prior !== s.page ? pages.get(s.page) : null);
        prior = s.page;
        const other = translated.get(s.id);
        const [a, b] = pane === left ? [origin, other] : [other, origin];
        if (a && b) {
          from.push(top(a, pane));
          to.push(top(b, target));
        }
      }
      target.scrollTop = mappedScroll(
        pane.scrollTop,
        from,
        to,
        pane.scrollHeight - pane.clientHeight,
        target.scrollHeight - target.clientHeight,
      );
    },
    { passive: true },
  );
}
function showMarkdown(text, translations = []) {
  left.classList.remove("pdf");
  preciseSelection = [];
  paint("reader-source", []);
  paint("reader-target", []);
  segments = markdownSegments(text);
  segments.forEach((s, i) => {
    s.translation = translations[i] || (s.literal ? s.text : null);
  });
  left.replaceChildren(...segments.map((s) => block(s)));
  drawTranslations();
  left.scrollTop = right.scrollTop = 0;
}
showMarkdown(demo, demoZh);
$("#file").addEventListener("change", async (e) => {
  const account = sessionScope.signal;
  const file = e.target.files[0];
  e.target.value = "";
  if (!file || busy) return;
  if (!requireLogin()) return;
  if (!canLeave()) return;
  if (file.size > 30 * 1024 * 1024) {
    status(t("文件上限 30 MB"));
    return;
  }
  setBusy(true);
  detachReader();
  currentDoc = null;
  notes = [];
  quoteDraft = null;
  closeEditor();
  renderNotes();
  try {
    if (!isolated) await renderFile(file, file.name);
    account.throwIfAborted();
    const content = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    account.throwIfAborted();
    status(t("正在保存到你的文档库…"));
    if (isolated) {
      const snapshot = await parseFile(
        file,
        file.name,
        /\.pdf$/i.test(file.name) ? await pdfEngine() : null,
      );
      account.throwIfAborted();
      const result = await api("/v2/documents", {
        method: "POST",
        body: {
          operationId: crypto.randomUUID(),
          name: file.name,
          content,
          snapshot,
        },
      });
      await openVersion(result.id, file);
      return;
    }
    const result = await api("/documents", {
      method: "POST",
      body: {
        name: file.name,
        content,
        segments: segments.map(({ html, indices, translation, ...s }) => s),
      },
    });
    currentDoc = result.document;
    $("#meta").textContent = `我的文档 · ${segments.length} 段 · 已保存`;
    status(
      segments.length
        ? t("文档已保存到个人库，重新登录后仍可继续阅读。")
        : t("文档已保存，但未检测到文字层；扫描件暂不支持 OCR。"),
    );
  } catch (e) {
    if (account.aborted) return;
    status(t("上传未完成：") + t(e.message) + t("；当前内容未保存，请重试。"));
  } finally {
    if (!account.aborted) setBusy(false);
  }
});
async function renderFile(file, name) {
  const account = sessionScope.signal;
  if (pdfTask) {
    await pdfTask.destroy();
    account.throwIfAborted();
    pdfTask = null;
  }
  if (name.toLowerCase().endsWith(".pdf")) await openPDF(file);
  else {
    const text = await file.text();
    account.throwIfAborted();
    if (text.length > 400000) throw Error("Markdown 上限 40 万字符");
    showMarkdown(text);
  }
  account.throwIfAborted();
  $("#title").textContent = name;
  $("#progress").textContent = "段落对齐 · 双向联动";
}
async function openPDF(file, parse, position, account = sessionScope.signal) {
  const pdfjs = await pdfEngine();
  const data = new Uint8Array(await file.arrayBuffer());
  account.throwIfAborted();
  pdfTask = pdfjs.getDocument({ data, isEvalSupported: false });
  const pdf = await pdfTask.promise;
  account.throwIfAborted();
  if (pdf.numPages > 80) throw Error("当前支持最多 80 页，请拆分 PDF 后打开。");
  segments = [];
  preciseSelection = [];
  paint("reader-source", []);
  paint("reader-target", []);
  left.replaceChildren();
  right.replaceChildren();
  left.classList.add("pdf");

  async function draw({ page, viewport, inner, groups }, existing) {
    const canvas = document.createElement("canvas"),
      ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.height = viewport.height + "px";
    await page.render({
      canvasContext: canvas.getContext("2d"),
      viewport,
      transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0],
    }).promise;
    account.throwIfAborted();

    inner.prepend(canvas);
    if (inner.querySelector(".textLayer")) return;
    try {
      const content = existing ?? (await page.getTextContent());
      account.throwIfAborted();
      if (parse) {
        // Reuse stored groups and offsets. Only verify the rendered text layer.
        const mapped = groups.flatMap((g) => g.mapping);
        const verified =
          parse.parserVersion === pdfjs.version &&
          pdf.numPages === parse.pageCount &&
          mapped.length ===
            content.items.filter((item) => item.str?.length).length &&
          mapped.every((m) => {
            const item = content.items[m.index];
            return (
              item?.str === m.str &&
              item.dir === m.dir &&
              item.width === m.width &&
              item.height === m.height &&
              !!item.hasEOL === m.hasEOL &&
              item.transform.every((value, i) => value === m.transform[i])
            );
          });
        for (const g of groups) {
          g.reliable = g.reliable && verified;
          g.indices = verified ? g.mapping.map((m) => m.index) : [];
        }
      }
      const layer = document.createElement("div");
      layer.className = "textLayer";
      const textLayer = new pdfjs.TextLayer({
        textContentSource: content,
        container: layer,
        viewport,
      });
      await textLayer.render();
      account.throwIfAborted();
      const indices = content.items
        .map((v, i) => (typeof v.str === "string" ? i : null))
        .filter((v) => v !== null);
      textLayer.textDivs.forEach((div, i) => {
        const group = groups.find((g) => g.indices.includes(indices[i]));
        if (group) {
          div.dataset.block = group.id;
          if (parse) {
            const j = group.indices.indexOf(indices[i]),
              m = group.mapping[j],
              next = group.mapping[j + 1];
            if (div.textContent !== m.str) group.reliable = false;
            if (next)
              div.append(
                document.createTextNode(group.text.slice(m.end, next.start)),
              );
          }
        }
      });

      inner.append(layer);
    } catch (e) {
      canvas.remove();
      throw e;
    }
  }
  if (parse) {
    segments = parse.segments;
    left.scrollTop = right.scrollTop = 0;
    const view = await pdfWindow({
      pdf,
      parse,
      left,
      signal: account,
      position,
      draw,
      onError: () => status(t("页面加载失败，请重新打开文档。")),
    });
    account.throwIfAborted();
    windowedPDF = view;
    return;
  }
  for (let n = 1; n <= pdf.numPages; n++) {
    status(`正在解析 PDF ${n} / ${pdf.numPages} 页…`);
    const page = await pdf.getPage(n),
      base = page.getViewport({ scale: 1 }),
      width = Math.max(120, left.clientWidth - (innerWidth < 760 ? 10 : 36)),
      viewport = page.getViewport({ scale: width / base.width });
    const content = await page.getTextContent();
    account.throwIfAborted();

    const groups = pdfSegments(content.items, n);
    segments.push(...groups);
    const wrap = document.createElement("div");
    wrap.className = "pdf-page";
    wrap.style.width = viewport.width + "px";
    wrap.style.height = viewport.height + "px";
    wrap.style.setProperty("--scale-factor", viewport.scale);
    wrap.style.setProperty("--total-scale-factor", viewport.scale);
    wrap.dataset.page = n;
    const inner = document.createElement("div");
    inner.className = "pdf-inner";
    inner.style.width = viewport.width + "px";
    inner.style.height = viewport.height + "px";

    wrap.append(inner);
    wrap.dataset.width = viewport.width;
    wrap.dataset.height = viewport.height;
    left.append(wrap);

    await draw({ page, viewport, inner, groups }, content);
  }
  drawTranslations();
  left.scrollTop = right.scrollTop = 0;
}
let savedConfig;
const mode = $("#api-mode");
const isDirect = () => mode.value === "browser";
async function readConfig() {
  savedConfig = await api("/config");
  config = directInfo() ?? savedConfig;
  return config;
}
function renderMode() {
  resetChecks();
  const browser = isDirect(),
    local = directInfo();
  $("#browser-hint").hidden = !browser;
  $("#server-hint").hidden = browser;
  $("#provider-status").textContent = browser
    ? local?.configured
      ? t("本页已启用直连") + " · " + local.model
      : t("请重新输入本页直连密钥")
    : savedConfig.configured
      ? t("已保存个人配置") + " · " + savedConfig.model
      : t("尚未配置个人模型。保存后可使用全文翻译。");
  $("#api-base").readOnly = browser;
  $("#api-base").value = browser ? OPENAI : savedConfig.baseUrl || "";
  $("#api-model").value = (browser && local?.model) || savedConfig.model || "";
  $("#api-key").value = "";
  $("#api-key").placeholder = t(
    browser && !local?.configured
      ? "请输入本页专用密钥"
      : "已配置时留空可保留原密钥",
  );
  $("#api-error").textContent = "";
  $("#api-form [type=submit]").textContent = t(
    browser ? "仅在本页启用" : "保存我的配置",
  );
  $("#clear-api").textContent = t(browser ? "关闭直连" : "清除配置");
}
mode.onchange = renderMode;
$("#config").addEventListener("close", () => {
  $("#api-key").value = "";
});
window.addEventListener("pagehide", () => {
  $("#api-key").value = "";
  resetChecks();
  resetDirect(user?.id);
});
$("#settings").onclick = async () => {
  const account = sessionScope.signal;
  if (!requireLogin()) return;
  try {
    savedConfig = await api("/config");
    mode.value = directInfo() ? "browser" : "server";
    renderMode();
    $("#config").showModal();
  } catch (e) {
    if (account.aborted) return;
    status(t(e.message));
  }
};
$("#config-close").onclick = () => $("#config").close();
$("#api-form").onsubmit = async (e) => {
  const account = sessionScope.signal;
  e.preventDefault();
  const button = e.submitter;
  button.disabled = true;
  try {
    if (isDirect()) {
      await api("/config");
      account.throwIfAborted();
      if (!isDirect() || !$("#config").open) return;
      setDirect($("#api-model").value, $("#api-key").value);
      $("#api-key").value = "";
      $("#config").close();
      status(t("本页已启用直连"));
      return;
    }
    await api("/config", {
      method: "POST",
      body: {
        baseUrl: $("#api-base").value,
        model: $("#api-model").value,
        apiKey: $("#api-key").value,
      },
    });
    account.throwIfAborted();
    setDirect(null);
    $("#api-key").value = "";
    await readConfig();
    $("#config").close();
    status(t("个人 API 配置已加密保存。"));
  } catch (e) {
    if (account.aborted) return;
    $("#api-error").textContent = t(e.message);
  } finally {
    button.disabled = false;
  }
};
$("#clear-api").onclick = async () => {
  const account = sessionScope.signal;
  try {
    if (isDirect()) {
      setDirect(null);
      $("#api-key").value = "";
      $("#config").close();
      status(t("直连已关闭，已切回服务器模式。"));
      return;
    }
    await api("/config", { method: "POST", body: { clear: true } });
    $("#api-key").value = "";
    $("#config").close();
    status(t("个人 API 配置已清除。"));
  } catch (e) {
    if (account.aborted) return;
    $("#api-error").textContent = t(e.message);
  }
};
async function waitForTranslation(index, total, route, body) {
  const op = controller;
  const start = performance.now();
  function update() {
    if (op === controller)
      status(
        t("正在翻译") +
          " " +
          index +
          " / " +
          total +
          " · " +
          Math.floor((performance.now() - start) / 1000) +
          " s",
      );
  }
  update();
  const timer = setInterval(update, 1000);
  try {
    const signal = AbortSignal.any([op.signal, AbortSignal.timeout(100000)]);
    if (!op.settings.browser)
      return await api(route, { method: "POST", body, signal });
    if (!route.startsWith("/v2/")) throw Error("请重新打开文档");
    const model = op.settings.model;
    const request = { ...body, browser: true };
    const plan = await api(route, { method: "POST", body: request, signal });
    if (!plan.browser) return plan;
    const reply = await browserCompletion(model, plan.messages, signal);
    if (reply.partial) throw Error("模型未返回完整的短句对齐译文，请重试。");
    return await api(route, {
      method: "POST",
      body: { ...request, browserResult: reply.content },
      signal,
    });
  } catch (e) {
    if (e.name === "TimeoutError") throw Error("模型请求超时，请稍后重试。");
    throw e;
  } finally {
    clearInterval(timer);
  }
}
$("#stop").onclick = () => {
  if (opening) {
    cancelOpening();
    status(t("已停止加载，可从文档库重新选择。"));
  } else controller?.abort();
};
$("#translate").onclick = async () => {
  if (busy) return;
  const account = sessionScope.signal;
  if (!requireLogin()) return;
  if (!currentDoc) {
    status("请先将文档保存到个人库");
    return;
  }
  try {
    await readConfig();
  } catch (e) {
    if (account.aborted) return;
    status(t(e.message));
    return;
  }
  if (busy || account.aborted) return;
  if (!config.configured) {
    $("#settings").click();
    return;
  }
  if (!segments.length) return;
  const queue = translationQueue(segments, figures);
  const skipped = segments.filter(
    (s) => figures.get(s)?.include === false,
  ).length;
  const skipMessage = skipped ? " · " + t("跳过图内文字") + " " + skipped : "";
  if (
    currentDoc.activeParseId &&
    !confirm(
      t("使用 ") +
        (config.browser ? "OpenAI · " + t("浏览器直连") + " · " : "") +
        config.model +
        t(" 翻译全文中未完成的段落至 ") +
        language +
        t("？") +
        skipMessage,
    )
  )
    return;
  setBusy(true);
  controller = new AbortController();
  controller.settings = config;
  let done = queue.filter(
    (s) => !s.partial && s.translation && (s.alignment?.length || s.literal),
  ).length;
  try {
    for (const s of queue) {
      if (
        (!s.partial && s.translation && (s.alignment?.length || s.literal)) ||
        !s.text.trim()
      )
        continue;
      const version = currentDoc.activeParseId;
      const result = await waitForTranslation(
        ++done,
        queue.length,
        version
          ? "/v2/documents/" + currentDoc.id + "/translations"
          : "/documents/" + currentDoc.id + "/translate",
        version ? translationRequest(version, s, language) : { blockId: s.id },
      );
      if (version) {
        currentDoc.translations.push(result);
        displayTranslation(s, currentDoc.translations, version, language);
      } else {
        s.partial = false;
        s.translation = result.translation;
        s.alignment = result.alignment;
      }
      const old = right.querySelector(`[data-block="${s.id}"]`);
      old.replaceWith(block(s, true));
      $("#progress").textContent = `${done} / ${queue.length} 段已完成`;
      highlight(selected);
      applyAnnotations();
    }
    status(t("全文翻译完成。选中原文，即可对照对应中文。") + skipMessage);
  } catch (e) {
    if (account.aborted) return;
    status(
      e.name === "AbortError"
        ? "已停止接收，已保存的译文保留。上游可能仍在执行或计费。"
        : t(e.message) + " " + t("已保留完成的译文。再次点击翻译可重试。"),
    );
  } finally {
    if (!account.aborted) {
      controller = null;
      setBusy(false);
    }
  }
};
$("#export").onclick = () => {
  const content = bilingualMarkdown(segments),
    url = URL.createObjectURL(
      new Blob([content], { type: "text/markdown;charset=utf-8" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = $("#title").textContent.replace(/\.[^.]+$/, "") + "-双语.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const sessionScope = accountSession(resetView);
const { api } = sessionScope;
const resetChecks = modelChecks(api);
function resetView(next) {
  cancelOpening();
  resetDirect(next?.id);
  savedConfig = null;
  cache.clear();
  resetChecks();
  detachReader();
  controller?.abort();
  controller = null;
  pdfTask?.destroy().catch(() => {});
  pdfTask = null;
  user = next;
  startSpace = null;
  study = null;
  safety = null;
  currentDoc = quoteDraft = editorAnchor = null;
  libraryMode = "mine";
  libraryDocs = [];
  notes = [];
  segments = [];
  selected = [];
  preciseSelection = [];
  activePane = left;
  language = "zh-CN";
  config = { configured: false };
  getSelection()?.removeAllRanges();
  for (const name of ["source", "target", "position", "annotations"])
    paint("reader-" + name, []);
  left.classList.remove("pdf");
  for (const el of [left, right, $("#document-list")]) el.replaceChildren();
  for (const id of [
    "title",
    "meta",
    "progress",
    "selection-hint",
    "quote-preview",
    "note-type",
    "library-info",
    "provider-status",
    "api-error",
    "login-error",
  ])
    $("#" + id).textContent = "";
  $("#library-search").value = "";
  $("#library").close();
  $("#config").close();
  $("#api-form").reset();
  $("#login-form").reset();
  closeEditor();
  renderNotes();
  updateAccount();
  setBusy(false);
  if (user && isolated) {
    safety = safetyPanel({
      owner: user.id,
      api,
      signal: sessionScope.signal,
      status,
      updateColumns,
      async onChange(item, action) {
        const { signal } = sessionScope;
        if (
          item.kind === "document" &&
          item.id === currentDoc?.id &&
          action !== "restore"
        ) {
          detachReader();
          currentDoc = null;
          segments = [];
          preciseSelection = [];
          selected = [];
          quoteDraft = null;
          left.replaceChildren();
          right.replaceChildren();
          $("#note-list").replaceChildren();
          for (const id of [
            "title",
            "meta",
            "progress",
            "selection-hint",
            "note-count",
          ])
            $("#" + id).textContent = "";
          for (const key of ["source", "target", "annotations"])
            paint("reader-" + key, []);
          await loadDocument("example-md");
        }
        signal.throwIfAborted();
        await study.refresh();
        if (!signal.aborted && $("#library").open) await showLibrary("mine");
      },
    });
    study = studyPanel({
      safety,
      api,
      owner: user.id,
      signal: sessionScope.signal,
      status,
      markdown: noteMarkdown,
      reveal() {
        document.dispatchEvent(new Event("rrc-edit"));
        $("#show-notes").checked = true;
        updateColumns();
      },
      navigate: loadDocument,
    });
    startSpace = workspace({
      resumeDocument: () => !currentDoc && loadDocument(lastDocument()),
      resumeTitle: async () => {
        const id = lastDocument();
        if (id === "example-md") return "阅读，从好奇开始.md";
        const data = await api(
          id.startsWith("example-") ? "/public" : "/v2/documents",
        );
        return data.documents.find((d) => d.id === id)?.name ?? "";
      },
      signal: sessionScope.signal,
      study,
      safety,
      showLibrary,
      fitPDF,
      status,
    });
  }
  status(user ? "" : "已清除本地阅读视图，请重新登录。");
}
function startHome() {
  return startSpace ? startSpace() : loadDocument(lastDocument());
}
function lastDocument() {
  try {
    if (safety?.home === "example") return "example-md";
    return (
      (user &&
        localStorage.getItem(
          (isolated ? "reader:b1:" : "reader:last:") + user.id,
        )) ||
      "example-md"
    );
  } catch {
    return "example-md";
  }
}
let initialized = false,
  checking = false;
async function checkIdentity() {
  if (!initialized || checking || $("#login-form button").disabled) return;
  checking = true;
  const { signal } = sessionScope;
  try {
    const next = (await api("/session")).user;
    if (!signal.aborted && next?.id !== user?.id) {
      sessionScope.reset(next);
      if (next) {
        $("#login").close();
        await startHome();
      }
    }
  } catch (e) {
    if (!signal.aborted) status(t(e.message));
  } finally {
    checking = false;
  }
}
window.addEventListener("focus", checkIdentity);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkIdentity();
});
function updateAccount() {
  $("#account").textContent = user
    ? `${user.name || user.username} · 退出`
    : "登录";
}
function requireLogin() {
  if (user) return true;
  $("#login-error").textContent = "";
  $("#login").showModal();
  return false;
}
$("#account").onclick = async () => {
  if (!user) {
    requireLogin();
    return;
  }
  if (!canLeave()) return;
  sessionScope.reset(null);
  const { signal } = sessionScope;
  setBusy(true);
  try {
    await api("/logout", { method: "POST", body: {} });
    setBusy(false);
    await loadDocument("example-md");
    if (!signal.aborted) status("已退出共享账号，个人文档和笔记保留在服务器。");
  } catch (e) {
    if (!signal.aborted) {
      setBusy(false);
      status("未确认服务端退出：" + t(e.message));
    }
  }
};
$("#login-close").onclick = () => $("#login").close();
$("#login-form").onsubmit = async (e) => {
  e.preventDefault();
  e.submitter.disabled = true;
  try {
    await api("/login", {
      method: "POST",
      body: {
        username: $("#username").value.trim(),
        password: $("#password").value,
      },
    });
    $("#password").value = "";
    sessionScope.reset((await api("/session")).user);
    const { signal } = sessionScope;
    $("#login").close();
    await startHome();
    if (signal.aborted || !user) return;
    if (!startSpace) await showLibrary("mine");
  } catch (e) {
    $("#login-error").textContent = t(e.message);
  } finally {
    e.submitter.disabled = false;
  }
};
function canLeave() {
  if (study) return study.canLeave();
  return (
    !$("#note-body").value.trim() ||
    confirm(t("当前笔记尚未保存，是否放弃草稿并继续？"))
  );
}
async function showLibrary(mode = "mine") {
  const account = sessionScope.signal;
  libraryMode = mode;
  $("#my-library").classList.toggle("active", mode === "mine");
  $("#public-library").classList.toggle("active", mode === "public");
  $("#library-info").textContent =
    mode === "mine"
      ? "仅自己可见 · 回收站原件仍计入配额 · 最多 100 份 / 300 MB"
      : "所有人可阅读示例；登录后，示例上的笔记也仅自己可见。";
  if (!$("#library").open) {
    safety?.resetView();
    $("#library").showModal();
  }
  try {
    libraryDocs =
      mode === "mine"
        ? user
          ? (await api(isolated ? "/v2/documents" : "/documents")).documents
          : []
        : (await api("/public")).documents;
    drawLibrary();
  } catch (e) {
    if (account.aborted) return;
    $("#library-info").textContent = t(e.message);
  }
}
function drawLibrary() {
  const list = $("#document-list");
  list.replaceChildren();
  if (libraryMode === "mine" && !user) {
    const p = document.createElement("p");
    p.className = "login-note";
    p.textContent = "登录现有大厅账号，即可拥有自己的文档库。";
    const button = document.createElement("button");
    button.textContent = "登录我的账号";
    button.onclick = () => {
      $("#library").close();
      requireLogin();
    };
    list.append(p, button);
    return;
  }
  const query = $("#library-search").value.trim().toLowerCase();
  const docs = libraryDocs.filter((d) => d.name.toLowerCase().includes(query));
  for (const d of docs) {
    const button = document.createElement("button");
    button.className = "document-card";
    const badge = document.createElement("span");
    badge.className = "file-badge";
    badge.textContent =
      d.type.toUpperCase() + " / " + (d.public ? "PUBLIC" : "PRIVATE");
    const name = document.createElement("b");
    name.textContent = d.name;
    const info = document.createElement("small");
    info.textContent = `${d.segmentCount || 0} 个段落 · ${Math.max(1, Math.round(d.bytes / 1024))} KB`;
    button.append(badge, name, info);
    button.onclick = async () => {
      if (!canLeave()) return;
      if (busy && !opening) {
        $("#library-info").textContent = t("请先停止当前任务");
        return;
      }
      $("#library").close();
      document.dispatchEvent(new Event("rrc-open-document"));
      await loadDocument(d.id);
    };
    if (safety && libraryMode === "mine" && !d.public) {
      const card = document.createElement("div");
      card.className = "managed-document";
      card.append(button);
      safety.controls(card, d);
      list.append(card);
    } else list.append(button);
  }
  if (!docs.length) {
    const p = document.createElement("p");
    p.className = "login-note";
    p.textContent = query
      ? "没有匹配的文档。"
      : "文档库还是空的。关闭此窗口，点击「上传到我的文档库」开始。";
    list.append(p);
  }
}
$("#library-open").onclick = () => showLibrary("mine");
$("#pdf-example").onclick = () => showLibrary("public");
$("#my-library").onclick = () => showLibrary("mine");
$("#public-library").onclick = () => showLibrary("public");
$("#library-search").oninput = drawLibrary;
$("#library-close").onclick = () => $("#library").close();
// Only a pending, read-only navigation is replaceable. Never interrupt a write.
function cancelOpening() {
  if (!opening) return;
  const pending = opening;
  opening = null;
  pending.abort();
  if (readerSession === pending) {
    detachReader();
    const task = pdfTask;
    pdfTask = null;
    task?.destroy().catch(() => {});
    currentDoc = null;
    segments = [];
    left.classList.remove("pdf");
    left.replaceChildren();
    right.replaceChildren();
    $("#note-list").replaceChildren();
    for (const id of [
      "title",
      "meta",
      "progress",
      "note-count",
      "selection-hint",
    ])
      $("#" + id).textContent = "";
  }
  setBusy(false);
}
async function loadDocument(id) {
  const account = sessionScope.signal;
  if (busy && !opening) {
    status(t("请先停止当前任务"));
    return;
  }
  cancelOpening();
  const request = isolated && user ? new AbortController() : null;
  opening = request;
  setBusy(true);
  status(t("正在打开文档与笔记…"));
  try {
    if (request) {
      if (id.startsWith("example-"))
        await api("/v2/examples/" + id, {
          method: "POST",
          body: {},
          signal: request.signal,
        });
      request.signal.throwIfAborted();
      return await openVersion(id, null, request);
    }
    const data = await api("/documents/" + id);
    detachReader();
    const file = await api(`/documents/${id}/file`, {}, true);
    currentDoc = null;
    notes = [];
    quoteDraft = null;
    closeEditor();
    renderNotes();
    await renderFile(file, data.document.name);
    account.throwIfAborted();
    currentDoc = data.document;
    if (user)
      localStorage.setItem(
        (isolated ? "reader:b1:" : "reader:last:") + user.id,
        currentDoc.id,
      );
    notes = data.notes;
    const defaults = new Map(
      data.document.segments.map((s) => [s.id, s.translation]),
    );
    for (const s of segments) {
      s.translation =
        data.translations[s.id] ||
        defaults.get(s.id) ||
        (s.literal ? s.text : null);
      s.alignment = data.translations[s.id]
        ? data.alignments?.[s.id] || []
        : data.document.segments.find((x) => x.id === s.id)?.alignment || [];
    }
    drawTranslations();
    renderNotes();
    applyAnnotations();
    $("#meta").textContent =
      `${currentDoc.public ? "公开示例 · 私人笔记" : "我的文档"} · ${segments.length} 段 · 已保存`;
    status(
      user
        ? "选中原文写笔记；点击笔记引用即可回到原文。"
        : "公开示例可直接阅读；登录后可保存自己的笔记。",
    );
  } catch (e) {
    if (account.aborted || request?.signal.aborted) return;
    status(t(e.message));
  } finally {
    if (!account.aborted && opening === request) {
      opening = null;
      setBusy(false);
      fitPDF();
    }
  }
}
function fitPDF() {
  left.querySelectorAll(".pdf-page").forEach((w) => {
    if (!left.clientWidth) return;
    const fit = Math.max(120, left.clientWidth - (innerWidth < 760 ? 10 : 36));
    const width =
        left.dataset.zoom === "page"
          ? Math.min(
              fit,
              ((left.clientHeight - 40) * Number(w.dataset.width)) /
                Number(w.dataset.height),
            )
          : fit * (Number(left.dataset.zoom) || 1),
      scale = width / Number(w.dataset.width);
    w.style.width = width + "px";
    w.style.height = Number(w.dataset.height) * scale + "px";
    w.querySelector(".pdf-inner").style.transform = `scale(${scale})`;
  });
}
new ResizeObserver(() => {
  if (pdfTask && !busy) fitPDF();
}).observe(left);
function updateColumns() {
  const showNotes = $("#show-notes").checked;
  $(".columns").classList.toggle("has-notes", showNotes);
  $(".columns").classList.toggle(
    "no-translation",
    !$("#show-translation").checked,
  );
  $("#notes-column").hidden = !showNotes;
  left.dispatchEvent(new Event("rrc-layout"));
  requestAnimationFrame(fitPDF);
}
$("#show-notes").onchange = updateColumns;
$("#show-translation").onchange = updateColumns;
$("#show-annotations").onchange = () => {
  document.body.classList.toggle(
    "hide-annotations",
    !$("#show-annotations").checked,
  );
  applyAnnotations();
};
function applyAnnotations() {
  const ranges = [];
  if ($("#show-annotations").checked) {
    for (const n of notes.filter((n) => n.kind === "annotation")) {
      const flat = flatText(left, n.blockId),
        start = uniqueQuote(flat.text, n.quote);
      if (start >= 0)
        ranges.push(textRange(flat, start, start + n.quote.length));
    }
  }
  paint("reader-annotations", ranges);
}
function jumpTo(n) {
  const flat = flatText(left, n.blockId),
    start = uniqueQuote(flat.text, n.quote);
  if (start === -1 && flat.text.includes(n.quote)) {
    status(t("旧引用有多处匹配，无法确定原位置。"));
    return;
  }
  if (start >= 0) {
    preciseSelection = [{ id: n.blockId, start, end: start + n.quote.length }];
    activePane = left;
    revealRange(left, textRange(flat, start, start + n.quote.length));
    highlight([n.blockId], true);
    status("已定位到引用原文：" + n.quote.slice(0, 60));
  } else {
    const el = left.querySelector(`[data-block="${n.blockId}"]`);
    if (el) {
      left.scrollTop +=
        el.getBoundingClientRect().top - left.getBoundingClientRect().top - 30;
      status("已定位到引用段落；旧引用文字无法精确匹配。");
    } else status(t("引用无法定位，请重新打开文档。"));
  }
}
function closeEditor() {
  $("#note-form").hidden = true;
  $("#note-body").value = "";
  editingNote = null;
}
function editNote(n) {
  editingNote = n;
  quoteDraft = { blockId: n.blockId, quote: n.quote };
  editorAnchor = { ...quoteDraft };
  $("#note-type").textContent =
    n.kind === "annotation" ? "编辑批注" : "编辑笔记";
  $("#quote-preview").textContent = n.quote;
  $("#note-body").value = n.body;
  $("#note-form").hidden = false;
  $("#show-notes").checked = true;
  updateColumns();
  $("#note-body").focus();
}
$("#quote-note").onclick = () => {
  if (study) {
    try {
      study.quote();
    } catch (e) {
      status(t(e.message));
    }
    return;
  }
  if (!requireLogin()) return;
  if (!currentDoc) {
    status("请先保存或打开文档库中的文档");
    return;
  }
  if (!quoteDraft) {
    status("请先在原文中选中文字，或点击一个段落");
    return;
  }
  editingNote = null;
  editorAnchor = { ...quoteDraft };
  $("#note-type").textContent = "引用原文 · 写下感悟";
  $("#quote-preview").textContent = quoteDraft.quote;
  $("#note-body").value = "";
  $("#note-form").hidden = false;
  $("#show-notes").checked = true;
  updateColumns();
  $("#note-body").focus();
};
$("#cancel-note").onclick = closeEditor;
$("#note-form").onsubmit = async (e) => {
  const account = sessionScope.signal;
  e.preventDefault();
  if (!currentDoc || !editorAnchor) return;
  e.submitter.disabled = true;
  try {
    const payload = {
      ...editorAnchor,
      body: $("#note-body").value,
      kind: editingNote?.kind || "note",
      updatedAt: editingNote?.updatedAt,
    };
    const result = await api(
      `/documents/${currentDoc.id}/notes${editingNote ? "/" + editingNote.id : ""}`,
      { method: editingNote ? "PUT" : "POST", body: payload },
    );
    if (editingNote)
      notes = notes.map((n) => (n.id === editingNote.id ? result.note : n));
    else notes.push(result.note);
    closeEditor();
    renderNotes();
    applyAnnotations();
    status("笔记已保存，仅自己可见。");
  } catch (e) {
    if (account.aborted) return;
    status(t(e.message));
  } finally {
    e.submitter.disabled = false;
  }
};
$("#annotate").onclick = async () => {
  const account = sessionScope.signal;
  if (study) {
    try {
      study.annotate();
    } catch (e) {
      status(t(e.message));
    }
    return;
  }
  if (!requireLogin()) return;
  if (!currentDoc || !quoteDraft) {
    status("请打开已保存文档，并选中原文");
    return;
  }
  const existing = notes.find(
    (n) =>
      n.kind === "annotation" &&
      n.blockId === quoteDraft.blockId &&
      n.quote === quoteDraft.quote,
  );
  if (existing) {
    jumpTo(existing);
    return;
  }
  try {
    const result = await api(`/documents/${currentDoc.id}/notes`, {
      method: "POST",
      body: { ...quoteDraft, body: "", kind: "annotation" },
    });
    notes.push(result.note);
    renderNotes();
    applyAnnotations();
    status("批注已保存，可用「显示批注」开关控制显示。");
  } catch (e) {
    if (account.aborted) return;
    status(t(e.message));
  }
};
function renderNotes() {
  $("#note-count").textContent = notes.length + " 条";
  const list = $("#note-list");
  list.replaceChildren();
  for (const n of [...notes].reverse()) {
    const card = document.createElement("article");
    card.className = "note-card";
    const ref = document.createElement("button");
    ref.className = "note-ref";
    const segment = segments.find((s) => s.id === n.blockId);
    ref.textContent = `${n.kind === "annotation" ? "批注" : "引用笔记"} · ${segment?.page ? "第 " + segment.page + " 页" : "段落 " + (segments.indexOf(segment) + 1)} ↗ 回到原文`;
    const quote = document.createElement("blockquote");
    quote.textContent = n.quote;
    ref.append(quote);
    ref.onclick = () => jumpTo(n);
    const body = document.createElement("p");
    body.textContent = n.body || "已标记原文，可点击编辑补充想法。";
    const time = document.createElement("time");
    time.textContent = new Date(n.updatedAt).toLocaleString("zh-CN");
    const actions = document.createElement("div");
    actions.className = "note-actions";
    const edit = document.createElement("button");
    edit.textContent = "编辑";
    edit.onclick = () => editNote(n);
    const remove = document.createElement("button");
    remove.textContent = t("移除");
    remove.onclick = async () => {
      const account = sessionScope.signal;
      try {
        await api(`/documents/${currentDoc.id}/notes/${n.id}`, {
          method: "DELETE",
        });
        notes = notes.filter((x) => x.id !== n.id);
        renderNotes();
        applyAnnotations();
        status("笔记已移除。");
      } catch (e) {
        if (account.aborted) return;
        status(t(e.message));
      }
    };
    actions.append(edit, remove);
    card.append(ref, body, time, actions);
    list.append(card);
  }
  if (!notes.length && !study) {
    const p = document.createElement("p");
    p.className = "empty-notes";
    p.textContent = user
      ? "让思考留在文字旁。选中左侧原文，点击「引用原文写笔记」或「标记所选原文」。"
      : "登录后，你的批注与笔记会保存在个人空间。公开示例上的笔记也不会分享给别人。";
    list.append(p);
  }
}
window.addEventListener("beforeunload", (e) => {
  if (study?.unprotected() || $("#note-body").value.trim()) {
    e.preventDefault();
    e.returnValue = "";
  }
});
(async () => {
  try {
    const session = await api("/session");
    isolated =
      session.isolatedReader === true &&
      !new URLSearchParams(location.search).has("legacy");
    initialized = true;
    if (session.user) sessionScope.reset(session.user);
    await startHome();
  } catch (e) {
    status(t(e.message));
    renderNotes();
  } finally {
    document.documentElement.removeAttribute("data-starting");
  }
})();

async function openVersion(id, uploaded, request = new AbortController()) {
  const { signal } = request;
  const account = sessionScope.signal;
  const path = "/v2/documents/" + id;
  const {
    document: doc,
    parse,
    translations,
    position,
    staleKeys,
  } = await api(path, { signal });
  signal.throwIfAborted();
  account.throwIfAborted();
  const original = () =>
    cache.read(
      doc,
      () => {
        if (uploaded) return uploaded;
        status(t("正在下载原件…"));
        let last = 0;
        return api(path + "/file", { signal }, (bytes) => {
          if (!doc.bytes) return;
          const percent = Math.min(100, Math.floor((100 * bytes) / doc.bytes));
          if (percent > last) {
            last = percent;
            status(t("正在下载原件…") + " " + percent + "%");
          }
        });
      },
      hash,
      signal,
    );
  detachReader();
  currentDoc = null;
  readerSession = request;
  notes = [];
  quoteDraft = null;
  preciseSelection = [];
  closeEditor();
  renderNotes();
  applyAnnotations();
  $("#quote-note").hidden = $("#annotate").hidden = false;
  if (pdfTask) {
    const old = pdfTask;
    pdfTask = null;
    await old.destroy();
    signal.throwIfAborted();
  }
  if (doc.type === "pdf") {
    $("#title").textContent = doc.name;
    $("#meta").textContent = "PDF";
    left.replaceChildren();
    right.replaceChildren();
    segments = [];
    const [file] = await Promise.all([original(), pdfEngine()]);
    signal.throwIfAborted();
    status(t("正在绘制阅读页…"));
    await openPDF(file, parse, position, signal);
  } else {
    left.classList.remove("pdf");
    paint("reader-source", []);
    segments = parse.segments;
    left.replaceChildren(...segments.map((s) => block(s)));
    left.scrollTop = right.scrollTop = 0;
  }
  signal.throwIfAborted();
  currentDoc = { ...doc, translations };
  await safety.ready;
  signal.throwIfAborted();
  language = safety.target;
  try {
    localStorage.setItem("reader:b1:" + user.id, id);
  } catch {
    status(t("本机存储不可用"));
  }
  $("#title").textContent = doc.name;
  $("#meta").textContent = doc.type.toUpperCase() + " · v" + doc.revision;
  const changeLanguage = (lang) => {
    if (busy && lang !== language) return;
    language = lang;
    for (const s of segments) {
      const preset = doc.defaults?.find((d) => d.id === s.id);
      if (
        preset?.translation &&
        (s.raw ?? s.text).replace(/\s+/g, " ").trim() ===
          preset.text.replace(/\s+/g, " ").trim()
      )
        s.publicTranslation = preset.translation;
      displayTranslation(s, translations, parse.id, lang);
      s.stale = staleKeys.some((k) => k.key === s.id && k.language === lang);
    }
    drawTranslations();
    renderPrecise();
  };
  changeLanguage(language);
  status(
    !segments.length
      ? t("无可靠文字层，仅支持按页阅读。")
      : segments.some((s) => !s.reliable)
        ? "部分内容只能定位到段落或页面。"
        : "已加载保存的解析快照。",
  );
  const reader = await mountReader({
    initialLanguage: language,
    api: (route, options) => api(route, { ...options, signal }),
    left,
    parse,
    position,
    status,
    signal,
    changeLanguage,
    selection: () => preciseSelection,
    select: (values) => {
      preciseSelection = values;
      activePane = left;
      highlight(
        values.map((x) => x.id),
        true,
      );
    },
    reparse: doc.public
      ? null
      : async function () {
          if (busy) return;
          setBusy(true);
          try {
            const snapshot = await parseFile(
              await original(),
              doc.name,
              doc.type === "pdf" ? await pdfEngine() : null,
            );
            await api(path + "/parse-versions", {
              signal,
              method: "POST",
              body: {
                parseId: parse.id,
                revision: doc.revision,
                snapshot,
                operationId: crypto.randomUUID(),
              },
            });
            await openVersion(id);
          } finally {
            if (!account.aborted) setBusy(false);
          }
        },
    async translateSelection(ranges) {
      if (busy) return;
      await readConfig();
      if (busy || signal.aborted) return;
      if (!config.configured) {
        $("#settings").click();
        return;
      }
      if (
        signal.aborted ||
        !confirm(
          t("只将所选 ") +
            ranges.length +
            t(" 段文字发送给 ") +
            (config.browser ? "OpenAI · " + t("浏览器直连") + " · " : "") +
            config.model +
            t(" 翻译至 ") +
            language +
            t("？"),
        )
      )
        return;
      setBusy(true);
      controller = new AbortController();
      controller.settings = config;
      try {
        let done = 0;
        for (const range of ranges) {
          const s = segments.find((s) => s.id === range.segmentKey);
          const result = await waitForTranslation(
            ++done,
            ranges.length,
            path + "/translations",
            translationRequest(parse.id, s, language, range),
          );
          translations.push(result);
          displayTranslation(s, translations, parse.id, language);
          right
            .querySelector('[data-block="' + s.id + '"]')
            .replaceWith(block(s, true));
        }
        for (const range of ranges) {
          const fold = right
            .querySelector('[data-block="' + range.segmentKey + '"]')
            ?.closest(".figure-labels");
          if (fold) fold.open = true;
        }
        highlight(
          ranges.map((r) => r.segmentKey),
          true,
        );
        status(t("仅翻译选区，未覆盖已保存的整段译文。"));
      } catch (e) {
        if (account.aborted) throw e;
        throw e.name === "AbortError"
          ? Error(t("已停止接收，上游可能仍在执行或计费。"))
          : e;
      } finally {
        if (!account.aborted) {
          controller = null;
          setBusy(false);
        }
      }
    },
  });
  signal.throwIfAborted();
  if (windowedPDF) {
    const view = windowedPDF;
    const preview = reader.preview;
    reader.preview = async (target) => {
      try {
        await view.prepare(target);
        signal.throwIfAborted();
        preview(target);
      } catch (e) {
        if (!signal.aborted) status(t("页面加载失败，请重新打开文档。"));
      }
    };
    view.observe();
  }
  const lookup = quickTranslation({
    async settings(signal) {
      const saved = await api("/config", { signal });
      const cfg = directInfo() ?? saved;
      if (!cfg.configured) {
        $("#settings").click();
        return;
      }
      return cfg;
    },
    authorize(cfg) {
      return confirm(
        t(
          "开启本篇滑词翻译？每次选中最多 500 个字符的原文，将自动发送所选文字至以下模型，可能计费。关闭文档后失效。",
        ) +
          "\n" +
          cfg.baseUrl +
          " · " +
          cfg.model,
      );
    },
    async send(cfg, text, language, signal) {
      const { model, baseUrl } = cfg;
      if (cfg.browser) {
        await api("/config", { signal });
        const reply = await browserCompletion(
          model,
          lookupMessages(text, language),
          signal,
        );
        if (reply.partial) throw Error(t("模型响应无效，请重试。"));
        return reply.content.trim();
      }
      return (
        await api("/lookup", {
          method: "POST",
          signal,
          body: { text, language, model, baseUrl, confirm: true },
        })
      ).translation;
    },
  });
  $("#config").addEventListener("close", lookup.disable, { signal });
  window.addEventListener("pagehide", lookup.disable, { signal });
  signal.addEventListener("abort", lookup.disable, { once: true });
  await study.attach({
    id,
    left,
    parse,
    signal,
    reader,
    capture: captureSelection,
    lookup,
    preview(text) {
      const parts = [];
      for (const { id, start, end } of preciseSelection) {
        const s = segments.find((s) => s.id === id);
        if (!s?.translation) continue;
        const exact = s.otherRanges?.find(
          (r) =>
            r.range.exact === text &&
            r.range.start === start &&
            r.range.end === end,
        );
        if (exact && preciseSelection.length === 1)
          return { exact: exact.translation, language };
        const units = mappedRanges(
          left,
          id,
          s.text,
          s.alignment ?? [],
          start,
          end,
        );
        for (const u of units) {
          const part = s.translation.slice(u.targetStart, u.targetEnd);
          if (
            preciseSelection.length === 1 &&
            s.text.slice(u.sourceStart, u.sourceEnd).trim() === text
          )
            return { exact: part, language };
          parts.push(part);
        }
      }
      return { context: parts.join(" ").slice(0, 400), language };
    },
    clearSelection() {
      preciseSelection = [];
      quoteDraft = null;
      highlight([]);
    },
    selection: () => selectedAnchor(parse, preciseSelection, left),
  });
  if (!signal.aborted) document.dispatchEvent(new Event("rrc-ready"));
}
