import test from "node:test";
import assert from "node:assert/strict";
import {
  markdownSegments,
  pdfSegments,
  mappedScroll,
} from "../src/segments.js";

test("Markdown preserves fenced code, tables and reference links as aligned blocks", () => {
  const s = markdownSegments(
    "# Title\n\n[a][ref]\n\n[ref]: https://example.com\n\n```js\nconst a = 1;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |",
  );
  assert.equal(s.length, 4);
  assert.match(s[1].html, /href="https:\/\/example.com"/);
  assert.equal(s[2].literal, true);
  assert.match(s[3].html, /<table>/);
});
test("PDF groups adjacent lines but separates heading and paragraph gaps", () => {
  const item = (str, y, h = 12) => ({
    str,
    height: h,
    transform: [h, 0, 0, h, 20, y],
  });
  const s = pdfSegments(
    [
      item("Title", 750, 24),
      item("First line", 710),
      item("second line", 696),
      item("Next paragraph", 660),
    ],
    1,
  );
  assert.equal(s.length, 3);
  assert.equal(s[1].text, "First line second line");
  assert.deepEqual(s[1].indices, [1, 2]);
});
test("scroll follows paragraph anchors instead of raw document percentage", () => {
  assert.equal(mappedScroll(150, [100, 200], [50, 350], 1000, 1200), 200);
  assert.equal(mappedScroll(1000, [100], [50], 1000, 1200), 1200);
  assert.equal(mappedScroll(0, [], [], 0, 100), 0);
});

test("fine alignment keeps source offsets, rejects missing translations and selects only touched sentences", async () => {
  const { sourceUnits, alignedResult, overlappingUnits, renderedOffsets } =
    await import("../alignment.mjs");
  const source = "First idea. Second thought. Third point.";
  const result = alignedResult(source, [
    "第一个想法。",
    "第二点思考。",
    "第三个观点。",
  ]);
  assert.equal(sourceUnits(source).length, 3);
  assert.equal(overlappingUnits(result.alignment, 15, 20).length, 1);
  const unit = overlappingUnits(result.alignment, 15, 20)[0];
  assert.equal(
    result.translation.slice(unit.targetStart, unit.targetEnd),
    "第二点思考。",
  );
  assert.throws(() => alignedResult(source, ["不完整"]), /完整/);
  assert.equal(
    renderedOffsets("First line. Second line.", "First line.Second line.")[11],
    12,
  );
});
test("long paragraphs create bounded clauses without losing non-whitespace source text", async () => {
  const { sourceUnits } = await import("../alignment.mjs");
  const text =
    "A long discussion " +
    "of evidence and observations ".repeat(40) +
    ".\nNext line.";
  const units = sourceUnits(text);
  assert.ok(units.length > 4);
  assert.ok(units.every((u) => u.source.length <= 240));
  assert.equal(
    units
      .map((u) => u.source)
      .join("")
      .replace(/\s/g, ""),
    text.replace(/\s/g, ""),
  );
  assert.ok(units.every((u) => text.slice(u.start, u.end) === u.source));
});
