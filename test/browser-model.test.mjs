import test from "node:test";
import assert from "node:assert/strict";
import {
  browserCompletion,
  directInfo,
  setDirect,
  resetDirect,
} from "../src/browser-model.js";
test("direct key is confined to the OpenAI request, never reused after account change", async (t) => {
  const key = "sk-dummy-secret";
  const client = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.Authorization, "Bearer " + key);
    assert.equal(JSON.parse(init.body).store, false);
    assert.ok(!init.body.includes(key));
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  });
  resetDirect("a");
  setDirect("fixture", key);
  assert.ok(!JSON.stringify(directInfo()).includes(key));
  const run = () =>
    browserCompletion("fixture", [], new AbortController().signal);
  assert.equal((await run()).content, "ok");
  resetDirect("b");
  await assert.rejects(run());
  resetDirect("a");
  await assert.rejects(run());
  assert.equal(client.mock.callCount(), 1);
});
test("direct connection aborts on reset and never retries rejected credentials", async (t) => {
  resetDirect("a");
  setDirect("fixture", "sk-synthetic");
  const client = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { message: "sensitive" } }, { status: 401 }),
  );
  const run = () =>
    browserCompletion("fixture", [], new AbortController().signal);
  await assert.rejects(
    run(),
    (e) => e.status === 502 && !e.message.includes("sensitive"),
  );
  assert.equal(client.mock.callCount(), 1);
  client.mock.mockImplementation(
    async (_, init) =>
      new Promise((_, reject) =>
        init.signal.addEventListener("abort", () => reject(init.signal.reason)),
      ),
  );
  const late = run();
  resetDirect("b");
  await assert.rejects(late, { name: "AbortError" });
});
