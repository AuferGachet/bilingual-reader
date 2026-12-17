import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { createServer } from "../server.mjs";
import { completion, probeModel, providerError } from "../model.mjs";

test("image probe requires the actual pixel sequence, distinguishes rejection from inconclusive responses", async () => {
  const read = async (_, [{ content }]) => {
    const png = Buffer.from(content[1].image_url.url.split(",")[1], "base64");
    const row = inflateSync(png.subarray(41, -16));
    const names = {
      ff0000: "red",
      "00b400": "green",
      "0000ff": "blue",
      ffff00: "yellow",
      "000000": "black",
      ffffff: "white",
    };
    return {
      content: Array.from(
        { length: 4 },
        (_, i) => names[row.toString("hex", 1 + i * 288, 4 + i * 288)],
      ).join(", "),
    };
  };
  const run = async (send) =>
    (await probeModel({}, "image", undefined, send)).result;
  assert.equal(await run(read), "verified");
  assert.equal(
    await run(async (...args) => ({ ...(await read(...args)), partial: true })),
    "uncertain",
  );
  assert.equal(await run(async () => ({ content: "OK" })), "uncertain");
  assert.equal(
    await run(async () => {
      throw providerError(400, '{"error":{"code":"unsupported_image_input"}}');
    }),
    "unsupported",
  );
  await assert.rejects(
    run(async () => {
      throw providerError(400, "{}");
    }),
    /拒绝/,
  );
});
test("timeouts and provider failures never echo confidential upstream data", async () => {
  for (const s of [401, 403, 404, 429, 500, 504])
    assert.doesNotMatch(
      providerError(s, '{"error":{"message":"secret"}}').message,
      /secret/,
    );
  for (const [name, status] of [
    ["TimeoutError", 504],
    ["AbortError", 499],
  ])
    await assert.rejects(
      completion({}, [], AbortSignal.abort(new DOMException("", name))),
      { status },
    );
});
test("confirmed probes bind credentials to account and endpoint without changing saved settings", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rrc-check-"));
  const a = "a".repeat(24),
    b = "b".repeat(24);
  const calls = [];
  const server = createServer({
    env: { DATA_DIR: dir },
    authenticate: (req) =>
      req.headers.actor ? { id: req.headers.actor } : null,
    probe: async (config, messages) => {
      calls.push({ config, messages });
      return { content: "private reply" };
    },
  });
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url =
    "http://127.0.0.1:" + server.address().port + "/reader/api/config";
  const cfg = {
    baseUrl: "https://example.org/v1",
    model: "test",
    apiKey: "secret",
  };
  const post = (body, actor = a, expected = actor, path = "/test") =>
    fetch(url + path, {
      method: "POST",
      headers: {
        actor,
        "x-reader-account": expected,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const probe = { ...cfg, kind: "text", confirm: true };
  assert.equal((await post(probe, "")).status, 401);
  assert.equal((await post(probe, b, a)).status, 401);
  assert.equal((await post({ ...probe, confirm: false })).status, 400);
  assert.equal((await post({ ...probe, messages: [] })).status, 400);
  assert.equal((await post(probe)).status, 200);
  const settings = async () =>
    (await fetch(url, { headers: { actor: a } })).json();
  assert.equal((await settings()).configured, false);
  assert.equal((await post(cfg, a, a, "")).status, 200);
  const saved = { ...probe, apiKey: "", model: "other" };
  assert.equal((await post(saved, b)).status, 400);
  assert.equal(
    (await post({ ...saved, baseUrl: "https://example.org/other" })).status,
    400,
  );
  const result = await (await post(saved)).json();
  assert.deepEqual(Object.keys(result).sort(), ["elapsedMs", "result"]);
  assert.equal(result.result, "connected");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].config.apiKey, "secret");
  assert.equal(calls[1].messages[0].content, "Reply OK");
  assert.equal((await settings()).model, "test");
});
