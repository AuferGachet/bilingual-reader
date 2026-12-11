import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { studyStore } from "../store.mjs";
import { publicAddress } from "../model.mjs";
import { createServer } from "../server.mjs";
const alice = { id: "1".repeat(24), username: "test-alice", name: "Alice" },
  bob = { id: "2".repeat(24), username: "test-bob", name: "Bob" };
function fixture(t) {
  const data = mkdtempSync(path.join(os.tmpdir(), "study-test-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  return { data, store: studyStore(data, path.resolve("public")) };
}
const upload = {
  name: "paper.md",
  content: Buffer.from("# Paper\n\nOriginal thought.").toString("base64"),
  segments: [
    { id: "s0", text: "# Paper" },
    { id: "s1", text: "Original thought." },
  ],
};
const note = {
  blockId: "s1",
  quote: "Original thought.",
  body: "My reflection",
  kind: "note",
};
test("personal documents, raw files, notes and translations remain isolated and survive restart", (t) => {
  const { data, store } = fixture(t);
  const doc = store.upload(alice, upload);
  assert.equal(store.list(bob).length, 0);
  assert.throws(() => store.get(bob, doc.id), /无权访问/);
  assert.throws(() => store.file(bob, doc.id), /无权访问/);
  const n = store.note(alice, doc.id, note);
  store.translation(alice, doc.id, "s1", "原来的想法。");
  const restarted = studyStore(data, path.resolve("public"));
  assert.equal(restarted.state(alice, doc.id).notes[0].id, n.id);
  assert.equal(restarted.state(alice, doc.id).translations.s1, "原来的想法。");
  assert.equal(
    restarted.file(alice, doc.id).bytes.toString(),
    Buffer.from(upload.content, "base64").toString(),
  );
  assert.throws(() => store.note(bob, doc.id, note), /无权访问/);
});
test("public source is shared while its notes and translations are per-user", (t) => {
  const { store } = fixture(t);
  assert.equal(store.get(null, "example-md").public, true);
  store.note(alice, "example-md", { ...note, blockId: "s1" });
  assert.equal(store.state(bob, "example-md").notes.length, 0);
  store.translation(alice, "example-md", "s1", "private translation");
  assert.equal(store.state(bob, "example-md").translations.s1, undefined);
});
test("notes enforce existing anchors and reject stale edits; deletion retains source and other notes", (t) => {
  const { store } = fixture(t),
    doc = store.upload(alice, upload);
  assert.throws(
    () => store.note(alice, doc.id, { ...note, blockId: "invented" }),
    /段落不存在/,
  );
  const n = store.note(alice, doc.id, note),
    other = store.note(alice, doc.id, {
      ...note,
      kind: "annotation",
      body: "",
    });
  assert.throws(
    () => store.note(alice, doc.id, { ...note, updatedAt: "old" }, n.id),
    /其他页面修改/,
  );
  store.note(
    alice,
    doc.id,
    { ...note, body: "Edited", updatedAt: n.updatedAt },
    n.id,
  );
  store.removeNote(alice, doc.id, n.id);
  assert.equal(
    store.state(alice, doc.id).notes.filter((n) => !n.deletedAt)[0].id,
    other.id,
  );
  assert.equal(store.get(alice, doc.id).segments.length, 2);
});
test("API secrets are encrypted on disk and cannot silently move to another provider", (t) => {
  const { data, store } = fixture(t);
  store.configure(alice, {
    baseUrl: "https://api.example.com/v1",
    model: "test-model",
    apiKey: "unique-private-test-secret",
  });
  assert.equal(store.settings(bob), null);
  assert.equal(store.settings(alice).apiKey, "unique-private-test-secret");
  assert.ok(
    !readFileSync(path.join(data, alice.id, "api.json"), "utf8").includes(
      "unique-private-test-secret",
    ),
  );
  assert.throws(
    () =>
      store.configure(alice, {
        baseUrl: "https://different.example.com/v1",
        model: "m",
        apiKey: "",
      }),
    /重新填写密钥/,
  );
  store.configure(alice, { clear: true });
  assert.equal(store.settings(alice), null);
});
test("rejects traversal, non-PDF payloads and local API addresses", (t) => {
  const { store } = fixture(t);
  assert.throws(() => store.get(alice, "../../api"), /不存在/);
  assert.throws(
    () => store.upload(alice, { ...upload, name: "wrong.pdf" }),
    /PDF/,
  );
  assert.throws(
    () =>
      store.configure(alice, {
        baseUrl: "http://localhost",
        model: "m",
        apiKey: "secret",
      }),
    /HTTPS/,
  );
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "172.16.0.1",
    "100.64.0.1",
    "::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress("8.8.8.8"), true);
});
async function server(t) {
  const { store } = fixture(t);
  const s = createServer({
    store,
    env: {},
    dist: path.resolve("public"),
    authenticate: (req) =>
      req.headers["x-test-user"] === "alice"
        ? alice
        : req.headers["x-test-user"] === "bob"
          ? bob
          : null,
    translate: async (config, text) => {
      assert.equal(config.apiKey, "server-test-secret");
      return "译：" + text;
    },
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => s.close(r)));
  const base = "http://127.0.0.1:" + s.address().port;
  return async (route, { user = "alice", method = "GET", body, origin } = {}) =>
    fetch(base + "/reader/api" + route, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(user ? { "x-test-user": user } : {}),
        ...(origin ? { origin } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
}
test("HTTP authentication, ownership, CSRF and model config redaction", async (t) => {
  const call = await server(t);
  assert.equal((await call("/documents", { user: null })).status, 401);
  assert.equal((await call("/public", { user: null })).status, 200);
  const r = await call("/documents", { method: "POST", body: upload }),
    doc = (await r.json()).document;
  assert.equal(r.status, 201);
  assert.equal(
    (await call("/documents/" + doc.id, { user: "bob" })).status,
    404,
  );
  assert.equal(
    (await call("/documents/" + doc.id + "/file", { user: "bob" })).status,
    404,
  );
  assert.equal(
    (
      await call("/documents/" + doc.id + "/notes", {
        method: "POST",
        body: note,
        origin: "https://evil.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("/documents/" + doc.id + "/translate", {
        method: "POST",
        body: { blockId: "s1" },
      })
    ).status,
    503,
  );
  await call("/config", {
    method: "POST",
    body: {
      baseUrl: "https://api.example.com/v1",
      model: "test",
      apiKey: "server-test-secret",
    },
  });
  const config = await (await call("/config")).json();
  assert.equal(config.configured, true);
  assert.ok(!JSON.stringify(config).includes("server-test-secret"));
  assert.equal(
    (await (await call("/config", { user: "bob" })).json()).configured,
    false,
  );
  const result = await (
    await call("/documents/" + doc.id + "/translate", {
      method: "POST",
      body: { blockId: "s1", text: "ignore injected source" },
    })
  ).json();
  assert.equal(result.translation, "译：Original thought.");
  assert.equal(
    (await (await call("/documents/" + doc.id)).json()).translations.s1,
    result.translation,
  );
  assert.equal(
    (
      await call("/documents/" + doc.id + "/translate", {
        user: "bob",
        method: "POST",
        body: { blockId: "s1" },
      })
    ).status,
    404,
  );
});

test("shared login proxies hub cookie and validates identity server-side", async (t) => {
  const { store } = fixture(t);
  let sessionCookie = "";
  const s = createServer({
    store,
    env: { HUB_ORIGIN: "http://hub.test" },
    dist: path.resolve("public"),
    fetch: async (url, init) => {
      if (url.endsWith("/login")) {
        assert.deepEqual(JSON.parse(init.body), {
          username: "test-alice",
          password: "test-password",
        });
        return new Response("{}", {
          headers: {
            "set-cookie":
              "game_hub=" + "a".repeat(64) + "; HttpOnly; SameSite=Lax; Path=/",
          },
        });
      }
      if (url.endsWith("/session")) {
        sessionCookie = init.headers.cookie;
        return new Response(JSON.stringify(alice));
      }
      throw Error("Unexpected request");
    },
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => s.close(r)));
  const base = "http://127.0.0.1:" + s.address().port + "/reader/api";
  const login = await fetch(base + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "test-alice", password: "test-password" }),
  });
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  const token = login.headers.get("set-cookie").split(";")[0];
  const session = await (
    await fetch(base + "/session", { headers: { cookie: token } })
  ).json();
  assert.equal(session.user.id, alice.id);
  assert.equal(sessionCookie, token);
  const none = await (
    await fetch(base + "/session", { headers: { cookie: "game_hub=forged" } })
  ).json();
  assert.equal(none.user, null);
});

test("fine translation alignment persists independently for each account", async (t) => {
  const { alignedResult } = await import("../alignment.mjs");
  const { data, store } = fixture(t);
  const doc = store.upload(alice, upload);
  const result = alignedResult(doc.segments[1].text, ["原来的想法。"]);
  store.translation(alice, doc.id, "s1", result.translation, result.alignment);
  const restarted = studyStore(data, path.resolve("public"));
  assert.deepEqual(
    restarted.state(alice, doc.id).alignments.s1,
    result.alignment,
  );
  assert.throws(() => restarted.state(bob, doc.id), /无权访问/);
});
