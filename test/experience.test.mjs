import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import {
  neighbor,
  stepFor,
  rememberRound,
  restoreRound,
} from "../src/experience/cards.js";
import { classify, matchesMark } from "../src/experience/reading.js";
import { shareText, paginate, layoutRuns } from "../src/experience/share.js";
import { palettes, contrast } from "../src/experience/themes.js";
import {
  validPreferences,
  accountDefaults,
  deviceLayout,
} from "../src/preferences.js";
import { snapshot, textParse } from "../src/snapshot.js";

test("swipe requires a hold, intent and threshold, rejects vertical scrolling", () => {
  assert.deepEqual(
    [
      [-103, 0, 109],
      [-40, 0, 200],
      [-110, 180, 180],
      [-110, 10, 160],
      [110, 1, 180],
    ].map(([x, y, h]) => stepFor(x, y, 350, h)),
    [0, 0, 0, 1, -1],
  );
});
test("review checkpoints retain IDs and cursor only, isolate accounts and tolerate denied storage", () => {
  const map = new Map(),
    mem = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) };
  const state = { ids: ["B", "A"], index: 1, body: "hidden" };
  assert.equal(rememberRound("one", state, "filter", mem), true);
  assert.deepEqual(restoreRound("one", mem), {
    ids: state.ids,
    index: 1,
    key: "filter",
  });
  assert.equal(restoreRound("two", mem), undefined);
  assert.equal(rememberRound("one", state, "key", {}), false);
  assert.equal(restoreRound("one", {}), undefined);
});
test("share allow-list excludes identities, file paths, private tags, edges and thoughts by default", () => {
  const note = {
    id: "private",
    title: "Title",
    created: "2026-01-02",
    tags: ["tag"],
    body: "**body**",
    references: [
      {
        reflection: "thought",
        source: "/path/file.md",
        anchor: { quoteSnapshot: "quoted\nsecond" },
      },
    ],
    relations: ["private"],
  };
  const tags = [{ id: "tag", name: "privateTag" }];
  assert.equal(shareText(note, tags), "**body**\n\n> 摘录\n> quoted\n> second");
  const opt = shareText({ ...note, body: "" }, tags, {
    title: true,
    tags: true,
    source: true,
    date: true,
  });
  assert.match(opt, /Title.*file.md.*quoted.*privateTag/s);
  assert.doesNotMatch(opt, /path|thought/);
  assert.equal(note.body, "**body**");
});
test("long image export preserves graphemes through every page", () => {
  const text = "👩🏽‍💻读ábc".repeat(150);
  const pages = paginate(text, 28, 4, (s) => s.length);
  assert.ok(pages.length > 4);
  assert.equal(pages.flat().join(""), text);
  assert.ok(
    pages.every(
      (p) => p.length <= 4 && p.every((line) => !line.startsWith("́")),
    ),
  );
});
test("English aid uses original UTF16 ranges, annotation filters intersect independently", () => {
  const input = "🍀 People read books and write notes.";
  const words = classify(input).map((x) => [
    input.slice(x.start, x.end),
    x.kind,
  ]);
  assert.deepEqual(words, [
    ["People", "noun"],
    ["read", "verb"],
    ["books", "noun"],
    ["write", "verb"],
    ["notes", "noun"],
  ]);
  const a = { categories: ["a", "b"], style: "dotted", color: "#abbccd" };
  assert.ok(matchesMark(a, "b", "dotted", a.color));
  assert.ok(!matchesMark(a, "b", "solid", a.color));
  assert.ok(!matchesMark(a, "a", "dotted", "#000000"));
});
test("personal theme validation and layout are separate from translation target", () => {
  for (const theme of Object.values(palettes))
    assert.ok(contrast(theme.text, theme.background) > 4.5);
  const custom = { ...palettes.dark, name: "Mine" };
  const v = {
    ...accountDefaults,
    language: "en",
    readingTheme: "Mine",
    themes: [custom],
  };
  assert.ok(validPreferences(v));
  assert.equal(v.target, "zh-CN");
  assert.ok(!validPreferences({ ...v, themes: [{ ...custom, link: "red" }] }));
  assert.ok(!validPreferences({ ...v, themes: [custom, custom] }));
  assert.ok(!validPreferences({ ...v, noun: "bad" }));
  const store = new Map(),
    layout = deviceLayout("a", {
      setItem: (k, v) => store.set(k, v),
      getItem: (k) => store.get(k),
    });
  layout.save({ targetFont: 24, source: false, notes: true });
  assert.equal(layout.read().targetFont, 24);
  assert.equal(layout.read().font, 16);
});
test("large note window preserves off-page references, full-text matches and current relation revisions", async (t) => {
  const c = openIsolatedDatabase();
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true });
  });
  const bind = documentRepository(c),
    a = bind("a".repeat(24)),
    b = bind("b".repeat(24));
  const input = (kind, value) => ({
    kind,
    action: "save",
    revision: 0,
    operationId: randomUUID(),
    ...value,
  });
  const bytes = Buffer.from("hello reference");
  const doc = a.upload({
    name: "test.md",
    content: bytes.toString("base64"),
    operationId: randomUUID(),
    snapshot: await snapshot(bytes, textParse(bytes.toString(), "md")),
  });
  const n = a.mutateStudy(
    input("note", {
      body: "x".repeat(900) + "ending",
      reflection: "secret",
      source: {
        documentId: doc.id,
        parseId: a.version(doc.id).id,
        quoteSnapshot: "hello",
        ranges: [{ segmentKey: "s0", start: 0, end: 5, exact: "hello" }],
      },
    }),
  );
  const ids = [];
  c.db.transaction(() => {
    for (let i = 0; i < 1000; i++)
      ids.push(
        a.mutateStudy(input("note", { body: "Entry " + i + ".".repeat(500) }))
          .id,
      );
  })();
  const start = performance.now();
  const sidebar = a.sidebar(doc.id, 12);
  assert.equal(sidebar.notes.length, 12);
  assert.equal(sidebar.count, 1001);
  assert.equal(sidebar.hints.length, 1);
  assert.equal(sidebar.hints[0].target.resolutionState, "exact");
  let after = "",
    pages = 0;
  const seen = new Set();
  do {
    const batch = a.notePage(after);
    assert.ok(batch.notes.length <= 200);
    for (const item of batch.notes) {
      seen.add(item.id);
      assert.ok(item.body.length <= 180);
    }
    pages++;
    after = batch.next;
  } while (after);
  t.diagnostic(
    JSON.stringify({
      count: seen.size,
      pages,
      readMs: Math.round(performance.now() - start),
    }),
  );
  assert.equal(seen.size, 1001);
  for (const query of ["ending", "SECRET", "hello"])
    assert.deepEqual(a.search(query), [n.id]);
  assert.deepEqual(b.search("secret"), []);
  assert.throws(() => b.notePage("", n.id), { status: 404 });
  assert.equal(
    a.notePage("", n.id).notes[0].references[0].reflection,
    "secret",
  );
  const edge = a.mutateStudy(
    input("relation", {
      fromNoteId: ids[0],
      toNoteId: n.id,
      typeId: "extends",
    }),
  );
  a.mutateStudy(input("relation", { ...edge, explanation: "live" }));
  assert.throws(
    () => a.mutateStudy(input("relation", { ...edge, explanation: "stale" })),
    { status: 409 },
  );
  assert.equal(a.graph("", edge.id).relations[0].explanation, "live");
  assert.equal(b.graph("", edge.id).relations.length, 0);
});

test("review wraps in both directions without changing order or checkpointing a preview", () => {
  for (const ids of [
    ["a", "b", "c"],
    ["c", "b", "a"],
    ["c", "a", "b"],
    ["a", "b"],
  ]) {
    const round = { ids, index: 0 };
    assert.equal(neighbor(round.index, -1, ids.length), ids.length - 1);
    assert.equal(round.index, 0);
    for (const step of [1, -1]) {
      const seen = [];
      for (let i = 0; i < 2 * ids.length; i++) {
        seen.push(ids[round.index]);
        round.index = neighbor(round.index, step, ids.length);
      }
      assert.deepEqual(seen.slice(0, ids.length), seen.slice(ids.length));
      assert.equal(new Set(seen).size, ids.length);
      assert.equal(round.index, 0);
    }
  }
});
test("empty and single-note rounds cannot advance", () => {
  for (const length of [0, 1])
    for (const step of [-1, 1]) assert.equal(neighbor(0, step, length), 0);
});

test("image pagination measures the rendered styles without splitting graphemes", () => {
  const bold = { bold: true },
    plain = {},
    code = { code: true };
  const pages = layoutRuns(
    [
      { text: "A", style: plain },
      { text: "读书", style: bold },
      { text: "👩🏽‍💻", style: code },
    ],
    3,
    1,
    (text, style) => (style.code ? 1 : text.length * (style.bold ? 2 : 1)),
  );
  assert.deepEqual(
    pages.map(([line]) => line.map((r) => [r.text, r.x, r.width])),
    [
      [
        ["A", 0, 1],
        ["读", 1, 2],
      ],
      [
        ["书", 0, 2],
        ["👩🏽‍💻", 2, 1],
      ],
    ],
  );
  assert.equal(pages[1][0][0].style, bold);
});
