import { digest } from "../domain/snapshot.js";
import { randomUUID } from "node:crypto";
import { fail } from "../../store.mjs";

export function readerError(error) {
  const status = error.status || (error.code === "SQLITE_BUSY" ? 503 : 500);
  return [
    status,
    {
      code:
        {
          400: "INVALID_INPUT",
          401: "UNAUTHENTICATED",
          403: "FORBIDDEN",
          404: "NOT_FOUND",
          409: "CONFLICT",
          413: "TOO_LARGE",
          429: "RATE_LIMIT",
          502: "MODEL_ERROR",
          503: "UNAVAILABLE",
        }[status] || "INTERNAL",
      error: error.status ? error.message : "操作失败，请稍后重试",
      requestId: randomUUID(),
    },
  ];
}

export async function readerRoute({
  repo,
  example,
  path,
  req,
  res,
  json,
  body,
  model,
}) {
  const parts = path.split("/");
  const [resource, id, action, key] = parts;
  const method = req.method;
  const ok = (data) => json(200, data);
  const read = async (limit) => {
    const value = await body(req, limit);
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      "ownerId" in value ||
      "owner" in value
    )
      fail(400, "请求参数无效");
    return value;
  };
  if (resource === "export" && method === "GET") return ok(repo.exportData());
  if (resource === "backup-status" && method === "GET")
    return ok(repo.backupStatus());
  if (resource === "trash" && method === "GET") return ok(repo.trash());
  if (resource === "impact" && method === "GET")
    return ok(repo.impact(id, action));
  if (resource === "lifecycle" && method === "POST")
    return ok(repo.lifecycle(await read()));
  if (resource === "preferences") {
    if (method === "GET") return ok(repo.preferences());
    if (method === "PUT") return ok(repo.savePreferences(await read()));
  }
  if (resource === "examples" && method === "POST" && parts.length === 2) {
    const { doc, bytes } = example(id);
    const { parseFile } = await import("../../src/versioned-reader.js");
    const pdfjs =
      doc.type === "pdf"
        ? await import("pdfjs-dist/legacy/build/pdf.mjs")
        : null;
    const snapshot = await parseFile(new Blob([bytes]), doc.name, pdfjs);
    repo.registerExample(id, doc.name, bytes, snapshot);
    return ok({ id });
  }
  if (resource === "relations") {
    if (method === "GET" && parts.length === 2 && id) {
      const edge = repo.graph("", id).relations[0];
      if (!edge) fail(404, "记录不存在");
      return ok(edge);
    }
    if (method === "GET" && parts.length === 1)
      return ok(
        repo.graph(
          new URL(req.url, "http://localhost").searchParams.get("after") ?? "",
        ),
      );
    if (
      (method === "POST" && parts.length === 1) ||
      (parts.length === 2 && id && ["PATCH", "DELETE"].includes(method))
    ) {
      const x = await read();
      return ok(
        repo.mutateStudy({
          ...x,
          id,
          kind: "relation",
          action: method === "DELETE" ? "delete" : "save",
        }),
      );
    }
  }
  if (resource === "notes" && parts.length <= 2) {
    if (method === "GET")
      return ok(
        repo.notePage(
          new URL(req.url, "http://localhost").searchParams.get("after") ?? "",
          id,
        ),
      );
    if (method === "POST" && id === "search")
      return ok(repo.search((await read()).query));
  }
  if (resource === "study") {
    if (
      method === "GET" &&
      parts.length <= 2 &&
      new URL(req.url, "http://localhost").searchParams.has("sidebar")
    )
      return ok(repo.sidebar(id, 12));
    if (method === "GET" && parts.length <= 2) return ok(repo.study(id));
    if (method === "POST" && parts.length === 1)
      return ok(repo.mutateStudy(await read(2 * 1024 * 1024)));
  }
  if (resource === "reading-positions" && parts.length === 2) {
    repo.doc(id);
    if (method === "GET") return ok(repo.position(id));
    if (method === "PUT") return ok(repo.savePosition(id, await read()));
  }
  if (resource === "documents") {
    if (parts.length === 1) {
      if (method === "GET") return ok({ documents: repo.list() });
      if (method === "POST")
        return json(201, repo.upload(await read(64 * 1024 * 1024)));
    }
    if (parts.length === 2 && method === "GET") {
      const document = repo.doc(id);
      if (id.startsWith("example-")) {
        const { doc, bytes } = example(id);
        if (digest(bytes) !== document.sha256) fail(409, "示例版本已变化");
        document.public = true;
        document.defaults = doc.segments;
      }
      return ok({
        document,
        parse: repo.version(id),
        translations: repo.translations(id),
        position: repo.position(id),
        staleKeys: repo.staleKeys(id),
      });
    }
    if (parts.length === 3 && action === "file" && method === "GET") {
      const data = id.startsWith("example-")
        ? example(id).bytes
        : repo.file(id);
      if (digest(data) !== repo.doc(id).sha256) fail(409, "原件版本不符");
      res.writeHead(200, {
        "Content-Type":
          repo.doc(id).type === "pdf"
            ? "application/pdf"
            : "text/plain; charset=utf-8",
        "Cache-Control": "private,no-store",
        "Content-Disposition": "attachment",
      });
      return res.end(data);
    }
    if (action === "parse-versions") {
      if (parts.length === 4 && method === "GET")
        return ok({
          parse: repo.version(id, key),
          translations: repo.translations(id, key),
        });
      if (parts.length === 3 && method === "POST")
        return json(201, repo.reparse(id, await read(32 * 1024 * 1024)));
    }
    if (action === "anchors" && parts.length <= 4) {
      repo.doc(id);
      if (method === "GET") return ok(repo.anchors(id, key));
      if (parts.length === 3 && method === "POST")
        return json(201, repo.saveAnchor(id, await read()));
      if (parts.length === 4 && method === "PATCH")
        return ok(repo.saveAnchor(id, await read(), key));
    }
    if (action === "translations" && parts.length === 3) {
      if (method === "GET") return ok(repo.translations(id));
      if (method === "POST") {
        const abort = new AbortController();
        res.once("close", () => abort.abort());
        const v = await read(1024 * 1024);
        for (const k of ["parseId", "segmentKey", "sourceHash"])
          if (typeof v[k] !== "string") fail(400, "缺少翻译来源");
        return ok(await repo.translate(id, v, model, abort.signal));
      }
    }
  }
  fail(404, "接口不存在");
}
