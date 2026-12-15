import { t } from "./locale.js";
// Explicit allow-list. Neither reference reflections nor internal identifiers leave the app.
export function shareText(note, tags, flags = {}) {
  const sections = [];
  if (flags.title && note.title) sections.push("# " + note.title);
  if (flags.date) sections.push(note.created.slice(0, 10));
  if (note.body.trim()) sections.push(note.body);
  for (const r of note.references) {
    const source = flags.source ? " · " + r.source.split(/[\\/]/).at(-1) : "";
    sections.push(
      "> " +
        t("摘录") +
        source +
        "\n> " +
        r.anchor.quoteSnapshot.replaceAll("\n", "\n> "),
    );
  }
  if (flags.tags)
    sections.push(
      tags
        .filter((tag) => note.tags.includes(tag.id))
        .map((tag) => "#" + tag.name)
        .join(" "),
    );
  if (flags.brand) sections.push("rrc. · Read. Reflect. Connect.");
  return sections.filter(Boolean).join("\n\n");
}
export function paginate(text, width, rows, measure) {
  const pages = [[]],
    segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  function push(line) {
    if (pages.at(-1).length >= rows) pages.push([]);
    pages.at(-1).push(line);
  }
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const { segment } of segmenter.segment(paragraph)) {
      if (line && measure(line + segment) > width) {
        push(line);
        line = "";
      }
      line += segment;
    }
    push(line);
  }
  return pages;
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
  const flags = {};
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
        if (!signal.aborted) msg.textContent = e.message;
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
    pages[index].forEach((line, i) =>
      ctx.fillText(line, 82, 132 + i * 63, 916),
    );
    ctx.fillText(index + 1 + " / " + pages.length, 82, 1365);
    prev.disabled = index === 0;
    next.disabled = index === pages.length - 1;
    msg.textContent = index + 1 + " / " + pages.length;
  }
  function update() {
    index = 0;
    text = shareText(note, tags, flags);
    pages = paginate(text, 916, 19, (s) => ctx.measureText(s).width);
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
