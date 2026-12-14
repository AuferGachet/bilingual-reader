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
    // B4: remove only edges incident on this owner + note here.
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
export function recordPurge(db, owner, kind, id, operationId) {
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
    receipts: JSON.stringify(receipts),
  };
  row.hash = nextHash(head, row);
  insert(db, row);
  erase(db, row);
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
      erase(db, row);
      insert(db, row);
      for (const r of JSON.parse(row.receipts)) {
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
    if (head.hash !== expected.hash) throw Error("Purge watermark mismatch");
  }).immediate();
  drainPurge(connection);
  return expected.seq - start.seq;
}
