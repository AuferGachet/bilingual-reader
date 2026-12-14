import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer } from "../server.mjs";
import { openIsolatedDatabase } from "../server/infrastructure/db/connection.js";
import { documentRepository } from "../server/infrastructure/repositories/documents.js";
import {
  searchNotes,
  project,
  prune,
  reviewSequence,
} from "../src/features/knowledge/query.js";

const alice = "a".repeat(24),
  bob = "b".repeat(24);
const request = (kind, fields) => ({
  kind,
  action: "save",
  revision: 0,
  operationId: randomUUID(),
  ...fields,
});
const edge = (fromNoteId, toNoteId, typeId = "similar") =>
  request("relation", { fromNoteId, toNoteId, typeId });
function setup(t) {
  const c = openIsolatedDatabase();
  t.after(() => {
    c.close();
    rmSync(c.directory, { recursive: true });
  });
  const bind = documentRepository(c),
    a = bind(alice),
    b = bind(bob);
  const [x, y, z] = ["secret", "peer", "third"].map(
    (body) => a.mutateStudy(request("note", { body })).id,
  );
  const other = b.mutateStudy(request("note", { body: "not yours" })).id;
  return { c, bind, a, b, x, y, z, other };
}
test("preset semantics, canonical pairs, reverse confirmation, cycles, revision and idempotency", (t) => {
  const { a, x, y, z } = setup(t);
  assert.deepEqual(
    a.graph().relationTypes.map((v) => [v.name, v.direction]),
    ["相似", "支持", "质疑", "补充", "延伸", "回应"].map((n, i) => [
      n,
      i ? "single" : "both",
    ]),
  );
  const original = a.study().notes;
  const op = edge(y, x),
    saved = a.mutateStudy(op);
  assert.deepEqual(a.mutateStudy(op), saved);
  assert.throws(() => a.mutateStudy(edge(x, y)), { status: 409 });
  assert.throws(() => a.mutateStudy(edge(x, x)), { status: 404 });
  assert.throws(() => a.mutateStudy({ ...edge(y, z), direction: "single" }), {
    status: 400,
  });
  const single = a.mutateStudy(edge(x, y, "extends"));
  assert.throws(
    () =>
      a.mutateStudy(
        request("relation", { ...single, fromNoteId: y, toNoteId: x }),
      ),
    { status: 400 },
  );
  const flipped = a.mutateStudy(
    request("relation", { ...single, reverse: true, explanation: "new" }),
  );
  const result = a.graph().relations.find((e) => e.id === flipped.id);
  assert.deepEqual(
    [result.fromNoteId, result.toNoteId, result.explanation],
    [y, x, "new"],
  );
  assert.throws(
    () => a.mutateStudy(request("relation", { ...single, action: "delete" })),
    { status: 409 },
  );
  a.mutateStudy(edge(x, y, "extends"));
  a.mutateStudy(edge(y, z, "extends"));
  a.mutateStudy(edge(z, x, "extends"));
  assert.throws(
    () => a.mutateStudy(request("relation", { ...flipped, reverse: true })),
    { status: 409 },
  );
  a.mutateStudy(request("relation", { ...flipped, action: "delete" }));
  assert.deepEqual(a.study().notes, original);
});
test("custom type ownership, immutability while used, rename and archive rules", (t) => {
  const { a, b, x, y, z, other } = setup(t);
  const type = a.mutateStudy(
    request("relationType", {
      name: "Proof",
      direction: "both",
      description: "private",
    }),
  );
  assert.throws(
    () =>
      a.mutateStudy(
        request("relationType", { name: "similar", direction: "both" }),
      ),
    { status: 409 },
  );
  assert.throws(
    () =>
      a.mutateStudy(
        request("relationType", {
          id: "similar",
          revision: 1,
          action: "delete",
        }),
      ),
    { status: 404 },
  );
  const r = a.mutateStudy(edge(x, y, type.id));
  assert.throws(() => a.mutateStudy(edge(y, x, type.id)), { status: 409 });
  assert.throws(
    () =>
      a.mutateStudy(request("relationType", { ...type, direction: "single" })),
    { status: 409 },
  );
  const archived = a.mutateStudy(
    request("relationType", { ...type, name: "Example", archived: true }),
  );
  assert.equal(a.graph().relationTypes.at(-1).name, "Example");
  assert.equal(a.graph().relations[0].id, r.id);
  assert.throws(() => a.mutateStudy(edge(y, z, type.id)), { status: 409 });
  const target = b.mutateStudy(request("note", { body: "target" }));
  assert.throws(() => b.mutateStudy(edge(other, target.id, type.id)), {
    status: 404,
  });
  assert.ok(!JSON.stringify(b.exportData()).includes("Example"));
  a.mutateStudy(request("relationType", { ...archived, archived: false }));
  a.mutateStudy(edge(y, z, type.id));
});
test("HTTP graph and mutation paths hide foreign edges and endpoints exactly like absent IDs", async (t) => {
  const { a, c, bind, x, y, other } = setup(t);
  const srv = createServer({
    env: { DATA_DIR: c.directory },
    reader: bind,
    authenticate: (req) => ({ id: req.headers.actor }),
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  const call = async (actor, method, path = "", body) => {
    const res = await fetch(
      "http://127.0.0.1:" +
        srv.address().port +
        "/reader/api/v2/relations" +
        path,
      { method, headers: { actor }, body: JSON.stringify(body) },
    );
    const { requestId, ...data } = await res.json();
    return [res.status, data];
  };
  const [code, r] = await call(alice, "POST", "", edge(x, y));
  assert.equal(code, 200);
  const denied = await call(bob, "POST", "", edge(other, x));
  assert.equal(denied[0], 404);
  assert.deepEqual(
    denied,
    await call(bob, "POST", "", edge(other, randomUUID())),
  );
  for (const method of ["PATCH", "DELETE"]) {
    const update = request("relation", { revision: 1, explanation: "bad" });
    const result = await call(bob, method, "/" + r.id, update);
    assert.deepEqual(
      result,
      await call(bob, method, "/" + randomUUID(), update),
    );
    assert.equal(result[0], 404);
  }
  assert.deepEqual((await call(bob, "GET"))[1].relations, []);
  assert.equal(a.graph().relations.length, 1);
  assert.equal(
    (
      await call(
        alice,
        "DELETE",
        "/" + r.id,
        request("relation", { revision: 1 }),
      )
    )[0],
    200,
  );
  assert.equal(a.graph().relations.length, 0);
});
test("journal failure rolls back edge, deletion receipt and ledger", (t) => {
  const { a, x, y, c } = setup(t),
    r = a.mutateStudy(edge(x, y));
  const drop = request("relation", { ...r, action: "delete" });
  c.db.exec(
    "CREATE TRIGGER deny BEFORE INSERT ON purge_ledger BEGIN SELECT RAISE(ABORT,'stop'); END",
  );
  assert.throws(() => a.mutateStudy(drop), /stop/);
  assert.equal(a.graph().relations.length, 1);
  assert.equal(
    c.db
      .prepare("SELECT 1 FROM mutation_receipts WHERE operation_id=?")
      .get(drop.operationId),
    undefined,
  );
  c.db.exec("DROP TRIGGER deny");
  a.mutateStudy(drop);
  a.mutateStudy(drop);
  assert.equal(
    c.db.prepare("SELECT count(*) FROM purge_ledger").pluck().get(),
    1,
  );
});
test("search text, source, combination and sorting share a single graph projection", () => {
  const notes = ["a", "b", "c", "d"].map((id, i) => ({
    id,
    title: "Title" + i,
    body: "body" + i,
    favorite: !i,
    tags: i === 0 ? ["1", "2"] : i === 1 ? ["2"] : [],
    created: String(i),
    updated: String(4 - i),
    references: i
      ? []
      : [{ documentId: "D", anchor: { quoteSnapshot: "Exact quote" } }],
  }));
  const data = {
    notes,
    tags: [
      { id: "1", name: "Logic" },
      { id: "2", name: "other" },
    ],
  };
  for (const query of ["title0", "body0", "Exact", "logic"])
    assert.deepEqual(
      searchNotes(data, {
        favorite: true,
        source: "D",
        tags: ["1", "2"],
        query,
      }),
      [notes[0]],
    );
  assert.equal(searchNotes(data, { tags: ["1", "2"], any: true }).length, 2);
  assert.deepEqual(
    searchNotes(data, { source: "free", untagged: true, sort: "created" }),
    [notes[3], notes[2]],
  );
  assert.equal(searchNotes(data, {})[0].id, "a");
  const links = [
    edge("a", "b"),
    edge("b", "c", "supports"),
    edge("a", "outside"),
  ];
  assert.deepEqual(
    project(notes, links, { center: "a" }).edges,
    links.slice(0, 1),
  );
  assert.equal(
    project(notes, links, { center: "a", depth: 2 }).nodes.length,
    3,
  );
  assert.deepEqual(
    project(notes, links, { global: true, isolation: "only" }).nodes,
    [notes[3]],
  );
  assert.deepEqual(
    project(notes, links, { global: true, type: "supports", isolation: "hide" })
      .nodes,
    notes.slice(1, 3),
  );
  assert.deepEqual(project(notes.slice(1), links, { global: true }).edges, [
    links[1],
  ]);
});
test("review keeps a fixed permutation across edits and backtracking, excludes additions until next round", () => {
  const notes = ["a", "b", "c", "d"].map((id) => ({ id }));
  const seq = reviewSequence(notes, () => 0);
  assert.deepEqual(seq.ids, ["b", "c", "d", "a"]);
  seq.index = 2;
  const live = new Set(["a", "c", "d", "new"]);
  const current = prune(seq, live);
  assert.deepEqual(current, { ids: ["c", "d", "a"], index: 1 });
  assert.equal(current.ids[--current.index], "c");
  assert.equal(current.ids[++current.index], "d");
  live.delete("d");
  assert.deepEqual(prune(current, live), { ids: ["c", "a"], index: 1 });
  assert.equal(
    reviewSequence([...live].map((id) => ({ id }))).ids.includes("new"),
    true,
  );
});

test("lost reversal acknowledgement followed by explanation edit never flips twice", async (t) => {
  const { submitEdit } = await import("../src/study-submit.js");
  const { a, x, y } = setup(t);
  const created = a.mutateStudy(edge(x, y, "extends"));
  const pending = {
    ...edge(x, y, "extends"),
    ...created,
    direction: "single",
    reverse: true,
  };
  a.mutateStudy(pending);
  const value = {
    ...pending,
    operationId: randomUUID(),
    explanation: "after lost response",
  };
  await submitEdit(value, pending, {
    send: (op) => a.mutateStudy(op),
    checkpoint() {},
  });
  const [saved] = a.graph().relations;
  assert.deepEqual(
    [saved.fromNoteId, saved.toNoteId, saved.explanation, saved.revision],
    [y, x, value.explanation, 3],
  );
});
test("paged projection covers every edge once and relinking uses a fresh identity", (t) => {
  const { a, c, x, y } = setup(t);
  const first = a.mutateStudy(edge(x, y));
  const drop = request("relation", { ...first, action: "delete" });
  a.mutateStudy(drop);
  const replacement = a.mutateStudy(edge(y, x));
  a.mutateStudy(drop);
  assert.notEqual(replacement.id, first.id);
  c.db.transaction(() => {
    for (let i = 0; i < 501; i++) {
      const n = a.mutateStudy(request("note", { body: "entry " + i }));
      a.mutateStudy(edge(x, n.id));
    }
  })();
  const page = a.graph(""),
    last = a.graph(page.next);
  assert.equal(page.relations.length, 500);
  assert.equal(last.next, undefined);
  assert.equal(last.relations.length, 2);
  assert.deepEqual([...page.relations, ...last.relations], a.graph().relations);
  assert.ok(a.graph().relations.some((e) => e.id === replacement.id));
});
