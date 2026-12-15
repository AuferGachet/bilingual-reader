import { fail } from "../../store.mjs";
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
function boundary(parts, i) {
  return parts.containing(i)?.index === i;
}
const invalid = () => fail(400, "原文范围无效");
function evidence(s, start, end) {
  if (!s.reliable) return null;
  const refs = [];
  let covered = start;
  for (const m of s.mapping) {
    const a = Math.max(start, m.start),
      b = Math.min(end, m.end);
    if (a >= b) continue;
    // PDF layout may synthesize interior separators, never endpoint evidence.
    if (
      a > covered &&
      (covered === start || !s.page || s.text.slice(covered, a).trim())
    )
      return null;
    covered = b;
    if (s.page)
      refs.push([s.page, m.index, m.transform, a - m.start, b - m.start]);
    else {
      const literal = m.to - m.from === m.end - m.start;
      refs.push([
        literal ? m.from + a - m.start : m.from,
        literal ? m.from + b - m.start : m.to,
      ]);
    }
  }
  return refs.length && covered === end ? refs : null;
}
export function anchorFor(parse, input) {
  const { ranges, pageHint, quoteSnapshot } = input;
  if (input.parseId !== parse.id) fail(409, "解析版本已变化");
  if (
    (ranges === undefined || (Array.isArray(ranges) && !ranges.length)) &&
    !quoteSnapshot &&
    Number.isInteger(pageHint) &&
    pageHint >= 1 &&
    pageHint <= parse.pageCount
  )
    return {
      parseId: parse.id,
      pageHint,
      ranges: [],
      quoteSnapshot: "",
      resolutionState: "degraded",
    };
  if (
    !Array.isArray(ranges) ||
    !ranges.length ||
    ranges.length > parse.segments.length
  )
    invalid();
  const first = parse.segments.findIndex((s) => s.id === ranges[0]?.segmentKey);
  if (first < 0) invalid();
  let prefix = "",
    suffix = "";
  const refs = [];
  const checked = ranges.map((r, i) => {
    const s = parse.segments[first + i];
    if (!s || r?.segmentKey !== s.id) invalid();
    const { start, end, exact } = r;
    const parts = graphemes.segment(s.text);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start ||
      end > s.text.length ||
      !boundary(parts, start) ||
      (end < s.text.length && !boundary(parts, end)) ||
      (i > 0 && start !== 0) ||
      (i < ranges.length - 1 && end !== s.text.length) ||
      s.text.slice(start, end) !== exact
    )
      invalid();
    if (i === 0) {
      let a = Math.max(0, start - 64);
      if (a && !boundary(parts, a)) {
        const g = parts.containing(a);
        a = g.index + g.segment.length;
      }
      prefix = s.text.slice(a, start);
    }
    if (i === ranges.length - 1) {
      let b = Math.min(s.text.length, end + 64);
      if (b < s.text.length) b = parts.containing(b).index;
      suffix = s.text.slice(end, b);
    }
    refs.push(evidence(s, start, end));
    return { segmentKey: s.id, start, end, exact };
  });
  if (
    quoteSnapshot !== checked.map((r) => r.exact).join("\n") ||
    !quoteSnapshot.trim()
  )
    invalid();
  return {
    parseId: parse.id,
    offsetUnit: "utf16",
    ranges: checked,
    quoteSnapshot,
    prefix,
    suffix,
    pageHint: parse.segments[first].page ?? null,
    refs,
    resolutionState: refs.every(Boolean) ? "exact" : "degraded",
  };
}

// Paragraph hints are for reading progress only, never for quoted text.
export function positionFor(parse, input) {
  if (input.segmentHint === undefined) return anchorFor(parse, input);
  if (input.parseId !== parse.id) fail(409, "解析版本已变化");
  if (
    parse.parserName !== "marked" ||
    input.ranges !== undefined ||
    input.pageHint !== undefined ||
    input.quoteSnapshot !== undefined ||
    !parse.segments.some((s) => s.id === input.segmentHint)
  )
    fail(400, "段落位置无效");
  return {
    parseId: parse.id,
    segmentHint: input.segmentHint,
    ranges: [],
    quoteSnapshot: "",
    resolutionState: "degraded",
  };
}

export function resolveAnchor(anchor, parse, status = "active") {
  if (status !== "active") return { resolutionState: status };
  if (anchor.segmentHint !== undefined)
    return parse.id === anchor.parseId &&
      parse.segments.some((s) => s.id === anchor.segmentHint)
      ? { resolutionState: "degraded", segmentHint: anchor.segmentHint }
      : { resolutionState: "unresolved" };
  const degraded = { resolutionState: "degraded", pageHint: anchor.pageHint };
  if (!anchor.ranges.length && anchor.legacyBlockId)
    return {
      resolutionState: anchor.resolutionState,
      pageHint: anchor.pageHint,
    };
  if (!anchor.ranges.length)
    return anchor.pageHint <= parse.pageCount
      ? degraded
      : { resolutionState: "unresolved" };
  if (anchor.parseId === parse.id) {
    try {
      const valid = anchorFor(parse, anchor);
      return valid.resolutionState === "exact" &&
        JSON.stringify(valid.refs) === JSON.stringify(anchor.refs)
        ? { resolutionState: "exact", ranges: valid.ranges }
        : degraded;
    } catch {
      return { resolutionState: "unresolved" };
    }
  }
  // New versions never inherit a key. Require matching source coordinates
  // and both surrounding contexts even if the excerpt occurs only once.
  const text = parse.segments.map((s) => s.text).join("\n"),
    quote = anchor.quoteSnapshot;
  const candidates = [],
    verified = [];
  let cursor = 0,
    base = 0,
    first = 0;
  while (cursor < text.length) {
    const at = text.indexOf(quote, cursor);
    if (at < 0) break;
    if (candidates.length >= 64)
      return { resolutionState: "ambiguous", candidates };
    cursor = at + 1;
    while (
      first < parse.segments.length &&
      base + parse.segments[first].text.length < at
    ) {
      base += parse.segments[first++].text.length + 1;
    }
    const ranges = [];
    for (
      let i = first, offset = base;
      i < parse.segments.length && offset < at + quote.length;
      i++
    ) {
      const s = parse.segments[i],
        start = Math.max(0, at - offset),
        end = Math.min(s.text.length, at + quote.length - offset);
      ranges.push({
        segmentKey: s.id,
        start,
        end,
        exact: s.text.slice(start, end),
      });
      offset += s.text.length + 1;
    }
    let candidate;
    try {
      candidate = anchorFor(parse, {
        parseId: parse.id,
        ranges,
        quoteSnapshot: quote,
      });
    } catch {
      continue;
    }
    candidates.push(ranges);
    if (
      candidate.resolutionState === "exact" &&
      candidate.prefix === anchor.prefix &&
      candidate.suffix === anchor.suffix &&
      JSON.stringify(candidate.refs) === JSON.stringify(anchor.refs)
    )
      verified.push(ranges);
  }
  if (verified.length === 1)
    return { resolutionState: "exact", ranges: verified[0] };
  if (candidates.length > 1)
    return { resolutionState: "ambiguous", candidates };
  if (anchor.pageHint && anchor.pageHint <= parse.pageCount) return degraded;
  return { resolutionState: "unresolved" };
}
