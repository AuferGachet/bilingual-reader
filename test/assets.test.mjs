import { submitEdit } from "../src/study-submit.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import { snapshot, textParse } from "../src/snapshot.js";
import { createServer } from "../server.mjs";
import { styles } from "../src/mark-styles.js";
import { localDrafts } from "../src/local-drafts.js";
import { legacyStudy } from "../server/domain/legacy-study.js";
const alice = "a".repeat(24),
  bob = "b".repeat(24);
const op = () => crypto.randomUUID();
const create = (kind, values = {}) => ({
  kind,
  action: "save",
  operationId: op(),
  revision: 0,
  ...values,
});
const edit = (kind, { id, revision }, action, values = {}) => ({
  kind,
  id,
  revision,
  action,
  operationId: op(),
  ...values,
});
async function setup(t) {
  const c = openIsolatedDatabase(),
    bind = documentRepository(c),
    a = bind(alice),
    b = bind(bob);
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true, force: true });
  });
  async function upload(name) {
    const bytes = Buffer.from("echo echo\n\nOther");
    const { id } = a.upload({
      operationId: op(),
      name,
      content: bytes.toString("base64"),
      snapshot: await snapshot(bytes, textParse(bytes.toString(), "md")),
    });
    return {
      documentId: id,
      parseId: a.version(id).id,
      quoteSnapshot: "echo",
      ranges: [{ segmentKey: "s0", start: 5, end: 9, exact: "echo" }],
    };
  }
  return {
    a,
    b,
    c,
    bind,
    source: await upload("A.md"),
    other: await upload("B.md"),
  };
}
test("notes preserve exact Markdown, append two sources, reorder and remove independently", async (t) => {
  const { a, b, source, other } = await setup(t),
    write = a.mutateStudy;
  assert.throws(
    () => write(create("note", { title: "Only title", body: " \n" })),
    { status: 400 },
  );
  const body = "  **原文**\n\n- item\n",
    initial = create("note", { body }),
    n = write(initial);
  assert.deepEqual(write(initial), n);
  assert.throws(() => write({ ...initial, body: "changed" }), { status: 409 });
  const before = a.study().notes[0];
  const append = edit("note", n, "append", { source, reflection: "idea" });
  const one = write(append);
  assert.deepEqual(write(append), one);
  assert.throws(() => write(edit("note", one, "append", { source })), /重复/);
  const two = write(edit("note", one, "append", { source: other }));
  assert.throws(() => write(edit("note", one, "save", { body: "late" })), {
    status: 409,
  });
  const current = a.study().notes[0];
  assert.equal(current.body, body);
  assert.equal(current.created, before.created);
  const [r1, r2] = current.references;
  assert.equal(r1.target.ranges[0].start, 5);
  assert.equal(r2.source, "B.md");
  assert.equal(a.study(source.documentId).annotations.length, 0);
  assert.throws(() => b.mutateStudy(edit("note", two, "delete")), {
    status: 404,
  });
  assert.throws(() => b.mutateStudy(create("note", { source })), {
    status: 404,
  });
  assert.deepEqual(b.study().notes, []);
  const order = write(edit("note", two, "order", { order: [r2.id, r1.id] }));
  assert.equal(a.study().notes[0].references[0].id, r2.id);
  write(
    edit("note", order, "remove", {
      referenceId: r1.id,
      referenceRevision: 2,
      thought: "discard",
    }),
  );
  assert.equal(a.study().notes[0].body, body);
  assert.equal(a.study().notes[0].references[0].id, r2.id);
});
test("quote-only note, confirmed repair, independent mark, tombstone and retry", async (t) => {
  const { a, source } = await setup(t),
    write = a.mutateStudy;
  const initial = create("note", { source }),
    n = write(initial),
    ref = a.study().notes[0].references[0];
  const mark = write(
    create("annotation", { source, style: "solid", color: "#fefefe" }),
  );
  const key = { referenceId: ref.id, referenceRevision: 1 };
  assert.throws(() => write(edit("note", n, "remove", key)), /正文/);
  const target = {
    ...source,
    ranges: [{ ...source.ranges[0], start: 0, end: 4 }],
  };
  assert.throws(
    () => write(edit("note", n, "reference", { ...key, source: target })),
    /确认/,
  );
  const next = write(
    edit("note", n, "reference", {
      ...key,
      source: { ...target, confirm: true },
      reflection: "private",
    }),
  );
  const assets = a.study(source.documentId);
  assert.equal(assets.notes[0].references[0].target.ranges[0].start, 0);
  assert.equal(assets.annotations[0].target.ranges[0].start, 5);
  write(edit("annotation", mark, "delete"));
  assert.equal(a.study().notes[0].references[0].reflection, "private");
  const only = write(
    edit("note", next, "remove", {
      ...key,
      referenceRevision: 2,
      thought: "keep",
    }),
  );
  assert.equal(a.study().notes[0].body.trim(), "private");
  write(edit("note", only, "delete"));
  assert.throws(() => write(edit("note", only, "save", { body: "late" })), {
    status: 404,
  });
  assert.deepEqual(write(initial), n);
  assert.equal(a.study().notes.length, 0);
});
test("six styles, multi-category edits, archive, deletion and owner constraints", async (t) => {
  const { a, b, source, c } = await setup(t),
    write = a.mutateStudy;
  const cat = (name) => write(create("category", { name })),
    x = cat("question"),
    y = cat("idea"),
    tag = write(create("tag", { name: "idea" }));
  const list = () => a.study(source.documentId).annotations;
  const n = write(create("note", { body: "test", tags: [tag.id] }));
  const other = b.mutateStudy(create("category", { name: "idea" }));
  const input = { source, style: "solid", color: "#ffeeff" };
  for (const categories of [[x.id, x.id], [other.id]])
    assert.throws(() => write(create("annotation", { ...input, categories })));
  for (const style of Object.keys(styles)) {
    const mark = write(
      create("annotation", { ...input, style, categories: [x.id, y.id] }),
    );
    write(edit("annotation", mark, "save", { color: "#aa00aa" }));
  }
  assert.equal(list().length, 6);
  write(
    edit("category", x, "save", { archived: true, defaultStyle: "double" }),
  );
  assert.throws(
    () => write(create("annotation", { ...input, categories: [x.id] })),
    /归档/,
  );
  assert.ok(list().every((m) => m.categories.length === 2));
  write(edit("category", y, "delete"));
  write(edit("note", n, "delete"));
  const reopened = documentRepository(c)(alice).study(source.documentId);
  assert.deepEqual(
    new Set(reopened.annotations.map((m) => m.style)),
    new Set(Object.keys(styles)),
  );
  assert.ok(
    reopened.annotations.every(
      (m) =>
        m.color === "#aa00aa" &&
        m.categories[0] === x.id &&
        m.categories.length === 1,
    ),
  );
  assert.equal(reopened.tags.length, 1);
  assert.equal(b.study(source.documentId).annotations.length, 0);
});
test("receipt failure rolls back note, independent anchor, tag link and reference; retries safe", async (t) => {
  const { a, c, source } = await setup(t),
    tag = a.mutateStudy(create("tag", { name: "tag" })),
    input = create("note", { tags: [tag.id], source });
  c.db.exec(
    "CREATE TRIGGER inject BEFORE INSERT ON mutation_receipts BEGIN SELECT RAISE(ABORT,'fault'); END",
  );
  assert.throws(() => a.mutateStudy(input), /fault/);
  for (const table of [
    "notes",
    "note_references",
    "note_tag_links",
    "study_anchors",
  ])
    assert.equal(
      c.db
        .prepare("SELECT count(*) FROM " + table)
        .pluck()
        .get(),
      0,
    );
  c.db.exec("DROP TRIGGER inject");
  const saved = a.mutateStudy(input);
  assert.deepEqual(a.mutateStudy(input), saved);
  assert.equal(a.study().notes.length, 1);
});
test("public Markdown & PDF use verified files, anonymous tab and other account cannot access private study", async (t) => {
  const { bind, c } = await setup(t);
  const srv = createServer({
    env: { DATA_DIR: c.directory },
    reader: bind,
    authenticate: (req) =>
      req.headers.actor ? { id: req.headers.actor } : null,
    store: {
      file(_, id) {
        const doc = JSON.parse(readFileSync("public/examples.json")).find(
          (d) => d.id === id,
        );
        return {
          doc: { ...doc, public: true },
          bytes: readFileSync("public/" + doc.file),
        };
      },
    },
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  const api = (path, value, actor = alice, expected = actor) =>
    fetch("http://127.0.0.1:" + srv.address().port + "/reader/api/v2/" + path, {
      method: value ? "POST" : "GET",
      headers: { actor, "X-Reader-Account": expected },
      body: JSON.stringify(value),
    });
  assert.equal((await api("study", undefined, alice, "anonymous")).status, 401);
  for (const id of ["example-md", "example-pdf"]) {
    assert.equal((await api("examples/" + id, {})).status, 200);
    const { parse } = await (await api("documents/" + id)).json();
    const s = parse.segments.find((s) => s.reliable);
    const source = {
      documentId: id,
      parseId: parse.id,
      ranges: [
        { segmentKey: s.id, start: 0, end: 3, exact: s.text.slice(0, 3) },
      ],
      quoteSnapshot: s.text.slice(0, 3),
    };
    assert.equal((await api("study", create("note", { source }))).status, 200);
  }
  assert.equal((await (await api("study")).json()).notes.length, 2);
  assert.equal(
    (await (await api("study", undefined, bob)).json()).notes.length,
    0,
  );
});

test("draft retry retains operation ID, protects newer edits, separates owners and stale tabs", () => {
  const entries = new Map();
  const storage = {
    get length() {
      return entries.size;
    },
    key: (i) => [...entries.keys()][i],
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  const a = localDrafts(alice, storage),
    b = localDrafts(bob, storage);
  const payload = edit("note", { id: "doc", revision: 4 }, "save", {
    body: "offline",
  });
  const first = a.save(payload);
  assert.deepEqual(localDrafts(alice, storage).list()[0].payload, payload);
  assert.equal(first.baseRevision, 4);
  assert.deepEqual(b.list(), []);
  const second = a.save({ ...payload, body: "second" }, first);
  const competing = a.save({ ...payload, body: "conflict" }, first);
  a.clear(first);
  b.clear(second);
  assert.equal(a.list().length, 2);
  a.clear(competing);
  assert.equal(a.list()[0].payload.body, "second");
  storage.setItem = () => {
    throw Error("quota");
  };
  assert.throws(() => a.save(payload, second), /quota/);
  assert.equal(a.list()[0].payload.body, "second");
});
test("legacy annotation with plain body splits into independent assets without guessing offsets", () => {
  const record = {
    kind: "annotation",
    id: "old",
    body: "**hi** <br>",
    quote: "echo",
    blockId: "s0",
  };
  const projected = legacyStudy("A", record);
  assert.deepEqual(projected, legacyStudy("A", record));
  assert.equal(projected.original.body, record.body);
  assert.equal(projected.annotation.id, record.id);
  assert.notEqual(projected.note.id, record.id);
  assert.notEqual(projected.note.body, record.body);
  assert.notEqual(
    projected.annotation.anchor,
    projected.note.references[0].anchor,
  );
  assert.equal(projected.annotation.anchor.resolutionState, "unresolved");
  assert.equal(legacyStudy("A", { ...record, body: "" }).note, undefined);
  assert.equal(
    legacyStudy("A", { ...record, deletedAt: "then" }).annotation,
    undefined,
  );
  assert.equal(
    legacyStudy("A", { ...record, kind: "note" }).annotation,
    undefined,
  );
});

test("separate connections fence stale marks, tag edits and late reference removals", async (t) => {
  const { a, c, source } = await setup(t);
  const second = openIsolatedDatabase(c.directory);
  try {
    const remote = documentRepository(second)(alice);
    const tag = a.mutateStudy(create("tag", { name: "science" }));
    const initial = a.mutateStudy(
      create("note", { source, body: "original", tags: [tag.id] }),
    );
    const same = a.mutateStudy(create("note", { source }));
    const {
      references: [r],
    } = a.study().notes.find((n) => n.id === initial.id);
    remote.mutateStudy(edit("tag", tag, "delete"));
    assert.throws(
      () => a.mutateStudy(edit("note", initial, "save", { body: "stale" })),
      { status: 409 },
    );
    const latest = a.study().notes.find((n) => n.id === initial.id);
    assert.deepEqual(latest.tags, []);
    assert.equal(latest.body, "original");
    const key = { referenceId: r.id, referenceRevision: r.revision };
    const next = remote.mutateStudy(
      edit("note", latest, "reference", { ...key, reflection: "new" }),
    );
    assert.throws(
      () =>
        a.mutateStudy(
          edit("note", next, "remove", { ...key, thought: "discard" }),
        ),
      { status: 409 },
    );
    const m = a.mutateStudy(
      create("annotation", { source, style: "highlight", color: "#123456" }),
    );
    remote.mutateStudy(edit("annotation", m, "save", { style: "wavy" }));
    assert.throws(() => a.mutateStudy(edit("annotation", m, "delete")), {
      status: 409,
    });
    remote.mutateStudy(edit("note", same, "delete"));
    assert.equal(a.study(source.documentId).annotations[0].style, "wavy");
    assert.equal(a.study().notes[0].references[0].reflection, "new");
    c.db
      .prepare(
        "UPDATE documents SET status='unavailable' WHERE owner=? AND id=?",
      )
      .run(alice, source.documentId);
    const preserved = a.study().notes[0].references[0];
    assert.equal(preserved.target.resolutionState, "unavailable");
    assert.equal(preserved.anchor.quoteSnapshot, "echo");
    a.mutateStudy(edit("note", next, "save", { body: "" }));
  } finally {
    second.close();
  }
});

// Lose the reply only after SQLite has committed, then recreate the editor
// from a serialized draft (including the still-unacknowledged payload).
function lostReply(repo) {
  const calls = [];
  let saved,
    dropAt = 1;
  const options = {
    send: async (request) => {
      calls.push(structuredClone(request));
      const receipt = repo.mutateStudy(request);
      if (calls.length === dropAt) {
        throw Error("reply lost");
      }
      return receipt;
    },
    readNote: async (id) => repo.study().notes.find((n) => n.id === id),
    checkpoint: (payload, pending) => {
      saved = JSON.stringify({ payload, pending });
    },
  };
  return {
    calls,
    save: (input) => submitEdit(input, null, options),
    retry: (changes = {}) => {
      const { payload, pending } = JSON.parse(saved);
      if (Object.keys(changes).length)
        Object.assign(payload, changes, { operationId: op() });
      return submitEdit(payload, pending, options);
    },
    dropAgain: () => {
      dropAt = calls.length + 2;
    },
    draft: () => JSON.parse(saved),
  };
}
test("lost note creation receipt survives reload, further edits and repeated response loss", async (t) => {
  const { a } = await setup(t),
    client = lostReply(a);
  await assert.rejects(
    client.save(create("note", { body: "first" })),
    /reply lost/,
  );
  const [{ id }] = a.study().notes;
  await client.retry({ body: "second" });
  assert.deepEqual(client.calls[1], client.calls[0]);
  assert.equal(client.calls[2].id, id);
  assert.equal(client.calls[2].revision, 1);
  assert.notEqual(client.calls[2].operationId, client.calls[0].operationId);
  assert.equal(a.study().notes.length, 1);
  assert.equal(a.study().notes[0].body, "second");
  client.dropAgain();
  await assert.rejects(client.retry({ body: "third" }), /reply lost/);
  assert.equal(a.study().notes[0].body, "third");
  await client.retry({ body: "fourth" });
  assert.equal(a.study().notes[0].body, "fourth");
  assert.equal(a.study().notes.length, 1);
});
test("lost quote creation and append receipts update thoughts without duplicating either source", async (t) => {
  const { a, source, other } = await setup(t),
    first = lostReply(a);
  await assert.rejects(
    first.save(create("note", { source, reflection: "initial" })),
    /reply lost/,
  );
  const note = await first.retry({ body: "body", reflection: "first thought" });
  const second = lostReply(a);
  await assert.rejects(
    second.save(
      edit("note", note, "append", { source: other, reflection: "initial" }),
    ),
    /reply lost/,
  );
  const before = a.study().notes[0].references;
  await second.retry({ reflection: "second thought" });
  const [after] = a.study().notes;
  assert.equal(after.body, "body");
  assert.deepEqual(
    after.references.map((r) => r.id),
    before.map((r) => r.id),
  );
  assert.deepEqual(
    after.references.map((r) => r.reflection),
    ["first thought", "second thought"],
  );
  assert.equal(second.calls[2].action, "reference");
  assert.equal(second.calls[2].referenceId, before[1].id);
});
test("pending snapshot remains separate from draft edits and cannot overwrite concurrent changes", async (t) => {
  const { a, source } = await setup(t),
    client = lostReply(a);
  const request = create("note", { source, body: "old" });
  await assert.rejects(client.save(request), /reply lost/);
  const entries = new Map(),
    store = localDrafts(alice, {
      get length() {
        return entries.size;
      },
      key: (i) => [...entries.keys()][i],
      getItem: (key) => entries.get(key),
      setItem: (key, v) => entries.set(key, v),
      removeItem: (key) => entries.delete(key),
    });
  const previous = store.save(request, null, client.draft().pending);
  request.body = "unsaved";
  request.operationId = op();
  store.save(request, previous, previous.pending);
  const [draft] = store.list();
  assert.equal(draft.payload.body, "unsaved");
  assert.equal(draft.pending.body, "old");
  const n = a.study().notes[0];
  a.mutateStudy(edit("note", n, "save", { body: "remote" }));
  await assert.rejects(client.retry({ body: "unsaved" }), { status: 409 });
  assert.equal(a.study().notes.length, 1);
  assert.equal(a.study().notes[0].body, "remote");
  assert.equal(store.list()[0].payload.body, "unsaved");
});
test("range adjustment requires confirmation and preserves metadata, history and independent quotes", async (t) => {
  const { a, b, c, source, other } = await setup(t),
    write = a.mutateStudy;
  const category = write(create("category", { name: "important" }));
  write(create("note", { source, body: "unchanged" }));
  const mark = write(
    create("annotation", {
      source,
      style: "dotted",
      color: "#226688",
      categories: [category.id],
    }),
  );
  const initial = a.study(source.documentId);
  const moved = {
    ...source,
    quoteSnapshot: "Other",
    ranges: [{ segmentKey: "s1", start: 0, end: 5, exact: "Other" }],
    confirm: true,
  };
  const adjust = edit("annotation", mark, "adjustRange", { source: moved });
  assert.throws(
    () => write(edit("annotation", mark, "save", { source: moved })),
    /相同原文/,
  );
  assert.throws(
    () =>
      write(
        edit("annotation", mark, "adjustRange", {
          source: { ...moved, confirm: false },
        }),
      ),
    /确认/,
  );
  assert.throws(
    () =>
      write(
        edit("annotation", mark, "adjustRange", {
          source: { ...other, confirm: true },
        }),
      ),
    { status: 400 },
  );
  assert.throws(() => b.mutateStudy(adjust), { status: 404 });
  const result = write(adjust);
  assert.deepEqual(write(adjust), result);
  assert.throws(() => write({ ...adjust, operationId: op() }), { status: 409 });
  const changed = a.study(source.documentId),
    [annotation] = changed.annotations;
  assert.deepEqual(changed.notes, initial.notes);
  assert.equal(annotation.id, mark.id);
  assert.equal(annotation.revision, 2);
  assert.equal(annotation.style, "dotted");
  assert.equal(annotation.color, "#226688");
  assert.deepEqual(annotation.categories, [category.id]);
  assert.equal(annotation.anchor.quoteSnapshot, "Other");
  assert.deepEqual(annotation.target.ranges, moved.ranges);
  const history = JSON.parse(
    c.db
      .prepare("SELECT history FROM study_anchors WHERE owner=? AND id=?")
      .pluck()
      .get(alice, mark.id),
  );
  assert.equal(history.length, 1);
  assert.equal(history[0].action, "adjustRange");
  assert.equal(history[0].before.quoteSnapshot, "echo");
  assert.equal(history[0].after.quoteSnapshot, "Other");
});
