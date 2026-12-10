import { marked } from "marked";
export function markdownSegments(source) {
  const tokens = marked.lexer(source);
  return tokens
    .filter((t) => !["space", "def"].includes(t.type) && t.raw.trim())
    .map((t, i) => ({
      id: `s${i}`,
      text: t.raw,
      html: marked.parser(Object.assign([t], { links: tokens.links })),
      literal: t.type === "code" || t.type === "hr",
    }));
}
export function pdfSegments(items, page) {
  let groups = [],
    current = null,
    previous = null;
  items.forEach((item, index) => {
    if (typeof item.str !== "string" || !item.str.trim()) return;
    const height = Math.max(Math.abs(item.height || item.transform[3]), 1),
      x = item.transform[4],
      y = item.transform[5];
    const newGroup =
      !current ||
      Math.abs(y - previous.y) > height * 1.65 ||
      Math.abs(height - previous.height) > height * 0.25 ||
      (x < previous.x - 50 && y > previous.y + height);
    if (newGroup) {
      current = {
        id: `p${page}s${groups.length}`,
        page,
        text: "",
        indices: [],
      };
      groups.push(current);
    }
    current.text +=
      (current.text ? (current.text.endsWith("-") ? "" : " ") : "") + item.str;
    current.indices.push(index);
    previous = { x, y, height };
  });
  return groups;
}
export function mappedScroll(position, from, to, maxFrom, maxTo) {
  if (maxFrom <= 0 || maxTo <= 0) return 0;
  if (position >= maxFrom - 2) return maxTo;
  const pairs = [
    { a: 0, b: 0 },
    ...from
      .map((a, i) => ({ a, b: to[i] }))
      .filter((p) => Number.isFinite(p.b) && p.a > 0 && p.a < maxFrom),
    { a: maxFrom, b: maxTo },
  ].sort((a, b) => a.a - b.a);
  let i = 0;
  while (i < pairs.length - 2 && pairs[i + 1].a <= position) i++;
  const a = pairs[i],
    b = pairs[i + 1];
  return Math.max(
    0,
    Math.min(
      maxTo,
      a.b +
        (b.b - a.b) *
          Math.min(1, Math.max(0, (position - a.a) / (b.a - a.a || 1))),
    ),
  );
}
