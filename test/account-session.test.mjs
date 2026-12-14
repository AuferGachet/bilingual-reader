import test from "node:test";
import assert from "node:assert/strict";
import { accountSession } from "../src/account-session.js";

test("401 clears A before B's failed open and fences late files, JSON and unauthorized responses", async () => {
  const pending = Promise.withResolvers(),
    file = Promise.withResolvers(),
    late = Promise.withResolvers();
  let view, signal;
  const session = accountSession(
    (user) => {
      view = { owner: user?.id };
    },
    async (url, opts) => {
      signal = opts.signal;
      if (url.endsWith("/old"))
        return { ok: true, json: () => pending.promise };
      if (url.endsWith("/file")) return file.promise;
      if (url.endsWith("/late")) return late.promise;
      return Response.json(
        { error: "failed" },
        { status: opts.headers["X-Reader-Account"] === "A" ? 401 : 404 },
      );
    },
  );
  session.reset({ id: "A" });
  view.content = "private";
  const old = ["/old", "/file", "/late"].map((path) =>
    session
      .api(path, {}, path === "/file")
      .then((value) => (view.content = value)),
  );
  await assert.rejects(session.api("/expired"), { status: 401 });
  assert.ok(signal.aborted);
  assert.deepEqual(view, { owner: undefined });
  session.reset({ id: "B" });
  await assert.rejects(session.api("/doc"), { status: 404 });
  pending.resolve({ private: true });
  file.resolve(new Response("private"));
  late.resolve(new Response(null, { status: 401 }));
  for (const request of old)
    await assert.rejects(request, { name: "AbortError" });
  assert.deepEqual(view, { owner: "B" });
});
