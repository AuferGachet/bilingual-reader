import { flatText, textRange } from "./precise-highlight.js";

export function studyLayer({ left, parse, signal }) {
  const layer = document.createElement("div");
  layer.className = "study-layer";
  layer.setAttribute("aria-hidden", "true");
  left.append(layer);
  let marks = [],
    references = [],
    focused,
    frame;
  const segments = new Map(parse.segments.map((s) => [s.id, s]));
  function boxes(asset) {
    if (
      asset.documentId !== parse.documentId ||
      asset.target.resolutionState !== "exact"
    )
      return [];
    const rects = [];
    for (const r of asset.target.ranges) {
      const s = segments.get(r.segmentKey),
        flat = flatText(left, r.segmentKey);
      if (
        !s?.reliable ||
        flat.text !== s.text ||
        flat.text.slice(r.start, r.end) !== r.exact
      )
        return [];
      const range = textRange(flat, r.start, r.end);
      if (!range) return [];
      rects.push(...range.getClientRects());
    }
    return rects.filter((r) => r.width > 0 && r.height > 0);
  }
  function draw() {
    layer.replaceChildren();
    const base = layer.getBoundingClientRect(),
      seen = new Set(),
      counts = new Map(),
      overlaps = new Map();
    for (const mark of marks.toSorted(
      (a, b) => Number(b.id === focused) - Number(a.id === focused),
    )) {
      for (const r of boxes(mark)) {
        const key = [r.left, r.top, r.width, r.height].join();
        if (seen.has(key)) {
          const y = Math.round(r.top - base.top);
          overlaps.set(y, (overlaps.get(y) ?? 1) + 1);
          continue;
        }
        seen.add(key);
        const line = document.createElement("i");
        line.dataset.style = mark.style;
        Object.assign(line.style, {
          color: mark.color,
          zIndex: mark.id === focused ? "2" : "1",
          top: r.top - base.top + "px",
          left: r.left - base.left + "px",
          width: r.width + "px",
          height: r.height + "px",
        });
        layer.append(line);
      }
    }
    for (const [top, n] of overlaps) {
      const badge = document.createElement("b");
      badge.textContent = "×" + n;
      badge.style.cssText = "left:auto;right:1px;top:" + top + "px";
      layer.append(badge);
    }
    for (const ref of references) {
      const r = boxes(ref)[0];
      if (r) {
        const y = Math.round(r.top - base.top);
        counts.set(y, (counts.get(y) ?? 0) + 1);
      }
    }
    for (const [top, n] of counts) {
      const dot = document.createElement("b");
      dot.textContent = "↗" + n;
      dot.style.top = top + "px";
      layer.append(dot);
    }
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }
  left.addEventListener("pdf-rendered", schedule, { signal });
  const observer = new ResizeObserver(schedule);
  observer.observe(left);
  for (const page of left.querySelectorAll(".pdf-page")) observer.observe(page);
  document.fonts?.addEventListener("loadingdone", schedule, { signal });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    layer.remove();
  });
  return (items, refs, focus) => {
    marks = items;
    references = refs;
    focused = focus;
    schedule();
  };
}
