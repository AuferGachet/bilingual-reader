import { adoptionJournal } from "../src/experience/adoption.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../server.mjs";
import { assistantService } from "../server/assistant.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { backup, restore } from "../server/infrastructure/backup.js";
import { journalDir, watermark } from "../server/infrastructure/purge.js";
import { studyStore } from "../store.mjs";
import { snapshot, textParse } from "../src/snapshot.js";
import { modes } from "../src/experience/ai-presets.js";
const alice = "a".repeat(24),
  bob = "b".repeat(24);
const config = {
  model: "simulated",
  baseUrl: "https://mock.example/v1",
  apiKey: "private-key",
};
const cleanup = (t, c) =>
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true, force: true });
  });
const reply = {
  content: JSON.stringify({
    answer: "answer",
    citations: [
      { source: 1, quote: "first" },
      { source: 8, quote: "fake" },
      { source: 1, quote: "ghost" },
    ],
    suggestions: [{ from: 1, to: 2, type: "extends", reason: "example" }],
  }),
};
function setup(t, provider = async () => reply) {
  const c = openIsolatedDatabase();
  cleanup(t, c);
  const bind = documentRepository(c),
    a = bind(alice),
    b = bind(bob);
  const save = (repo, body, prior = {}) =>
    repo.mutateStudy({
      kind: "note",
      action: "save",
      revision: 0,
      operationId: randomUUID(),
      body,
      ...prior,
    });
  const n = save(a, "first"),
    m = save(a, "second"),
    secret = save(b, "other-user");
  const calls = [],
    settings = { ...config };
  const service = assistantService(async (...args) => {
    calls.push(args[1]);
    return provider(...args);
  });
  const call = (action, x = {}, u = alice) =>
    service(u, u === alice ? a : b, () => settings, action, x);
  const prepare = (fields = {}) =>
    call("prepare", {
      mode: "reflect",
      instructions: "question",
      refs: [{ kind: "note", id: n.id }],
      ...fields,
    });
  const run = async (fields = {}) => {
    const { taskId } = await prepare(fields);
    return { taskId, result: await call("run", { taskId, confirm: true }) };
  };
  return {
    a,
    b,
    c,
    bind,
    save,
    n,
    m,
    secret,
    call,
    prepare,
    run,
    calls,
    settings,
  };
}
test("review exact outbound material, no provider before confirmation, owner scope, one dispatch", async (t) => {
  const { prepare, call, calls, n, m, secret } = setup(t);
  await assert.rejects(prepare({ refs: [{ kind: "note", id: secret.id }] }), {
    status: 404,
  });
  const p = await prepare();
  assert.equal(calls.length, 0);
  assert.doesNotMatch(JSON.stringify(p), /private-key|second|other-user/);
  const x = { taskId: p.taskId, confirm: true };
  await assert.rejects(call("run", { ...x, confirm: false }), { status: 400 });
  await assert.rejects(call("run", x, bob), { status: 404 });
  const r = await call("run", x);
  assert.deepEqual(calls, [p.messages]);
  assert.equal(r.citations.length, 1);
  assert.equal(r.suggestions.length, 0);
  await assert.rejects(call("run", x), { status: 409 });
  assert.equal(calls.length, 1);
  assert.deepEqual(await call("history"), []);
  const more = await prepare({
    prior: p.taskId,
    refs: [{ kind: "note", id: m.id }],
  });
  assert.match(JSON.stringify(more.messages), /answer/);
  assert.doesNotMatch(JSON.stringify(more.messages), /first/);
  assert.equal(calls.length, 1);
  assert.equal((await call("catalog")).notes.length, 2);
  assert.deepEqual(await call("search", { query: "first" }), [n.id]);
});
test("selection from second occurrence verified, notes, annotations, document scope and bounds", async (t) => {
  const { a, prepare, call, save } = setup(t);
  const bytes = Buffer.from("echo echo\n\nnever send");
  const { id } = a.upload({
    operationId: randomUUID(),
    name: "read.md",
    content: bytes.toString("base64"),
    snapshot: await snapshot(bytes, textParse(bytes.toString(), "md")),
  });
  const ref = {
    kind: "selection",
    id,
    parseId: a.version(id).id,
    quoteSnapshot: "echo",
    ranges: [{ segmentKey: "s0", start: 5, end: 9, exact: "echo" }],
  };
  const p = await prepare({ refs: [ref] });
  assert.doesNotMatch(JSON.stringify(p), /never send/);
  assert.equal(p.sources[0].ranges[0].start, 5);
  await assert.rejects(
    prepare({ refs: [{ ...ref, quoteSnapshot: "made up" }] }),
  );
  const mark = a.mutateStudy({
    operationId: randomUUID(),
    kind: "annotation",
    action: "save",
    revision: 0,
    source: { ...ref, documentId: id },
    style: "solid",
    color: "#fefefe",
  });
  assert.match(
    JSON.stringify(
      (await prepare({ refs: [{ kind: "annotation", id: mark.id }] })).messages,
    ),
    /echo/,
  );
  assert.match(
    JSON.stringify(
      (await prepare({ refs: [{ kind: "document", id }] })).messages,
    ),
    /never send/,
  );
  await assert.rejects(prepare({ refs: [{ kind: "translation", id }] }));
  const large = save(a, "x".repeat(61000));
  await assert.rejects(prepare({ refs: [{ kind: "note", id: large.id }] }), {
    status: 413,
  });
  assert.equal((await call("catalog")).annotations.length, 1);
});
test("change of provider or source invalidates authorization and late completion", async (t) => {
  const deferred = Promise.withResolvers();
  const { a, n, prepare, settings, save, call, calls } = setup(
    t,
    () => deferred.promise,
  );
  const first = await prepare();
  settings.model = "other";
  await assert.rejects(call("run", { taskId: first.taskId, confirm: true }), {
    status: 409,
  });
  assert.equal(calls.length, 0);
  const { taskId } = await prepare();
  const running = call("run", { taskId, confirm: true });
  save(a, "updated", n);
  deferred.resolve(reply);
  await assert.rejects(running, { status: 409 });
  await assert.rejects(call("save", { taskId, confirm: true }));
  assert.equal((await call("status", { taskId })).status, "failed");
});
test("provider ignores cancellation, late output cannot be saved; failures never retry", async (t) => {
  const wait = Promise.withResolvers();
  const { call, prepare, calls } = setup(t, (_, __, signal, headers) => {
    headers();
    return wait.promise;
  });
  const { taskId } = await prepare(),
    job = call("run", { taskId, confirm: true });
  assert.equal((await call("status", { taskId })).status, "generating");
  assert.equal((await call("cancel", { taskId })).status, "cancelling");
  wait.resolve(reply);
  await assert.rejects(job, /计费/);
  assert.equal((await call("status", { taskId })).status, "cancelled");
  await assert.rejects(call("detail", { taskId }));
  assert.equal(calls.length, 1);
  const broken = setup(t, async () => {
    throw Error("private-key");
  });
  await assert.rejects(broken.run(), /未自动重试/);
  assert.equal(broken.calls.length, 1);
  const partial = setup(t, async () => ({ ...reply, partial: true }));
  assert.equal((await partial.run()).result.partial, true);
});
test("adoption ticket checks owner, confirmation and revision; append atomic with provenance and idempotent", async (t) => {
  const { call, c, a, n, run, save, m } = setup(t);
  const { taskId } = await run();
  const preview = (id) =>
    call("preview", { taskId, target: { kind: "note", id, content: "part" } });
  const { ticket } = await preview(n.id);
  await assert.rejects(call("adopt", { ticket }));
  await assert.rejects(call("adopt", { ticket, confirm: true }, bob));
  assert.equal(a.notePage("", n.id).notes[0].body, "first");
  c.db.exec(
    "CREATE TRIGGER deny BEFORE INSERT ON ai_provenance BEGIN SELECT raise(ABORT,'rollback'); END",
  );
  const adopt = () => call("adopt", { ticket, confirm: true });
  await assert.rejects(adopt(), /rollback/);
  assert.equal(a.notePage("", n.id).notes[0].body, "first");
  c.db.exec("DROP TRIGGER deny");
  assert.deepEqual(await adopt(), await adopt());
  assert.equal(a.notePage("", n.id).notes[0].body, "first\n\npart");
  assert.equal((await call("provenance", { id: n.id })).length, 1);
  const other = await preview(m.id);
  save(a, "concurrent", m);
  await assert.rejects(call("adopt", { ticket: other.ticket, confirm: true }), {
    status: 409,
  });
  const fresh = await preview();
  await call("adopt", { ticket: fresh.ticket, confirm: true });
  assert.equal(a.study().notes.length, 3);
  assert.deepEqual(await call("history"), []);
});
test("relation requires second confirmation, no duplication, owner isolation and cascade", async (t) => {
  const { call, a, n, m, secret, run } = setup(t);
  const { taskId, result } = await run({
    mode: "connect",
    refs: [n, m].map(({ id }) => ({ kind: "note", id })),
  });
  assert.equal(result.suggestions.length, 1);
  const preview = (toNoteId) =>
    call("preview", {
      taskId,
      target: {
        kind: "relation",
        fromNoteId: n.id,
        toNoteId,
        typeId: "extends",
        content: "evidence",
      },
    });
  await assert.rejects(preview(secret.id));
  const { ticket } = await preview(m.id);
  assert.equal(a.graph().relations.length, 0);
  const edge = await call("adopt", { ticket, confirm: true });
  assert.equal(a.graph().relations.length, 1);
  await assert.rejects(
    call("adopt", { ticket: (await preview(m.id)).ticket, confirm: true }),
  );
  a.mutateStudy({
    kind: "relation",
    action: "delete",
    operationId: randomUUID(),
    ...edge,
  });
  assert.equal(a.exportData().data.provenance.length, 0);
});
test("framework and saved history snapshots, changed sources, backup restore and independent ledger deletion", async (t) => {
  const { a, n, c, save, call, run } = setup(t);
  studyStore(c.directory, "public").configure({ id: alice }, config);
  const f = {
    action: "save",
    operationId: randomUUID(),
    mode: "reflect",
    name: "方法",
    instructions: "original",
    revision: 0,
  };
  const frame = await call("framework", f);
  const { taskId } = await run({ frameworkId: frame.id, frameworkRevision: 1 });
  const store = () => call("save", { taskId, confirm: true });
  const saved = await store();
  assert.deepEqual(saved, await store());
  const query = { analysisId: saved.id };
  await assert.rejects(call("detail", query, bob), { status: 404 });
  const updated = await call("framework", {
    ...f,
    ...frame,
    operationId: randomUUID(),
    instructions: "new",
  });
  await assert.rejects(
    call("framework", { ...f, ...frame, operationId: randomUUID() }),
    { status: 409 },
  );
  save(a, "edited", n);
  const r = await call("detail", query);
  assert.equal(r.framework.instructions, "original");
  assert.equal(r.sources[0].status, "changed");
  const { ticket } = await call("preview", {
    ...query,
    target: { kind: "note", content: "thought" },
  });
  const adopted = await call("adopt", { ticket, confirm: true });
  const destination = mkdtempSync(join(tmpdir(), "ai-backup-"));
  t.after(() => rmSync(destination, { recursive: true, force: true }));
  const opts = {
    key: randomBytes(32),
    commit: "a".repeat(40),
    destination,
    journal: journalDir(c.directory),
    latest: () => watermark(c.db),
  };
  const { folder } = await backup(c, opts);
  const reopen = () => {
    const { connection } = restore({ ...opts, folder });
    cleanup(t, connection);
    return documentRepository(connection)(alice);
  };
  assert.equal(reopen().assistant.list("analysis").length, 1);
  await call("framework", {
    ...updated,
    operationId: randomUUID(),
    action: "delete",
  });
  assert.equal(
    (await call("detail", query)).framework.instructions,
    "original",
  );
  await call("delete", { confirm: true, ...saved, operationId: randomUUID() });
  const restored = reopen();
  assert.equal(restored.assistant.list("analysis").length, 0);
  assert.equal(restored.assistant.list("framework").length, 0);
  assert.equal(restored.notePage("", adopted.id).notes[0].body, "thought");
  assert.doesNotMatch(
    JSON.stringify(restored.exportData()),
    /private-key|apiKey/,
  );
});
test("HTTP AI endpoints reject anonymous, mismatched and injected owners, connection probe sends only fixed test", async (t) => {
  const { bind, c } = setup(t);
  let user = null,
    seen;
  studyStore(c.directory, "public").configure({ id: alice }, config);
  const server = createServer({
    reader: bind,
    env: { DATA_DIR: c.directory },
    authenticate: () => user,
    analysis: async (_, messages) => {
      seen = messages;
      return reply;
    },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const post = (action, data, account = alice) =>
    fetch(
      "http://127.0.0.1:" +
        server.address().port +
        "/reader/api/v2/ai/" +
        action,
      {
        method: "POST",
        headers: { "x-reader-account": account },
        body: JSON.stringify(data),
      },
    );
  assert.equal((await post("catalog", {})).status, 401);
  user = { id: alice };
  assert.equal((await post("catalog", {}, bob)).status, 401);
  assert.equal((await post("catalog", { owner: alice })).status, 400);
  const p = await (await post("prepare", { mode: "test" })).json();
  assert.equal(seen, undefined);
  assert.equal(
    (await post("run", { taskId: p.taskId, confirm: true })).status,
    200,
  );
  assert.deepEqual(seen, [{ role: "user", content: "Reply OK" }]);
  assert.equal(new Set(Object.values(modes).map((x) => x[1])).size, 6);
});

test("an optional anchored citation is adopted atomically; a changed document aborts all writes", async (t) => {
  const { a, run, call } = setup(t);
  const raw = Buffer.from("one two");
  const { id } = a.upload({
    name: "article.md",
    operationId: randomUUID(),
    content: raw.toString("base64"),
    snapshot: await snapshot(raw, textParse(raw.toString(), "md")),
  });
  const ref = {
    kind: "selection",
    id,
    parseId: a.version(id).id,
    ranges: [{ segmentKey: "s0", start: 4, end: 7, exact: "two" }],
    quoteSnapshot: "two",
  };
  const { taskId } = await run({ refs: [ref] });
  const preview = () =>
    call("preview", {
      taskId,
      target: { kind: "note", content: "adoption", attach: true },
    });
  const adopt = ({ ticket }) => call("adopt", { ticket, confirm: true });
  const created = await adopt(await preview());
  assert.equal(
    a.notePage("", created.id).notes[0].references[0].target.ranges[0].start,
    4,
  );
  const pending = await preview();
  const { revision, impactHash } = a.impact("document", id);
  a.lifecycle({
    kind: "document",
    id,
    action: "trash",
    operationId: randomUUID(),
    revision,
    impactHash,
    confirm: true,
  });
  await assert.rejects(adopt(pending));
  assert.equal(a.study().notes.length, 3);
  assert.equal(
    (await call("detail", { taskId })).sources[0].status,
    "unavailable",
  );
});

test("document citation anchors require a unique verified quote and a current version", async (t) => {
  const { a, run } = setup(t, async () => ({
    content: JSON.stringify({
      answer: "model",
      citations: [
        { source: 1, quote: "twice" },
        { source: 1, quote: "unique" },
      ],
    }),
  }));
  const raw = Buffer.from("twice twice\n\nonly unique");
  const { id } = a.upload({
    name: "sample.md",
    operationId: randomUUID(),
    content: raw.toString("base64"),
    snapshot: await snapshot(raw, textParse(raw.toString(), "md")),
  });
  const { result } = await run({ refs: [{ kind: "document", id }] });
  assert.equal(result.citations.length, 1);
  assert.deepEqual(result.citations[0].ranges, [
    { segmentKey: "s1", start: 5, end: 11, exact: "unique" },
  ]);
});
test("an expired confirmation cannot send even if the original payload is replayed", async (t) => {
  const { a, n } = setup(t);
  let count = 0;
  const ai = assistantService(async () => {
    count++;
    return reply;
  }, 20);
  const { taskId } = await ai(alice, a, () => config, "prepare", {
    mode: "reflect",
    instructions: "ask",
    refs: [{ kind: "note", id: n.id }],
  });
  await new Promise((r) => setTimeout(r, 45));
  await assert.rejects(
    ai(alice, a, () => config, "run", { taskId, confirm: true }),
    { status: 404 },
  );
  assert.equal(count, 0);
});

function browserStore() {
  const data = new Map();
  return {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i],
    getItem: (k) => data.get(k),
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}
for (const append of [false, true])
  test(
    "lost AI " +
      (append ? "append" : "create") +
      " reply recovers from durable receipt after reload and service restart",
    async (t) => {
      const { a, n, call, run, calls } = setup(t);
      const { taskId } = await run();
      const preview = await call("preview", {
        taskId,
        target: {
          kind: "note",
          id: append ? n.id : undefined,
          content: "confirmed excerpt",
        },
      });
      const storage = browserStore();
      const first = adoptionJournal(
        alice,
        async (action, data) => {
          assert.equal(action, "adopt");
          assert.equal(
            JSON.parse(storage.getItem(storage.key(0))).pending.operationId,
            preview.ticket,
          );
          await call(action, data);
          throw Error("response lost");
        },
        storage,
      );
      await assert.rejects(first.start(preview), /lost/);
      assert.doesNotMatch(
        storage.getItem(storage.key(0)),
        /confirmed excerpt|private-key/,
      );
      assert.equal(adoptionJournal(bob, call, storage).pending(), undefined);
      assert.deepEqual(
        await call("adoptionStatus", { ticket: preview.ticket }, bob),
        { status: "expired" },
      );
      await call("discard", { taskId });
      const restarted = assistantService(() =>
        assert.fail("unexpected provider call"),
      );
      const recover = adoptionJournal(
        alice,
        (action, x) => restarted(alice, a, () => config, action, x),
        storage,
      );
      const pending = recover.pending();
      assert.throws(() => recover.start(preview), /核对/);
      const state = await recover.check(pending);
      assert.equal(state.status, "committed");
      assert.deepEqual((await recover.retry(pending)).receipt, state.receipt);
      assert.deepEqual((await recover.retry(pending)).receipt, state.receipt);
      assert.equal(a.study().notes.length, append ? 2 : 3);
      assert.equal(
        a.notePage("", state.receipt.id).notes[0].body,
        append ? "first\n\nconfirmed excerpt" : "confirmed excerpt",
      );
      assert.equal(a.assistant.provenance(state.receipt.id, "note").length, 1);
      recover.clear(pending);
      assert.equal(recover.pending(), undefined);
      assert.equal(calls.length, 1);
    },
  );
test("read-only recovery never submits a missing request and cancellation revokes its ticket", async (t) => {
  const { call, a, run } = setup(t);
  const { taskId } = await run();
  const preview = await call("preview", {
    taskId,
    target: { kind: "note", content: "unsubmitted" },
  });
  const storage = browserStore();
  const first = adoptionJournal(
    alice,
    async () => {
      throw Error("offline");
    },
    storage,
  );
  await assert.rejects(first.start(preview), /offline/);
  const reopened = adoptionJournal(alice, call, storage),
    entry = reopened.pending();
  assert.equal((await reopened.check(entry)).status, "pending");
  assert.equal(a.study().notes.length, 2);
  await call("cancelAdoption", { ticket: preview.ticket });
  assert.equal((await reopened.check(entry)).status, "expired");
  await assert.rejects(reopened.retry(entry), { status: 404 });
  assert.equal(a.study().notes.length, 2);
  const blocked = adoptionJournal(alice, call, {
    length: 0,
    setItem() {
      throw Error("storage full");
    },
  });
  await assert.rejects(
    blocked.start({ ...preview, ticket: "unused" }),
    /storage full/,
  );
});
test("adopted note and relation retain exact evidence and live source status independently of history", async (t) => {
  const { call, run, a, n, m, save } = setup(t);
  const { taskId } = await run({
    mode: "connect",
    refs: [n, m].map((v) => ({ kind: "note", id: v.id })),
  });
  const saved = await call("save", { taskId, confirm: true });
  const refs = [];
  for (const target of [
    { kind: "note", content: "edited answer" },
    {
      kind: "relation",
      fromNoteId: n.id,
      toNoteId: m.id,
      typeId: "supports",
      content: "  edited reason  ",
    },
  ]) {
    const { ticket } = await call("preview", { analysisId: saved.id, target });
    const receipt = await call("adopt", { ticket, confirm: true });
    refs.push({ id: receipt.id, kind: target.kind });
  }
  await call("delete", { ...saved, operationId: randomUUID(), confirm: true });
  await call("discard", { taskId });
  assert.equal((await call("history")).length, 0);
  for (const ref of refs) {
    const [r] = await call("provenance", ref);
    assert.equal(
      r.content,
      ref.kind === "note" ? "edited answer" : "edited reason",
    );
    assert.equal(r.model.model, config.model);
    assert.ok(Date.parse(r.adoptedAt) >= Date.parse(r.time));
    assert.equal(r.sources[0].revision, 1);
    assert.equal(r.sources[0].status, "current");
    assert.equal(r.citations.length, 1);
    assert.equal(r.citations[0].quote, "first");
    assert.doesNotMatch(JSON.stringify(r), /private-key|ghost/);
    await assert.rejects(call("provenance", ref, bob), { status: 404 });
  }
  save(a, "changed", n);
  for (const ref of refs) {
    const [r] = await call("provenance", ref);
    assert.equal(r.sources[0].status, "changed");
    assert.equal(r.sources[1].status, "current");
    assert.equal(r.citations[0].quote, "first");
  }
  const { revision, impactHash } = a.impact("note", m.id);
  a.lifecycle({
    kind: "note",
    id: m.id,
    action: "trash",
    operationId: randomUUID(),
    revision,
    impactHash,
    confirm: true,
  });
  assert.equal(
    (await call("provenance", refs[0]))[0].sources[1].status,
    "unavailable",
  );
  await assert.rejects(call("provenance", refs[1]), { status: 404 });
});

test("browser assistant binds authorization to owner, task and materials without server dispatch", async (t) => {
  const { prepare, calls, call, a, save, n } = setup(t);
  const begin = async () => ({
    taskId: (await prepare({ browserModel: "fixture" })).taskId,
    confirm: true,
    browser: true,
  });
  const x = await begin();
  await assert.rejects(call("browser-result", { ...x, ...reply }), {
    status: 409,
  });
  await assert.rejects(call("run", { ...x, browser: false }), { status: 409 });
  await assert.rejects(call("run", { ...x, confirm: false }), { status: 400 });
  assert.equal((await call("run", x)).browser, true);
  await assert.rejects(call("browser-result", { ...x, ...reply }, bob), {
    status: 404,
  });
  const result = await call("browser-result", { ...x, ...reply });
  assert.equal(result.answer, "answer");
  assert.equal(result.citations.length, 1);
  await assert.rejects(call("browser-result", { ...x, ...reply }), {
    status: 409,
  });
  const y = await begin();
  await call("run", y);
  await call("cancel", y);
  await assert.rejects(call("browser-result", { ...y, ...reply }), {
    status: 409,
  });
  const z = await begin();
  await call("run", z);
  save(a, "changed", { id: n.id, revision: 1 });
  await assert.rejects(call("browser-result", { ...z, ...reply }), {
    status: 409,
  });
  assert.equal(calls.length, 0);
});
