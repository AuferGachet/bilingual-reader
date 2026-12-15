import { test } from "node:test";
import assert from "node:assert/strict";
import { shareText } from "../src/experience/share.js";
import { setLanguage, t } from "../src/experience/locale.js";
import { reconcileRound } from "../src/features/knowledge/query.js";
import { restoreRound, rememberRound } from "../src/experience/cards.js";

test("G8 sharing a single reflection uses reference identity and resets on next preview", () => {
  const note = {
    body: "Hello",
    references: ["a", "b"].map((id) => ({
      id,
      anchor: { quoteSnapshot: "same" },
      reflection: "private-" + id,
    })),
  };
  const text = shareText(note, [], { reflections: new Set(["b"]) });
  assert.match(text, /private-b/);
  assert.doesNotMatch(text, /private-a/);
  assert.doesNotMatch(shareText(note, []), /private/);
});
test("G8 a completed search narrows the restored shuffle without reseeding or adding new matches", () => {
  const storage = new Map();
  const store = {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
  };
  const saved = { ids: ["x", "d", "b", "c"], index: 2 };
  rememberRound("user", saved, "filter", store);
  const round = restoreRound("user", store);
  const filtered = ["b", "c", "a", "d"].map((id) => ({ id }));
  const next = reconcileRound(round, filtered, () =>
    assert.fail("unexpected shuffle"),
  );
  assert.deepEqual(next, { ids: ["d", "b", "c"], index: 1 });
  assert.deepEqual(reconcileRound(next, filtered.toReversed()), next);
  assert.equal(restoreRound("other", store), undefined);
});
test("G8 switching locale handles confirmations, source and adoption states", () => {
  globalThis.document = { documentElement: {} };
  try {
    setLanguage("en");
    assert.equal(t("确认发送"), "Confirm and send");
    assert.equal(
      t("正在核对此前的采纳结果…"),
      "Checking the previous submission…",
    );
    assert.equal(t("来源不可用"), "Source unavailable");
    assert.match(
      t("删除分类将解除 12 条关联，批注及其余分类保留。"),
      /12 category links/,
    );
    assert.match(t("只调整这条批注的范围？\n原摘录："), /Old quote/);
    setLanguage("zh-CN");
    assert.equal(t("确认发送"), "确认发送");
  } finally {
    delete globalThis.document;
  }
});
