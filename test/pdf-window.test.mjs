import { accountSession } from "../src/account-session.js";
import test from "node:test";
import assert from "node:assert/strict";
import { originalCache, targetPages } from "../src/pdf-window.js";
import { createServer } from "../server.mjs";
import { createHash } from "node:crypto";

const hash = (bytes) =>
  createHash("sha256").update(Buffer.from(bytes)).digest("hex");
const doc = (id, bytes) => ({ id, sha256: hash(bytes) });
test("PDF originals reuse verified bytes, enforce digest, document and LRU size boundaries", async () => {
  const cache = originalCache(4),
    signal = new AbortController().signal;
  let count = 0;
  const read = (id, bytes) =>
    cache.read(
      doc(id, bytes),
      () => {
        count++;
        return new Blob([bytes]);
      },
      hash,
      signal,
    );
  const first = await read("a", "ab");
  await read("b", "ab");
  assert.equal(await read("a", "ab"), first);
  assert.equal(count, 2);
  await read("c", "cd");
  await read("b", "ab");
  assert.equal(count, 4);
  await read("b", "cd");
  await read("b", "large");
  await read("b", "large");
  assert.equal(count, 7);
  await assert.rejects(
    cache.read(doc("b", "xy"), () => new Blob(["bad"]), hash, signal),
    /原件/,
  );
  await read("b", "xy");
  assert.equal(count, 8);
});
test("account reset evicts originals and prevents late cache repopulation", async () => {
  const cache = originalCache(),
    a = new AbortController(),
    b = new AbortController();
  const load = (key, signal) =>
    cache.read(doc(key, "pdf"), () => new Blob(["pdf"]), hash, signal);
  const first = await load("a", a.signal);
  const late = load("pending", a.signal);
  a.abort();
  cache.clear();
  await assert.rejects(late, { name: "AbortError" });
  await assert.rejects(load("a", a.signal), { name: "AbortError" });
  assert.notEqual(await load("a", b.signal), first);
  await assert.rejects(
    cache.read(
      doc("pending", "pdf"),
      () => {
        throw Error("offline");
      },
      hash,
      b.signal,
    ),
    /offline/,
  );
});
test("PDF startup prioritizes exact cross-page ranges or a valid degraded page without guessing", () => {
  const parse = {
    pageCount: 60,
    segments: [
      { id: "a", page: 41 },
      { id: "b", page: 42 },
    ],
  };
  assert.deepEqual(
    targetPages(parse, {
      resolutionState: "exact",
      ranges: ["a", "a", "b"].map((segmentKey) => ({ segmentKey })),
    }),
    [41, 42],
  );
  assert.deepEqual(
    targetPages(parse, { resolutionState: "degraded", pageHint: 27 }),
    [27],
  );
  assert.deepEqual(
    targetPages(parse, { resolutionState: "degraded", pageHint: 61 }),
    [],
  );
  assert.deepEqual(
    targetPages(parse, {
      resolutionState: "exact",
      ranges: [{ segmentKey: "missing" }],
    }),
    [],
  );
});
test("large document payloads negotiate gzip without changing private cache or authentication rules", async (t) => {
  const parse = { segments: [{ text: "a".repeat(20000) }] };
  const server = createServer({
    store: {},
    authenticate: (req) =>
      req.headers.actor ? { id: req.headers.actor } : null,
    reader: () => ({
      doc: () => ({ id: "x" }),
      version: () => parse,
      position: () => null,
      translations: () => [],
      staleKeys: () => [],
    }),
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url =
    "http://127.0.0.1:" + server.address().port + "/reader/api/v2/documents/x";
  assert.equal((await fetch(url)).status, 401);
  for (const encoding of ["gzip", "identity", "gzip;q=0"]) {
    const r = await fetch(url, {
      headers: { actor: "a".repeat(24), "accept-encoding": encoding },
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(
      r.headers.get("content-encoding"),
      encoding === "gzip" ? "gzip" : null,
    );
    assert.deepEqual((await r.json()).parse, parse);
  }
});

test("original progress counts decoded bytes and stops reporting on account reset", async () => {
  const session = accountSession(
    () => {},
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const text of ["abc", "de"])
              controller.enqueue(new TextEncoder().encode(text));
            controller.close();
          },
        }),
      ),
  );
  const progress = [];
  const file = await session.api("/file", {}, (n) => progress.push(n));
  assert.deepEqual(progress, [3, 5]);
  assert.equal(await file.text(), "abcde");
  const late = [];
  await assert.rejects(
    session.api("/file", {}, (n) => {
      late.push(n);
      session.reset(null);
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(late, [3]);
});

test("a cancelled PDF must not populate the cache or invalidate the next TXT request", async () => {
  const cache = originalCache(),
    pending = new AbortController();
  const account = new AbortController();
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  const metadata = doc("old", "pdf");
  const previous = cache.read(metadata, () => delayed, hash, pending.signal);
  pending.abort();
  const current = await cache.read(
    doc("new", "text"),
    () => new Blob(["text"]),
    hash,
    account.signal,
  );
  assert.equal(await current.text(), "text");
  release(new Blob(["pdf"]));
  await assert.rejects(previous, { name: "AbortError" });
  await assert.rejects(
    cache.read(
      metadata,
      () => {
        throw Error("cache miss");
      },
      hash,
      account.signal,
    ),
    /cache miss/,
  );
});
