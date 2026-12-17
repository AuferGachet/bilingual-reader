import test from "node:test";
import assert from "node:assert/strict";
import { figureLabels, translationQueue } from "../src/pdf-figures.js";
const part = (text, height = 6, y = 420, page = 1) => ({
  text,
  page,
  mapping: [{ height, transform: [height, 0, 0, height, 50, y] }],
});
const labels = [
  "M4 (950DT) GB300 Peers",
  "0",
  "0.5k",
  "1.5k",
  "125",
  "Per-User Speed (tps)",
  "1725",
  "Design Arena (HTML)",
].map((x) => part(x));
test("PDF label clusters skip automatic requests but preserve saved labels, captions and optional inclusion", () => {
  const intro = part("Overview", 11, 600),
    cap = part("Figure 1 | Results", 10, 200);
  const all = [intro, ...labels, cap, part("Footnote.", 7, 100)];
  const saved = structuredClone(all);
  const groups = figureLabels(all);
  assert.equal(groups.size, labels.length);
  assert.deepEqual(translationQueue(all, groups), [intro, cap, all.at(-1)]);
  groups.get(labels[1]).include = true;
  assert.deepEqual(translationQueue(all, groups), all);
  assert.deepEqual(all, saved);
});
test("no suppression across pages, in body references, normal text, tables or absent geometry", () => {
  for (const suffix of [
    part("Figure 1 shows the result.", 10, 200),
    part("Table 1: Data", 10, 200),
    part("Fig. 1: Data", 10, 200, 2),
    part("图 1：数据", 10, 500),
    part("Figure 1.", 6, 200),
    { text: "Figure 1." },
  ]) {
    assert.equal(figureLabels([...labels, suffix]).size, 0);
  }
  assert.equal(
    figureLabels([...labels.slice(0, 2), part("Figure 2: Test", 10, 200)]).size,
    0,
  );
});
