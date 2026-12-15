import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Append only. Hash the exact SQL bytes, including whitespace.
const migrations = [
  `CREATE TABLE schema_migrations (
    version INTEGER PRIMARY KEY CHECK (version > 0),
    checksum TEXT NOT NULL,
    applied_at TEXT NOT NULL
  ) STRICT;`,
  `CREATE TABLE mutation_receipts (
    owner_id TEXT NOT NULL CHECK (length(owner_id) > 0),
    operation_id TEXT NOT NULL CHECK (length(operation_id) > 0),
    payload_hash TEXT NOT NULL,
    result_id TEXT NOT NULL,
    result_revision INTEGER NOT NULL CHECK (result_revision > 0),
    created_at TEXT NOT NULL,
    PRIMARY KEY (owner_id, operation_id)
  ) STRICT, WITHOUT ROWID;`,
  readFileSync(new URL("./003-reader.sql", import.meta.url), "utf8").replaceAll(
    "\r\n",
    "\n",
  ),
  readFileSync(new URL("./004-study.sql", import.meta.url), "utf8").replaceAll(
    "\r\n",
    "\n",
  ),
  readFileSync(
    new URL("./005-lifecycle.sql", import.meta.url),
    "utf8",
  ).replaceAll("\r\n", "\n"),
  readFileSync(
    new URL("./006-knowledge.sql", import.meta.url),
    "utf8",
  ).replaceAll("\r\n", "\n"),
  readFileSync(
    new URL("./007-assistant.sql", import.meta.url),
    "utf8",
  ).replaceAll("\r\n", "\n"),
  readFileSync(new URL("./008-import.sql", import.meta.url), "utf8").replaceAll(
    "\r\n",
    "\n",
  ),
].map((sql, index) => ({
  version: index + 1,
  sql,
  checksum: createHash("sha256").update(sql).digest("hex"),
}));

export function migrate(db, { initialize = false } = {}) {
  db.transaction(() => {
    const version = db.pragma("user_version", { simple: true });
    if (version === 0) {
      if (
        !initialize ||
        db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()
      )
        throw new Error("Refusing to initialize an unversioned schema");
    } else {
      const history = db
        .prepare(
          "SELECT version, checksum FROM schema_migrations ORDER BY version",
        )
        .all();
      if (version > migrations.length || version !== history.length)
        throw new Error(
          "Incompatible schema version or incomplete migration history",
        );
      for (const [i, row] of history.entries()) {
        if (
          row.version !== migrations[i].version ||
          row.checksum !== migrations[i].checksum
        )
          throw new Error(
            `Migration ${row.version} checksum or sequence mismatch`,
          );
      }
    }
    for (const step of migrations.slice(version)) {
      db.exec(step.sql);
      db.prepare("INSERT INTO schema_migrations VALUES (?, ?, ?)").run(
        step.version,
        step.checksum,
        new Date().toISOString(),
      );
      db.pragma(`user_version = ${step.version}`);
    }
    // A ledger alone cannot prove the receipt table is still present.
    db.prepare(
      "SELECT owner_id, operation_id, payload_hash, result_id, result_revision, created_at FROM mutation_receipts LIMIT 0",
    );
    if (
      db.pragma("foreign_key_check").length ||
      db.pragma("quick_check", { simple: true }) !== "ok"
    )
      throw new Error("SQLite health check failed");
  }).immediate();
}
