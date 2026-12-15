import { noteMarkdown } from "./note-markdown.js";
import { t } from "./locale.js";
// Explicit allow-list. Opt in per reflection. Identifiers stay local.
function sectionsFor(note, tags, flags) {
  const sections = [];
  const add = (type, text) => {
    if (text) sections.push({ type, text });
  };
  if (flags.title) add("title", note.title);
  if (flags.date) add("plain", note.created.slice(0, 10));
  if (note.body.trim()) add("body", note.body);
  for (const r of note.references) {
    const source = flags.source ? " · " + r.source.split(/[\\/]/).at(-1) : "";
    add("quote", t("摘录") + source + "\n" + r.anchor.quoteSnapshot);
    if (r.id && flags.reflections?.has(r.id)) add("plain", r.reflection);
  }
  if (flags.tags)
    add(
      "plain",
      tags
        .filter((tag) => note.tags.includes(tag.id))
        .map((tag) => "#" + tag.name)
        .join(" "),
    );
  if (flags.brand) add("plain", "rrc. · Read. Reflect. Connect.");
  return sections;
}

export function shareText(note, tags, flags = {}) {
  return sectionsFor(note, tags, flags)
    .map(({ type, text }) => {
      if (type === "title") return "# " + text;
      if (type === "quote") return "> " + text.replaceAll("\n", "\n> ");
      return text;
    })
    .join("\n\n");
}

// Walk the same sanitized markup as the note view. Quotes and metadata are literal.
function imageRuns(sections) {
  const runs = [];
  function add(text, style = {}) {
    if (text) runs.push({ text, style });
  }
  function newline() {
    if (runs.length && !runs.at(-1).text.endsWith("\n")) add("\n");
  }
  function visit(node, style) {
    if (node.nodeType === 3) {
      if (!style.code && /^\s*\n\s*$/.test(node.data)) return;
      add(node.data, style);
      return;
    }
    const tag = node.localName;
    const block = /^(p|h[1-6]|li|ul|ol|blockquote|pre|tr|hr)$/.test(tag);
    if (block) newline();
    const next = { ...style };
    if (/^h[1-6]$/.test(tag)) next.heading = true;
    if (tag === "strong" || tag === "th") next.bold = true;
    if (tag === "em") next.italic = true;
    if (tag === "a") next.link = true;
    if (tag === "del") next.strike = true;
    if (tag === "code") next.code = true;
    if (tag === "blockquote") next.quote = true;
    if (tag === "li") {
      const list = node.parentElement;
      add(
        list.localName === "ol"
          ? Array.prototype.indexOf.call(list.children, node) + 1 + ". "
          : "• ",
        next,
      );
    }
    if (tag === "br") add("\n", next);
    if (tag === "hr") add("────────", next);
    if ((tag === "td" || tag === "th") && node.previousElementSibling)
      add("  │  ", next);
    for (const child of node.childNodes) visit(child, next);
    if (block) newline();
  }
  for (const { type, text } of sections) {
    if (runs.length) {
      newline();
      add("\n");
    }
    if (type === "body") {
      const root = document.createElement("div");
      root.innerHTML = noteMarkdown(text);
      visit(root, {});
    } else add(text, { heading: type === "title", quote: type === "quote" });
  }
  return runs;
}
export function layoutRuns(runs, width, rows, measure) {
  const pages = [[]],
    segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let line = [],
    x = 0;
  function push() {
    if (pages.at(-1).length >= rows) pages.push([]);
    pages.at(-1).push(line);
    line = [];
    x = 0;
  }
  for (const { text, style } of runs) {
    for (const { segment } of segmenter.segment(text)) {
      if (segment === "\n") {
        push();
        continue;
      }
      let run = line.at(-1);
      if (run?.style !== style) run = null;
      let size = measure((run?.text ?? "") + segment, style);
      if (line.length && (run?.x ?? x) + size > width) {
        push();
        run = null;
        size = measure(segment, style);
      }
      if (!run) {
        run = { text: "", x, style };
        line.push(run);
      }
      run.text += segment;
      run.width = size;
      x = run.x + size;
    }
  }
  if (line.length) push();
  return pages;
}
export function paginate(text, width, rows, measure) {
  return layoutRuns([{ text, style: {} }], width, rows, measure).map((page) =>
    page.map((line) => line.map((run) => run.text).join("")),
  );
}
function font(style) {
  return [
    style.italic ? "italic" : "normal",
    style.bold || style.heading ? "700" : "400",
    style.heading ? "46px" : style.code ? "34px" : "38px",
    style.code ? "monospace" : "Georgia, serif",
  ].join(" ");
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function share(note, tags, signal) {
  const d = document.createElement("dialog");
  d.className = "share";
  document.body.append(d);
  const flags = { reflections: new Set() };
  let index = 0,
    pages,
    text;
  function el(tag, label, parent = d) {
    const e = document.createElement(tag);
    e.textContent = label ?? "";
    parent.append(e);
    return e;
  }
  const header = el("div");
  el("h2", t("分享预览"), header);
  el("p", t("仅分享正文与摘录。请检查内容是否含私人信息。"), header);
  const options = el("div", "", header);
  for (const [key, label] of Object.entries({
    title: "标题",
    date: "日期",
    tags: "标签",
    source: "来源",
    brand: "品牌",
  })) {
    const box = el("input", "", el("label", t(label), options));
    box.type = "checkbox";
    box.onchange = () => {
      flags[key] = box.checked;
      update();
    };
  }
  note.references.forEach((r, i) => {
    if (!r.id || !r.reflection?.trim()) return;
    const box = el(
      "input",
      "",
      el("label", t("引用思考") + " " + (i + 1), options),
    );
    box.type = "checkbox";
    box.onchange = () => {
      if (box.checked) flags.reflections.add(r.id);
      else flags.reflections.delete(r.id);
      update();
    };
  });
  const canvas = el("canvas");
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext("2d");
  ctx.font = "38px Georgia, serif";
  const tools = el("div"),
    msg = el("p");
  msg.setAttribute("role", "status");
  function button(name, action) {
    const b = el("button", t(name), tools);
    b.onclick = async () => {
      try {
        await action();
      } catch (e) {
        if (!signal.aborted) msg.textContent = t(e.message);
      }
    };
    return b;
  }
  const prev = button("上一页", () => {
      index--;
      paint();
    }),
    next = button("下一页", () => {
      index++;
      paint();
    });
  function paint() {
    ctx.fillStyle = "#E7CBD7";
    ctx.fillRect(0, 0, 1080, 1440);
    ctx.fillStyle = "#382C35";
    pages[index].forEach((line, i) => {
      const y = 132 + i * 63;
      if (line.some((r) => r.style.quote)) {
        ctx.fillStyle = "#916779";
        ctx.fillRect(82, y - 45, 5, 63);
      }
      for (const { text, x, width, style } of line) {
        const left = 104 + x;
        if (style.code) {
          ctx.fillStyle = "#382c3512";
          ctx.fillRect(left, y - 39, width, 50);
        }
        ctx.font = font(style);
        ctx.fillStyle = "#382C35";
        ctx.fillText(text, left, y);
        if (style.link) ctx.fillRect(left, y + 5, width, 2);
        if (style.strike) ctx.fillRect(left, y - 12, width, 2);
      }
    });
    ctx.font = "38px Georgia, serif";
    ctx.fillStyle = "#382C35";
    ctx.fillText(index + 1 + " / " + pages.length, 82, 1365);
    prev.disabled = index === 0;
    next.disabled = index === pages.length - 1;
    msg.textContent = index + 1 + " / " + pages.length;
  }
  function update() {
    index = 0;
    text = shareText(note, tags, flags);
    pages = layoutRuns(
      imageRuns(sectionsFor(note, tags, flags)),
      894,
      19,
      (s, style) => {
        ctx.font = font(style);
        return ctx.measureText(s).width;
      },
    );
    paint();
  }
  function png() {
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error(t("图片导出失败"))))),
    );
  }
  button("下载当前页 PNG", async () => {
    const name = "note-" + (index + 1) + ".png",
      file = await png();
    signal.throwIfAborted();
    download(file, name);
  });
  button("完整 Markdown", () =>
    download(
      new Blob([text], { type: "text/markdown;charset=utf-8" }),
      "note.md",
    ),
  );
  button("复制", async () => {
    await navigator.clipboard.writeText(text);
    msg.textContent = t("已复制");
  });
  if (navigator.share) button("系统分享", () => navigator.share({ text }));
  button("截图模式", () => d.classList.toggle("clean"));
  canvas.onclick = () => d.classList.remove("clean");
  button("关闭", () => d.close());
  const close = () => {
    d.close();
    d.remove();
  };
  signal.addEventListener("abort", close, { once: true });
  d.onclose = () => {
    signal.removeEventListener("abort", close);
    d.remove();
  };
  update();
  d.showModal();
}
