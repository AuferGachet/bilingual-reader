import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  openIsolatedDatabase,
  requireSafeWal,
} from "../server/infrastructure/db/connection.js";
import { migrate } from "../server/infrastructure/db/migrations/index.js";
import { versionedRepository } from "../server/infrastructure/repositories/versioned.js";

function fixture(t) {
  const connection = openIsolatedDatabase();
  t.after(() => {
    connection.close();
    rmSync(connection.directory, { recursive: true });
  });
  return connection;
}

// Synthetic tables only. No document, reader or note schema in B0.
function setup(t) {
  const conn = fixture(t);
  conn.db.exec(`
    CREATE TABLE samples (
      owner_id TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      label TEXT NOT NULL, rank INTEGER NOT NULL,
      PRIMARY KEY(owner_id,id), UNIQUE(owner_id,label)
    ) STRICT;
    CREATE TABLE links (
      owner_id TEXT NOT NULL, target TEXT NOT NULL,
      FOREIGN KEY(owner_id,target) REFERENCES samples(owner_id,id)
    ) STRICT;
  `);
  return conn;
}
const repository = (db) =>
  versionedRepository(db, "samples", ["label", "rank"]);
const data = { label: "first", rank: 1 };

test("DB smoke: installed native driver, WAL settings and integrity", (t) => {
  const { db, version } = fixture(t);
  const require = createRequire(import.meta.url);
  const driver = require("better-sqlite3/package.json").version;
  t.diagnostic(
    [
      process.platform,
      process.arch,
      process.report.getReport().header.glibcVersionRuntime,
      process.version,
      "better-sqlite3",
      driver,
      "SQLite",
      version,
    ].join(" "),
  );
  assert.equal(
    driver,
    require("../package.json").dependencies["better-sqlite3"],
  );
  for (const [name, value] of Object.entries({
    foreign_keys: 1,
    journal_mode: "wal",
    synchronous: 2,
    busy_timeout: 5000,
    wal_autocheckpoint: 1000,
    integrity_check: "ok",
    user_version: 8,
  }))
    assert.equal(db.pragma(name, { simple: true }), value);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  for (const v of ["3.51.2", "3.9.99", "3.50.9", "invalid"])
    assert.throws(() => requireSafeWal(v));
  for (const v of ["3.51.3", "3.51.10", "3.52.0"]) requireSafeWal(v);
});

// Simulate the preceding B0 schema without changing the archived migrations.
function previousSchema(db) {
  db.exec(`DROP TABLE migration_map; DROP TABLE migration_run; DELETE FROM schema_migrations WHERE version=8; DROP TABLE ai_provenance; DROP TABLE analyses; DROP TABLE reflection_frameworks; DROP TABLE task_executions; DELETE FROM schema_migrations WHERE version=7;
 DROP TABLE note_relations; DROP TABLE relation_types; DELETE FROM schema_migrations WHERE version=6;
 DROP TABLE preferences; DROP TABLE purge_origin; DROP TABLE purge_ledger; DROP TABLE backup_status;
 DELETE FROM schema_migrations WHERE version=5;
 DROP TABLE note_tag_links; DROP TABLE note_tags;
 DROP TABLE annotation_category_links; DROP TABLE annotation_categories;
 DROP TABLE annotations; DROP TABLE note_references; DROP TABLE study_anchors; DROP TABLE notes;
 DELETE FROM schema_migrations WHERE version=4;
 DROP TABLE translations; DROP TABLE translation_tasks; DROP TABLE reading_positions;
 DROP TABLE anchor_repairs; DROP TABLE anchors; DROP TABLE text_segments;
 DROP TABLE parse_versions; DROP TABLE documents;
 DELETE FROM schema_migrations WHERE version=3; PRAGMA user_version=2;`);
}

test("migrations are repeatable and resume from the preceding schema", (t) => {
  const { db } = fixture(t);
  const history = () =>
    db.prepare("SELECT * FROM schema_migrations ORDER BY version").all();
  const original = history();
  assert.deepEqual(
    original.map((r) => r.version),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  migrate(db);
  assert.deepEqual(history(), original);
  previousSchema(db);
  migrate(db);
  assert.deepEqual(
    history().map((r) => r.checksum),
    original.map((r) => r.checksum),
  );
  assert.equal(
    db.prepare("SELECT count(*) FROM mutation_receipts").pluck().get(),
    0,
  );
});

test("startup rejects checksum drift, unknown versions and missing history", (t) => {
  const { db, directory } = fixture(t);
  db.exec("UPDATE schema_migrations SET checksum='changed' WHERE version=1");
  assert.throws(() => openIsolatedDatabase(directory), /checksum/);
  db.pragma("user_version=9");
  assert.throws(() => openIsolatedDatabase(directory), /Incompatible/);
  db.exec(
    "PRAGMA user_version=8; DELETE FROM schema_migrations WHERE version=1",
  );
  assert.throws(() => openIsolatedDatabase(directory), /incomplete/);
});

const posixOnly = {
  skip: process.platform === "win32" || typeof process.geteuid !== "function",
};

test(
  "reopen rejects group or other access until permissions are private",
  posixOnly,
  (t) => {
    const conn = fixture(t);
    conn.close();
    try {
      for (const mode of [0o750, 0o701, 0o777]) {
        chmodSync(conn.directory, mode);
        assert.throws(
          () => openIsolatedDatabase(conn.directory),
          /must be private/,
        );
      }
    } finally {
      chmodSync(conn.directory, 0o700);
    }
    openIsolatedDatabase(conn.directory).close();
  },
);

test("reopen rejects a different effective owner", posixOnly, (t) => {
  const conn = fixture(t);
  conn.close();
  const otherUid = process.geteuid() + 1;
  t.mock.method(process, "geteuid", () => otherUid);
  assert.throws(() => openIsolatedDatabase(conn.directory), /directory owner/);
});

test("isolation rejects arbitrary paths and never replaces a missing file on reopen", (t) => {
  const conn = fixture(t);
  assert.throws(() => openIsolatedDatabase("."), /isolated/);
  conn.close();
  unlinkSync(join(conn.directory, "rrc.sqlite3"));
  assert.throws(() => openIsolatedDatabase(conn.directory), { code: "ENOENT" });
});

test("restart preserves rows and receipts, including their original revision", (t) => {
  const conn = setup(t);
  const a = repository(conn.db)("alice");
  const ref = a.create("create", data);
  const changed = a.update("edit", ref.id, 1, { ...data, rank: 2 });
  conn.close();
  const next = openIsolatedDatabase(conn.directory);
  try {
    const b = repository(next.db)("alice");
    assert.deepEqual(b.create("create", { rank: 1, label: "first" }), ref);
    assert.deepEqual(
      b.update("edit", ref.id, 1, { ...data, rank: 2 }),
      changed,
    );
    assert.equal(b.get(ref.id).rank, 2);
    assert.equal(b.update("edit2", ref.id, 2, data).revision, 3);
    assert.equal(b.list().length, 1);
  } finally {
    next.close();
  }
});

test("owner scoping protects reads, updates, operation IDs and composite references", (t) => {
  const { db } = setup(t);
  const bind = repository(db);
  const a = bind("alice"),
    b = bind("bob");
  assert.throws(() => bind(" "), TypeError);
  assert.throws(() => a.create("x", { ...data, owner_id: "bob" }), TypeError);
  const { id } = a.create("same", data);
  assert.equal(b.get(id), undefined);
  assert.deepEqual(b.list(), []);
  assert.throws(() => b.update("x", id, 1, data), {
    code: "REVISION_CONFLICT",
  });
  assert.equal(a.get(id).revision, 1);
  const link = db.prepare("INSERT INTO links VALUES (?,?)");
  assert.throws(() => link.run("bob", id), {
    code: "SQLITE_CONSTRAINT_FOREIGNKEY",
  });
  link.run("alice", id);
  assert.notEqual(b.create("same", data).id, id);
  assert.throws(() => a.create("another", data), {
    code: "SQLITE_CONSTRAINT_UNIQUE",
  });
  assert.equal(a.list().length, 1);
});

test("operation IDs bind operation, target, revision and exact payload", (t) => {
  const a = repository(setup(t).db)("alice");
  const { id } = a.create("new", data);
  const other = a.create("other", { ...data, label: "other" });
  a.update("edit", id, 1, data);
  for (const action of [
    () => a.create("new", { ...data, rank: 5 }),
    () => a.update("new", id, 2, data),
    () => a.update("edit", other.id, 1, data),
    () => a.update("edit", id, 2, data),
    () => a.update("edit", id, 1, { ...data, rank: 2 }),
  ])
    assert.throws(action, { code: "OPERATION_CONFLICT" });
  assert.equal(a.get(id).revision, 2);
  assert.equal(a.get(other.id).revision, 1);
});

test("second connection cannot overwrite a newer revision", (t) => {
  const first = setup(t),
    second = openIsolatedDatabase(first.directory);
  try {
    const a = repository(first.db)("alice"),
      b = repository(second.db)("alice");
    const { id } = a.create("new", data);
    const stale = b.get(id).revision;
    const result = a.update("edit", id, 1, { ...data, rank: 10 });
    assert.throws(() => b.update("stale", id, stale, data), {
      code: "REVISION_CONFLICT",
    });
    assert.deepEqual(b.update("edit", id, 1, { ...data, rank: 10 }), result);
    assert.equal(b.get(id).rank, 10);
  } finally {
    second.close();
  }
});

test("receipt insert failure and outer transaction failure roll back all writes", (t) => {
  const { db } = setup(t),
    a = repository(db)("alice");
  db.exec(
    "CREATE TRIGGER reject_receipt BEFORE INSERT ON mutation_receipts BEGIN SELECT RAISE(ABORT,'receipt failure'); END",
  );
  assert.throws(() => a.create("new", data), /receipt failure/);
  assert.deepEqual(a.list(), []);
  db.exec("DROP TRIGGER reject_receipt");
  assert.throws(
    db.transaction(() => {
      a.create("new", data);
      throw new Error("abort");
    }),
    /abort/,
  );
  assert.equal(
    db.prepare("SELECT count(*) FROM mutation_receipts").pluck().get(),
    0,
  );
  const ref = a.create("new", data);
  assert.equal(a.get(ref.id).revision, 1);
});

test("bounded keyset pagination uses the owner index", (t) => {
  const { db } = setup(t),
    a = repository(db)("alice");
  for (const label of ["x", "y", "z"]) a.create(label, { ...data, label });
  const first = a.list({ limit: 2 });
  const last = a.list({ after: first[1].id, limit: 2 });
  assert.deepEqual([...first, ...last], a.list());
  assert.throws(() => a.list({ limit: 101 }), RangeError);
  const plan = db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT * FROM samples WHERE owner_id=? AND id>? ORDER BY id LIMIT ?",
    )
    .get("alice", "", 2);
  assert.match(plan.detail, /SEARCH samples USING INDEX/);
});

test("failed migration rolls back DDL and leaves the previous version usable", (t) => {
  const { db } = fixture(t);
  previousSchema(db);
  db.exec(`
    DROP TABLE mutation_receipts;
    DELETE FROM schema_migrations WHERE version=2;
    PRAGMA user_version=1;
    CREATE TRIGGER reject_step BEFORE INSERT ON schema_migrations
      BEGIN SELECT RAISE(ABORT,'injected failure'); END;
  `);
  assert.throws(() => migrate(db), /injected failure/);
  assert.equal(db.pragma("user_version", { simple: true }), 1);
  assert.equal(
    db
      .prepare("SELECT 1 FROM sqlite_schema WHERE name='mutation_receipts'")
      .get(),
    undefined,
  );
  db.exec("DROP TRIGGER reject_step");
  migrate(db);
  assert.equal(db.pragma("user_version", { simple: true }), 8);
});

test("startup fails closed on lost receipts or an orphaned foreign key", (t) => {
  const { db, directory } = setup(t);
  db.pragma("foreign_keys=OFF");
  db.exec("INSERT INTO links VALUES ('alice','missing')");
  assert.throws(() => openIsolatedDatabase(directory), /health check/);
  db.exec("DELETE FROM links; DROP TABLE mutation_receipts");
  assert.throws(() => openIsolatedDatabase(directory), /no such table/);
});
