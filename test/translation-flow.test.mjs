import test from "node:test";
import assert from "node:assert/strict";
import { translationFlow } from "../src/translation-flow.js";
import { renderedOffsets, alignedResult } from "../alignment.mjs";
test("Chinese PDF reflows line wraps without changing saved offsets", () => {
  const pdf = {
    page: 1,
    ...alignedResult("We keep\nscaling.\nWe keep\nscaling.", [
      "我们持",
      "续扩展。",
      "我们持",
      "续扩展。",
    ]),
  };
  const text = translationFlow(pdf, pdf.translation);
  assert.equal(text, "我们持续扩展。我们持续扩展。");
  assert.equal(
    renderedOffsets(pdf.translation, text)[10],
    pdf.alignment[3].targetStart,
  );
  assert.equal(pdf.translation, "我们持\n续扩展。\n我们持\n续扩展。");
});
test("keep paragraph, list, table, Latin word boundaries and non-PDF formatting", () => {
  const s =
    "计算\r\n效率\n\n• 参数\n• 宽度\n| x | y |\n| a | b |\n\n使用 GPU\nCluster";
  assert.equal(
    translationFlow({ page: 1 }, s),
    "计算效率\n\n• 参数\n• 宽度\n| x | y |\n| a | b |\n\n使用 GPU Cluster",
  );
  for (const segment of [{}, { page: 1, literal: true }])
    assert.equal(translationFlow(segment, s), s);
  assert.equal(translationFlow({ page: 1 }, "one\ntwo"), "one\ntwo");
});
