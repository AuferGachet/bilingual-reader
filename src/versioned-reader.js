import { t } from "./experience/locale.js";
import {
  flatText,
  lineAt,
  textRange,
  revealRange,
  paint,
} from "./precise-highlight.js";
import {
  alignmentSpecVersion,
  pdfPage,
  snapshot,
  specs,
  textParse,
} from "./snapshot.js";

// Legacy quotes have no version or offsets. Never pick one of several hits.
export function uniqueQuote(text, quote) {
  if (!quote) return -1;
  const start = text.indexOf(quote);
  return start >= 0 && text.indexOf(quote, start + 1) === -1 ? start : -1;
}
export async function parseFile(file, name, pdfjs) {
  const bytes = await file.arrayBuffer();
  if (!/\.pdf$/i.test(name))
    return snapshot(
      bytes,
      textParse(await file.text(), /\.txt$/i.test(name) ? "txt" : "md"),
    );
  const task = pdfjs.getDocument({
    data: bytes.slice(0),
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 80) throw Error("PDF 上限 80 页");
    const segments = [];
    for (let page = 1; page <= doc.numPages; page++) {
      const content = await (await doc.getPage(page)).getTextContent();
      segments.push(...pdfPage(content.items, page));
    }
    return snapshot(bytes, {
      ...specs,
      parserName: "pdfjs",
      parserVersion: pdfjs.version,
      pageCount: doc.numPages,
      segments,
    });
  } finally {
    await task.destroy();
  }
}

export function selectedAnchor(parse, selection, pane) {
  const ranges = selection.map(({ id, start, end }) => {
    const s = parse.segments.find((x) => x.id === id);
    if (!s?.reliable || flatText(pane, id).text !== s.text)
      throw Error(t("当前排版只能定位到页或段落，无法确认选区。"));
    return { segmentKey: id, start, end, exact: s.text.slice(start, end) };
  });
  if (!ranges.length) throw Error("请先选择原文");
  return {
    parseId: parse.id,
    ranges,
    quoteSnapshot: ranges.map((r) => r.exact).join("\n"),
  };
}
export function translationRequest(parseId, s, language, range) {
  return {
    operationId: crypto.randomUUID(),
    parseId,
    segmentKey: s.id,
    sourceHash: s.sourceHash,
    targetLanguage: language,
    alignmentSpecVersion,
    range,
  };
}

export function readingSession({
  api,
  left,
  parse,
  position,
  status,
  signal,
  select,
}) {
  const path = "/v2/reading-positions/" + parse.documentId;
  let revision = position?.revision ?? 0,
    epoch = 0,
    preview = null,
    timer,
    scrollIntent = false,
    queue = Promise.resolve();
  let show = true,
    highlighted = [];
  function paintPosition(ranges) {
    highlighted = ranges;
    paint(
      "reader-position",
      show
        ? ranges.map((r) =>
            textRange(flatText(left, r.segmentKey), r.start, r.end),
          )
        : [],
    );
  }
  const segments = new Map(parse.segments.map((s) => [s.id, s]));
  function jump(target) {
    if (signal.aborted || !target) return;
    if (
      target.resolutionState === "degraded" &&
      segments.has(target.segmentHint)
    ) {
      left
        .querySelector('[data-block="' + target.segmentHint + '"]')
        ?.scrollIntoView({ block: "start" });
      status("仅恢复到原段落，无法验证文字位置。");
      return;
    }
    if (target.resolutionState === "degraded" && target.pageHint) {
      left
        .querySelector('[data-page="' + target.pageHint + '"]')
        ?.scrollIntoView({ block: "start" });
      status(t("仅恢复到原页，无法验证文字位置。"));
      return;
    }
    if (
      target.resolutionState !== "exact" ||
      target.ranges.some((r) => {
        const s = segments.get(r.segmentKey);
        return (
          !s?.reliable ||
          flatText(left, s.id).text !== s.text ||
          s.text.slice(r.start, r.end) !== r.exact
        );
      })
    ) {
      status(
        target.resolutionState === "ambiguous"
          ? t("原文有多处匹配，请重新确认。")
          : "原文位置失配，未自动跳转。",
      );
      return;
    }
    const first = target.ranges[0];
    if (preview === null) paintPosition(target.ranges);
    else
      select(
        target.ranges.map((r) => ({
          id: r.segmentKey,
          start: r.start,
          end: r.end,
        })),
      );
    revealRange(
      left,
      textRange(flatText(left, first.segmentKey), first.start, first.end),
    );
  }
  function save(anchor) {
    if (preview !== null || signal.aborted) return;
    paintPosition(anchor.ranges || []);
    const pendingEpoch = epoch;
    queue = queue
      .then(async () => {
        if (signal.aborted || pendingEpoch !== epoch) return;
        if (revision === null) {
          const latest = await api(path, { signal });
          signal.throwIfAborted();
          if (!Number.isSafeInteger(latest?.revision))
            throw Error(t("请重新打开文档确认位置"));
          revision = latest.revision;
        }
        const result = await api(path, {
          signal,
          method: "PUT",
          body: {
            ...anchor,
            revision,
            operationId: crypto.randomUUID(),
            intent: "reading",
          },
        });
        revision = result.revision;
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (e.status === 409) {
          // Discard inputs queued before the conflict. Only fresh intent can rebase.
          epoch++;
          clearTimeout(timer);
          scrollIntent = false;
          revision = null;
        }
        status(t("阅读位置未同步：") + t(e.message));
      });
    return queue;
  }
  function paragraph(id) {
    if (parse.parserName !== "marked" || !segments.has(id)) return;
    status(t("只能保存到段落，无法验证文字位置。"));
    return save({ parseId: parse.id, segmentHint: id });
  }
  function follow() {
    if (
      !scrollIntent ||
      preview !== null ||
      signal.aborted ||
      !getSelection()?.isCollapsed
    )
      return;
    scrollIntent = false;
    const box = left.getBoundingClientRect(),
      top = box.top + box.height * 0.35;
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > top && r.top < box.bottom;
    };
    const page = [...left.querySelectorAll("[data-page]")].find(visible);
    const el = [...(page || left).querySelectorAll("[data-block]")].find(
      visible,
    );
    const seg = segments.get(el?.dataset.block);
    if (seg?.reliable && flatText(left, seg.id).text === seg.text) {
      const r = el.getBoundingClientRect();
      const line = lineAt(left, {
        clientX: r.left + 4,
        clientY: Math.max(top, r.top + 5),
      });
      if (line?.id === seg.id && line.end > line.start) {
        save(selectedAnchor(parse, [line], left));
        return;
      }
      const start = line?.id === seg.id ? line.start : 0;
      const part = new Intl.Segmenter("und", {
        granularity: "grapheme",
      }).segment(seg.text);
      for (const g of part) {
        if (g.index < start || !g.segment.trim()) continue;
        save(
          selectedAnchor(
            parse,
            [{ id: seg.id, start: g.index, end: g.index + g.segment.length }],
            left,
          ),
        );
        return;
      }
    }
    if (page) save({ parseId: parse.id, pageHint: Number(page.dataset.page) });
    else paragraph(seg?.id);
  }
  left.addEventListener(
    "rrc-layout",
    () => {
      clearTimeout(timer);
      scrollIntent = false;
      if (preview !== null || !highlighted.length) return;
      const r = highlighted[0];
      requestAnimationFrame(() => {
        if (
          !signal.aborted &&
          left.clientWidth &&
          preview === null &&
          !scrollIntent
        )
          revealRange(
            left,
            textRange(flatText(left, r.segmentKey), r.start, r.end),
          );
      });
    },
    { signal },
  );
  for (const type of ["wheel", "touchmove", "keydown"])
    left.addEventListener(
      type,
      (e) => {
        if (
          type === "keydown" &&
          ![
            "ArrowDown",
            "ArrowUp",
            "PageUp",
            "PageDown",
            "Home",
            "End",
            " ",
          ].includes(e.key)
        )
          return;
        preview = null;
        scrollIntent = true;
      },
      { passive: true, signal },
    );
  left.addEventListener(
    "scroll",
    () => {
      if (!scrollIntent || preview !== null) return;
      clearTimeout(timer);
      timer = setTimeout(follow, 350);
    },
    { signal },
  );
  left.addEventListener(
    "click",
    (e) => {
      if (!getSelection()?.isCollapsed) return;
      clearTimeout(timer);
      scrollIntent = false;
      preview = null;
      const line = lineAt(left, e);
      const page = e.target.closest("[data-page]");
      if (!line || !segments.get(line.id)?.reliable) {
        if (page)
          save({ parseId: parse.id, pageHint: Number(page.dataset.page) });
        else paragraph(e.target.closest("[data-block]")?.dataset.block);
        return;
      }
      try {
        save(selectedAnchor(parse, [line], left));
      } catch (err) {
        if (!paragraph(line.id)) status(err.message);
      }
    },
    { signal },
  );
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    paint("reader-position", []);
  });
  return {
    restore() {
      jump(position?.target);
    },
    toggle() {
      show = !show;
      paintPosition(highlighted);
      return show;
    },
    mark(selection) {
      preview = null;
      clearTimeout(timer);
      scrollIntent = false;
      const s = selection.length === 1 && segments.get(selection[0].id);
      if (
        s &&
        parse.parserName === "marked" &&
        (!s.reliable || flatText(left, s.id).text !== s.text)
      )
        return paragraph(s.id);
      return save(selectedAnchor(parse, selection, left));
    },
    preview(target) {
      clearTimeout(timer);
      scrollIntent = false;
      preview ??= left.scrollTop;
      jump(target);
    },
    back() {
      if (preview !== null) {
        left.scrollTop = preview;
        preview = null;
        select([]);
        paint("reader-source", []);
      }
    },
  };
}

export async function mountReader({
  initialLanguage = "zh-CN",
  parse,
  position,
  api,
  status,
  left,
  signal,
  selection,
  select,
  changeLanguage,
  reparse,
  translateSelection,
}) {
  const controls = document.querySelector(".view-controls");
  const path = "/v2/documents/" + parse.documentId + "/anchors";
  const reader = readingSession({
    parse,
    position,
    api,
    status,
    left,
    signal,
    select,
  });
  const bar = document.createElement("span");
  bar.className = "reader-tools";
  controls.prepend(bar);
  signal.addEventListener("abort", () => bar.remove());
  function button(label, action, container = bar) {
    const b = document.createElement("button");
    b.textContent = label;
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        await action();
      } catch (e) {
        if (!signal.aborted) status(t(e.message));
      } finally {
        b.disabled = false;
      }
    };
    container.append(b);
    return b;
  }
  const language = document.createElement("select");
  language.add(new Option("简体中文", "zh-CN"));
  language.add(new Option("English", "en"));
  language.setAttribute("aria-label", "翻译目标语言");
  language.value = initialLanguage;
  language.onchange = () => changeLanguage(language.value);
  bar.append(language);
  const getSelection = () => selectedAnchor(parse, selection(), left);
  button("记录位置", () => reader.mark(selection()));
  const toggle = button("隐藏位置", () => {
    toggle.textContent = reader.toggle() ? "隐藏位置" : "显示位置";
  });
  button("保存定位", async () => {
    await api(path, {
      method: "POST",
      body: { ...getSelection(), operationId: crypto.randomUUID() },
    });
    await list();
  });
  button("返回阅读", () => reader.back());
  reader.translateSelection = translateSelection;
  button("翻译选区", () => translateSelection(getSelection().ranges));
  if (reparse)
    button("重新解析", async () => {
      if (confirm(t("创建新解析版本？原有译文将保留在旧版本中。")))
        await reparse();
    });
  const headings = parse.segments.filter((s) => s.heading);
  if (headings.length) {
    const toc = document.createElement("select");
    toc.setAttribute("aria-label", "目录");
    toc.add(new Option("目录", ""));
    for (const s of headings) toc.add(new Option(s.text.slice(0, 32), s.id));
    toc.onchange = () =>
      left.querySelector('[data-block="' + toc.value + '"]')?.scrollIntoView();
    bar.append(toc);
  }
  async function list() {
    const anchors = await api(path);
    if (signal.aborted) return;
    const container = document.querySelector("#note-list");
    container.replaceChildren();
    document.querySelector("#note-count").textContent =
      anchors.length + " 个定位";
    for (const { id, anchor, target, revision } of anchors) {
      const card = document.createElement("article");
      card.className = "note-card";
      const b = button(
        anchor.quoteSnapshot || "页 " + anchor.pageHint,
        () => reader.preview(target),
        card,
      );
      b.className = "note-ref";
      if (target.resolutionState !== "exact") {
        card.append(document.createTextNode(" · " + target.resolutionState));
        button(
          "以当前选区修复",
          async () => {
            const value = getSelection();
            if (confirm(t("仅修复这个定位？原文摘录将保留。"))) {
              await api(path + "/" + id, {
                method: "PATCH",
                body: {
                  ...value,
                  confirm: true,
                  revision,
                  operationId: crypto.randomUUID(),
                },
              });
              await list();
            }
          },
          card,
        );
      }
      container.append(card);
    }
  }
  reader.restore();
  await list();
  return reader;
}

export function bilingualMarkdown(segments) {
  return segments
    .map(
      (s) =>
        `${s.text}\n\n${(s.partial ? "（选区译文）" : "") + (s.translation || (s.stale ? "（旧版译文已失效）" : "（此段尚未翻译）"))}\n\n---`,
    )
    .join("\n\n");
}

// Use the same projection for live results, language changes and reopening.
export function displayTranslation(segment, records, parseId, language) {
  const ranges = new Map();
  let full;
  for (const t of records) {
    if (
      t.stale ||
      t.parseId !== parseId ||
      t.alignmentSpecVersion !== alignmentSpecVersion ||
      t.targetLanguage !== language ||
      t.segmentKey !== segment.id ||
      t.sourceHash !== segment.sourceHash
    )
      continue;
    if (t.range) ranges.set(t.range.start + ":" + t.range.end, t);
    else full = t;
  }
  if (!full && language === "zh-CN" && segment.publicTranslation)
    full = { translation: segment.publicTranslation };
  const valid = full ?? [...ranges.values()].at(-1);
  segment.partial = !!valid?.range;
  segment.translation =
    valid?.translation || (segment.literal ? segment.text : null);
  segment.alignment = valid?.alignment || [];
  segment.otherRanges = [...ranges.values()].filter((t) => t !== valid);
}
