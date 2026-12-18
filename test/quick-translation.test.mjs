import test from "node:test";
import assert from "node:assert/strict";
import { quickTranslation } from "../src/quick-translation.js";
import { createServer } from "../server.mjs";
test("lookup requires consent, caches only within document and language, discards late replies", async () => {
  let calls = 0,
    consent = false;
  const l = quickTranslation({
    settings: async () => ({ model: "test" }),
    authorize: () => consent,
    send: async () => String(++calls),
  });
  const signal = new AbortController().signal;
  const read = (lang = "zh-CN", s = signal) => l.read("word", lang, s);
  await l.enable(signal);
  assert.equal(await read(), undefined);
  consent = true;
  await l.enable(signal);
  assert.equal(await l.read("a".repeat(501), "en", signal), undefined);
  const stop = new AbortController();
  const late = read("zh-CN", stop.signal);
  stop.abort();
  await assert.rejects(late, { name: "AbortError" });
  assert.equal(await read(), "2");
  assert.equal(await read(), "2");
  assert.equal(await read("en"), "3");
  l.disable();
  assert.equal(await read(), undefined);
  await l.enable(signal);
  assert.equal(await read(), "4");
});
test("transient lookup binds saved provider and account and accepts only selected text", async (t) => {
  const id = "a".repeat(24);
  const cfg = { baseUrl: "https://example.org", model: "test" };
  let calls = 0;
  const server = createServer({
    authenticate: () => ({ id }),
    store: { settings: () => ({ ...cfg, apiKey: "synthetic" }) },
    lookup: async (c, m) => {
      calls++;
      assert.equal(m[1].content, "scale");
      assert.equal(m.length, 2);
      return { content: "尺度" };
    },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const post = (extra = {}, owner = id) =>
    fetch("http://127.0.0.1:" + server.address().port + "/reader/api/lookup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-reader-account": owner,
      },
      body: JSON.stringify({
        ...cfg,
        confirm: true,
        language: "zh-CN",
        text: "scale",
        ...extra,
      }),
    });
  assert.equal((await post({}, "b".repeat(24))).status, 401);
  assert.equal((await post({ confirm: false })).status, 400);
  assert.equal((await post({ baseUrl: "https://other.org" })).status, 409);
  assert.equal((await post({ model: "other" })).status, 409);
  assert.equal((await post({ text: "x".repeat(501) })).status, 400);
  const response = await post();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { translation: "尺度" });
  assert.equal(calls, 1);
});
