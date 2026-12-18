import { assistantService } from "./server/assistant.js";
import { readerRoute, readerError } from "./server/routes/reader.js";
import http from "node:http";
import { gzip } from "node:zlib";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { studyStore, fail } from "./store.mjs";
import { lookupMessages, lookupLimit } from "./src/quick-translation.js";
import { completion, modelTranslate, probeModel } from "./model.mjs";
const root = path.dirname(fileURLToPath(import.meta.url));
export function createServer(options = {}) {
  const env = options.env || process.env,
    dist = options.dist || path.join(root, "dist"),
    request = options.fetch || fetch,
    store =
      options.store ||
      studyStore(env.DATA_DIR || path.join(root, "data"), dist),
    translate = options.translate || modelTranslate,
    hub = env.HUB_ORIGIN || "http://127.0.0.1:3021";
  const rates = new Map();
  let inflight = 0;
  const assistant = options.reader
    ? assistantService(options.analysis, Number(env.AI_TTL_MS) || 1800000)
    : null;
  function rate(key, max = 100) {
    const now = Date.now();
    for (const [k, v] of rates) if (v.until < now) rates.delete(k);
    const v = rates.get(key) || { count: 0, until: now + 60000 };
    if (++v.count > max) fail(429, "操作较频繁，请稍后重试");
    rates.set(key, v);
  }
  async function identity(req) {
    if (options.authenticate) return options.authenticate(req);
    const cookie = (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => /^game_hub=[a-f0-9]{64}$/.test(x));
    if (!cookie) return null;
    try {
      const r = await request(hub + "/games/api/session", {
        headers: { cookie },
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) return null;
      const p = await r.json();
      if (!/^[a-f0-9]{24}$/.test(p.id) || typeof p.username !== "string")
        return null;
      return {
        id: p.id,
        username: p.username,
        name: p.name,
        avatarUrl: p.avatarUrl,
      };
    } catch {
      return null;
    }
  }
  async function body(req, limit = 65536) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) fail(413, "请求过大，请缩小文件或内容");
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      fail(400, "请求格式错误");
    }
  }
  return http.createServer(async (req, res) => {
    const json = (status, data) => {
      const payload = JSON.stringify(data);
      const headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      };
      // Compress large immutable text maps, never credentials or arbitrary echoes.
      if (
        status === 200 &&
        req.method === "GET" &&
        /^\/reader\/api\/v2\/documents\/[^/?]+$/.test(req.url) &&
        payload.length >= 16384
      ) {
        headers.Vary = "Accept-Encoding";
        if (
          req.headers["accept-encoding"]
            ?.split(",")
            .some((v) => v.trim().toLowerCase() === "gzip")
        ) {
          gzip(payload, { level: 3 }, (error, bytes) => {
            if (res.destroyed) return;
            if (!error) headers["Content-Encoding"] = "gzip";
            res.writeHead(status, headers);
            res.end(error ? payload : bytes);
          });
          return;
        }
      }
      res.writeHead(status, headers);
      res.end(payload);
    };
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      const url = new URL(req.url, "http://localhost"),
        route = url.pathname;
      if (route === "/reader/health") return json(200, { ok: true });
      if (route.startsWith("/reader/api/")) {
        if (
          !["GET", "HEAD"].includes(req.method) &&
          req.headers.origin &&
          new URL(req.headers.origin).host !== req.headers.host
        )
          fail(403, "请求来源无效");
        if (route === "/reader/api/login" && req.method === "POST") {
          rate(
            "login:" + (req.headers["x-real-ip"] || req.socket.remoteAddress),
            10,
          );
          const v = await body(req);
          if (
            typeof v.username !== "string" ||
            typeof v.password !== "string" ||
            v.username.length > 100 ||
            v.password.length > 500
          )
            fail(400, "请填写账号和密码");
          const r = await request(hub + "/games/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username: v.username,
              password: v.password,
            }),
            signal: AbortSignal.timeout(6000),
          });
          if (!r.ok)
            fail(
              r.status === 401 ? 401 : 400,
              "登录失败，请检查现有大厅账号及密码",
            );
          const cookies =
            r.headers.getSetCookie?.() ||
            [r.headers.get("set-cookie")].filter(Boolean);
          if (cookies.length) res.setHeader("Set-Cookie", cookies);
          return json(200, { ok: true });
        }
        if (route === "/reader/api/logout" && req.method === "POST") {
          const r = await request(hub + "/games/api/logout", {
            method: "POST",
            headers: {
              cookie: req.headers.cookie || "",
              "Content-Type": "application/json",
            },
            body: "{}",
            signal: AbortSignal.timeout(5000),
          });
          if (!r.ok) fail(502, "退出失败，请重试");
          const cookies =
            r.headers.getSetCookie?.() ||
            [r.headers.get("set-cookie")].filter(Boolean);
          if (cookies.length) res.setHeader("Set-Cookie", cookies);
          return json(200, { ok: true });
        }
        const user = await identity(req);
        if (route === "/reader/api/session" && req.method === "GET")
          return json(200, {
            user,
            ...(options.reader ? { isolatedReader: true } : {}),
          });
        // A shared login cookie may have changed in another tab.
        const expected = req.headers["x-reader-account"];
        if (expected && expected !== (user?.id ?? "anonymous"))
          fail(401, "账号已切换，请重新登录");
        if (route === "/reader/api/public" && req.method === "GET")
          return json(200, {
            documents: store.publicDocs().map(({ segments, ...d }) => ({
              ...d,
              public: true,
              segmentCount: segments.length,
            })),
          });
        if (route === "/reader/api/config" && req.method === "GET") {
          const c = user ? store.settings(user) : null;
          return json(200, {
            configured: !!c,
            baseUrl: c?.baseUrl || "",
            model: c?.model || "",
            hasKey: !!c?.apiKey,
          });
        }
        const match = route.match(
          /^\/reader\/api\/documents\/([a-zA-Z0-9-]+)(?:\/(file|notes|translate)(?:\/([a-zA-Z0-9-]+))?)?$/,
        );
        if (match && req.method === "GET") {
          const [, id, action] = match,
            doc = store.get(user, id);
          if (action === "file") {
            const { bytes } = store.file(user, id);
            res.writeHead(200, {
              "Content-Type":
                doc.type === "pdf"
                  ? "application/pdf"
                  : "text/plain; charset=utf-8",
              "Cache-Control": "private,no-store",
              "Content-Disposition": "inline",
            });
            return res.end(bytes);
          }
          if (!action) {
            const state = user
              ? store.state(user, id)
              : { notes: [], translations: {} };
            return json(200, {
              document: doc,
              notes: state.notes.filter((n) => !n.deletedAt),
              translations: state.translations,
              alignments: state.alignments || {},
            });
          }
        }
        if (!user) fail(401, "请先使用现有大厅账号登录");
        rate(user.id, 180);
        if (route === "/reader/api/lookup" && req.method === "POST") {
          if (expected !== user.id) fail(403, "请重新登录");
          const v = await body(req, 8192);
          if (
            v?.confirm !== true ||
            typeof v.text !== "string" ||
            !v.text.trim() ||
            v.text.length > lookupLimit ||
            !["zh-CN", "en"].includes(v.language)
          )
            fail(400, "请重新选择原文");
          const cfg = store.settings(user);
          if (!cfg || cfg.model !== v.model || cfg.baseUrl !== v.baseUrl)
            fail(409, "模型配置已变更，请重新开启滑词翻译");
          rate("lookup:" + user.id, 60);
          if (inflight >= 3) fail(429, "模型请求较多");
          const abort = new AbortController();
          res.once("close", () => abort.abort());
          inflight++;
          try {
            const result = await (options.lookup ?? completion)(
              cfg,
              lookupMessages(v.text, v.language),
              AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
            );
            if (
              result.partial ||
              !result.content?.trim() ||
              result.content.includes(cfg.apiKey)
            )
              fail(502, "模型响应无效，请重试。");
            return json(200, { translation: result.content.trim() });
          } finally {
            inflight--;
          }
        }
        if (route === "/reader/api/config/test" && req.method === "POST") {
          if (expected !== user.id) fail(403, "请重新登录");
          const v = await body(req);
          if (
            v?.confirm !== true ||
            !["image", "text"].includes(v.kind) ||
            Object.keys(v).some(
              (k) =>
                !["baseUrl", "model", "apiKey", "confirm", "kind"].includes(k),
            )
          )
            fail(400, "请确认测试配置。");
          rate("probe:" + user.id, 12);
          if (inflight >= 3) fail(429, "模型请求较多");
          const config = store.modelConfig(user, v);
          const abort = new AbortController();
          res.once("close", () => abort.abort());
          inflight++;
          try {
            return json(
              200,
              await probeModel(
                config,
                v.kind,
                AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
                options.probe,
              ),
            );
          } finally {
            inflight--;
          }
        }
        if (options.reader && route.startsWith("/reader/api/v2/")) {
          if (route.startsWith("/reader/api/v2/ai/")) {
            if (req.method !== "POST" || expected !== user.id)
              fail(403, "请重新登录");
            const action = route.split("/").at(-1);
            const payload = await body(req, 1024 * 1024);
            if (
              !payload ||
              typeof payload !== "object" ||
              "owner" in payload ||
              "ownerId" in payload
            )
              fail(400, "参数无效");
            const running = action === "run";
            if (running && inflight >= 3) fail(429, "模型请求较多");
            if (running) inflight++;
            try {
              return json(
                200,
                await assistant(
                  user.id,
                  options.reader(user.id),
                  () => store.settings(user),
                  action,
                  payload,
                ),
              );
            } finally {
              if (running) inflight--;
            }
          }
          return await readerRoute({
            repo: options.reader(user.id),
            example(id) {
              if (!["example-md", "example-pdf"].includes(id))
                fail(404, "示例不存在");
              const data = store.file(user, id);
              if (!data.doc?.public) fail(404, "示例不存在");
              return data;
            },
            path: route.slice("/reader/api/v2/".length),
            req,
            res,
            json,
            body,
            model: async (text, language, signal) => {
              const config = store.settings(user);
              if (!config) fail(503, "请先配置自己的模型");
              if (inflight >= 3) fail(429, "翻译请求较多");
              inflight++;
              try {
                return await translate(config, text, language, signal);
              } finally {
                inflight--;
              }
            },
          });
        }
        if (route === "/reader/api/config" && req.method === "POST") {
          store.configure(user, await body(req));
          return json(200, { ok: true });
        }
        if (route === "/reader/api/documents" && req.method === "GET")
          return json(200, { documents: store.list(user) });
        if (route === "/reader/api/documents" && req.method === "POST")
          return json(201, {
            document: store.upload(user, await body(req, 46 * 1024 * 1024)),
          });
        if (match) {
          const [, id, action, noteId] = match;
          store.get(user, id);
          if (action === "notes" && ["POST", "PUT"].includes(req.method)) {
            if ((req.method === "PUT") !== !!noteId) fail(400, "笔记地址无效");
            return json(200, {
              note: store.note(user, id, await body(req), noteId),
            });
          }
          if (action === "notes" && noteId && req.method === "DELETE") {
            store.removeNote(user, id, noteId);
            return json(200, { ok: true });
          }
          if (action === "translate" && req.method === "POST") {
            const c = store.settings(user);
            if (!c) fail(503, "请先配置自己的 API 地址、模型和密钥");
            if (inflight >= 3) fail(429, "翻译请求较多，请稍后重试");
            const v = await body(req),
              segment = store
                .get(user, id)
                .segments.find((s) => s.id === v.blockId);
            if (!segment) fail(400, "段落不存在");
            if (segment.text.length > 16000)
              fail(400, "该段文字过长，请分章导入");
            inflight++;
            try {
              const result = await translate(c, segment.text);
              const value =
                typeof result === "string"
                  ? { translation: result, alignment: [] }
                  : result;
              store.translation(
                user,
                id,
                segment.id,
                value.translation,
                value.alignment,
              );
              return json(200, value);
            } finally {
              inflight--;
            }
          }
        }
        fail(404, "接口不存在");
      }
      if (!["GET", "HEAD"].includes(req.method)) fail(405, "请求方法无效");
      if (route === "/" || route === "/reader") {
        res.writeHead(302, { Location: "/reader/" });
        return res.end();
      }
      if (!route.startsWith("/reader/")) fail(404, "页面不存在");
      const relative =
          decodeURIComponent(route.slice("/reader/".length)) || "index.html",
        file = path.resolve(dist, relative);
      if (!file.startsWith(path.resolve(dist) + path.sep))
        fail(404, "页面不存在");
      if (!(await stat(file)).isFile()) fail(404, "页面不存在");
      const types = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".pdf": "application/pdf",
        ".json": "application/json",
        ".md": "text/plain; charset=utf-8",
        ".wasm": "application/wasm",
      };
      res.setHeader(
        "Content-Type",
        types[path.extname(file)] || "application/octet-stream",
      );
      res.setHeader(
        "Cache-Control",
        relative.startsWith("assets/")
          ? "public,max-age=31536000,immutable"
          : "no-cache",
      );
      res.end(req.method === "HEAD" ? undefined : await readFile(file));
    } catch (e) {
      if (!res.headersSent && req.url.startsWith("/reader/api/v2/"))
        return json(...readerError(e));
      if (!res.headersSent)
        json(e.status || (e.code === "ENOENT" ? 404 : 500), {
          error: e.status
            ? e.message
            : e.code === "ENOENT"
              ? "文件不存在"
              : "服务暂不可用，请稍后重试",
        });
      else res.end();
    }
  });
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  createServer().listen(
    Number(process.env.PORT || 3031),
    process.env.HOST || "127.0.0.1",
    () =>
      console.log("Study reader listening on " + (process.env.PORT || 3031)),
  );
