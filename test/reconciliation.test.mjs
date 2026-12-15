import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  cpSync,
  rmSync,
} from "node:fs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import { backup, restore } from "../server/infrastructure/backup.js";
import {
  watermark,
  journalDir,
  recordPurge,
  drainPurge,
} from "../server/infrastructure/purge.js";
import { studyStore } from "../store.mjs";
import { assistantService } from "../server/assistant.js";
import { snapshot, textParse } from "../src/snapshot.js";
import { alignedResult } from "../alignment.mjs";
import { digest } from "../server/domain/snapshot.js";
import { hash, inspect, inventoryDigest } from "../scripts/legacy/inspect.mjs";
import { reconcilePair } from "../scripts/reconcile.mjs";

const root = realpathSync(tmpdir()),
  official = "a".repeat(24),
  preview = "b".repeat(24),
  commit = "c".repeat(40);
const write = (path, v) => writeFileSync(path, JSON.stringify(v));
function use(t, c) {
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true, force: true });
  });
  return c;
}
function remove(repo, kind, id) {
  for (const action of ["trash", "purge"]) {
    const { revision, impactHash } = repo.impact(kind, id);
    repo.lifecycle({
      action,
      kind,
      id,
      revision,
      impactHash,
      confirm: true,
      operationId: randomUUID(),
    });
  }
}
async function pair(t, schema = 8, extra = false) {
  const source = mkdtempSync(join(root, "rrc-legacy-")),
    bundle = mkdtempSync(join(root, "rrc-pair-")),
    target = join(root, "rrc-b0-" + randomBytes(3).toString("hex"));
  t.after(() => {
    for (const dir of [source, bundle, target])
      rmSync(dir, { recursive: true, force: true });
  });
  const pub = join(source, "public");
  mkdirSync(pub);
  write(join(pub, "examples.json"), []);
  write(join(source, "snapshot.json"), {
    kind: "synthetic",
    version: 1,
    producer: "reader-v1-zh",
  });
  const cfg = {
    baseUrl: "https://fixture.invalid",
    model: "mock",
    apiKey: "preview-secret",
  };
  const c = use(t, openIsolatedDatabase()),
    repo = documentRepository(c)(preview);
  studyStore(c.directory, pub).configure({ id: preview }, cfg);
  const text = "first",
    bytes = Buffer.from(text),
    parse = await snapshot(bytes, textParse(text, "txt"));
  const doc = repo.upload({
    name: "one.txt",
    snapshot: parse,
    content: bytes.toString("base64"),
    operationId: randomUUID(),
  });
  const location = {
    documentId: doc.id,
    parseId: repo.version(doc.id).id,
    quoteSnapshot: text,
    ranges: [{ segmentKey: "s0", start: 0, end: 5, exact: text }],
  };
  const save = (kind, body) =>
    repo.mutateStudy({
      kind,
      revision: 0,
      operationId: randomUUID(),
      action: "save",
      ...body,
    });
  const tag = save("tag", { name: "tag" }),
    category = save("category", { name: "category" });
  const mark = save("annotation", {
    style: "solid",
    color: "#aaaaaa",
    source: location,
    categories: [category.id],
  });
  const a = save("note", {
      body: "preview one",
      source: location,
      tags: [tag.id],
    }),
    b = save("note", { body: "preview two" }),
    gone = save("note", { body: "remove in preview" });
  const ai = assistantService(async () => ({
    content: JSON.stringify({
      answer: "answer",
      citations: [{ source: 1, quote: "preview one" }],
      suggestions: [{ from: 1, to: 2, type: "extends", reason: "reason" }],
    }),
  }));
  const call = (action, x) => ai(preview, repo, () => cfg, action, x);
  const { taskId } = await call("prepare", {
    mode: "connect",
    instructions: "compare",
    refs: [a, b].map((n) => ({ kind: "note", id: n.id })),
  });
  await call("run", { taskId, confirm: true });
  const saved = await call("save", { taskId, confirm: true });
  for (const target of [
    {
      kind: "relation",
      fromNoteId: a.id,
      toNoteId: b.id,
      typeId: "extends",
      content: "reason",
    },
    { kind: "note", id: b.id, content: "adoption" },
  ]) {
    const { ticket } = await call("preview", { analysisId: saved.id, target });
    await call("adopt", { ticket, confirm: true });
  }
  const home = join(source, "data", official),
    store = studyStore(join(source, "data"), pub);
  store.configure({ id: official }, { ...cfg, apiKey: "official-secret" });
  const stamp = "2020-01-01T00:00:00.000Z";
  write(join(home, doc.id + ".json"), {
    id: doc.id,
    name: "two.txt",
    type: "md",
    bytes: bytes.length,
    createdAt: stamp,
    segments: [{ id: "s0", text }],
    public: false,
  });
  writeFileSync(join(home, doc.id + ".bin"), bytes);
  const notes = [a, b, gone, mark].map(({ id }, i) => ({
    id,
    blockId: "s0",
    kind: i === 3 ? "annotation" : "note",
    quote: text,
    body: i === 3 ? "" : "legacy " + i,
    createdAt: stamp,
    updatedAt: stamp,
  }));
  const { translation, alignment } = alignedResult(text, ["一"]);
  write(join(home, doc.id + ".study.json"), {
    notes,
    translations: { s0: translation },
    alignments: { s0: alignment },
  });
  const log = use(t, openIsolatedDatabase());
  recordPurge(log.db, official, "note", b.id, randomUUID());
  drainPurge(log);
  cpSync(journalDir(log.directory), join(bundle, "official-journal"), {
    recursive: true,
  });
  if (extra) {
    const shared = Buffer.from("Shared");
    const p = await snapshot(shared, textParse("Shared", "md"));
    repo.registerExample("example-md", "Shared.md", shared, p);
    writeFileSync(join(pub, "example.md"), shared);
    write(join(pub, "examples.json"), [
      {
        id: "example-md",
        name: "Shared.md",
        file: "example.md",
        type: "md",
        bytes: shared.length,
        segments: [{ id: "s0", text: "Shared" }],
      },
    ]);
    write(join(home, "example-md.study.json"), {
      notes: [{ ...notes[0], id: randomUUID(), quote: "Shared" }],
    });
    const second = "d".repeat(24);
    documentRepository(c)(second).mutateStudy({
      kind: "note",
      revision: 0,
      operationId: randomUUID(),
      action: "save",
      body: "different owner",
    });
  }
  if (schema === 7)
    c.db.exec(
      "DROP TABLE migration_map; DROP TABLE migration_run; DELETE FROM schema_migrations WHERE version=8; PRAGMA user_version=7",
    );
  const key = randomBytes(32);
  const { folder } = await backup(c, { destination: bundle, key, commit });
  renameSync(folder, join(bundle, "backup"));
  remove(repo, "note", gone.id);
  if (extra) remove(repo, "document", doc.id);
  cpSync(journalDir(c.directory), join(bundle, "preview-journal"), {
    recursive: true,
  });
  const plan = {
    version: 1,
    kind: "synthetic",
    schema: 8,
    commit,
    accounts: { [preview]: official },
    examples: {},
    input: inspect(source).report.input,
    manifest: digest(readFileSync(join(bundle, "backup", "manifest.json"))),
    preview: watermark(c.db),
    official: watermark(log.db),
    config: { [official]: "preview" },
    keepSeparate: [
      ["document", doc.id],
      ["note", a.id],
      ["note", b.id],
      ["note", gone.id],
      ["anchor", mark.id],
    ].map(([kind, id]) => hash([official, kind, id])),
  };
  if (extra) {
    plan.examples["example-md"] = digest("Shared");
    plan.accounts["d".repeat(24)] = "e".repeat(24);
    plan.newOwners = ["e".repeat(24)];
    plan.keepSeparate.pop();
  }
  function options(mode = "merge") {
    const raw = JSON.stringify(plan);
    writeFileSync(join(bundle, "plan.json"), raw);
    return { mode, approval: digest(raw), key, source, target, bundle };
  }
  const run = (mode, fault) => reconcilePair(options(mode), fault);
  return {
    plan,
    options,
    run,
    target,
    source,
    bundle,
    key,
    doc,
    a,
    b,
    mark,
    gone,
    saved,
  };
}

test("C1 independent replay, collisions, AI evidence, per-owner links and config rotation", async (t) => {
  const f = await pair(t);
  const dry = await f.run("dry-run");
  assert.equal(existsSync(f.target), false);
  const report = await f.run();
  assert.equal(report.mapping, dry.mapping);
  assert.equal(report.remapped, 5);
  assert.equal(report.originalReuses, 1);
  assert.deepEqual([report.officialReplay, report.previewReplay], [1, 1]);
  assert.equal((await f.run()).reused, true);
  assert.equal((await f.run("verify")).output, report.output);
  assert.doesNotMatch(JSON.stringify(report), /secret|preview one|adoption/);
  const c = use(t, openIsolatedDatabase(f.target)),
    db = c.db;
  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const repo = documentRepository(c)(official);
  assert.equal(repo.study().notes.length, 4);
  assert.equal(documentRepository(c)(preview).study().notes.length, 0);
  assert.equal(get("SELECT * FROM notes WHERE body='legacy 1'"), undefined);
  assert.equal(get("SELECT * FROM notes WHERE id=?", f.gone.id), undefined);
  assert.ok(get("SELECT * FROM notes WHERE body='legacy 2'"));
  assert.match(
    get("SELECT body FROM notes WHERE id=?", f.b.id).body,
    /adoption/,
  );
  const linked = get(
    "SELECT s.doc,r.note FROM note_references r JOIN notes n ON r.note=n.id JOIN study_anchors s ON s.id=r.id WHERE n.body='legacy 0'",
  );
  assert.notEqual(linked.doc, f.doc.id);
  assert.notEqual(linked.note, f.a.id);
  assert.equal(repo.translations(linked.doc)[0].translation, "一");
  assert.equal(repo.study(linked.doc).annotations.length, 1);
  assert.equal(repo.study(f.doc.id).annotations[0].id, f.mark.id);
  assert.equal(get("SELECT count(*) n FROM note_tag_links").n, 1);
  assert.equal(get("SELECT count(*) n FROM annotation_category_links").n, 1);
  assert.equal(repo.graph().relations[0].fromNoteId, f.a.id);
  assert.equal(get("SELECT count(*) n FROM ai_provenance").n, 2);
  const proof = JSON.parse(
    get("SELECT body FROM ai_provenance WHERE note=?", f.b.id).body,
  );
  assert.equal(proof.analysisId, f.saved.id);
  assert.equal(proof.sources[0].id, f.a.id);
  assert.equal(proof.citations[0].quote, "preview one");
  assert.equal(
    repo.assistant.material(proof.sources[0]).version,
    proof.sources[0].version,
  );
  assert.equal(
    studyStore(c.directory, "public").settings({ id: official }).apiKey,
    "preview-secret",
  );
  assert.notDeepEqual(
    readFileSync(join(f.target, "encryption.key")),
    readFileSync(join(f.source, "data/encryption.key")),
  );
  assert.equal(
    get("SELECT count(*) n FROM migration_map WHERE kind='purge'").n,
    2,
  );
  assert.equal(watermark(db).seq, 0);
});

test("C1 schema 7 upgrades in quarantine; candidate backup restores after later independent note and file purge", async (t) => {
  const f = await pair(t, 7);
  const opts = f.options();
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "scripts/reconcile.mjs",
        "merge",
        "--bundle",
        f.bundle,
        "--source",
        f.source,
        "--target",
        f.target,
        "--approval",
        opts.approval,
      ],
      { input: f.key, encoding: "utf8" },
    ),
  );
  assert.deepEqual([report.fromSchema, report.toSchema], [7, 8]);
  assert.equal((await f.run("verify")).mapping, report.mapping);
  const c = use(t, openIsolatedDatabase(f.target)),
    repo = documentRepository(c)(official);
  const destination = mkdtempSync(join(root, "rrc-c1-"));
  t.after(() => rmSync(destination, { recursive: true, force: true }));
  const recovery = {
    key: randomBytes(32),
    commit,
    destination,
    latest: () => watermark(c.db),
    journal: journalDir(c.directory),
  };
  const { folder } = await backup(c, recovery);
  const legacy = c.db
    .prepare("SELECT id FROM documents WHERE name='two.txt'")
    .get();
  remove(repo, "note", f.b.id);
  remove(repo, "document", f.doc.id);
  const restored = restore({ ...recovery, folder }),
    next = use(t, restored.connection);
  assert.equal(restored.report.replayed, 2);
  assert.equal(restored.report.originals, 1);
  assert.equal(restored.report.decrypted, 1);
  const other = documentRepository(next)(official);
  assert.equal(other.study().notes.length, 3);
  assert.equal(other.graph().relations.length, 0);
  assert.equal(next.db.prepare("SELECT count(*) n FROM analyses").get().n, 1);
  assert.equal(
    next.db.prepare("SELECT count(*) n FROM ai_provenance").get().n,
    0,
  );
  assert.equal(
    next.db.prepare("SELECT 1 FROM notes WHERE id=?").get(f.b.id),
    undefined,
  );
  assert.equal(other.file(legacy.id).toString(), "first");
  assert.throws(() => other.file(f.doc.id));
  assert.equal(next.db.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(next.db.pragma("foreign_key_check"), []);
  await assert.rejects(f.run(), /candidate-changed/);
});
test("C1 no publication before account, collision, key, config and review decisions", async (t) => {
  const f = await pair(t),
    p = f.plan;
  const original = structuredClone(p);
  for (const [field, value, error] of [
    ["accounts", {}, /unmapped-account/],
    [
      "accounts",
      { [preview]: official, [official]: official },
      /ambiguous-accounts/,
    ],
    ["keepSeparate", [], /unresolved-identity/],
    ["config", {}, /unresolved-config/],
    ["commit", "e".repeat(40), /Unverified/],
    ["input", "1".repeat(64), /invalid-snapshot/],
    ["official", p.preview, /shared-origin/],
    ["preview", { ...p.preview, seq: 3 }, /watermark/],
  ]) {
    p[field] = value;
    await assert.rejects(f.run(), error);
    assert.ok(!existsSync(f.target));
    p[field] = original[field];
  }
  await assert.rejects(
    reconcilePair({ ...f.options(), approval: "invalid" }),
    /approval-required/,
  );
  await assert.rejects(
    reconcilePair({ ...f.options(), key: randomBytes(32) }),
    /Unverified/,
  );
  assert.ok(!existsSync(f.target));
  const studyPath = join(f.source, "data", official, f.doc.id + ".study.json");
  const study = JSON.parse(readFileSync(studyPath));
  study.notes[0].quote = "changed";
  write(studyPath, study);
  p.input = inspect(f.source).report.input;
  await assert.rejects(f.run(), /unreviewed/);
  study.notes.at(-1).deletedAt = study.notes[0].updatedAt;
  study.notes.at(-1).body = "not cleared";
  study.notes[0].quote = "first";
  write(studyPath, study);
  p.input = inspect(f.source).report.input;
  await assert.rejects(f.run(), /blocked-study/);
  assert.ok(!existsSync(f.target));
});
test("C1 interruptions, failed verification, changed ledger and destination never overwrite assets", async (t) => {
  const f = await pair(t);
  for (const at of ["assets", "staged", "publish"]) {
    await assert.rejects(
      f.run("merge", (phase) => {
        if (phase === at) throw Error("interrupt");
      }),
      /interrupt/,
    );
    assert.ok(!existsSync(f.target));
  }
  await assert.rejects(
    f.run("merge", (phase, c) => {
      if (phase === "staged")
        writeFileSync(join(c.directory, official, f.doc.id + ".bin"), "x");
    }),
    /candidate-integrity/,
  );
  assert.ok(!existsSync(f.target));
  const file = join(f.bundle, "preview-journal", "1.json"),
    old = readFileSync(file);
  const event = JSON.parse(old);
  write(file, { ...event, id: randomUUID() });
  await assert.rejects(f.run(), /Invalid purge chain/);
  assert.ok(!existsSync(f.target));
  writeFileSync(file, old);
  await f.run();
  const c = openIsolatedDatabase(f.target);
  c.db.prepare("UPDATE notes SET body='changed' WHERE id=?").run(f.b.id);
  c.close();
  await assert.rejects(f.run(), /candidate-integrity/);
  assert.equal(
    use(t, openIsolatedDatabase(f.target))
      .db.prepare("SELECT body FROM notes WHERE id=?")
      .get(f.b.id).body,
    "changed",
  );
});

test("C1 offline-copy adapter with synthetic bytes, second owner, shared public version and historical anchor", async (t) => {
  const f = await pair(t, 8, true);
  write(join(f.source, "snapshot.json"), {
    kind: "offline-copy",
    version: 1,
    producer: "reader-v1-zh",
  });
  assert.throws(() => inspect(f.source), /synthetic-only/);
  f.plan.kind = "offline-copy";
  await assert.rejects(f.run(), /copy-digest-mismatch/);
  f.plan.input = inventoryDigest(f.source);
  const digestBefore = f.plan.input;
  const first = await f.run();
  assert.equal(first.rows.documents.shared, 1);
  assert.equal(first.rows.parse_versions.shared, 1);
  assert.equal(first.previewReplay, 2);
  assert.equal((await f.run("verify")).mapping, first.mapping);
  assert.equal(inventoryDigest(f.source), digestBefore);
  const c = use(t, openIsolatedDatabase(f.target));
  const bind = documentRepository(c);
  assert.equal(bind("e".repeat(24)).study().notes[0].body, "different owner");
  assert.ok(
    !bind(official)
      .study()
      .notes.some((n) => n.body === "different owner"),
  );
  assert.equal(
    c.db.prepare("SELECT count(*) n FROM documents WHERE id='example-md'").get()
      .n,
    1,
  );
  assert.equal(
    bind(official)
      .study()
      .notes.find((n) => n.id === f.a.id).references[0].target.resolutionState,
    "deleted",
  );
  assert.ok(!existsSync(join(f.target, official, "example-md.bin")));
});

test("C1 restores pre-AI schema 5 and 6 backups through verified append-only migrations", async (t) => {
  for (const version of [5, 6]) {
    const c = use(t, openIsolatedDatabase()),
      cfg = studyStore(c.directory, "public");
    cfg.configure(
      { id: preview },
      {
        baseUrl: "https://mock.invalid",
        model: "fixture",
        apiKey: "fixture-key",
      },
    );
    const note = documentRepository(c)(preview).mutateStudy({
      kind: "note",
      revision: 0,
      action: "save",
      operationId: randomUUID(),
      body: "prior",
    });
    c.db.exec(
      "DROP TABLE migration_map; DROP TABLE migration_run; DROP TABLE ai_provenance; DROP TABLE analyses; DROP TABLE reflection_frameworks; DROP TABLE task_executions",
    );
    if (version === 5)
      c.db.exec("DROP TABLE note_relations; DROP TABLE relation_types");
    c.db.prepare("DELETE FROM schema_migrations WHERE version>?").run(version);
    c.db.pragma("user_version=" + version);
    const destination = mkdtempSync(join(root, "rrc-old-backup-"));
    t.after(() => rmSync(destination, { recursive: true, force: true }));
    const opts = {
      key: randomBytes(32),
      destination,
      commit,
      journal: journalDir(c.directory),
      latest: () => watermark(c.db),
    };
    const { folder } = await backup(c, opts);
    const restored = restore({ ...opts, folder }),
      db = use(t, restored.connection);
    assert.equal(restored.report.sourceSchema, version);
    assert.equal(restored.report.restoredSchema, 8);
    assert.equal(documentRepository(db)(preview).study().notes[0].id, note.id);
    assert.equal(c.db.pragma("user_version", { simple: true }), version);
  }
});
test("C1 verifies after the final write, refuses moving input, and isolates both configuration choices", async (t) => {
  const f = await pair(t);
  f.plan.config[official] = "disabled";
  await assert.rejects(
    f.run("merge", (stage, c) => {
      if (stage === "assets")
        c.db.prepare("UPDATE notes SET body='modified' WHERE id=?").run(f.a.id);
    }),
    /asset-mismatch/,
  );
  const marker = join(f.source, "snapshot.json"),
    bytes = readFileSync(marker);
  await assert.rejects(
    f.run("merge", (stage) => {
      if (stage === "publish") writeFileSync(marker, bytes.toString() + " ");
    }),
    /inputs-changed/,
  );
  assert.equal(existsSync(f.target), false);
  writeFileSync(marker, bytes);
  assert.equal((await f.run()).configurations, 0);
  assert.equal(studyStore(f.target, "public").settings({ id: official }), null);
  assert.equal(
    studyStore(join(f.source, "data"), "public").settings({ id: official })
      .apiKey,
    "official-secret",
  );
});
