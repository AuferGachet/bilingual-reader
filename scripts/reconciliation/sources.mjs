import { join } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { digest } from "../../server/domain/snapshot.js";
import { restore } from "../../server/infrastructure/backup.js";
import { replay, watermark } from "../../server/infrastructure/purge.js";
import { check, hash, inspect, sandbox, tree } from "../legacy/inspect.mjs";
import { project } from "../legacy/project.mjs";
import { reconcile } from "../legacy/reconcile.mjs";

const ownerId = (x) => typeof x === "string" && /^[a-f0-9]{24}$/.test(x);
function inventory(path) {
  const { files, dirs } = tree(path);
  return hash([[...files].map(([k, get]) => [k, digest(get())]), dirs]);
}
export function inputs({ bundle, source, key, approval }) {
  sandbox(bundle, /^rrc-pair-[a-zA-Z0-9]{6}$/);
  const { files } = tree(bundle);
  const raw = files.get("plan.json")?.();
  check(raw && digest(raw) === approval, "plan-approval-required");
  const plan = JSON.parse(raw);
  check(
    plan.version === 1 &&
      ["synthetic", "offline-copy"].includes(plan.kind) &&
      plan.schema === 8,
    "invalid-plan",
  );
  check(Buffer.isBuffer(key) && key.length === 32, "recovery-key-required");
  check(
    /^[a-f0-9]{40}$/.test(plan.commit) && /^[a-f0-9]{64}$/.test(plan.input),
    "missing-pins",
  );
  check(plan.preview.origin !== plan.official.origin, "shared-origin");
  for (const h of [plan.preview, plan.official])
    check(
      Object.keys(h).sort().join(",") === "hash,origin,seq" &&
        (h.seq === 0 ? h.hash === h.origin : /^[a-f0-9]{64}$/.test(h.hash)) &&
        /^[a-f0-9]{48}$/.test(h.origin) &&
        Number.isSafeInteger(h.seq) &&
        h.seq >= 0,
      "invalid-watermark",
    );
  const { accounts } = plan;
  check(
    accounts &&
      Object.entries(accounts).every(([a, b]) => ownerId(a) && ownerId(b)) &&
      new Set(Object.values(accounts)).size === Object.keys(accounts).length,
    "ambiguous-accounts",
  );
  check(
    Array.isArray(plan.keepSeparate) &&
      new Set(plan.keepSeparate).size === plan.keepSeparate.length &&
      plan.examples &&
      typeof plan.examples === "object",
    "invalid-decisions",
  );
  sandbox(source, /^rrc-legacy-[a-zA-Z0-9]{6}$/);
  const pin = hash([inventory(source), inventory(bundle)]);
  const snapshot = inspect(
    source,
    plan.kind === "offline-copy" ? plan.input : undefined,
  );
  check(
    !snapshot.report.issues.length && snapshot.report.input === plan.input,
    "invalid-snapshot",
  );
  const officialOwners = new Set(snapshot.accounts.map((a) => a.owner));
  check(
    Array.isArray(plan.newOwners ?? []) &&
      (plan.newOwners ?? []).every(
        (id) =>
          ownerId(id) &&
          !officialOwners.has(id) &&
          Object.values(accounts).includes(id),
      ) &&
      Object.values(accounts).every(
        (id) => officialOwners.has(id) || plan.newOwners?.includes(id),
      ),
    "unknown-target-account",
  );
  for (const [id, item] of snapshot.examples)
    check(
      plan.examples[id] === digest(item.bytes()),
      "example-version-conflict",
    );
  check(
    Object.keys(plan.examples).length === snapshot.examples.size,
    "missing-example",
  );
  const folder = join(bundle, "backup");
  check(
    digest(readFileSync(join(folder, "manifest.json"))) === plan.manifest,
    "wrong-backup",
  );
  const guard = () =>
    check(
      pin === hash([inventory(source), inventory(bundle)]),
      "inputs-changed",
    );
  guard();
  return { plan, snapshot, guard, pin, folder };
}

export async function loadSources(ctx, bundle, key, official, register) {
  const { snapshot, plan, folder } = ctx;
  const { db } = official;
  db.exec("BEGIN IMMEDIATE");
  await project(snapshot, official);
  reconcile(db, snapshot);
  const review = snapshot.report.review;
  const exceptions = new Set(plan.acceptReview);
  for (const r of review) {
    check(
      !["deleted-body-review", "orphan", "invalid-alignment"].includes(r.state),
      "blocked-study",
    );
    check(exceptions.delete(hash(r)), "unreviewed:" + hash(r));
  }
  check(!exceptions.size, "unexpected-review");
  db.prepare("UPDATE purge_origin SET id=?").run(plan.official.origin);
  db.exec("COMMIT");
  // A JSON snapshot has no SQLite chain. Replay its own authenticated stream
  // from sequence zero, never through the preview database.
  const officialReplay = replay(
    official,
    join(bundle, "official-journal"),
    plan.official,
  );
  check(watermark(db).hash === plan.official.hash, "official-watermark");
  const known = new Set(snapshot.accounts.map((a) => a.owner));
  for (const { owner } of db
    .prepare("SELECT DISTINCT owner FROM purge_ledger")
    .iterate())
    check(known.has(owner), "unknown-official-owner");
  // A legacy ID duplicated across documents cannot safely identify
  // the intended victim of a later owner-wide deletion.
  check(
    !db
      .prepare(
        "SELECT 1 FROM purge_ledger p JOIN migration_map m ON p.owner=m.owner AND p.kind=m.kind AND p.id=m.legacy_id GROUP BY p.seq HAVING count(*)>1",
      )
      .get(),
    "ambiguous-purge",
  );
  const { connection: preview, report } = restore({
    folder,
    key,
    commit: plan.commit,
    journal: join(bundle, "preview-journal"),
    latest: () => plan.preview,
  });
  register(preview);
  check(
    report.sourceSchema >= 5 &&
      report.sourceSchema <= 8 &&
      report.restoredSchema === 8,
    "unsupported-schema",
  );
  const owners = new Set();
  const layout = (db) =>
    db
      .prepare(
        "SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all();
  check(hash(layout(preview.db)) === hash(layout(db)), "unexpected-schema");
  for (const { type, name } of layout(db)) {
    if (type !== "table") continue;
    const field = preview.db
      .prepare("PRAGMA table_info(" + name + ")")
      .all()
      .find((c) => ["owner", "owner_id"].includes(c.name));
    if (field)
      for (const r of preview.db
        .prepare("SELECT DISTINCT " + field.name + " AS owner FROM " + name)
        .iterate())
        owners.add(r.owner);
  }
  for (const dir of tree(preview.directory).dirs)
    if (ownerId(dir)) owners.add(dir);
  check(
    owners.size === Object.keys(plan.accounts).length &&
      [...owners].every((k) => Object.hasOwn(plan.accounts, k)),
    "unmapped-account",
  );
  for (const src of [official, preview]) verifyDeletions(src.db);
  return {
    official,
    preview,
    evidence: {
      officialReplay,
      previewReplay: report.replayed,
      fromSchema: report.sourceSchema,
      toSchema: report.restoredSchema,
      reviewed: review.length,
    },
  };
}

function config(src, owner) {
  const file = join(src.directory, owner, "api.json");
  if (!existsSync(file)) return;
  const raw = JSON.parse(readFileSync(file));
  if (raw === null) return null;
  const key = readFileSync(join(src.directory, "encryption.key"));
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(raw.iv, "base64"),
    { authTagLength: 16 },
  );
  decipher.setAuthTag(Buffer.from(raw.tag, "base64"));
  const bytes = Buffer.concat([
    decipher.update(Buffer.from(raw.text, "base64")),
    decipher.final(),
  ]);
  const v = JSON.parse(bytes);
  check(
    [v.apiKey, v.baseUrl, v.model].every(
      (x) => typeof x === "string" && x.trim(),
    ),
    "invalid-config",
  );
  const url = new URL(v.baseUrl);
  check(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search,
    "invalid-config",
  );
  return bytes;
}
export function configure({
  official,
  preview,
  dest,
  plan,
  snapshot,
  record,
  report,
}) {
  const key = randomBytes(32);
  writeFileSync(join(dest.directory, "encryption.key"), key, {
    flag: "wx",
    mode: 0o600,
  });
  const reverse = new Map(
    Object.entries(plan.accounts).map(([a, b]) => [b, a]),
  );
  const choices = new Map(Object.entries(plan.config ?? {}));
  report.configurations = 0;
  for (const owner of new Set([
    ...snapshot.accounts.map((a) => a.owner),
    ...reverse.keys(),
  ])) {
    const home = join(dest.directory, owner);
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const a = config(official, owner),
      b = reverse.has(owner) ? config(preview, reverse.get(owner)) : undefined;
    let chosen = a === undefined ? b : a;
    if (a !== undefined && b !== undefined && hash(a) !== hash(b)) {
      const choice = choices.get(owner);
      check(
        ["official", "preview", "disabled"].includes(choice),
        "unresolved-config",
      );
      choices.delete(owner);
      chosen = choice === "official" ? a : choice === "preview" ? b : null;
    }
    for (const [side, v] of [
      ["official", a],
      ["preview", b],
    ])
      if (v !== undefined)
        record(
          owner,
          side,
          "config",
          owner,
          v === null ? null : "encrypted",
          v === chosen ? "selected" : "isolated",
          {},
        );
    if (chosen === undefined) continue;
    let value = null;
    if (chosen) {
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(chosen), cipher.final()]);
      value = {
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        text: encrypted.toString("base64"),
      };
      report.configurations++;
    }
    writeFileSync(join(home, "api.json"), JSON.stringify(value), {
      flag: "wx",
      mode: 0o600,
    });
    check(hash(config(dest, owner)) === hash(chosen), "config-mismatch");
  }
  check(choices.size === 0, "unused-config-decision");
}

function verifyDeletions(db) {
  const tables = {
    document: "documents",
    note: "notes",
    reference: "note_references",
    annotation: "annotations",
    tag: "note_tags",
    category: "annotation_categories",
    relation: "note_relations",
    relationType: "relation_types",
    analysis: "analyses",
    framework: "reflection_frameworks",
  };
  for (const { owner, kind, id } of db
    .prepare("SELECT owner,kind,id FROM purge_ledger")
    .iterate()) {
    if (["noteTag", "annotationCategory"].includes(kind)) continue;
    check(Object.hasOwn(tables, kind), "unknown-deletion");
    check(
      !db
        .prepare("SELECT 1 FROM " + tables[kind] + " WHERE owner=? AND id=?")
        .get(owner, id),
      "resurrected-asset",
    );
  }
}
