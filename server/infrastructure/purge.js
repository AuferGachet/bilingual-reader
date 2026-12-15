import { join } from "node:path";
import {
  readdirSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  renameSync,
  existsSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { digest } from "../domain/snapshot.js";

// The same operation runs against a live sandbox and a quarantined restore.
// May be called for an asset that did not exist at snapshot time.
export function erase(db, { owner, kind, id }) {
  const run = (sql, ...args) => db.prepare(sql).run(owner, ...args);
  if (kind === "note") {
    const rows = db
      .prepare("SELECT id FROM note_references WHERE owner=? AND note=?")
      .all(owner, id);
    run("DELETE FROM note_references WHERE owner=? AND note=?", id);
    for (const row of rows)
      run("DELETE FROM study_anchors WHERE owner=? AND id=?", row.id);
    // Both owner-scoped endpoint foreign keys cascade incident edges.
    run("DELETE FROM notes WHERE owner=? AND id=?", id);
    return;
  }
  if (kind !== "document" || id.startsWith("example-"))
    throw Error("Invalid purge target");
  run(
    "DELETE FROM annotations WHERE owner=? AND id IN (SELECT id FROM study_anchors WHERE owner=? AND doc=?)",
    owner,
    id,
  );
  run(
    "DELETE FROM study_anchors WHERE owner=? AND doc=? AND id NOT IN (SELECT id FROM note_references WHERE owner=?)",
    id,
    owner,
  );
  run(
    `UPDATE study_anchors SET parse=NULL,history='[]',
 body=json_object('quoteSnapshot',json_extract(body,'$.quoteSnapshot'),'ranges',json('[]'),'resolutionState','deleted')
 WHERE owner=? AND doc=?`,
    id,
  );
  for (const table of [
    "anchor_repairs",
    "anchors",
    "reading_positions",
    "translation_tasks",
    "translations",
    "text_segments",
    "parse_versions",
  ])
    run("DELETE FROM " + table + " WHERE owner=? AND doc=?", id);
  run("DELETE FROM documents WHERE owner=? AND id=?", id);
}
export function watermark(db) {
  const origin = db.prepare("SELECT id FROM purge_origin").get().id;
  const latest = db
    .prepare("SELECT seq,hash FROM purge_ledger ORDER BY seq DESC LIMIT 1")
    .get();
  return { origin, seq: latest?.seq ?? 0, hash: latest?.hash ?? origin };
}
function nextHash(head, { seq, owner, kind, id, stamp, receipts }) {
  return digest(
    JSON.stringify([head.hash, seq, owner, kind, id, stamp, receipts]),
  );
}
const insert = (db, row) =>
  db
    .prepare(
      "INSERT INTO purge_ledger VALUES(@seq,@owner,@kind,@id,@stamp,@receipts,@hash)",
    )
    .run(row);
export function recordPurge(db, owner, kind, id, operationId, detail) {
  const head = watermark(db);
  const receipts = db
    .prepare(
      "SELECT * FROM mutation_receipts WHERE owner_id=? AND (result_id=? OR operation_id=?) ORDER BY operation_id",
    )
    .all(owner, id, operationId);
  const row = {
    seq: head.seq + 1,
    owner,
    kind,
    id,
    stamp: new Date().toISOString(),
    receipts: JSON.stringify(
      detail ? { version: 1, receipts, detail } : receipts,
    ),
  };
  row.hash = nextHash(head, row);
  insert(db, row);
  // Study mutations already applied their change inside this same transaction.
  if (kind === "document" || kind === "note") erase(db, row);
}

// Legacy rows contain just a receipt array. New metadata is covered by the
// same chain hash; only endpoint IDs and digests belong here, never user text.
// Future edge/AI kinds need an explicit owner-scoped replay rule. Fail closed.
function replayDeletion(db, row, unsafe) {
  const { owner, kind, id, stamp } = row;
  const payload = JSON.parse(row.receipts);
  const { receipts, detail } = Array.isArray(payload)
    ? { receipts: payload }
    : payload;
  if (!Array.isArray(payload) && payload.version !== 1)
    throw Error("Unsupported purge event");
  const run = (sql, ...args) => db.prepare(sql).run(owner, ...args);
  const bump = (table, parent) =>
    db
      .prepare(
        "UPDATE " +
          table +
          " SET updated=?,revision=revision+1 WHERE owner=? AND id=?",
      )
      .run(stamp, owner, parent);
  switch (kind) {
    case "document":
    case "note":
      erase(db, row);
      // The anchor update trigger uses wall time. A restored detached quote
      // must instead retain the same deletion time on every replay.
      if (kind === "document")
        db.prepare(
          "UPDATE study_anchors SET updated=? WHERE owner=? AND doc=? AND parse IS NULL",
        ).run(stamp, owner, id);
      break;
    case "analysis":
      run("DELETE FROM analyses WHERE owner=? AND id=?", id);
      break;
    case "framework":
      run("DELETE FROM reflection_frameworks WHERE owner=? AND id=?", id);
      break;
    case "relation":
      run("DELETE FROM note_relations WHERE owner=? AND id=?", id);
      break;
    case "relationType":
      if (
        db
          .prepare("SELECT 1 FROM note_relations WHERE owner=? AND typeId=?")
          .get(owner, id)
      )
        throw Error(
          "Unsafe restore: deleted type still referenced, supply a newer snapshot",
        );
      run("DELETE FROM relation_types WHERE owner=? AND id=?", id);
      break;
    case "annotation":
      run("DELETE FROM annotations WHERE owner=? AND id=?", id);
      run("DELETE FROM study_anchors WHERE owner=? AND id=?", id);
      break;
    case "reference": {
      const { parent, keep } = detail;
      const ref = db
        .prepare(
          "SELECT note,reflection FROM note_references WHERE owner=? AND id=?",
        )
        .get(owner, id);
      if (ref && ref.note !== parent) throw Error("Reference parent mismatch");
      if (keep && (!ref || digest(ref.reflection) !== keep))
        unsafe.push({ owner, parent });
      if (!ref) break;
      if (keep)
        db.prepare(
          "UPDATE notes SET body=body||char(10,10)||? WHERE owner=? AND id=?",
        ).run(ref.reflection, owner, parent);
      run("DELETE FROM note_references WHERE owner=? AND id=?", id);
      run("DELETE FROM study_anchors WHERE owner=? AND id=?", id);
      bump("notes", parent);
      break;
    }
    case "tag":
      run(
        "UPDATE notes SET revision=revision+1 WHERE owner=? AND id IN (SELECT note FROM note_tag_links WHERE owner=? AND tag=?)",
        owner,
        id,
      );
      run("DELETE FROM note_tags WHERE owner=? AND id=?", id);
      break;
    case "category":
      run(
        "UPDATE annotations SET revision=revision+1 WHERE owner=? AND id IN (SELECT annotation FROM annotation_category_links WHERE owner=? AND category=?)",
        owner,
        id,
      );
      db.prepare(
        "UPDATE annotations SET updated=? WHERE owner=? AND id IN (SELECT annotation FROM annotation_category_links WHERE owner=? AND category=?)",
      ).run(stamp, owner, owner, id);
      run("DELETE FROM annotation_categories WHERE owner=? AND id=?", id);
      break;
    // An unlink is a one-time event, not a permanent ban on an endpoint pair.
    // A snapshot after re-adding includes this sequence and skips it on replay.
    case "noteTag":
    case "annotationCategory": {
      const { parent, label } = detail;
      const tag = kind === "noteTag";
      if (
        run(
          tag
            ? "DELETE FROM note_tag_links WHERE owner=? AND note=? AND tag=?"
            : "DELETE FROM annotation_category_links WHERE owner=? AND annotation=? AND category=?",
          parent,
          label,
        ).changes
      ) {
        bump(tag ? "notes" : "annotations", parent);
        if (!tag)
          db.prepare(
            "UPDATE annotations SET updated=? WHERE owner=? AND id=?",
          ).run(stamp, owner, parent);
      }
      break;
    }
    default:
      throw Error("Unsupported purge kind");
  }
  return receipts;
}
function verify(head, row) {
  if (
    !row ||
    row.seq !== head.seq + 1 ||
    nextHash(head, row) !== row.hash ||
    !/^([0-9a-f]{24})$/.test(row.owner) ||
    !/^[-a-f0-9]{36}$/.test(row.id)
  )
    throw Error("Invalid purge chain");
  return { ...head, seq: row.seq, hash: row.hash };
}
export function journalDir(directory) {
  return join(directory, "purge-journal");
}
// Keep the journal outside the backup set. A committed ledger is also a
// durable outbox: repeat publication/unlink after a crash before serving.
export function drainPurge(connection) {
  return connection.db.transaction(() => publish(connection)).immediate();
}
function publish({ db, directory, journal }) {
  const dir = journal ?? journalDir(directory);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let head = watermark(db);
  const previous = existsSync(join(dir, "head.json"))
    ? JSON.parse(readFileSync(join(dir, "head.json"), "utf8"))
    : null;
  if (
    readdirSync(dir).some(
      (name) => /^\d+\.json$/.test(name) && parseInt(name, 10) > head.seq,
    )
  )
    throw Error("Journal ahead of database");
  if (
    previous &&
    (previous.origin !== head.origin ||
      previous.seq > head.seq ||
      (previous.seq === head.seq && previous.hash !== head.hash))
  )
    throw Error("Journal ahead of database");

  head = { origin: head.origin, seq: 0, hash: head.origin };
  for (const row of db
    .prepare("SELECT * FROM purge_ledger ORDER BY seq")
    .iterate()) {
    head = verify(head, row);
    const path = join(dir, row.seq + ".json"),
      value = JSON.stringify(row);
    if (!existsSync(path)) {
      const tmp = path + "." + randomUUID();
      writeFileSync(tmp, value, { mode: 0o600, flag: "wx", flush: true });
      renameSync(tmp, path);
    } else if (readFileSync(path, "utf8") !== value)
      throw Error("Purge journal mismatch");
    if (row.kind === "document") {
      try {
        unlinkSync(join(directory, row.owner, row.id + ".bin"));
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
  }
  if (!previous || previous.seq !== head.seq) {
    const tmp = join(dir, randomUUID() + ".part");
    writeFileSync(tmp, JSON.stringify(head), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    renameSync(tmp, join(dir, "head.json"));
  }
  return head;
}
export function journalHead(dir) {
  const h = JSON.parse(readFileSync(join(dir, "head.json"), "utf8"));
  const count = readdirSync(dir).filter((n) => /^\d+\.json$/.test(n)).length;
  if (count !== h.seq) throw Error("Incomplete purge journal");
  return h;
}
// The current trusted watermark must be obtained independently of the old
// snapshot. A missing record or a different lineage aborts the entire replay.
export function replay(connection, journal, expected) {
  const { db } = connection;
  const start = watermark(db);
  if (
    !expected ||
    expected.origin !== start.origin ||
    !Number.isSafeInteger(expected.seq) ||
    expected.seq < start.seq
  )
    throw Error("Missing or invalid purge watermark");
  const actual = journalHead(journal);
  if (
    actual.hash !== expected.hash ||
    actual.seq !== expected.seq ||
    actual.origin !== expected.origin
  )
    throw Error("Untrusted purge watermark");
  db.transaction(() => {
    const unsafe = [];
    let head = { origin: start.origin, hash: start.origin, seq: 0 };
    for (let i = 1; i <= expected.seq; i++) {
      const row = JSON.parse(readFileSync(join(journal, i + ".json"), "utf8"));
      head = verify(head, row);
      if (i <= start.seq) {
        if (
          db.prepare("SELECT hash FROM purge_ledger WHERE seq=?").get(i)
            ?.hash !== row.hash
        )
          throw Error("Snapshot purge mismatch");
        continue;
      }
      const receipts = replayDeletion(db, row, unsafe);
      insert(db, row);
      for (const r of receipts) {
        db.prepare(
          "INSERT OR IGNORE INTO mutation_receipts VALUES(@owner_id,@operation_id,@payload_hash,@result_id,@result_revision,@created_at)",
        ).run(r);
        const prior = db
          .prepare(
            "SELECT payload_hash,result_id,result_revision FROM mutation_receipts WHERE owner_id=? AND operation_id=?",
          )
          .get(r.owner_id, r.operation_id);
        if (
          prior.payload_hash !== r.payload_hash ||
          prior.result_id !== r.result_id ||
          prior.result_revision !== r.result_revision
        )
          throw Error("Conflicting purge receipt");
      }
    }
    for (const { owner, parent } of unsafe)
      if (
        !db
          .prepare(
            "SELECT 1 FROM purge_ledger WHERE owner=? AND kind='note' AND id=?",
          )
          .get(owner, parent)
      )
        throw Error(
          "Unsafe restore: cannot recover retained reflection, supply a newer snapshot",
        );
    for (const { body } of db
      .prepare(
        "SELECT body FROM notes n WHERE NOT EXISTS (SELECT 1 FROM note_references r WHERE r.owner=n.owner AND r.note=n.id)",
      )
      .iterate())
      if (!body.trim())
        throw Error(
          "Unsafe restore: empty note after purge replay, supply a newer snapshot",
        );
    if (db.pragma("foreign_key_check").length)
      throw Error("Unsafe restore: orphaned data");
    if (head.hash !== expected.hash) throw Error("Purge watermark mismatch");
  }).immediate();
  drainPurge(connection);
  return expected.seq - start.seq;
}
