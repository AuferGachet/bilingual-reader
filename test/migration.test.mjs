import { execFileSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import {
  realpathSync,
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { studyStore } from "../store.mjs";
import { migrateLegacy } from "../scripts/migrate.mjs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import { backup, restore } from "../server/infrastructure/backup.js";
import { journalDir, watermark } from "../server/infrastructure/purge.js";

const alice = "a".repeat(24),
  bob = "b".repeat(24),
  stamp = "2023-01-01T00:00:00.000Z";
const root = realpathSync(tmpdir());
const write = (p, x) => writeFileSync(p, JSON.stringify(x));
function fixture(t) {
  const source = mkdtempSync(join(root, "rrc-legacy-")),
    target = join(root, "rrc-b0-" + randomBytes(3).toString("hex"));
  const pub = join(source, "public"),
    data = join(source, "data");
  mkdirSync(pub);
  write(join(source, "snapshot.json"), {
    kind: "synthetic",
    version: 1,
    producer: "reader-v1-zh",
  });
  const shared = {
    id: "example-md",
    file: "example.md",
    type: "md",
    name: "example.md",
    bytes: 6,
    segments: [{ id: "s0", text: "Shared", translation: "共享" }],
  };
  writeFileSync(join(pub, shared.file), "Shared");
  write(join(pub, "examples.json"), [shared]);
  const store = studyStore(data, pub);
  const home = join(data, alice);
  store.configure(
    { id: alice },
    {
      baseUrl: "https://example.invalid",
      model: "mock",
      apiKey: "dummy-secret",
    },
  );
  const upload = (name, bytes, segments) =>
    store.upload(
      { id: alice },
      {
        name,
        content: Buffer.from(bytes).toString("base64"),
        segments: segments.map((text, i) => ({ id: "s" + i, text })),
      },
    );
  const doc = upload("test.txt", "echo echo\n乙🙂\nthird\nfour", [
    "echo echo",
    "乙🙂",
    "third",
    "wrong",
  ]);
  const pdf = upload("archived.pdf", readFileSync("public/example.pdf"), []);
  write(join(home, pdf.id + ".json"), { ...pdf, deletedAt: pdf.createdAt });
  const n = (id, quote, body = "**private**", kind = "note", deletedAt) => ({
    id,
    blockId: "s0",
    kind,
    body,
    quote,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt,
  });
  const study = {
    notes: [
      n("00000000-0000-4000-a000-000000000000", "echo"),
      n(
        "00000000-0000-4000-a000-000000000001",
        "echo\n乙🙂",
        "thought",
        "annotation",
      ),
      n("00000000-0000-4000-a000-000000000002", "echo echo", "", "annotation"),
      n(
        "00000000-0000-4000-a000-000000000003",
        "missing",
        "hidden",
        "note",
        stamp,
      ),
      n(
        "00000000-0000-4000-a000-000000000004",
        "echo",
        "",
        "annotation",
        stamp,
      ),
    ],
    translations: { s0: "重复", s1: "emoji", s3: "historic" },
    alignments: {
      s0: [{ sourceStart: 0, sourceEnd: 9, targetStart: 0, targetEnd: 2 }],
    },
  };
  const path = join(home, doc.id + ".study.json");
  write(path, study);
  mkdirSync(join(data, bob));
  for (const owner of [alice, bob])
    write(join(data, owner, "example-md.study.json"), {
      notes: [n("00000000-0000-4000-a000-000000000005", "Shared", owner)],
      translations: { s0: owner },
    });
  const opts = { source, target, schema: 8 };
  t.after(() => {
    for (const dir of [source, target])
      rmSync(dir, { recursive: true, force: true });
  });
  return {
    opts,
    home,
    doc,
    study,
    path,
    pdf,
    run: (mode, fault) => migrateLegacy(mode, opts, fault),
  };
}
function open(t, target) {
  const c = openIsolatedDatabase(target);
  t.after(() => c.close());
  return c;
}
test("G7 source reconciliation, split, uncertain offsets, public scopes, timestamps and legacy translations", async (t) => {
  const { run, opts, doc, pdf } = fixture(t);
  const inventory = await run("inspect");
  assert.deepEqual(inventory.issues, []);
  assert.equal(inventory.accounts.length, 2);
  const dry = await run("dry-run");
  assert.equal(existsSync(opts.target), false);
  assert.equal((await run("migrate")).output, dry.output);
  assert.equal((await run("migrate")).reused, true);
  const result = await run("verify");
  assert.equal(result.verified, true);
  assert.equal(result.counts.notes, 5);
  assert.equal(result.counts.annotations, 2);
  assert.equal(result.counts.note_references, 5);
  assert.equal(result.decrypted, 1);
  assert.equal(result.blockers, 0);
  assert.doesNotMatch(
    JSON.stringify(result),
    /dummy-secret|private|echo|thought/,
  );
  const c = open(t, opts.target);
  const get = (sql, ...args) => c.db.prepare(sql).get(...args);
  const bind = documentRepository(c),
    repo = bind(alice);
  assert.equal(
    get("SELECT format FROM documents WHERE id=?", doc.id).format,
    "txt",
  );
  assert.equal(
    get("SELECT trashed FROM documents WHERE id=?", pdf.id).trashed,
    pdf.createdAt,
  );
  assert.equal(
    get(
      "SELECT deleted FROM notes WHERE id='00000000-0000-4000-a000-000000000003'",
    ).deleted,
    stamp,
  );
  assert.equal(
    get(
      "SELECT updated FROM annotations WHERE id='00000000-0000-4000-a000-000000000001'",
    ).updated,
    stamp,
  );
  assert.equal(
    get(
      "SELECT body FROM notes WHERE id='00000000-0000-4000-a000-000000000000'",
    ).body,
    "\\*\\*private\\*\\*",
  );
  const ref = repo
    .study()
    .notes.find((n) => n.id === "00000000-0000-4000-a000-000000000000")
    .references[0];
  assert.equal(ref.target.resolutionState, "ambiguous");
  const cross = repo
    .study(doc.id)
    .annotations.find((n) => n.id === "00000000-0000-4000-a000-000000000001");
  assert.equal(cross.target.resolutionState, "exact");
  assert.equal(cross.target.ranges.length, 2);
  assert.equal(
    repo
      .study()
      .notes.find((n) => n.id === "00000000-0000-4000-a000-000000000005").body,
    alice,
  );
  assert.equal(bind(bob).study().notes[0].body, bob);
  assert.equal(existsSync(join(opts.target, bob, "example-md.bin")), false);
  assert.equal(
    get("SELECT parse FROM translations WHERE key='s3'").parse,
    "legacy-v1",
  );
  assert.equal(
    JSON.parse(
      get("SELECT body FROM translations WHERE doc=? AND key='s0'", doc.id)
        .body,
    ).alignment.length,
    1,
  );
  assert.equal(
    JSON.parse(get("SELECT body FROM translations WHERE key='s1'").body)
      .alignment.length,
    0,
  );
});
test("G7 interrupted rehearsal never publishes partial data, changed source and modified destination conflict", async (t) => {
  const { run, opts, path, study, doc } = fixture(t);
  for (const phase of ["document", "publish"]) {
    await assert.rejects(
      run("migrate", (stage) => {
        if (stage === phase) throw Error("interrupted");
      }),
      /interrupted/,
    );
    assert.ok(!existsSync(opts.target));
  }
  await run("migrate");
  write(path, { ...study, translations: {} });
  await assert.rejects(run("migrate"), /input-conflict/);
  write(path, study);
  writeFileSync(join(opts.target, alice, doc.id + ".bin"), "changed");
  await assert.rejects(run("verify"), /output-conflict/);
  await assert.rejects(run("migrate"), /output-conflict/);
});
test("G7 quarantine broken JSON, missing originals, orphan files and failed decryption without exposing content", async (t) => {
  const { run, path, home, doc, opts } = fixture(t);
  writeFileSync(path, "{private");
  rmSync(join(home, doc.id + ".bin"));
  writeFileSync(join(home, "orphan.bin"), "x");
  writeFileSync(join(opts.source, "data/encryption.key"), randomBytes(32));
  const report = await run("inspect");
  for (const code of [
    "bad-json",
    "missing-original",
    "orphan-or-unknown",
    "config-decryption",
  ])
    assert.ok(
      report.issues.some((i) => i.code === code),
      code,
    );
  await assert.rejects(run("migrate"), /inspection-failed/);
  assert.ok(!existsSync(opts.target));
  await assert.rejects(
    migrateLegacy("inspect", { source: opts.target }),
    /unsafe-directory/,
  );
  symlinkSync(path, join(home, "other.json"));
  await assert.rejects(run("inspect"), /unsafe-file/);
});
test("G7 encrypted online backup restores migrated assets and replays permanent deletion", async (t) => {
  const { run, opts } = fixture(t);
  await run("migrate");
  const c = open(t, opts.target),
    repo = documentRepository(c)(alice);
  const destination = mkdtempSync(join(root, "rrc-test-"));
  const options = {
    destination,
    key: randomBytes(32),
    commit: "a".repeat(40),
    journal: journalDir(c.directory),
    latest: () => watermark(c.db),
  };
  t.after(() => rmSync(destination, { recursive: true, force: true }));
  const { folder } = await backup(c, options);
  for (const action of ["trash", "purge"]) {
    const { revision, impactHash } = repo.impact(
      "note",
      "00000000-0000-4000-a000-000000000000",
    );
    repo.lifecycle({
      kind: "note",
      id: "00000000-0000-4000-a000-000000000000",
      action,
      operationId: randomUUID(),
      confirm: true,
      revision,
      impactHash,
    });
  }
  const { connection, report } = restore({ ...options, folder });
  t.after(() => {
    connection.close();
    rmSync(connection.directory, { recursive: true, force: true });
  });
  assert.equal(report.originals, 2);
  assert.equal(
    studyStore(connection.directory, "public").settings({ id: alice }).apiKey,
    "dummy-secret",
  );
  assert.equal(
    connection.db
      .prepare(
        "SELECT id FROM notes WHERE id='00000000-0000-4000-a000-000000000000'",
      )
      .get(),
    undefined,
  );
  assert.equal(
    connection.db.prepare("SELECT count(*) FROM notes").pluck().get(),
    4,
  );
  assert.deepEqual(connection.db.pragma("foreign_key_check"), []);
  await assert.rejects(run("migrate"), /output-conflict/);
});
test("G7 deleted annotation thoughts remain restricted, orphan alignments and unknown language cannot become current", async (t) => {
  const { run, study, path, opts } = fixture(t);
  study.notes.at(-1).body = "not active";
  study.alignments.s9 = [];
  write(path, study);
  write(join(opts.source, "snapshot.json"), { kind: "synthetic", version: 1 });
  const result = await run("migrate");
  assert.equal(result.blockers, 2);
  const { db } = open(t, opts.target);
  assert.equal(
    db
      .prepare("SELECT count(*) FROM translations WHERE parse!='legacy-v1'")
      .pluck()
      .get(),
    0,
  );
  assert.equal(
    db
      .prepare("SELECT count(*) FROM notes WHERE body='not active'")
      .pluck()
      .get(),
    0,
  );
});

test("G7 CLI reads only explicit synthetic inputs, validates public bytes and refuses stale PDF text", (t) => {
  const { opts } = fixture(t);
  const pub = join(opts.source, "public");
  for (const file of ["examples.json", "example.pdf", "example.md"])
    writeFileSync(join(pub, file), readFileSync(join("public", file)));
  const examples = JSON.parse(readFileSync(join(pub, "examples.json")));
  const pdf = examples.find((d) => d.id === "example-pdf");
  write(join(opts.source, "data", bob, "example-pdf.study.json"), {
    notes: [],
    translations: { [pdf.segments[1].id]: "old" },
  });
  const cli = (mode) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "scripts/migrate.mjs",
          mode,
          "--source",
          opts.source,
          "--target",
          opts.target,
          "--schema",
          "8",
        ],
        {
          encoding: "utf8",
          env: { ...process.env, DATA_DIR: join(opts.source, "unused") },
        },
      ),
    );
  assert.equal(cli("inspect").examples, 2);
  const expected = cli("dry-run");
  assert.ok(expected.review.some((i) => i.state === "historical"));
  assert.equal(cli("migrate").output, expected.output);
  assert.equal(cli("verify").verified, true);
  assert.ok(!existsSync(join(opts.source, "unused")));
});
test("G7 deterministic collision mapping, changed target rows and malformed snapshots", async (t) => {
  const { opts, path, study, run } = fixture(t);
  study.notes[0].id = "00000000-0000-4000-a000-000000000005";
  write(path, study);
  const first = await run("migrate");
  assert.equal((await run("verify")).output, first.output);
  const c = open(t, opts.target);
  const list = c.db
    .prepare(
      "SELECT products FROM migration_map WHERE owner=? AND kind='note' AND legacy_id=?",
    )
    .all(alice, study.notes[0].id);
  assert.equal(new Set(list.map((i) => JSON.parse(i.products).note)).size, 2);
  c.db.prepare("UPDATE notes SET updated='invalid' WHERE owner=?").run(alice);
  c.close();
  await assert.rejects(run("verify"), /output-conflict/);
  write(path, { ...study, unexpected: 1 });
  assert.ok(
    (await run("inspect")).issues.some((i) => i.code === "unknown-field"),
  );
  write(join(opts.source, "snapshot.json"), { kind: "other", version: 1 });
  await assert.rejects(run("inspect"), /synthetic-only/);
});
