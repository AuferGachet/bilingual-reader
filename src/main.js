import "./style.css";
import { marked } from "marked";
import DOMPurify from "dompurify";
import * as pdfjs from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { markdownSegments, pdfSegments, mappedScroll } from "./segments.js";
pdfjs.GlobalWorkerOptions.workerSrc = worker;
const $ = (s) => document.querySelector(s),
  left = $("#original"),
  right = $("#translated");
let segments = [],
  pdf = null,
  controller = null,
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
function block(segment, translation = false) {
  const e = document.createElement("article");
  e.className = "block";
  e.dataset.block = segment.id;
  if (translation) {
    const tag = document.createElement("small");
    tag.textContent = `${String(segments.indexOf(segment) + 1).padStart(2, "0")} / 对应段落`;
    e.append(tag);
    const content = document.createElement("div");
    content.className = "content";
    if (segment.translation)
      content.innerHTML = safe(marked.parse(segment.translation));
    else {
      content.textContent = "等待翻译…";
      e.classList.add("pending");
    }
    e.append(content);
  } else e.innerHTML = safe(segment.html || marked.parse(segment.text));
  return e;
}
function drawTranslations() {
  right.replaceChildren();
  let page = 0;
  for (const s of segments) {
    if (s.page && s.page !== page) {
      page = s.page;
      const h = document.createElement("div");
      h.className = "page-divider";
      h.textContent = `PAGE ${page}`;
      right.append(h);
    }
    right.append(block(s, true));
  }
}
function setBusy(value) {
  busy = value;
  $("#file").disabled = value;
  $("#translate").disabled = value;
  $("#stop").hidden = !value;
  $("#export").disabled = value;
  $("#pdf-example").disabled = value;
}
function highlight(ids, reveal = false) {
  selected = ids;
  for (const pane of [left, right]) {
    pane
      .querySelectorAll(".selected")
      .forEach((e) => e.classList.remove("selected"));
    for (const id of ids)
      pane
        .querySelectorAll(`[data-block="${id}"]`)
        .forEach((e) => e.classList.add("selected"));
  }
  if (ids.length && reveal) {
    const e = right.querySelector(`[data-block="${ids[0]}"]`);
    if (e) {
      const r = e.getBoundingClientRect(),
        p = right.getBoundingClientRect();
      if (r.top < p.top || r.bottom > p.bottom) {
        activePane = left;
        right.scrollTop += r.top - p.top - 30;
      }
    }
  }
}
left.addEventListener("mouseup", () => {
  const selection = getSelection();
  if (selection?.rangeCount && !selection.isCollapsed) {
    const range = selection.getRangeAt(0);
    const ids = new Set();
    left.querySelectorAll("[data-block]").forEach((e) => {
      if (range.intersectsNode(e)) ids.add(e.dataset.block);
    });
    highlight([...ids], true);
  }
});
left.addEventListener("touchend", () =>
  setTimeout(() => left.dispatchEvent(new Event("mouseup")), 80),
);
for (const pane of [left, right]) {
  pane.addEventListener("click", (e) => {
    if (!getSelection()?.isCollapsed) return;
    const target = e.target.closest("[data-block]");
    if (target) highlight([target.dataset.block], pane === left);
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
      for (const s of segments) {
        const a = pane.querySelector(`[data-block="${s.id}"]`),
          b = target.querySelector(`[data-block="${s.id}"]`);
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
const demo = `# A little room for curiosity\n\nReading in another language is an invitation to see familiar things from a new perspective. You do not need to understand every word to discover something meaningful.\n\n## Read slowly. Notice more.\n\nA good question can be more valuable than a quick answer. Pause at an interesting sentence, follow the thought, and give the idea a little room to grow.\n\n> The purpose of reading is not simply to finish a page, but to begin a conversation with an idea.\n\n## Two languages, one thought\n\nTry selecting this paragraph on the left. The corresponding Chinese paragraph will light up on the right. Both sides follow the same thread, even when the words take up different amounts of space.\n\n## Make it your own\n\nOpen an English Markdown document or a PDF with selectable text. The original stays on the left, while its translation appears on the right, one passage at a time.\n\n- Keep technical terms consistent.\n- Read the original when a nuance matters.\n- Let translation support your own understanding.\n\n## A note on attention\n\nWhen we read, we move between details and the larger picture. A single unfamiliar word might slow us down, but that pause can reveal a connection we would otherwise miss.\n\nThere is no need to rush. Take the time to look back, compare the two passages, and decide what the author is really trying to say. Understanding grows through these small acts of attention.`;
const demoZh = [
  "# 给好奇心留一点空间",
  "用另一种语言阅读，像是受邀换一个角度看待熟悉的事物。你不必理解每一个词，也能发现有意义的内容。",
  "## 读慢一些，看见更多。",
  "一个好问题，有时比匆忙的答案更有价值。在有趣的句子前停一停，顺着思路走下去，给想法一点生长的空间。",
  "> 阅读的目的，不只是翻完一页，而是开始与一个想法对话。",
  "## 两种语言，同一个想法",
  "试着选中左侧这一段文字，右侧对应的中文段落也会亮起。即使两种语言占据不同的篇幅，它们也会沿着同一条思路前进。",
  "## 开始你自己的阅读",
  "打开一份英文 Markdown 文档或包含可选文字的 PDF。左侧保留原文，右侧逐段呈现译文。",
  "- 保持术语一致。\n- 需要体会细微差别时，回到原文。\n- 让翻译帮助你形成自己的理解。",
  "## 关于专注",
  "阅读时，我们在细节与全局之间来回移动。一个陌生的词可能让我们放慢速度，但那一刻的停顿，也许会揭示原本错过的联系。",
  "无需着急。花一点时间回看、对照两段文字，想一想作者真正要说的是什么。理解就在这些细微的专注中逐渐生长。",
];
function showMarkdown(text, translations = []) {
  left.classList.remove("pdf");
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
  const file = e.target.files[0];
  if (!file || busy) return;
  if (file.size > 30 * 1024 * 1024) {
    status("文件过大，请选择 30 MB 以内的文件。");
    e.target.value = "";
    return;
  }
  setBusy(true);
  status("正在读取文档…");
  try {
    if (pdf) {
      await pdf.destroy();
      pdf = null;
    }
    if (file.name.toLowerCase().endsWith(".pdf")) await openPDF(file);
    else {
      const text = await file.text();
      if (text.length > 400000)
        throw Error("Markdown 内容过长，请分章导入（最多 40 万字符）。");
      showMarkdown(text);
    }
    $("#title").textContent = file.name;
    $("#meta").textContent =
      `${segments.length} 个段落 · ${file.name.toLowerCase().endsWith(".pdf") ? "PDF 原版排版" : "Markdown"} · 本地解析`;
    status(
      segments.length
        ? "已打开。点击「翻译全文」生成中文译文。"
        : "未检测到可选文字。这可能是扫描件，目前暂不支持 OCR。",
    );
    $("#progress").textContent = "段落对齐 · 双向联动";
  } catch (err) {
    status("打开失败：" + err.message);
  } finally {
    setBusy(false);
    e.target.value = "";
  }
});
async function openPDF(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  if (pdf.numPages > 80) throw Error("当前支持最多 80 页，请拆分 PDF 后打开。");
  segments = [];
  left.replaceChildren();
  right.replaceChildren();
  left.classList.add("pdf");
  for (let n = 1; n <= pdf.numPages; n++) {
    status(`正在解析 PDF ${n} / ${pdf.numPages} 页…`);
    const page = await pdf.getPage(n),
      base = page.getViewport({ scale: 1 }),
      width = Math.max(120, left.clientWidth - (innerWidth < 760 ? 10 : 36)),
      viewport = page.getViewport({ scale: width / base.width });
    const content = await page.getTextContent();
    const groups = pdfSegments(content.items, n);
    segments.push(...groups);
    const wrap = document.createElement("div");
    wrap.className = "pdf-page";
    wrap.style.width = viewport.width + "px";
    wrap.style.height = viewport.height + "px";
    wrap.style.setProperty("--scale-factor", viewport.scale);
    wrap.style.setProperty("--total-scale-factor", viewport.scale);
    wrap.dataset.page = n;
    const canvas = document.createElement("canvas"),
      ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.height = viewport.height + "px";
    const layer = document.createElement("div");
    layer.className = "textLayer";
    wrap.append(canvas, layer);
    left.append(wrap);
    await page.render({
      canvasContext: canvas.getContext("2d"),
      viewport,
      transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0],
    }).promise;
    const textLayer = new pdfjs.TextLayer({
      textContentSource: content,
      container: layer,
      viewport,
    });
    await textLayer.render();
    const indices = content.items
      .map((v, i) => (typeof v.str === "string" ? i : null))
      .filter((v) => v !== null);
    textLayer.textDivs.forEach((div, i) => {
      const group = groups.find((g) => g.indices.includes(indices[i]));
      if (group) div.dataset.block = group.id;
    });
  }
  drawTranslations();
  left.scrollTop = right.scrollTop = 0;
}
async function readConfig() {
  try {
    const r = await fetch("./api/config");
    if (!r.ok) throw Error();
    config = await r.json();
  } catch {
    config = { configured: false, unreachable: true };
  }
  $("#provider-status").textContent = config.configured
    ? `翻译服务已就绪 · ${config.model}`
    : config.unreachable
      ? "无法连接翻译后端，请启动服务器后重试。"
      : "尚未配置翻译 API。请管理员在服务器配置服务地址、模型和密钥文件后启用。";
}
readConfig();
$("#settings").onclick = () => {
  readConfig();
  $("#access").value = sessionStorage.getItem("reader-access") || "";
  $("#config").showModal();
};
$("#save-settings").onclick = () =>
  sessionStorage.setItem("reader-access", $("#access").value);
$("#stop").onclick = () => controller?.abort();
$("#translate").onclick = async () => {
  await readConfig();
  if (!config.configured) {
    $("#config").showModal();
    return;
  }
  if (!segments.length) return;
  setBusy(true);
  controller = new AbortController();
  let done = segments.filter((s) => s.translation).length;
  try {
    for (const s of segments) {
      if (s.translation) continue;
      status(`正在翻译第 ${++done} / ${segments.length} 段…`);
      const response = await fetch("./api/translate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Reader-Token": sessionStorage.getItem("reader-access") || "",
        },
        body: JSON.stringify({ text: s.text }),
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "翻译失败");
      s.translation = result.translation;
      const old = right.querySelector(`[data-block="${s.id}"]`);
      old.replaceWith(block(s, true));
      $("#progress").textContent = `${done} / ${segments.length} 段已完成`;
      highlight(selected);
    }
    status("全文翻译完成。选中原文，即可对照对应中文。");
  } catch (e) {
    status(
      e.name === "AbortError"
        ? "已停止，已完成的译文已保留；再次点击可继续。"
        : e.message + " 已完成的译文已保留，可重试。",
    );
  } finally {
    controller = null;
    setBusy(false);
  }
};
$("#export").onclick = () => {
  const content = segments
      .map((s) => `${s.text}\n\n${s.translation || "（此段尚未翻译）"}\n\n---`)
      .join("\n\n"),
    url = URL.createObjectURL(
      new Blob([content], { type: "text/markdown;charset=utf-8" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = $("#title").textContent.replace(/\.[^.]+$/, "") + "-双语.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
window.addEventListener("beforeunload", (e) => {
  if (
    segments.some((s) => s.translation) &&
    $("#meta").textContent !== "内置双语示例"
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
});

$("#pdf-example").onclick = async () => {
  if (busy) return;
  setBusy(true);
  try {
    if (pdf) await pdf.destroy();
    const response = await fetch("./example.pdf");
    if (!response.ok) throw Error("示例加载失败");
    await openPDF(await response.blob());
    const translations = [
      "跨越语言的阅读",
      "一个好问题，能开启一种新的观察方式。慢慢来，顺着思路继续。",
      "选中这一段，就能找到它对应的中文译文。",
    ];
    segments.forEach((s, i) => (s.translation = translations[i]));
    drawTranslations();
    $("#title").textContent = "阅读示例.pdf";
    $("#meta").textContent = "内置双语示例";
    status("PDF 示例：原版排版与文字选择层，点击或选中原文以高亮中文。");
  } catch (e) {
    status(e.message);
  } finally {
    setBusy(false);
  }
};
