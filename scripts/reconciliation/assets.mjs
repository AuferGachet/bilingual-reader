import { join } from "node:path";
import { mkdirSync, readFileSync, copyFileSync, constants } from "node:fs";
import { check, hash } from "../legacy/inspect.mjs";
import { digest } from "../../server/domain/snapshot.js";

// Preserve the entire preview namespace, including IDs inside immutable AI
// evidence. Only the JSON projection can acquire replacement IDs.
const tables = [
  "documents",
  "parse_versions",
  "text_segments",
  "anchors",
  "anchor_repairs",
  "reading_positions",
  "translations",
  "notes",
  "study_anchors",
  "note_references",
  "annotations",
  "annotation_categories",
  "annotation_category_links",
  "note_tags",
  "note_tag_links",
  "preferences",
  "relation_types",
  "note_relations",
  "reflection_frameworks",
  "analyses",
  "ai_provenance",
];
const identities = {
  documents: "document",
  notes: "note",
  study_anchors: "anchor",
  annotations: "anchor",
  note_references: "anchor",
  translations: "translation",
};
const namespace = (kind) =>
  ({
    annotation: "anchor",
    reference: "anchor",
    translation: "document",
    selection: "document",
  })[kind] ?? kind;
const key = (...parts) => JSON.stringify(parts);
function replacement(parts) {
  const h = hash(parts);
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    "8" + h.slice(13, 16),
    "b" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
}
function rows(db, table) {
  return db.prepare("SELECT * FROM " + table).iterate();
}

function reservation(preview, mapOwner) {
  const taken = new Set();
  for (const [table, kind] of Object.entries(identities))
    for (const { owner, id } of rows(preview, table))
      taken.add(key(mapOwner(owner), kind, id));
  for (const { owner, doc } of rows(preview, "study_anchors"))
    taken.add(key(mapOwner(owner), "document", doc));
  for (const { owner, kind, id } of rows(preview, "purge_ledger"))
    taken.add(key(mapOwner(owner), namespace(kind), id));
  // Also reserve IDs from earlier imports whose deleted assets have no live row.
  for (const r of rows(preview, "migration_map")) {
    if (r.state === "tombstone")
      taken.add(key(mapOwner(r.owner), namespace(r.kind), r.legacy_id));
  }
  for (const table of ["analyses", "ai_provenance"])
    for (const row of rows(preview, table)) {
      const owner = mapOwner(row.owner),
        body = JSON.parse(row.body);
      for (const s of body.sources) {
        taken.add(key(owner, namespace(s.kind), s.id));
        if (s.documentId) taken.add(key(owner, "document", s.documentId));
      }
      for (const e of body.suggestions ?? [])
        for (const id of [e.from, e.to]) taken.add(key(owner, "note", id));
    }
  return taken;
}
function planIds(legacy, preview, mapOwner, decisions) {
  const taken = reservation(preview, mapOwner),
    ids = new Map(),
    shared = new Set();
  function allocate(owner, kind, id) {
    const k = key(owner, kind, id);
    if (ids.has(k)) return;
    if (taken.has(k)) {
      const decision = hash([owner, kind, id]);
      check(decisions.has(decision), "unresolved-identity:" + decision);
      decisions.delete(decision);
      const fresh = replacement(["legacy", owner, kind, id]);
      check(!taken.has(key(owner, kind, fresh)), "derived-id-conflict");
      ids.set(k, fresh);
      taken.add(key(owner, kind, fresh));
    }
  }
  for (const table of ["documents", "notes", "study_anchors", "translations"]) {
    const kind = identities[table];
    for (const { owner, id } of rows(legacy, table)) {
      if (kind === "document" && id.startsWith("example-")) {
        if (taken.has(key(owner, kind, id))) shared.add(key(owner, id));
      } else allocate(owner, kind, id);
    }
  }
  for (const { owner, id, kind } of rows(legacy, "purge_ledger"))
    allocate(owner, namespace(kind), id);
  for (const { owner, kind, legacy_id: id, state } of rows(
    legacy,
    "migration_map",
  ))
    if (state === "tombstone") allocate(owner, namespace(kind), id);
  check(!decisions.size, "unused-identity-decision");
  const remap = (owner, kind, id) => ids.get(key(owner, kind, id)) ?? id;
  return { remap, shared, count: ids.size };
}

export function mergeAssets({ official, preview, dest, plan, report, record }) {
  const db = dest.db;
  const mapped = (owner) => {
    check(Object.hasOwn(plan.accounts, owner), "unmapped-account");
    return plan.accounts[owner];
  };
  const { remap, shared, count } = planIds(
    official.db,
    preview.db,
    mapped,
    new Set(plan.keepSeparate),
  );
  report.remapped = count;
  report.rows = {};
  report.originalReuses = 0;
  const originals = new Map(),
    statements = new Map();
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    return statements.get(query);
  }
  function original(src, old, row) {
    if (row.id.startsWith("example-")) {
      check(plan.examples[row.id] === row.sha256, "example-version-conflict");
      return;
    }
    check(/^[a-f0-9-]{36}$/.test(old.id), "bad-file-id");
    const source = join(src.directory, old.owner, old.id + ".bin");
    check(
      digest(readFileSync(source)) === row.sha256,
      "source-original-mismatch",
    );
    const home = join(dest.directory, row.owner);
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const path = join(home, row.id + ".bin");
    const k = key(row.owner, row.sha256),
      existing = originals.get(k);
    // Clone-on-write or an independent copy, never a shared writable hard link.
    copyFileSync(
      existing ?? source,
      path,
      constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
    );
    if (existing) report.originalReuses++;
    originals.set(k, path);
  }
  for (const [side, src] of [
    ["preview", preview],
    ["official", official],
  ]) {
    const legacy = side === "official";
    const ownerOf = legacy ? (owner) => owner : mapped;
    const map = (owner, kind, id) => (legacy ? remap(owner, kind, id) : id);
    for (const table of tables) {
      const fields = sql("PRAGMA table_info(" + table + ")").all();
      const names = fields.map((f) => f.name),
        pk = fields.filter((f) => f.pk).map((f) => f.name);
      const find = sql(
        "SELECT * FROM " +
          table +
          " WHERE " +
          pk.map((k) => k + "=?").join(" AND "),
      );
      const insert = sql(
        "INSERT INTO " +
          table +
          " (" +
          names.join(",") +
          ") VALUES (" +
          names.map((k) => "@" + k).join(",") +
          ")",
      );
      const stats = (report.rows[table] ??= {
        official: 0,
        preview: 0,
        shared: 0,
      });
      for (const old of rows(src.db, table)) {
        const owner = ownerOf(old.owner);
        const row = { ...old, owner };
        if (legacy) {
          if (identities[table])
            row.id = remap(owner, identities[table], old.id);
          if (old.doc) row.doc = remap(owner, "document", old.doc);
          if (old.note) row.note = remap(owner, "note", old.note);
        }
        const args = pk.map((k) => row[k]);
        let state = "copied";
        if (
          legacy &&
          shared.has(key(owner, row.doc ?? row.id)) &&
          ["documents", "parse_versions", "text_segments"].includes(table) &&
          find.get(...args)
        ) {
          const existing = find.get(...args);
          const ignore =
            table === "documents"
              ? ["created", "updated", "revision"]
              : table === "parse_versions"
                ? ["created"]
                : [];
          const comparable = (v) =>
            names.filter((k) => !ignore.includes(k)).map((k) => v[k]);
          check(
            hash(comparable(existing)) === hash(comparable(row)),
            "public-version-conflict",
          );
          state = "shared";
          stats.shared++;
        } else {
          if (table === "documents") original(src, old, row);
          if (
            legacy &&
            table === "translations" &&
            shared.has(key(owner, row.doc))
          )
            check(
              !sql(
                "SELECT 1 FROM translations WHERE owner=? AND doc=? AND parse=? AND key=? AND language=? AND scope=?",
              ).get(
                owner,
                row.doc,
                row.parse,
                row.key,
                row.language,
                row.scope,
              ),
              "unresolved-translation",
            );
          insert.run(row);
          if (
            [
              "study_anchors",
              "annotations",
              "annotation_categories",
              "note_tags",
              "note_references",
            ].includes(table)
          )
            sql(
              "UPDATE " +
                table +
                " SET created=?,updated=? WHERE owner=? AND id=?",
            ).run(row.created, row.updated, owner, row.id);
        }
        const actual = find.get(...args);
        if (state !== "shared")
          check(hash(actual) === hash(row), "row-mismatch");
        record(
          owner,
          side,
          table,
          pk.map((k) => old[k]),
          old,
          state,
          { pk: args, digest: hash(actual) },
        );
        stats[side]++;
      }
    }
    // Keep completed receipts from the preview namespace so recovery of a
    // confirmed adoption cannot append it twice. No in-flight tasks transfer.
    if (!legacy)
      for (const receipt of rows(src.db, "mutation_receipts")) {
        const owner = ownerOf(receipt.owner_id),
          r = { ...receipt, owner_id: owner };
        sql(
          "INSERT INTO mutation_receipts VALUES(@owner_id,@operation_id,@payload_hash,@result_id,@result_revision,@created_at)",
        ).run(r);
        record(
          owner,
          side,
          "mutation_receipts",
          receipt.operation_id,
          receipt,
          "copied",
          { pk: [owner, r.operation_id], digest: hash(r) },
        );
      }
    for (const event of rows(src.db, "purge_ledger")) {
      const owner = ownerOf(event.owner);
      const detail = JSON.parse(event.receipts).detail;
      const target = {
        id: map(owner, namespace(event.kind), event.id),
        kind: event.kind,
        hash: event.hash,
      };
      if (detail?.parent)
        target.parent = map(
          owner,
          event.kind === "annotationCategory" ? "anchor" : "note",
          detail.parent,
        );
      if (detail?.label) target.label = detail.label;
      record(owner, side, "purge", event.seq, event, "replayed", target);
    }
    for (const r of rows(src.db, "migration_map")) {
      const products = JSON.parse(r.products);
      for (const k of ["annotation", "reference", "note"])
        if (products[k]) products[k] = map(r.owner, namespace(k), products[k]);
      if (r.state === "tombstone")
        products.removedId = map(r.owner, namespace(r.kind), r.legacy_id);
      if (r.kind === "translation" && products.id)
        products.id = map(r.owner, "translation", products.id);
      record(
        ownerOf(r.owner),
        side,
        "lineage",
        [r.doc, r.kind, r.legacy_id],
        r,
        r.state,
        {
          doc: map(r.owner, "document", r.doc),
          kind: r.kind,
          legacy: r.legacy_id,
          products,
        },
      );
    }
  }
  for (const [table, s] of Object.entries(report.rows)) {
    const expected = s.preview + s.official - s.shared;
    check(
      sql("SELECT count(*) n FROM " + table).get().n === expected,
      "count-mismatch",
    );
  }
  check(
    !sql(
      "SELECT 1 FROM notes n WHERE trim(n.body)='' AND NOT EXISTS(SELECT 1 FROM note_references r WHERE r.owner=n.owner AND r.note=n.id)",
    ).get(),
    "empty-note",
  );
  check(
    !sql(
      "SELECT 1 FROM study_anchors s LEFT JOIN annotations a USING(owner,id) LEFT JOIN note_references r USING(owner,id) WHERE (a.id IS NULL)=(r.id IS NULL)",
    ).get(),
    "invalid-anchor-ownership",
  );
}

// Verify every recorded destination row again after closing and reopening.
// Byte-identical private files must still have distinct writable identities.
export function audit(db, dir, report) {
  const links = db
    .prepare("SELECT * FROM migration_map ORDER BY owner,doc,kind,legacy_id")
    .all();
  check(
    links.length === report.records && hash(links) === report.mapping,
    "mapping-mismatch",
  );
  for (const table of [...tables, "mutation_receipts"]) {
    const keys = db
      .prepare("PRAGMA table_info(" + table + ")")
      .all()
      .filter((f) => f.pk)
      .map((f) => f.name);
    const find = db.prepare(
      "SELECT * FROM " +
        table +
        " WHERE " +
        keys.map((k) => k + "=?").join(" AND "),
    );
    const ids = new Set();
    for (const row of links.filter((r) => r.kind === table)) {
      const expected = JSON.parse(row.products);
      const actual = find.get(...expected.pk);
      check(actual && hash(actual) === expected.digest, "asset-mismatch");
      ids.add(key(...expected.pk));
    }
    check(
      ids.size === db.prepare("SELECT count(*) n FROM " + table).get().n,
      "unaccounted-asset",
    );
  }
  for (const r of rows(db, "documents")) {
    if (r.id.startsWith("example-")) continue;
    check(
      /^[a-f0-9]{24}$/.test(r.owner) && /^[a-f0-9-]{36}$/.test(r.id),
      "invalid-original-path",
    );
    const bytes = readFileSync(join(dir, r.owner, r.id + ".bin"));
    check(
      bytes.length === r.bytes && digest(bytes) === r.sha256,
      "original-mismatch",
    );
  }
}
