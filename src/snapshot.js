import { marked } from "marked";
import markedPackage from "marked/package.json" with { type: "json" };
import { decodeHTMLStrict } from "entities";
import { pdfSegments } from "./segments.js";

export const specs = {
  canonicalSpecVersion: "visible-lf-1",
  mappingVersion: "source-1",
  offsetUnit: "utf16",
};
export const alignmentSpecVersion = "sentence-grapheme-1";
export async function hash(value) {
  const data =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// Source offsets address the UTF-8 decoded file after BOM removal and LF
// normalization. Entity/escape runs map to their entire raw representation.
function inline(tokens, offset, source, out) {
  function emit(text, from, to) {
    if (!text) return;
    out.mapping.push({
      start: out.text.length,
      end: out.text.length + text.length,
      from,
      to,
    });
    out.text += text;
  }
  for (const t of tokens) {
    const raw = t.raw,
      end = offset + raw.length;
    if (!source.startsWith(raw, offset)) return false;
    if (t.type === "text" && !t.tokens) {
      let pos = offset;
      for (const m of raw.matchAll(
        /&(?:#(?:[xX][0-9a-fA-F]+|[0-9]+)|[A-Za-z][A-Za-z0-9]+);/g,
      )) {
        const at = offset + m.index;
        emit(source.slice(pos, at), pos, at);
        pos = at + m[0].length;
        emit(decodeHTMLStrict(m[0]), at, pos);
      }
      emit(source.slice(pos, end), pos, end);
    } else if (t.type === "escape") emit(t.text, offset, end);
    else if (t.type === "codespan") {
      const ticks = raw.match(/^\x60+/)[0].length;
      let code = raw.slice(ticks, -ticks).replaceAll("\n", " "),
        from = offset + ticks;
      if (/^ .* $/.test(code) && code.trim()) {
        code = code.slice(1, -1);
        from++;
      }
      emit(code, from, from + code.length);
    } else if (t.type === "br") emit("\n", offset, end);
    else if (t.tokens && ["strong", "em", "link", "del"].includes(t.type)) {
      const prefix =
        t.type === "link"
          ? raw.startsWith("[") || raw.startsWith("<")
            ? 1
            : 0
          : t.type === "strong"
            ? 2
            : t.type === "del" && raw.startsWith("~~")
              ? 2
              : 1;
      if (!inline(t.tokens, offset + prefix, source, out)) return false;
    } else return false;
    offset = end;
  }
  return true;
}
export function textParse(input, format) {
  const source = input.replace(/\r\n?/g, "\n");
  const segments = [];
  if (format === "txt") {
    for (const m of source.matchAll(/[^\n]+/g)) {
      const from = m.index,
        to = from + m[0].length;
      segments.push({
        id: "s" + segments.length,
        text: m[0],
        raw: m[0],
        from,
        to,
        mapping: [{ start: 0, end: to - from, from, to }],
        reliable: true,
      });
    }
  } else {
    const tokens = marked.lexer(source);
    let from = 0;
    for (const t of tokens) {
      const raw = t.raw,
        to = from + raw.length;
      if (!["space", "def"].includes(t.type) && raw.trim()) {
        const seg = {
          id: "s" + segments.length,
          raw,
          from,
          to,
          text: "",
          mapping: [],
          html: marked.parser(Object.assign([t], { links: tokens.links })),
          literal: ["code", "hr"].includes(t.type),
        };
        const first =
          t.type === "heading"
            ? raw.match(/^ {0,3}#{1,6}[ \t]+/)?.[0].length || 0
            : 0;
        let ok = source.startsWith(raw, from);
        if (t.type === "code") {
          const start = raw.match(/^ {0,3}(?:\x60{3,}|~{3,})[^\n]*\n/)?.[0]
            .length;
          ok = ok && !!start && raw.startsWith(t.text, start);
          seg.text = t.text;
          if (ok)
            seg.mapping.push({
              start: 0,
              end: t.text.length,
              from: from + start,
              to: from + start + t.text.length,
            });
        } else
          ok =
            ok &&
            ["paragraph", "heading"].includes(t.type) &&
            inline(t.tokens, from + first, source, seg);
        seg.reliable = !!ok && !!seg.text;
        if (t.type === "heading") seg.heading = t.depth;
        if (!seg.reliable) {
          seg.mapping = [];
          seg.text = decodeHTMLStrict(seg.html.replace(/<[^>]*>/g, ""));
        }
        segments.push(seg);
      }
      from = to;
    }
  }
  return {
    ...specs,
    parserName: format === "txt" ? "text" : "marked",
    parserVersion: format === "txt" ? "1" : markedPackage.version,
    segments,
  };
}

export function pdfPage(items, page) {
  let previous,
    reliable = true;
  const source = [];
  items.forEach((item, index) => {
    if (typeof item.str !== "string" || !item.str.length) return;
    const { str, transform, width, height, dir, hasEOL } = item;
    if (
      !Array.isArray(transform) ||
      transform.length !== 6 ||
      !transform.every(Number.isFinite) ||
      ![width, height].every(Number.isFinite)
    )
      throw Error("Invalid PDF item");
    const [a, b, c, d, x, y] = transform;
    if (
      dir !== "ltr" ||
      a <= 0 ||
      d <= 0 ||
      b ||
      c ||
      height <= 0 ||
      width <= 0 ||
      str.includes("\uFFFD")
    )
      reliable = false;
    if (previous) {
      const dy = previous.y - y;
      // Reject columns, reordered runs and overlapping baselines.
      if (
        dy < -1 ||
        (Math.abs(dy) <= 1 &&
          (x < previous.right - 1 || x - previous.right > height * 2)) ||
        (dy > 1 && (dy < height * 0.5 || x - previous.x > height * 5))
      )
        reliable = false;
    }
    previous = { x, y, right: x + width };
    source.push({
      index,
      str,
      transform,
      width,
      height,
      dir,
      hasEOL: !!hasEOL,
    });
  });
  const groups = pdfSegments(items, page);
  const result = groups.map((g) => ({
    id: g.id,
    page,
    text: "",
    mapping: [],
    reliable,
  }));
  let group = 0;
  for (const item of source) {
    if (group + 1 < groups.length && item.index >= groups[group + 1].indices[0])
      group++;
    const s = result[group];
    if (!s) break;
    const last = s.mapping.at(-1);
    if (last?.hasEOL) s.text += "\n";
    else if (
      last &&
      item.transform[4] - last.transform[4] - last.width > item.height * 0.2 &&
      !/\s$/.test(s.text) &&
      !/^\s/.test(item.str)
    )
      s.text += " ";
    const start = s.text.length;
    s.text += item.str;
    s.mapping.push({ ...item, start, end: s.text.length });
  }
  return result;
}

export async function snapshot(bytes, parsed) {
  const sha256 = await hash(bytes);
  const body = { ...parsed, sha256 };
  return { ...body, snapshotHash: await hash(JSON.stringify(body)) };
}
