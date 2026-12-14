import { createServer } from "../server.mjs";
import { notesMarkdown } from "../src/safety.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  renameSync,
} from "node:fs";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { studyStore } from "../store.mjs";
import {
  backup,
  backupStatus,
  restore,
  scheduleBackups,
} from "../server/infrastructure/backup.js";
import {
  watermark,
  journalDir,
  journalHead,
} from "../server/infrastructure/purge.js";
import { snapshot, textParse } from "../src/snapshot.js";
import { digest } from "../server/domain/snapshot.js";
import { accountDefaults, deviceLayout } from "../src/preferences.js";
const alice = "a".repeat(24),
  bob = "b".repeat(24);
const create = (kind, x) => ({
  kind,
  revision: 0,
  operationId: randomUUID(),
  action: "save",
  ...x,
});
function action(repo, kind, id, name) {
  const { revision, impactHash } = repo.impact(kind, id);
  return {
    kind,
    id,
    revision,
    impactHash,
    action: name,
    operationId: randomUUID(),
    confirm: true,
  };
}
function cleanup(t, c) {
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true, force: true });
  });
}
async function setup(t) {
  const c = openIsolatedDatabase();
  cleanup(t, c);
  const bind = documentRepository(c),
    a = bind(alice),
    b = bind(bob);
  const config = studyStore(c.directory, "public");
  config.configure(
    { id: alice },
    {
      model: "mock",
      baseUrl: "https://mock.example/v1",
      apiKey: "synthetic-secret",
    },
  );
  const upload = async (repo, name, body) => {
    const bytes = Buffer.from(body);
    const input = {
      name,
      content: bytes.toString("base64"),
      operationId: randomUUID(),
      snapshot: await snapshot(bytes, textParse(body, "md")),
    };
    const { id } = repo.upload(input);
    return {
      id,
      input,
      source: {
        documentId: id,
        parseId: repo.version(id).id,
        quoteSnapshot: "echo",
        ranges: [{ segmentKey: "s0", start: 5, end: 9, exact: "echo" }],
      },
    };
  };
  const d = await upload(a, "A.md", "echo echo"),
    other = await upload(b, "private-B.md", "echo echo B");
  const note = a.mutateStudy(
    create("note", { source: d.source, body: "A body" }),
  );
  const cat = a.mutateStudy(create("category", { name: "science" }));
  const mark = a.mutateStudy(
    create("annotation", {
      source: d.source,
      style: "double",
      color: "#ccaacc",
      categories: [cat.id],
    }),
  );
  return { a, b, c, d, other, note, mark, cat, bind };
}
test("document trash, restore and purge keep independent quotes, revoke positions and reject stale confirmations", async (t) => {
  const { a, b, c, d, mark } = await setup(t);
  const del = action(a, "document", d.id, "trash");
  assert.throws(() => b.lifecycle(del), { status: 404 });
  assert.throws(() => a.lifecycle({ ...del, id: "example-md" }), {
    status: 403,
  });
  const receipt = a.lifecycle(del);
  assert.deepEqual(a.lifecycle(del), receipt);
  assert.equal(
    a.study().notes[0].references[0].target.resolutionState,
    "unavailable",
  );
  assert.throws(() => a.file(d.id), { status: 404 });
  assert.equal(a.trash()[0].annotations, 1);
  assert.equal(a.lifecycle(action(a, "document", d.id, "restore")).id, d.id);
  assert.equal(a.study(d.id).annotations[0].id, mark.id);
  a.lifecycle(action(a, "document", d.id, "trash"));
  const purge = action(a, "document", d.id, "purge");
  assert.throws(() => a.lifecycle({ ...purge, confirm: false }), {
    status: 400,
  });
  assert.throws(() => a.lifecycle({ ...purge, impactHash: "stale" }), {
    status: 409,
  });
  c.db.exec(
    "CREATE TRIGGER reject_purge BEFORE DELETE ON documents BEGIN SELECT RAISE(ABORT,'interrupted'); END",
  );
  assert.throws(() => a.lifecycle(purge), /interrupted/);
  assert.equal(watermark(c.db).seq, 0);
  assert.equal(a.trash()[0].annotations, 1);
  c.db.exec("DROP TRIGGER reject_purge");
  const done = a.lifecycle(purge);
  assert.deepEqual(a.lifecycle(purge), done);
  assert.equal(watermark(c.db).seq, 1);
  assert.equal(existsSync(join(c.directory, alice, d.id + ".bin")), false);
  const ref = a.study().notes[0].references[0];
  assert.equal(ref.target.resolutionState, "deleted");
  assert.equal(ref.anchor.quoteSnapshot, "echo");
  assert.deepEqual(ref.anchor.ranges, []);
  assert.equal(a.trash().length, 0);
  assert.deepEqual(c.db.pragma("foreign_key_check"), []);
});
test("unlink an archived note tag, restore same ID, purge note without touching visual marks", async (t) => {
  const { a, d, note, cat } = await setup(t);
  const tag = a.mutateStudy(create("tag", { name: "T" }));
  a.mutateStudy({ ...create("note", { tags: [tag.id] }), ...note });
  a.lifecycle(action(a, "note", note.id, "trash"));
  assert.equal(a.study().notes.length, 0);
  const unlink = { ...action(a, "note", note.id, "unlinkTag"), tag: tag.id };
  a.lifecycle(unlink);
  a.lifecycle(action(a, "note", note.id, "restore"));
  const n = a.study().notes[0];
  assert.equal(n.id, note.id);
  assert.deepEqual(n.tags, []);
  assert.ok(n.references[0].created && n.references[0].updated);
  assert.equal(a.study().categories[0].impact, 1);
  assert.throws(
    () =>
      a.mutateStudy({
        ...create("category", { action: "delete", impact: 0 }),
        ...cat,
      }),
    { status: 409 },
  );
  a.lifecycle(action(a, "note", note.id, "trash"));
  a.lifecycle(action(a, "note", note.id, "purge"));
  assert.equal(a.study(d.id).annotations.length, 1);
  assert.equal(a.study().notes.length, 0);
  assert.equal(a.lifecycle(unlink).id, note.id);
});
test("account preferences CAS, device separation and owner-only verifiable export", async (t) => {
  const { a, b, c, d } = await setup(t);
  const input = {
    revision: 0,
    operationId: randomUUID(),
    values: { ...accountDefaults, style: "solid", target: "en" },
  };
  const receipt = a.savePreferences(input);
  const second = documentRepository(c)(alice);
  assert.equal(second.preferences().values.style, "solid");
  assert.deepEqual(second.savePreferences(input), receipt);
  assert.throws(
    () => second.savePreferences({ ...input, operationId: randomUUID() }),
    { status: 409 },
  );
  assert.deepEqual(b.preferences().values, accountDefaults);
  assert.throws(
    () =>
      a.savePreferences({
        ...input,
        revision: 1,
        operationId: randomUUID(),
        values: { ...accountDefaults, apiKey: "no" },
      }),
    { status: 400 },
  );
  function storage() {
    const m = new Map();
    return {
      getItem: (k) => m.get(k),
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    };
  }
  const desktop = storage(),
    layout = deviceLayout(alice, desktop);
  layout.save({ font: 23, notes: false });
  assert.equal(layout.read().font, 23);
  assert.equal(deviceLayout(bob, desktop).read().font, 16);
  assert.equal(deviceLayout(alice, storage()).read().font, 16);
  const out = a.exportData();
  assert.equal(out.manifest.sha256, digest(JSON.stringify(out.data)));
  assert.equal(out.manifest.annotations, 1);
  assert.doesNotMatch(
    JSON.stringify(out),
    /private-B|synthetic-secret|apiKey|encryption.key|\.bin/,
  );
  a.lifecycle(action(a, "document", d.id, "trash"));
  assert.equal(a.exportData().data.documents.length, 0);
  assert.equal(a.exportData().data.notes[0].references[0].quote, "echo");
});
function options(t, c) {
  const destination = mkdtempSync(join(tmpdir(), "rrc-b3-test-"));
  t.after(() => rmSync(destination, { recursive: true, force: true }));
  return {
    destination,
    key: randomBytes(32),
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    latest: () => watermark(c.db),
    journal: journalDir(c.directory),
  };
}
test("G7 online snapshot, fresh-directory restore, authenticated configuration and ledger replay", async (t) => {
  const { c, a, b, other, d } = await setup(t);
  const opts = options(t, c);
  const input = create("note", { body: "purge me" }),
    victim = a.mutateStudy(input);
  const { folder, manifest } = await backup(c, opts);
  assert.ok(!existsSync(join(folder, "encryption.key")));
  const first = restore({ ...opts, folder });
  cleanup(t, first.connection);
  assert.equal(
    documentRepository(first.connection)(alice).study(d.id).annotations[0]
      .style,
    "double",
  );
  assert.equal(first.report.originals, 2);
  for (const [kind, id] of [
    ["note", victim.id],
    ["document", d.id],
  ]) {
    a.lifecycle(action(a, kind, id, "trash"));
    a.lifecycle(action(a, kind, id, "purge"));
  }
  const restored = restore({ ...opts, folder });
  cleanup(t, restored.connection);
  const repo = documentRepository(restored.connection)(alice);
  assert.equal(
    studyStore(restored.connection.directory, "public").settings({ id: alice })
      .apiKey,
    "synthetic-secret",
  );
  assert.equal(
    repo.study().notes[0].references[0].target.resolutionState,
    "deleted",
  );
  assert.equal(
    repo.study().notes[0].references[0].anchor.quoteSnapshot,
    "echo",
  );
  assert.equal(repo.study().notes.length, 1);
  assert.deepEqual(repo.mutateStudy(input), victim);
  assert.equal(repo.study().notes.length, 1);
  assert.equal(repo.list().length, 0);
  assert.equal(
    existsSync(join(restored.connection.directory, alice, d.id + ".bin")),
    false,
  );
  assert.deepEqual(
    documentRepository(restored.connection)(bob).file(other.id),
    b.file(other.id),
  );
  assert.equal(restored.report.replayed, 2);
  t.diagnostic(
    JSON.stringify({
      snapshot: manifest.id,
      schema: manifest.schema,
      before: first.report,
      after: restored.report,
    }),
  );
  assert.throws(() => restore({ ...opts, folder, key: randomBytes(32) }));
  assert.throws(() => restore({ ...opts, folder, latest: () => null }));
  renameSync(join(opts.journal, "2.json"), join(opts.journal, "missing"));
  assert.throws(() => restore({ ...opts, folder }), /Incomplete purge journal/);
  writeFileSync(join(folder, "0.enc"), "damaged");
  assert.throws(() => restore({ ...opts, folder }));
});
test("corrupt original aborts backup without advancing success", async (t) => {
  const { c, d } = await setup(t),
    opts = options(t, c);
  await backup(c, opts);
  const before = backupStatus(c.db).success;
  writeFileSync(join(c.directory, alice, d.id + ".bin"), "wrong");
  await assert.rejects(backup(c, opts), /SHA-256/);
  assert.equal(backupStatus(c.db).success, before);
  assert.ok(backupStatus(c.db).failure);
});

test("batch purge is atomic on failure, owner-scoped, and its original receipt survives recovery", async (t) => {
  const { a, b, c, d, note, other } = await setup(t);
  const opts = options(t, c);
  const { folder } = await backup(c, opts);
  a.lifecycle(action(a, "note", note.id, "trash"));
  a.lifecycle(action(a, "document", d.id, "trash"));
  b.lifecycle(action(b, "document", other.id, "trash"));
  const items = a.trash();
  const batch = {
    items,
    action: "purge",
    confirm: true,
    operationId: randomUUID(),
  };
  assert.throws(
    () => a.lifecycle({ ...batch, items: [...items, ...b.trash()] }),
    { status: 404 },
  );
  assert.throws(() => a.lifecycle({ ...batch, confirm: false }), {
    status: 400,
  });
  c.db.exec(
    "CREATE TRIGGER interrupt_batch BEFORE INSERT ON purge_ledger WHEN NEW.seq=2 BEGIN SELECT RAISE(ABORT,'stop'); END",
  );
  assert.throws(() => a.lifecycle(batch), /stop/);
  assert.equal(a.trash().length, 2);
  assert.equal(watermark(c.db).seq, 0);
  assert.ok(existsSync(join(c.directory, alice, d.id + ".bin")));
  c.db.exec("DROP TRIGGER interrupt_batch");
  const result = a.lifecycle(batch);
  assert.deepEqual(a.lifecycle(batch), result);
  assert.equal(b.trash().length, 1);
  assert.equal(a.trash().length, 0);
  assert.throws(
    () =>
      restore({
        ...opts,
        folder,
        latest: () => ({ ...watermark(c.db), seq: 0 }),
      }),
    /watermark/,
  );
  const restored = restore({ ...opts, folder });
  cleanup(t, restored.connection);
  assert.deepEqual(
    documentRepository(restored.connection)(alice).lifecycle(batch),
    result,
  );
});
test("late writers fail, missing files block restoration and purge recovery drains durable outbox", async (t) => {
  const { a, c, d, mark } = await setup(t);
  const second = openIsolatedDatabase(c.directory);
  const remote = documentRepository(second)(alice);
  try {
    const old = action(a, "document", d.id, "trash");
    remote.lifecycle({ ...old, operationId: randomUUID() });
    assert.throws(() => a.lifecycle(old), { status: 409 });
    assert.throws(
      () =>
        a.mutateStudy({
          ...create("annotation", { color: "#000000" }),
          ...mark,
        }),
      { status: 404 },
    );
    const path = join(c.directory, alice, d.id + ".bin");
    renameSync(path, path + ".held");
    assert.throws(() => a.lifecycle(action(a, "document", d.id, "restore")));
    assert.equal(a.trash().length, 1);
    renameSync(path + ".held", path);
    const purge = action(a, "document", d.id, "purge");
    const journal = journalDir(c.directory);
    renameSync(journal, journal + ".held");
    writeFileSync(journal, "publication interrupted");
    assert.throws(() => a.lifecycle(purge));
    assert.equal(a.list().length, 0);
    assert.ok(existsSync(path));
    rmSync(journal);
    renameSync(journal + ".held", journal);
    const restarted = documentRepository(second)(alice);
    assert.equal(restarted.lifecycle(purge).id, d.id);
    assert.equal(existsSync(path), false);
    assert.deepEqual(journalHead(journal), watermark(c.db));
  } finally {
    second.close();
  }
});
test("scheduled backup failure alerts without publishing a successful backup", async (t) => {
  const { c } = await setup(t),
    opts = options(t, c);
  let stop;
  const alert = new Promise((resolve) => {
    stop = scheduleBackups(c, { ...opts, key: Buffer.alloc(1) }, 1000, resolve);
  });
  const timeout = setTimeout(() => {}, 4000);
  try {
    assert.match(await alert, /备份失败/);
    assert.equal(backupStatus(c.db).success, null);
    assert.ok(backupStatus(c.db).failure);
  } finally {
    stop();
    clearTimeout(timeout);
  }
});

test("HTTP lifecycle and export enforce identity, trash visibility, public protection, and markdown sources", async (t) => {
  const { c, bind, a, d } = await setup(t);
  const server = createServer({
    env: { DATA_DIR: c.directory },
    reader: bind,
    authenticate: (req) =>
      req.headers.actor ? { id: req.headers.actor } : null,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const api = (path, actor, body) =>
    fetch(
      "http://127.0.0.1:" + server.address().port + "/reader/api/v2/" + path,
      {
        method: body ? "POST" : "GET",
        headers: actor ? { actor } : {},
        body: JSON.stringify(body),
      },
    );
  assert.equal((await api("export")).status, 401);
  const out = await (await api("export", alice)).json();
  assert.match(notesMarkdown(out.data.notes), /A body.*A\.md.*echo/s);
  assert.doesNotMatch(
    JSON.stringify(await (await api("export", bob)).json()),
    /A body|A\.md|synthetic-secret/,
  );
  const x = action(a, "document", d.id, "trash");
  assert.equal(
    (await api("lifecycle", alice, { ...x, id: "example-md" })).status,
    403,
  );
  assert.equal((await api("lifecycle", bob, x)).status, 404);
  assert.equal((await api("lifecycle", alice, x)).status, 200);
  for (const path of [
    "documents/" + d.id + "/anchors",
    "documents/" + d.id + "/file",
    "reading-positions/" + d.id,
  ])
    assert.equal((await api(path, alice)).status, 404);
  assert.equal(
    (await (await api("study/" + d.id, alice)).json()).annotations.length,
    0,
  );
  assert.equal((await (await api("trash", bob)).json()).length, 0);
});

function removeRef(n, thought = "keep") {
  const ref = n.references[0];
  return create("note", {
    action: "remove",
    id: n.id,
    revision: n.revision,
    referenceId: ref.id,
    referenceRevision: ref.revision,
    thought,
  });
}
test("one old backup replays four asset kinds and both unlink events; later relinks survive", async (t) => {
  const { a, b, c, d, note, cat, mark } = await setup(t),
    opts = options(t, c);
  const tag = a.mutateStudy(create("tag", { name: "remove" })),
    keep = a.mutateStudy(create("tag", { name: "retain" }));
  const other = b.mutateStudy(create("tag", { name: "remove" }));
  const category = a.mutateStudy(create("category", { name: "retain" }));
  const survivor = a.mutateStudy(
    create("annotation", {
      source: d.source,
      style: "solid",
      color: "#ccbbaa",
      categories: [cat.id, category.id],
    }),
  );
  const ref = a.study().notes[0].references[0];
  a.mutateStudy({
    ...create("note", {
      tags: [tag.id, keep.id],
      referenceId: ref.id,
      referenceRevision: ref.revision,
      reflection: "private reflection",
    }),
    ...note,
  });
  const { folder, manifest } = await backup(c, opts);
  const remove = removeRef(a.study().notes[0]);
  const result = a.mutateStudy(remove);
  assert.deepEqual(a.mutateStudy(remove), result);
  a.mutateStudy({
    ...create("annotation", { categories: [cat.id] }),
    ...survivor,
  });
  a.lifecycle(action(a, "note", note.id, "trash"));
  const unlink = { ...action(a, "note", note.id, "unlinkTag"), tag: keep.id };
  a.lifecycle(unlink);
  for (const [kind, item] of [
    ["annotation", mark],
    ["category", cat],
    ["tag", tag],
  ])
    a.mutateStudy({ ...create(kind, { action: "delete" }), ...item });
  assert.equal(watermark(c.db).seq, 6);
  assert.ok(
    !JSON.stringify(c.db.prepare("SELECT * FROM purge_ledger").all()).includes(
      "private reflection",
    ),
  );
  const check = (snapshot, linked) => {
    const { connection, report } = restore({ ...opts, folder: snapshot });
    cleanup(t, connection);
    const bind = documentRepository(connection),
      repo = bind(alice);
    assert.deepEqual(repo.mutateStudy(remove), result);
    repo.lifecycle(unlink);
    const { notes, annotations, tags, categories } = repo.study(d.id);
    assert.deepEqual(
      notes.map((n) => n.id),
      [note.id],
    );
    assert.equal(notes[0].body, "A body\n\nprivate reflection");
    assert.deepEqual(notes[0].references, []);
    assert.deepEqual(notes[0].tags, linked ? [keep.id] : []);
    assert.deepEqual(
      tags.map((x) => x.id),
      [keep.id],
    );
    assert.deepEqual(
      annotations.map((x) => x.id),
      [survivor.id],
    );
    assert.deepEqual(annotations[0].categories, linked ? [category.id] : []);
    assert.deepEqual(
      categories.map((x) => x.id),
      [category.id],
    );
    assert.deepEqual(
      bind(bob)
        .study()
        .tags.map((x) => x.id),
      [other.id],
    );
    assert.deepEqual(
      connection.db.prepare("SELECT id FROM study_anchors").all(),
      [{ id: survivor.id }],
    );
    assert.deepEqual(connection.db.pragma("foreign_key_check"), []);
    assert.equal(report.replayed, linked ? 0 : 6);
    return report;
  };
  a.lifecycle(action(a, "note", note.id, "restore"));
  a.mutateStudy({
    ...create("note", { tags: [keep.id] }),
    id: note.id,
    revision: a.study().notes[0].revision,
  });
  a.mutateStudy({
    ...create("annotation", { categories: [category.id] }),
    id: survivor.id,
    revision: a.study(d.id).annotations[0].revision,
  });
  const newer = await backup(c, opts);
  t.diagnostic(
    JSON.stringify({
      snapshot: manifest.id,
      old: check(folder, false),
      newer: check(newer.folder, true),
    }),
  );
});
test("failed journal insert rolls back reflection, anchor, receipt and deletion together", async (t) => {
  const { a, c, d } = await setup(t);
  const before = a.study(d.id),
    op = removeRef(before.notes[0]);
  c.db.exec(
    "CREATE TRIGGER stop_log BEFORE INSERT ON purge_ledger BEGIN SELECT RAISE(ABORT,'journal interrupted'); END",
  );
  assert.throws(() => a.mutateStudy(op), /journal interrupted/);
  assert.deepEqual(a.study(d.id), before);
  assert.equal(watermark(c.db).seq, 0);
  assert.equal(
    c.db
      .prepare("SELECT 1 FROM mutation_receipts WHERE operation_id=?")
      .get(op.operationId),
    undefined,
  );
  c.db.exec("DROP TRIGGER stop_log");
  a.mutateStudy(op);
  assert.equal(journalHead(journalDir(c.directory)).seq, 1);
});
for (const keep of [true, false])
  test(
    "unsafe replay rejects " +
      (keep ? "unrecoverable retained thought" : "empty formal note"),
    async (t) => {
      const { a, c, note } = await setup(t),
        opts = options(t, c);
      const n = a.mutateStudy({ ...create("note", { body: "" }), ...note });
      const { folder } = await backup(c, opts);
      const ref = a.study().notes[0].references[0];
      a.mutateStudy({
        ...create("note", {
          body: "later body",
          referenceId: ref.id,
          referenceRevision: ref.revision,
          reflection: "new thought",
        }),
        ...n,
      });
      a.mutateStudy(removeRef(a.study().notes[0], keep ? "keep" : "discard"));
      assert.throws(
        () => restore({ ...opts, folder }),
        keep ? /retained reflection/ : /empty note/,
      );
      assert.equal(
        a.study().notes[0].body,
        keep ? "later body\n\nnew thought" : "later body",
      );
    },
  );

test("B4 restore replays hidden edge and type deletion, cascades note purge, preserves unrelated graph", async (t) => {
  const { a, b, c, note } = await setup(t),
    opts = options(t, c);
  const make = (body) => a.mutateStudy(create("note", { body })).id;
  const x = note.id,
    y = make("peer"),
    z = make("victim"),
    w = make("kept");
  const type = a.mutateStudy(
    create("relationType", { name: "private", direction: "both" }),
  );
  const connect = (fromNoteId, toNoteId, typeId = "supports") =>
    create("relation", { fromNoteId, toNoteId, typeId });
  const input = connect(x, y, type.id),
    edge = a.mutateStudy(input);
  a.mutateStudy(connect(z, y));
  a.mutateStudy(connect(w, z));
  const keep = a.mutateStudy(connect(y, w));
  const { folder, manifest } = await backup(c, opts);
  const life = (id, name) => a.lifecycle(action(a, "note", id, name));
  life(x, "trash");
  assert.equal(a.graph().relations.length, 3);
  assert.equal(a.trash()[0].relations[0].id, edge.id);
  assert.throws(
    () =>
      a.mutateStudy({
        ...create("relation", { explanation: "hidden" }),
        ...edge,
      }),
    { status: 404 },
  );
  const remove = { ...create("relation", { action: "delete" }), ...edge };
  const drop = { ...create("relationType", { action: "delete" }), ...type };
  assert.throws(() => a.mutateStudy(drop), { status: 409 });
  const receipt = a.mutateStudy(remove);
  a.mutateStudy(drop);
  life(x, "restore");
  assert.equal(a.study().notes.length, 4);
  assert.equal(a.impact("note", x).relations.length, 0);
  life(z, "trash");
  life(z, "purge");
  assert.deepEqual(
    a.graph().relations.map((e) => e.id),
    [keep.id],
  );
  assert.equal(b.graph().relations.length, 0);
  const { connection, report } = restore({ ...opts, folder });
  cleanup(t, connection);
  const restored = documentRepository(connection)(alice);
  assert.deepEqual(restored.mutateStudy(input), edge);
  assert.deepEqual(restored.mutateStudy(remove), receipt);
  assert.deepEqual(restored.graph(), a.graph());
  assert.deepEqual(restored.exportData().data.relations, a.graph().relations);
  assert.deepEqual(
    restored
      .study()
      .notes.map((n) => n.id)
      .sort(),
    [x, y, w].sort(),
  );
  assert.deepEqual(connection.db.pragma("foreign_key_check"), []);
  assert.equal(
    connection.db.prepare("SELECT count(*) FROM note_relations").pluck().get(),
    1,
  );
  assert.equal(report.replayed, 3);
  t.diagnostic(JSON.stringify({ b4: manifest.id, ...report }));
});
