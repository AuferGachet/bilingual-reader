import { createHash, randomUUID } from "node:crypto";

function key(value) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    !value.isWellFormed() ||
    value.includes("\0")
  )
    throw new TypeError("Expected a non-empty identifier");
  return value;
}

function conflict(code) {
  return Object.assign(new Error(code), { code });
}

// Define once with repository-owned schema constants, never request fields.
// Rows have (owner_id, id) as their key. A write replaces the declared scalar
// fields only; receipts retain a reference and revision, never the body.
export function versionedRepository(db, table, fields) {
  const reserved = ["owner_id", "id", "revision", "created_at", "updated_at"];
  if (
    !fields.length ||
    new Set(fields).size !== fields.length ||
    fields.some((f) => reserved.includes(f)) ||
    ![table, ...fields].every(
      (f) => typeof f === "string" && /^[a-z][a-z0-9_]*$/.test(f),
    )
  )
    throw new TypeError("Invalid repository schema");
  const columns = [...fields];
  const read = db.prepare(
    `SELECT * FROM ${table} WHERE owner_id = ? AND id = ?`,
  );
  const page = db.prepare(`SELECT * FROM ${table}
    WHERE owner_id = ? AND id > ? ORDER BY id LIMIT ?`);
  const insert = db.prepare(`INSERT INTO ${table}
    (owner_id, id, revision, created_at, updated_at, ${columns.join(", ")})
    VALUES (?, ?, 1, ?, ?, ${columns.map(() => "?").join(", ")})`);
  const update = db.prepare(`UPDATE ${table} SET
    ${columns.map((f) => f + " = ?").join(", ")}, updated_at = ?, revision = revision + 1
    WHERE owner_id = ? AND id = ? AND revision = ?`);
  const lookup = db.prepare(`SELECT payload_hash, result_id, result_revision
    FROM mutation_receipts WHERE owner_id = ? AND operation_id = ?`);
  const record = db.prepare(`INSERT INTO mutation_receipts
    (owner_id, operation_id, payload_hash, result_id, result_revision, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`);

  const commit = db.transaction((owner, op, hash, values, id, revision) => {
    const receipt = lookup.get(owner, op);
    if (receipt) {
      if (receipt.payload_hash !== hash) throw conflict("OPERATION_CONFLICT");
      return { id: receipt.result_id, revision: receipt.result_revision };
    }
    const now = new Date().toISOString();
    if (id === null) {
      id = randomUUID();
      insert.run(owner, id, now, now, ...values);
    } else {
      const result = update.run(...values, now, owner, id, revision);
      // Do not disclose whether another owner has this ID.
      if (!result.changes) throw conflict("REVISION_CONFLICT");
    }
    record.run(owner, op, hash, id, revision + 1, now);
    return { id, revision: revision + 1 };
  });

  // Bind the authenticated principal separately from mutation input.
  return function forOwner(ownerId) {
    key(ownerId);
    function write(operationId, data, id, revision) {
      key(operationId);
      if (!data || Object.keys(data).length !== columns.length)
        throw new TypeError("Unexpected fields");
      const values = columns.map((field) => {
        const v = data[field];
        if (
          !Object.hasOwn(data, field) ||
          !(v === null || typeof v === "string" || Number.isFinite(v))
        )
          throw new TypeError("Expected declared scalar fields");
        return v;
      });
      const payload = [
        table,
        id === null ? "create" : "update",
        id,
        revision,
        columns,
        values,
      ];
      const hash = createHash("sha256")
        .update(JSON.stringify(payload))
        .digest("hex");
      return commit.immediate(ownerId, operationId, hash, values, id, revision);
    }
    return {
      get: (id) => read.get(ownerId, key(id)),
      list({ after = "", limit = 50 } = {}) {
        if (
          typeof after !== "string" ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 100
        )
          throw new RangeError("Invalid page");
        return page.all(ownerId, after, limit);
      },
      create: (operationId, data) => write(operationId, data, null, 0),
      update(operationId, id, revision, data) {
        if (
          !Number.isSafeInteger(revision) ||
          revision < 1 ||
          revision >= Number.MAX_SAFE_INTEGER
        )
          throw new RangeError("Invalid revision");
        return write(operationId, data, key(id), revision);
      },
    };
  };
}
