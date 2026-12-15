import Database from "better-sqlite3";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { mkdirSync, lstatSync, renameSync, rmSync, rmdirSync } from "node:fs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { checkConfigs } from "../server/infrastructure/backup.js";
import { digest } from "../server/domain/snapshot.js";
import { inspect, tree, hash, check, sandbox } from "./legacy/inspect.mjs";
import { project } from "./legacy/project.mjs";

import { reconcile } from "./legacy/reconcile.mjs";
const version = 1;
export function fingerprint(db, directory) {
  check(
    db.pragma("integrity_check", { simple: true }) === "ok" &&
      !db.pragma("foreign_key_check").length,
    "database-integrity",
  );
  const { files, dirs } = tree(directory);
  const configs = [...files.keys()].filter((k) => k.endsWith("/api.json"));
  const decrypted = checkConfigs(directory, configs);
  const manifest = [...files]
    .filter(([k]) => !/^rrc\.sqlite3(?:-shm|-wal)?$/.test(k))
    .map(([k, get]) => [k, digest(get())]);
  const schema = db
    .prepare(
      "SELECT name,type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all();
  const tables = {},
    counts = {};
  for (const { name, type } of schema) {
    if (type !== "table" || ["migration_run", "purge_origin"].includes(name))
      continue;
    check(/^[a-z_]+$/.test(name), "unexpected-table");
    const columns = name === "schema_migrations" ? "version,checksum" : "*";
    const rows = Array.from(
      db.prepare("SELECT " + columns + " FROM " + name).iterate(),
      hash,
    ).sort();
    tables[name] = hash(rows);
    counts[name] = rows.length;
  }
  return { counts, decrypted, output: hash([schema, tables, dirs, manifest]) };
}
function verify(target, input, schema) {
  const { report } = input;
  const { files } = tree(target);
  check(files.has("rrc.sqlite3"), "missing-target");
  const db = new Database(join(target, "rrc.sqlite3"), {
    readonly: true,
    fileMustExist: true,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    const runs = db.prepare("SELECT * FROM migration_run").all(),
      r = runs[0];
    check(
      runs.length === 1 &&
        r.version === version &&
        r.schema_version === schema &&
        db.pragma("user_version", { simple: true }) === schema &&
        r.input_hash === report.input &&
        r.manifest === JSON.stringify(report.manifest),
      "input-conflict",
    );
    check(
      db.prepare("SELECT id FROM purge_origin").pluck().all().join(",") ===
        r.origin,
      "origin-conflict",
    );
    check(
      r.output_hash === report.output &&
        fingerprint(db, target).output === report.output,
      "output-conflict",
    );
    reconcile(db, input);
  } finally {
    db.close();
  }
}
export async function migrateLegacy(mode, { source, target, schema }, fault) {
  check(
    ["inspect", "dry-run", "migrate", "verify"].includes(mode),
    "invalid-mode",
  );
  const input = inspect(source),
    { report } = input;
  if (mode === "inspect") return report;
  check(!report.issues.length, "inspection-failed");
  check(schema === 8, "explicit-schema-8-required");
  sandbox(target, /^rrc-b0-[a-zA-Z0-9]{6}$/);
  const c = openIsolatedDatabase();
  let published = false;
  try {
    const { db, directory } = c;
    check(
      db.pragma("user_version", { simple: true }) === schema,
      "schema-changed",
    );
    db.exec("BEGIN IMMEDIATE");
    await project(input, c, fault);
    Object.assign(report, fingerprint(db, directory), { version, schema });
    const t = report.totals,
      n = report.counts;
    check(
      n.parse_versions === n.documents * 2 &&
        n.notes === t.notes + t.deletedNotes + t.withBody &&
        n.annotations === t.annotations + t.withBody &&
        n.note_references === n.notes &&
        n.study_anchors === n.notes + n.annotations &&
        n.documents === t.documents + t.deletedDocuments + t.overlays &&
        report.decrypted === t.configs,
      "count-conflict",
    );
    db.prepare(
      "INSERT INTO migration_run SELECT ?,?,?,?,id,? FROM purge_origin",
    ).run(
      version,
      schema,
      report.input,
      report.output,
      JSON.stringify(report.manifest),
    );
    db.exec("COMMIT");
    c.close();
    verify(directory, input, schema);
    check(inspect(source).report.input === report.input, "snapshot-changed");
    report.states = Object.fromEntries(
      report.review
        .map((i) => i.state)
        .reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map()),
    );
    report.blockers = report.review.filter((x) =>
      ["deleted-body-review", "orphan", "invalid-alignment"].includes(x.state),
    ).length;
    if (mode === "dry-run") return report;
    if (mode === "verify") {
      verify(target, input, schema);
      return { ...report, verified: true };
    }
    const lock = target + ".lock";
    mkdirSync(lock, { mode: 0o700 });
    try {
      let exists = true;
      try {
        lstatSync(target);
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
        exists = false;
      }
      if (exists) verify(target, input, schema);
      else {
        fault?.("publish");
        renameSync(directory, target);
        published = true;
      }
      return { ...report, reused: exists };
    } finally {
      rmdirSync(lock);
    }
  } finally {
    if (c.db.open && c.db.inTransaction) c.db.exec("ROLLBACK");
    c.close();
    if (!published) rmSync(c.directory, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        source: { type: "string" },
        target: { type: "string" },
        schema: { type: "string" },
      },
    });
    check(positionals.length === 1, "one-mode-required");
    const report = await migrateLegacy(positionals[0], {
      ...values,
      schema: Number(values.schema),
    });
    console.log(JSON.stringify(report));
    if (report.issues.length || report.blockers) process.exitCode = 2;
  } catch (e) {
    console.error(JSON.stringify({ error: e.reason ?? "migration-failed" }));
    process.exitCode = 1;
  }
}
