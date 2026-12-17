import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  getDocument,
  version as pdfVersion,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import { anchorFor, resolveAnchor } from "../server/domain/anchors.js";
import { specs, snapshot, textParse, pdfPage } from "../src/snapshot.js";
import {
  readingSession,
  displayTranslation,
  bilingualMarkdown,
  translationRequest,
  uniqueQuote,
} from "../src/versioned-reader.js";
import { alignedResult, sourceUnits } from "../alignment.mjs";
import { createServer } from "../server.mjs";

const alice = "a".repeat(24),
  bob = "b".repeat(24);
const sample =
  "echo before **echo** &amp; \\* [label](https://example.org/echo)\r\n\r\nCafe\u0301 👩‍💻 \x60a&amp;b\x60";
const range = (s, start = 0, end = s.text.length) => ({
  segmentKey: s.id,
  start,
  end,
  exact: s.text.slice(start, end),
});
const request = (parse, ...ranges) => ({
  parseId: parse.id,
  ranges,
  quoteSnapshot: ranges.map((r) => r.exact).join("\n"),
  operationId: crypto.randomUUID(),
});
const answer = (text, l = "zh-CN") =>
  alignedResult(
    text,
    sourceUnits(text).map((_, i) => l + "译" + i),
  );
function fixture(t) {
  const c = openIsolatedDatabase();
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true, force: true });
  });
  const bind = documentRepository(c);
  return { ...c, bind, a: bind(alice), b: bind(bob) };
}
async function upload(text = sample, format = "md") {
  const bytes = Buffer.from(text);
  return {
    operationId: crypto.randomUUID(),
    name: "fixture." + format,
    content: bytes.toString("base64"),
    snapshot: await snapshot(bytes, textParse(text, format)),
  };
}
const publish = (a, id, parse, input) =>
  a.reparse(id, {
    operationId: crypto.randomUUID(),
    revision: 1,
    parseId: parse.id,
    snapshot: input.snapshot,
  });

test("immutable originals, verified snapshot hashes, owner isolation and restart", async (t) => {
  const c = fixture(t),
    u = await upload(),
    { a, b, db } = c;
  const ref = a.upload(u),
    id = ref.id;
  assert.deepEqual(a.upload(u), ref);
  assert.equal(a.list().length, 1);
  assert.equal(a.file(id).toString(), sample);
  const parse = a.version(id);
  assert.equal(parse.snapshotHash, u.snapshot.snapshotHash);
  assert.equal(parse.offsetUnit, "utf16");
  assert.throws(() => b.version(id), { status: 404 });
  assert.throws(() => b.file(id), { status: 404 });
  assert.deepEqual(b.list(), []);
  assert.throws(
    () => db.exec("UPDATE text_segments SET body='{}'"),
    /immutable/,
  );
  assert.throws(
    () => db.exec("UPDATE parse_versions SET metadata='{}'"),
    /immutable/,
  );
  assert.throws(() => db.exec("UPDATE documents SET bytes=0"), /immutable/);
  assert.throws(() => a.upload({ ...u, name: "other.txt" }), { status: 409 });
  const forged = await upload();
  forged.snapshot.segments[0].text = "fake";
  assert.throws(() => a.upload(forged), { status: 400 });
  const f = textParse(sample, "md");
  f.segments[0].mapping[0].from = 1;
  forged.snapshot = await snapshot(Buffer.from(sample), f);
  assert.throws(() => a.upload(forged), { status: 400 });
  c.close();
  const next = openIsolatedDatabase(c.directory);
  try {
    const reopened = documentRepository(next)(alice);
    assert.deepEqual(reopened.version(id), parse);
    writeFileSync(join(c.directory, alice, id + ".bin"), "tampered");
    assert.throws(() => reopened.file(id), { status: 409 });
  } finally {
    next.close();
  }
});

test("Markdown visible text, raw entity and escape spans, duplicate #2, graphemes and multi-segment selection", async (t) => {
  const { a, b } = fixture(t),
    u = await upload(),
    { id } = a.upload(u);
  const p = a.version(id),
    [s, v] = p.segments;
  assert.equal(s.text, "echo before echo & * label");
  assert.equal(v.text, "Cafe\u0301 👩‍💻 a&amp;b");
  for (const [visible, raw] of [
    ["&", "&amp;"],
    ["*", "\\*"],
    ["label", "label"],
  ]) {
    const m = s.mapping.find((m) => s.text.slice(m.start, m.end) === visible);
    assert.equal(sample.slice(m.from, m.to), raw);
  }
  assert.equal(uniqueQuote(s.text, "echo"), -1);
  const q = request(p, range(s, 12, 16));
  const anchor = a.saveAnchor(id, q);
  assert.equal(a.anchors(id, anchor.id)[0].target.ranges[0].start, 12);
  assert.throws(() => b.anchors(id, anchor.id), { status: 404 });
  const cross = request(p, range(s, 12), range(v, 0, 5));
  const ref = a.saveAnchor(id, cross);
  assert.deepEqual(a.anchors(id, ref.id)[0].target.ranges, cross.ranges);
  for (const bad of [
    request(p, range(v, 0, 4)),
    request(p, range(v, 6, 7)),
    request(p, range(v, 6, 8)),
    request(p, range(v), range(s)),
    request(p, range(s, 0, 4), range(v)),
    { ...cross, quoteSnapshot: "wrong" },
  ])
    assert.throws(() => anchorFor(p, bad), { status: 400 });
  const long = "a".repeat(239) + "👩‍💻" + "e\u0301".repeat(130);
  const boundaries = new Set(
    Array.from(new Intl.Segmenter("und").segment(long), (g) => g.index),
  );
  assert.ok(
    sourceUnits(long).every(
      (u) => boundaries.has(u.start) && u.source.isWellFormed(),
    ),
  );
});

test("TXT identity, preview isolation, compare-and-set position, ambiguous and missing evidence", async (t) => {
  const { a, b, db } = fixture(t);
  const u = await upload("a &amp; b\r\necho echo", "txt"),
    { id } = a.upload(u);
  const p = a.version(id),
    s = p.segments[1];
  assert.equal(p.segments[0].text, "a &amp; b");
  const input = {
    ...request(p, range(s, 5, 9)),
    revision: 0,
    intent: "reading",
  };
  const ref = a.savePosition(id, input);
  assert.deepEqual(a.savePosition(id, input), ref);
  assert.throws(() => a.savePosition(id, { ...input, intent: "preview" }), {
    status: 400,
  });
  assert.throws(() => a.savePosition(id, { ...input, operationId: "stale" }), {
    status: 409,
  });
  assert.throws(() => b.position(id), { status: 404 });
  const anchor = a.position(id).anchor;
  const changed = {
    ...p,
    id: "new",
    segments: textParse("echo echo", "txt").segments,
  };
  assert.equal(resolveAnchor(anchor, changed).resolutionState, "ambiguous");
  for (const value of ["echo", "other"])
    assert.equal(
      resolveAnchor(anchor, {
        ...changed,
        segments: textParse(value, "txt").segments,
      }).resolutionState,
      "unresolved",
    );
  assert.equal(a.position(id).revision, 1);
  for (const status of ["unavailable", "deleted"]) {
    db.prepare("UPDATE documents SET status=?").run(status);
    assert.equal(a.position(id).target.resolutionState, status);
  }
});

// A real PDF page with a one-pixel inline image and no text operators.
function scanned() {
  const stream =
    "q 80 0 0 80 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /AHx ID 7f> EI Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 80 80] /Resources <<>> /Contents 4 0 R >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let s = "%PDF-1.4\n",
    xref = "xref\n0 5\n0000000000 65535 f \n";
  for (const [i, o] of objects.entries()) {
    xref += String(s.length).padStart(10, "0") + " 00000 n \n";
    s += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  }
  return Buffer.from(
    s +
      xref +
      "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n" +
      s.length +
      "\n%%EOF",
  );
}
async function pdfInput(bytes) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise,
      page = await doc.getPage(1);
    const { items } = await page.getTextContent();
    const parsed = {
      ...specs,
      parserName: "pdfjs",
      parserVersion: pdfVersion,
      pageCount: doc.numPages,
      segments: pdfPage(items, 1),
    };
    return {
      name: "fixture.pdf",
      content: bytes.toString("base64"),
      operationId: crypto.randomUUID(),
      snapshot: await snapshot(bytes, parsed),
    };
  } finally {
    await task.destroy();
  }
}
test("PDF.js original fixture preserves item coordinates and page-only scan fallback", async (t) => {
  const { a } = fixture(t);
  const u = await pdfInput(readFileSync("public/example.pdf")),
    { id } = a.upload(u);
  const p = a.version(id),
    s = p.segments[1];
  assert.equal(s.mapping[0].str, "A good question opens a new way of seeing.");
  assert.deepEqual(s.mapping[0].transform.slice(4), [48, 672]);
  const exact = anchorFor(p, request(p, range(s, 2, 6)));
  assert.equal(exact.resolutionState, "exact");
  assert.equal(exact.refs[0][0][1], s.mapping[0].index);
  const m = s.mapping[0];
  const columns = pdfPage(
    [m, { ...m, transform: [12, 0, 0, 12, 490, 672] }],
    1,
  );
  assert.equal(columns[0].reliable, false);
  const degraded = anchorFor(
    { ...p, segments: columns },
    request(p, range(columns[0])),
  );
  assert.equal(degraded.resolutionState, "degraded");
  const scan = a.upload(await pdfInput(scanned()));
  const page = a.version(scan.id);
  assert.deepEqual(page.segments, []);
  a.savePosition(scan.id, {
    intent: "reading",
    parseId: page.id,
    pageHint: 1,
    revision: 0,
    operationId: "page",
  });
  assert.deepEqual(a.position(scan.id).target, {
    resolutionState: "degraded",
    pageHint: 1,
  });
  assert.throws(() => anchorFor(page, request(page, range(s))), {
    status: 400,
  });
});

test("reparse is atomic, preserves old quotes and translations, and fences delayed model writes", async (t) => {
  const { a, db } = fixture(t),
    u = await upload("echo echo. Other."),
    { id } = a.upload(u);
  const p = a.version(id),
    s = p.segments[0],
    q = request(p, range(s, 5, 9));
  const anchor = a.saveAnchor(id, q);
  const v = translationRequest(p.id, s, "zh-CN");
  const result = await a.translate(id, v, answer);
  assert.equal(result.alignment.length, 2);
  const pending = Promise.withResolvers();
  const old = a.translate(
    id,
    { ...v, operationId: "refresh", refresh: true },
    () => pending.promise,
  );
  db.exec(
    "CREATE TRIGGER refuse BEFORE INSERT ON text_segments BEGIN SELECT RAISE(ABORT,'stop'); END",
  );
  assert.throws(() => publish(a, id, p, u), /stop/);
  assert.equal(a.version(id).id, p.id);
  db.exec("DROP TRIGGER refuse");
  const next = publish(a, id, p, u);
  pending.resolve(answer(s.text));
  await assert.rejects(old, { status: 409 });
  assert.notEqual(next.id, p.id);
  assert.deepEqual(a.translations(id), []);
  assert.equal(a.translations(id, p.id)[0].stale, true);
  assert.equal(a.version(id, p.id).snapshotHash, p.snapshotHash);
  const saved = a.anchors(id, anchor.id)[0];
  assert.equal(saved.anchor.parseId, p.id);
  assert.equal(saved.target.ranges[0].start, 5);
  assert.throws(
    () =>
      a.savePosition(id, {
        ...q,
        intent: "reading",
        operationId: "old",
        revision: 0,
      }),
    { status: 409 },
  );
  const repair = {
    ...request(a.version(id), range(s, 0, 4)),
    revision: 1,
    confirm: true,
  };
  a.saveAnchor(id, repair, anchor.id);
  assert.equal(a.anchors(id, anchor.id)[0].target.ranges[0].start, 0);
  assert.equal(
    db.prepare("SELECT owner FROM anchor_repairs").get().owner,
    alice,
  );
});

test("translation scope, generations, model failure, language, idempotency and cancellation", async (t) => {
  const { a, b } = fixture(t),
    { id } = a.upload(await upload("First. Second."));
  const p = a.version(id),
    s = p.segments[0];
  const input = translationRequest(p.id, s, "zh-CN");
  const pending = Promise.withResolvers();
  const old = a.translate(id, input, () => pending.promise);
  const next = { ...input, operationId: "next" };
  const saved = await a.translate(id, next, answer);
  pending.resolve(answer(s.text));
  await assert.rejects(old, { status: 409 });
  const forbidden = () => assert.fail("unexpected model call");
  assert.deepEqual(await a.translate(id, next, forbidden), saved);
  assert.deepEqual(
    await a.translate(id, { ...input, operationId: "cached" }, forbidden),
    saved,
  );
  await assert.rejects(
    a.translate(id, { ...next, targetLanguage: "en" }, forbidden),
    { status: 409 },
  );
  await assert.rejects(
    a.translate(
      id,
      { ...input, operationId: "hash", sourceHash: "wrong" },
      forbidden,
    ),
    { status: 409 },
  );
  await assert.rejects(b.translate(id, input, forbidden), { status: 404 });
  const fail = { ...input, refresh: true, operationId: "bad" };
  await assert.rejects(
    a.translate(id, fail, () => ({ translation: "wrong", alignment: [] })),
    { status: 502 },
  );
  await assert.rejects(
    a.translate(
      id,
      { ...fail, operationId: "abort" },
      answer,
      AbortSignal.abort(),
    ),
    { status: 409 },
  );
  assert.equal(a.translations(id)[0].generation, saved.generation);
  const en = await a.translate(id, translationRequest(p.id, s, "en"), answer);
  assert.notEqual(en.translation, saved.translation);
  const partial = await a.translate(
    id,
    translationRequest(p.id, s, "zh-CN", range(s, 7, 14)),
    (text) => {
      assert.equal(text, "Second.");
      return answer(text);
    },
  );
  assert.equal(partial.alignment[0].sourceStart, 7);
  assert.equal(a.translations(id).length, 3);
});

test("v2 HTTP uploads, private access, snapshot and range validation, positions and HTTP translations", async (t) => {
  const { directory, bind } = fixture(t);
  const srv = createServer({
    env: { DATA_DIR: directory },
    reader: bind,
    authenticate: (req) =>
      req.headers.actor ? { id: req.headers.actor } : null,
    translate: (_, text, lang) => answer(text, lang),
    store: { settings: () => ({ model: "synthetic" }) },
  });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  t.after(() => srv.close());
  const url = "http://127.0.0.1:" + srv.address().port + "/reader/api/v2/";
  const send = async (
    path,
    method = "GET",
    body,
    actor = alice,
    status = 200,
  ) => {
    const r = await fetch(url + path, {
      method,
      headers: actor ? { actor } : {},
      body: JSON.stringify(body),
    });
    const value = await r.json();
    assert.equal(r.status, status, JSON.stringify(value));
    if (status >= 400) {
      assert.ok(value.requestId);
      assert.ok(value.code);
    }
    return value;
  };
  const input = await upload();
  await send("documents", "GET", undefined, null, 401);
  const switched = await fetch(url + "documents", {
    method: "POST",
    headers: { actor: bob, "X-Reader-Account": alice },
    body: JSON.stringify(input),
  });
  assert.equal(switched.status, 401);
  assert.deepEqual(bind(bob).list(), []);
  await send("documents", "POST", { ...input, ownerId: bob }, alice, 400);
  const { id } = await send("documents", "POST", input, alice, 201);
  const path = "documents/" + id;
  await send(path, "GET", undefined, bob, 404);
  const { parse } = await send(path);
  assert.equal(
    (await send(path + "/parse-versions/" + parse.id)).parse.snapshotHash,
    input.snapshot.snapshotHash,
  );
  assert.equal(
    await (
      await fetch(url + path + "/file", { headers: { actor: alice } })
    ).text(),
    sample,
  );
  const q = request(parse, range(parse.segments[0], 12, 16));
  await send(path + "/anchors", "POST", q, alice, 201);
  assert.equal((await send(path + "/anchors"))[0].target.ranges[0].start, 12);
  await send("reading-positions/" + id, "PUT", {
    ...q,
    operationId: "pos",
    revision: 0,
    intent: "reading",
  });
  assert.equal((await send("reading-positions/" + id)).revision, 1);
  const translation = await send(
    path + "/translations",
    "POST",
    translationRequest(parse.id, parse.segments[0], "en"),
  );
  assert.equal(translation.targetLanguage, "en");
  const newer = await send(
    path + "/parse-versions",
    "POST",
    {
      snapshot: input.snapshot,
      operationId: "reparse",
      parseId: parse.id,
      revision: 1,
    },
    alice,
    201,
  );
  assert.equal((await send(path)).parse.id, newer.id);
  assert.deepEqual((await send(path)).translations, []);
});

test("position conflicts discard queued writes and recover on new reading intent only", async (t) => {
  const { a } = fixture(t),
    { id } = a.upload(await upload("> first\n\n> second")),
    parse = a.version(id);
  const ctrl = new AbortController(),
    left = new EventTarget(),
    calls = [],
    messages = [];
  const api = async (_, { body, signal }) => {
    assert.equal(signal, ctrl.signal);
    calls.push(body?.revision ?? "GET");
    return body ? a.savePosition(id, body) : a.position(id);
  };
  const opts = {
    left,
    api,
    parse,
    signal: ctrl.signal,
    status: (m) => messages.push(m),
  };
  const reader = readingSession(opts);
  const remote = {
    parseId: parse.id,
    segmentHint: "s1",
    intent: "reading",
    revision: 0,
    operationId: crypto.randomUUID(),
  };
  a.savePosition(id, remote);
  reader.mark([{ id: "s0" }]);
  await reader.mark([{ id: "s0" }]);
  assert.deepEqual(calls, [0]);
  assert.equal(a.position(id).anchor.segmentHint, "s1");
  await reader.mark([{ id: "s0" }]);
  assert.deepEqual(calls, [0, "GET", 1]);
  const position = a.position(id);
  assert.deepEqual(position.target, {
    resolutionState: "degraded",
    segmentHint: "s0",
  });
  assert.equal(position.revision, 2);
  assert.equal(
    resolveAnchor(position.anchor, { ...parse, id: "changed" }).resolutionState,
    "unresolved",
  );
  assert.throws(
    () =>
      a.savePosition(id, {
        ...remote,
        revision: 2,
        operationId: "bad-segment",
        segmentHint: "missing",
      }),
    { status: 400 },
  );
  assert.throws(
    () => a.saveAnchor(id, { ...remote, operationId: "no-quote" }),
    { status: 400 },
  );
  let jumped;
  left.querySelector = (selector) => ({
    scrollIntoView() {
      jumped = selector;
    },
  });
  readingSession({ ...opts, position }).restore();
  assert.equal(jumped, '[data-block="s0"]');
  assert.match(messages.at(-1), /仅恢复到原段落/);
  const queued = reader.mark([{ id: "s1" }]);
  ctrl.abort();
  await queued;
  assert.deepEqual(calls, [0, "GET", 1]);
});
test("whole translation, range, language switch, export and reopen keep distinct alignment", async (t) => {
  const { a } = fixture(t),
    { id } = a.upload(await upload("First. Second.")),
    p = a.version(id),
    s = p.segments[0];
  const full = await a.translate(
    id,
    translationRequest(p.id, s, "zh-CN"),
    answer,
  );
  const records = [full];
  displayTranslation(s, records, p.id, "zh-CN");
  const before = bilingualMarkdown([s]);
  const partial = await a.translate(
    id,
    translationRequest(p.id, s, "zh-CN", range(s, 7, 14)),
    (text) => answer(text, "scope"),
  );
  records.push(partial);
  const check = (segment, rows) => {
    displayTranslation(segment, rows, p.id, "zh-CN");
    assert.equal(segment.translation, full.translation);
    assert.deepEqual(segment.alignment, full.alignment);
    assert.equal(segment.partial, false);
    assert.equal(segment.otherRanges[0].translation, partial.translation);
    assert.equal(segment.otherRanges[0].alignment[0].sourceStart, 7);
    assert.equal(bilingualMarkdown([segment]), before);
  };
  check(s, records);
  displayTranslation(s, records, p.id, "en");
  assert.equal(s.translation, null);
  assert.deepEqual(s.otherRanges, []);
  assert.ok(!bilingualMarkdown([s]).includes(full.translation));
  check(s, records);
  check(a.version(id).segments[0], a.translations(id));
});

test("trash and restore fence in-flight refreshes without losing saved translations or recycling generations", async (t) => {
  const { a, db } = fixture(t),
    { id } = a.upload(await upload("First. Second."));
  const p = a.version(id),
    s = p.segments[0],
    base = translationRequest(p.id, s, "zh-CN");
  const saved = await a.translate(id, base, answer);
  const refresh = () => ({
    ...base,
    operationId: crypto.randomUUID(),
    refresh: true,
  });
  const cycle = () => {
    for (const action of ["trash", "restore"])
      a.lifecycle({
        kind: "document",
        id,
        action,
        revision: a.impact("document", id).revision,
        operationId: crypto.randomUUID(),
      });
  };
  const pending = Promise.withResolvers(),
    old = a.translate(id, refresh(), () => pending.promise);
  cycle();
  pending.resolve(answer(s.text, "obsolete"));
  await assert.rejects(old, { status: 409 });
  assert.equal(a.translations(id)[0].translation, saved.translation);
  const delayed = Promise.withResolvers(),
    older = a.translate(id, refresh(), () => delayed.promise);
  cycle();
  const current = await a.translate(id, refresh(), (text) =>
    answer(text, "current"),
  );
  assert.equal(current.generation, saved.generation + 3);
  delayed.resolve(answer(s.text, "late"));
  await assert.rejects(older, { status: 409 });
  // Even simulated task pruning and generation reuse must not authorize an old writer.
  const reused = Promise.withResolvers(),
    request = refresh(),
    stale = a.translate(id, request, () => reused.promise);
  db.prepare("DELETE FROM translation_tasks WHERE operation=?").run(
    request.operationId,
  );
  const fresh = await a.translate(id, refresh(), (text) =>
    answer(text, "fresh"),
  );
  reused.resolve(answer(s.text, "wrong"));
  await assert.rejects(stale, { status: 409 });
  assert.equal(a.translations(id)[0].translation, fresh.translation);
});

test("direct translation requires the original task, respects generations, selection and alignment", async (t) => {
  const { a, b } = fixture(t);
  const { id } = a.upload(await upload("First. Second."));
  const p = a.version(id),
    s = p.segments[0];
  const start = (r) => ({
    ...translationRequest(p.id, s, "zh-CN", r),
    browser: true,
    refresh: true,
  });
  const finish = (v, ...translations) =>
    a.translate(id, { ...v, browserResult: JSON.stringify({ translations }) });
  const earlier = start(),
    next = start();
  await assert.rejects(finish(next, "missing"), { status: 409 });
  assert.ok((await a.translate(id, earlier)).browser);
  const plan = await a.translate(id, next);
  assert.equal(plan.messages.length, 2);
  await assert.rejects(b.translate(id, next));
  await assert.rejects(finish(earlier, "旧", "结果"), { status: 409 });
  await assert.rejects(finish(next, "不完整"), { status: 502 });
  const full = await finish(next, "第一句。", "第二句。");
  assert.deepEqual(await finish(next, "第一句。", "第二句。"), full);
  const part = start(range(s, 7, 14));
  const preview = await a.translate(id, part);
  assert.doesNotMatch(preview.messages[1].content, /First/);
  assert.equal((await finish(part, "二")).alignment[0].sourceStart, 7);
  assert.equal(a.translations(id).length, 2);
  const stale = start();
  await a.translate(id, stale);
  publish(a, id, p, await upload("First. Second."));
  await assert.rejects(finish(stale, "旧", "结果"), { status: 409 });
});
