import { renderedOffsets, overlappingUnits } from "../alignment.mjs";
export function flatText(pane, id) {
  const nodes = [];
  for (const root of pane.querySelectorAll(`[data-block="${id}"]`)) {
    const content =
      pane.id === "translated" ? root.querySelector(".content") : root;
    if (!content) continue;
    const walk = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode())) nodes.push(node);
  }
  return { nodes, text: nodes.map((n) => n.data).join("") };
}
export function textRange(flat, start, end) {
  const range = document.createRange();
  let pos = 0,
    begun = false;
  for (const node of flat.nodes) {
    const next = pos + node.length;
    if (!begun && start < next) {
      range.setStart(node, Math.max(0, start - pos));
      begun = true;
    }
    if (begun && end <= next) {
      range.setEnd(node, Math.max(0, end - pos));
      return range;
    }
    pos = next;
  }
  if (begun) {
    const n = flat.nodes.at(-1);
    range.setEnd(n, n.length);
    return range;
  }
  return null;
}
export function selectedOffsets(flat, range) {
  let pos = 0,
    start = Infinity,
    end = -1;
  for (const node of flat.nodes) {
    if (range.intersectsNode(node)) {
      let a = 0,
        b = node.length;
      while (a < b) {
        const m = (a + b) >> 1;
        if (range.comparePoint(node, m) < 0) a = m + 1;
        else b = m;
      }
      const first = a;
      a = 0;
      b = node.length;
      while (a < b) {
        const m = Math.ceil((a + b) / 2);
        if (range.comparePoint(node, m) > 0) b = m - 1;
        else a = m;
      }
      if (a > first) {
        start = Math.min(start, pos + first);
        end = Math.max(end, pos + a);
      }
    }
    pos += node.length;
  }
  return end > start ? { start, end } : null;
}
export function lineAt(pane, event) {
  const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  let node = caret?.offsetNode,
    offset = caret?.offset;
  if (!node && document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(event.clientX, event.clientY);
    node = r?.startContainer;
    offset = r?.startOffset;
  }
  if (node?.nodeType !== Node.TEXT_NODE || !pane.contains(node)) return null;
  const owner = node.parentElement.closest("[data-block]");
  if (!owner) return null;
  const flat = flatText(pane, owner.dataset.block);
  if (!flat.nodes.includes(node)) return null;
  let index = offset;
  for (const n of flat.nodes) {
    if (n === node) break;
    index += n.length;
  }
  index = Math.min(index, flat.text.length - 1);
  if (index < 0) return null;
  const rect = (i) => textRange(flat, i, i + 1)?.getBoundingClientRect();
  const baseline = rect(index);
  if (!baseline?.height) return null;
  const same = (i) => {
    const r = rect(i);
    return (
      r && Math.abs(r.top - baseline.top) < Math.max(2, baseline.height * 0.4)
    );
  };
  let start = index,
    end = index + 1;
  while (start > 0 && index - start < 600 && same(start - 1)) start--;
  while (end < flat.text.length && end - index < 600 && same(end)) end++;
  return {
    id: owner.dataset.block,
    flat,
    start,
    end,
    range: textRange(flat, start, end),
  };
}
export function mappedRanges(pane, id, source, alignment, start, end) {
  const flat = flatText(pane, id),
    map = renderedOffsets(source, flat.text);
  if (flat.text === source) return overlappingUnits(alignment, start, end);
  const raw = map.slice(start, end).filter(Number.isInteger);
  if (!raw.length) return [];
  return overlappingUnits(alignment, raw[0], raw.at(-1) + 1);
}
export function rawRange(pane, id, raw, start, end) {
  const flat = flatText(pane, id),
    map = renderedOffsets(raw, flat.text);
  if (flat.text === raw) return textRange(flat, start, end);
  const indices = [];
  map.forEach((v, i) => {
    if (v !== null && v >= start && v < end) indices.push(i);
  });
  return indices.length
    ? textRange(flat, indices[0], indices.at(-1) + 1)
    : null;
}
export function paint(name, ranges) {
  if (globalThis.CSS?.highlights && globalThis.Highlight) {
    CSS.highlights.set(name, new Highlight(...ranges.filter(Boolean)));
    return true;
  }
  return false;
}
export function revealRange(pane, range) {
  if (!range) return;
  const r = range.getBoundingClientRect(),
    p = pane.getBoundingClientRect();
  if (r.top < p.top + 10 || r.bottom > p.bottom - 10)
    pane.scrollTop += r.top - p.top - 35;
}
