import { test } from "node:test";
import assert from "node:assert/strict";
import { menuPosition } from "../src/experience/selection-menu.js";

test("selection tools stay near the text without covering the selected line", () => {
  const viewport = { left: 0, top: 0, width: 1280, height: 720 },
    size = { width: 430, height: 48 };
  const place = (top) =>
    menuPosition(
      { left: 310, right: 350, top, bottom: top + 20 },
      size,
      viewport,
    );
  assert.deepEqual(place(280), { left: 115, top: 222 });
  assert.deepEqual(place(12), { left: 115, top: 42 });
});
test("selection tools respect narrow viewports with visual offsets", () => {
  const viewport = { left: 12, top: 18, width: 375, height: 600 },
    size = { width: 348, height: 100 };
  assert.deepEqual(
    menuPosition({ left: 12, right: 16, top: 22, bottom: 39 }, size, viewport),
    { left: 20, top: 49 },
  );
  assert.deepEqual(
    menuPosition(
      { left: 351, right: 385, top: 570, bottom: 600 },
      size,
      viewport,
    ),
    { left: 31, top: 460 },
  );
});
