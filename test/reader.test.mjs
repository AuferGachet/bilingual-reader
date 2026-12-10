import test from "node:test";
import assert from "node:assert/strict";
import {
  markdownSegments,
  pdfSegments,
  mappedScroll,
} from "../src/segments.js";
import { createServer } from "../server.mjs";
test("Markdown preserves fenced code, tables and reference links as aligned blocks", () => {
  const s = markdownSegments(
    "# Title\n\n[a][ref]\n\n[ref]: https://example.com\n\n```js\nconst a = 1;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |",
  );
  assert.equal(s.length, 4);
  assert.match(s[1].html, /href="https:\/\/example.com"/);
  assert.equal(s[2].literal, true);
  assert.match(s[3].html, /<table>/);
});
test("PDF groups adjacent lines but separates heading and paragraph gaps", () => {
  const item = (str, y, h = 12) => ({
    str,
    height: h,
    transform: [h, 0, 0, h, 20, y],
  });
  const s = pdfSegments(
    [
      item("Title", 750, 24),
      item("First line", 710),
      item("second line", 696),
      item("Next paragraph", 660),
    ],
    1,
  );
  assert.equal(s.length, 3);
  assert.equal(s[1].text, "First line second line");
  assert.deepEqual(s[1].indices, [1, 2]);
});
test("scroll follows paragraph anchors instead of raw document percentage", () => {
  assert.equal(mappedScroll(150, [100, 200], [50, 350], 1000, 1200), 200);
  assert.equal(mappedScroll(1000, [100], [50], 1000, 1200), 1200);
  assert.equal(mappedScroll(0, [], [], 0, 100), 0);
});
async function server(t, options) {
  const s = createServer(options);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => s.close(r)));
  return "http://127.0.0.1:" + s.address().port;
}
test("unconfigured server advertises unavailable translation without leaking configuration", async (t) => {
  const url = await server(t, { env: { TRANSLATION_API_KEY: "secret" } });
  assert.equal(
    (await (await fetch(url + "/reader/api/config")).json()).configured,
    false,
  );
  assert.equal(
    (await fetch(url + "/reader/api/translate", { method: "POST" })).status,
    503,
  );
});
test("translation authenticates, validates, and forwards only document text to configured model", async (t) => {
  let calls = 0;
  const url = await server(t, {
    env: {
      TRANSLATION_BASE_URL: "https://example.invalid/v1",
      TRANSLATION_MODEL: "model",
      TRANSLATION_API_KEY: "test-key",
      READER_ACCESS_TOKEN: "test-access",
    },
    fetch: async (u, o) => {
      calls++;
      assert.equal(u, "https://example.invalid/v1/chat/completions");
      assert.equal(JSON.parse(o.body).messages[1].content, "Hello");
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "你好" } }] }),
      );
    },
  });
  const post = (body, token = "test-access") =>
    fetch(url + "/reader/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Reader-Token": token },
      body: JSON.stringify(body),
    });
  assert.equal((await post({ text: "Hello" }, "bad")).status, 401);
  assert.equal((await post({ text: "" })).status, 400);
  assert.equal((await post({ text: "x".repeat(16001) })).status, 400);
  assert.deepEqual(await (await post({ text: "Hello" })).json(), {
    translation: "你好",
  });
  assert.equal(calls, 1);
});
