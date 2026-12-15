import Database from "better-sqlite3";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
} from "node:fs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { watermark } from "../server/infrastructure/purge.js";
import { fingerprint } from "./migrate.mjs";
import { check, hash, sandbox, tree } from "./legacy/inspect.mjs";
import { inputs, loadSources, configure } from "./reconciliation/sources.mjs";
import { mergeAssets, audit } from "./reconciliation/assets.mjs";

function verify(dir, pin, expected) {
  const { files } = tree(dir);
  check(files.has("rrc.sqlite3"), "missing-candidate");
  const db = new Database(join(dir, "rrc.sqlite3"), {
    readonly: true,
    fileMustExist: true,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    const runs = db.prepare("SELECT * FROM migration_run").all(),
      run = runs[0];
    check(
      runs.length === 1 &&
        run.version === 2 &&
        run.schema_version === 8 &&
        db.pragma("user_version", { simple: true }) === 8 &&
        run.input_hash === pin,
      "candidate-conflict",
    );
    const report = JSON.parse(run.manifest);
    check(
      hash(report) === hash(expected) &&
        watermark(db).origin === run.origin &&
        watermark(db).seq === 0,
      "candidate-changed",
    );
    const result = fingerprint(db, dir);
    check(
      result.output === run.output_hash &&
        result.decrypted === report.configurations,
      "candidate-integrity",
    );
    audit(db, dir, report);
    return { ...report, output: result.output };
  } finally {
    db.close();
  }
}

export async function reconcilePair(options, fault) {
  const { bundle, key, target, mode } = options;
  check(["dry-run", "merge", "verify"].includes(mode), "unknown-mode");
  sandbox(target, /^rrc-b0-[a-zA-Z0-9]{6}$/);
  const ctx = inputs(options);
  const { plan, pin, snapshot, guard } = ctx;
  const lock = target + ".lock",
    scratch = new Set();
  const register = (c) => {
    scratch.add(c);
    return c;
  };
  mkdirSync(lock, { mode: 0o700 });
  try {
    const official = register(openIsolatedDatabase());
    const { preview, evidence } = await loadSources(
      ctx,
      bundle,
      key,
      official,
      register,
    );
    const dest = register(openIsolatedDatabase());
    const { db, directory } = dest;
    const report = {
      ...evidence,
      owners: Object.keys(plan.accounts).length,
      chains: [plan.official, plan.preview],
      approval: options.approval,
    };
    const log = db.prepare("INSERT INTO migration_map VALUES(?,?,?,?,?,?,?)");
    function record(owner, side, kind, id, value, state, products) {
      log.run(
        owner,
        side,
        kind,
        hash(id),
        hash(value),
        state,
        JSON.stringify(products),
      );
    }
    db.transaction(() => {
      const params = {
        official,
        preview,
        dest,
        plan,
        snapshot,
        record,
        report,
      };
      mergeAssets(params);
      fault?.("assets", dest);
      configure(params);
      report.records = db
        .prepare("SELECT count(*) FROM migration_map")
        .pluck()
        .get();
      report.mapping = hash(
        db
          .prepare(
            "SELECT * FROM migration_map ORDER BY owner,doc,kind,legacy_id",
          )
          .all(),
      );
      const result = fingerprint(db, directory);
      check(result.decrypted === report.configurations, "configuration-count");
      db.prepare(
        "INSERT INTO migration_run SELECT 2,8,?,?,id,? FROM purge_origin",
      ).run(pin, result.output, JSON.stringify(report));
    }).immediate();
    dest.close();
    fault?.("staged", dest);
    const result = verify(directory, pin, report);
    guard();
    let exists = true;
    try {
      lstatSync(target);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      exists = false;
    }
    if (exists) return { ...verify(target, pin, report), reused: true };
    check(mode !== "verify", "missing-candidate");
    if (mode === "dry-run") return { ...result, published: false };
    fault?.("publish");
    guard();
    check(!lstatSync(target, { throwIfNoEntry: false }), "target-appeared");
    renameSync(directory, target);
    scratch.delete(dest);
    return { ...result, published: true };
  } finally {
    for (const c of scratch) {
      if (c.db.open && c.db.inTransaction) c.db.exec("ROLLBACK");
      c.close();
      rmSync(c.directory, { recursive: true, force: true });
    }
    rmdirSync(lock);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: Object.fromEntries(
        ["source", "bundle", "target", "approval"].map((k) => [
          k,
          { type: "string" },
        ]),
      ),
    });
    check(positionals.length === 1, "one-mode-required");
    check(!process.stdin.isTTY, "use-private-key-stream");
    const key = readFileSync(0);
    try {
      console.log(
        JSON.stringify(
          await reconcilePair({ ...values, mode: positionals[0], key }),
        ),
      );
    } finally {
      key.fill(0);
    }
  } catch (e) {
    console.error(
      JSON.stringify({ error: e.reason ?? "reconciliation-failed" }),
    );
    process.exitCode = 1;
  }
}
