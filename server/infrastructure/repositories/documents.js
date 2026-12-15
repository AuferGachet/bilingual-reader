import { assistantFor } from "./assistant.js";
import { knowledgeFor } from "./knowledge.js";
import { lifecycleFor } from "./lifecycle.js";
import { drainPurge } from "../purge.js";
import { studyFor } from "./study.js";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fail } from "../../../store.mjs";
import { anchorFor, positionFor, resolveAnchor } from "../../domain/anchors.js";
import { digest, validateSnapshot } from "../../domain/snapshot.js";
import { translationsFor } from "./translations.js";

const now = () => new Date().toISOString();
const missing = () => fail(404, "文档或来源不存在");
const stale = () => fail(409, "版本已变化，请重新打开");
const json = JSON.stringify;
const documentFields =
  "id,name,format AS type,bytes,sha256,active AS activeParseId,revision,status,created,updated";
export function documentRepository(connection) {
  const { db, directory } = connection;
  drainPurge(connection);
  const statements = new Map();
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    return statements.get(query);
  }
  const addSegment = sql("INSERT INTO text_segments VALUES (?,?,?,?,?,?,?)");
  const staging = join(directory, "staging");
  mkdirSync(staging, { recursive: true, mode: 0o700 });
  return function forOwner(owner) {
    if (typeof owner !== "string" || !/^[a-f0-9]{24}$/.test(owner))
      fail(401, "需要登录");
    const home = join(directory, owner);
    const get = (query, ...args) => sql(query).get(owner, ...args);
    const all = (query, ...args) => sql(query).all(owner, ...args);
    const run = (query, ...args) => sql(query).run(owner, ...args);
    const transaction = (fn) => db.transaction(fn).immediate();
    function doc(id, allowInactive = false) {
      const d = get(
        "SELECT " + documentFields + " FROM documents WHERE owner=? AND id=?",
        id,
      );
      if (!d || (!allowInactive && d.status !== "active")) missing();
      return d;
    }
    function active(id, parseId) {
      const d = doc(id);
      if (d.activeParseId !== parseId) stale();
      return d;
    }
    function file(id, allowTrashed = false) {
      const d = doc(id, allowTrashed);
      const bytes = readFileSync(join(home, d.id + ".bin"));
      if (digest(bytes) !== d.sha256) fail(409, "原件校验失败");
      return bytes;
    }
    function version(id, parseId) {
      const d = doc(id);
      parseId ??= d.activeParseId;
      const row = get(
        "SELECT metadata,created FROM parse_versions WHERE owner=? AND doc=? AND id=?",
        id,
        parseId,
      );
      if (!row) missing();
      const segments = all(
        "SELECT body FROM text_segments WHERE owner=? AND doc=? AND parse=? ORDER BY ordinal",
        id,
        parseId,
      ).map((r) => JSON.parse(r.body));
      return {
        ...JSON.parse(row.metadata),
        id: parseId,
        documentId: id,
        created: row.created,
        segments,
      };
    }
    function operation(kind, id, input) {
      const { operationId: op, ...payload } = input;
      if (typeof op !== "string" || !/^[-a-zA-Z0-9_]{1,100}$/.test(op))
        fail(400, "需要 operationId");
      const hash = digest(json([kind, id, payload]));
      function previous() {
        const rec = get(
          "SELECT * FROM mutation_receipts WHERE owner_id=? AND operation_id=?",
          op,
        );
        const task = get(
          "SELECT digest FROM translation_tasks WHERE owner=? AND operation=?",
          op,
        );
        if (
          (rec && rec.payload_hash !== hash) ||
          (task && task.digest !== hash)
        )
          fail(409, "operationId 已用于其他内容");
        return rec && { id: rec.result_id, revision: rec.result_revision };
      }
      function commit(fn) {
        return transaction(() => {
          const prior = previous();
          if (prior) return prior;
          const result = fn();
          run(
            "INSERT INTO mutation_receipts VALUES(?,?,?,?,?,?)",
            op,
            hash,
            result.id,
            result.revision,
            now(),
          );
          return result;
        });
      }
      return { op, hash, previous, commit };
    }
    function publish(id, parse, validated) {
      run(
        "INSERT INTO parse_versions VALUES(?,?,?,?,?)",
        id,
        parse,
        validated.metadata,
        now(),
      );
      validated.rows.forEach((s, i) =>
        addSegment.run(owner, id, parse, s.id, i, json(s), s.sourceHash),
      );
    }
    function registerExample(id, name, bytes, snapshot) {
      const format = id === "example-md" ? "md" : "pdf";
      const valid = validateSnapshot(bytes, format, snapshot);
      return transaction(() => {
        const prior = get(
          "SELECT sha256 FROM documents WHERE owner=? AND id=?",
          id,
        );
        if (prior) {
          if (prior.sha256 !== snapshot.sha256)
            fail(409, "公开示例版本已更新，旧来源保留");
          return;
        }
        const stamp = now();
        run(
          "INSERT INTO documents(owner,id,name,format,bytes,sha256,active,revision,created,updated) VALUES(?,?,?,?,?,?,?,1,?,?)",
          id,
          name,
          format,
          bytes.length,
          snapshot.sha256,
          snapshot.snapshotHash,
          stamp,
          stamp,
        );
        publish(id, snapshot.snapshotHash, valid);
      });
    }
    function upload(input) {
      const { name, content, snapshot } = input;
      const op = operation("upload", null, input),
        prior = op.previous();
      if (prior) return prior;
      if (
        typeof name !== "string" ||
        name.length > 240 ||
        !/^([^/\\\0]+)\.(pdf|md|markdown|txt)$/i.test(name) ||
        typeof content !== "string" ||
        content.length > 42 * 1024 * 1024
      )
        fail(400, "文件格式错误");
      const bytes = Buffer.from(content, "base64");
      if (
        !bytes.length ||
        bytes.length > 30 * 1024 * 1024 ||
        bytes.toString("base64") !== content
      )
        fail(400, "文件大小或编码无效");
      const format = /\.pdf$/i.test(name)
        ? "pdf"
        : /\.txt$/i.test(name)
          ? "txt"
          : "md";
      const validated = validateSnapshot(bytes, format, snapshot);
      function checkQuota() {
        const quota = get(
          "SELECT count(*) AS n,coalesce(sum(bytes),0) AS size FROM documents WHERE owner=? AND id NOT LIKE 'example-%'",
        );
        if (quota.n >= 100 || quota.size + bytes.length > 300 * 1024 * 1024)
          fail(413, "文档库容量不足");
      }
      checkQuota();
      const id = randomUUID(),
        parse = randomUUID(),
        tmp = join(staging, id + ".part");
      mkdirSync(home, { recursive: true, mode: 0o700 });
      writeFileSync(tmp, bytes, { mode: 0o600, flag: "wx", flush: true });
      renameSync(tmp, join(home, id + ".bin"));
      // An interrupted commit can leave only an unreferenced file, never a visible
      // document without its original. Do not unlink files while a writer is active.
      return op.commit(() => {
        checkQuota();
        const stamp = now();
        run(
          "INSERT INTO documents(owner,id,name,format,bytes,sha256,active,revision,created,updated) VALUES(?,?,?,?,?,?,?,1,?,?)",
          id,
          name,
          format,
          bytes.length,
          snapshot.sha256,
          parse,
          stamp,
          stamp,
        );
        publish(id, parse, validated);
        return { id, revision: 1 };
      });
    }
    function reparse(id, input) {
      if (id.startsWith("example-")) fail(400, "公开原件只读");
      const op = operation("parse", id, input),
        prior = op.previous();
      if (prior) return prior;
      if (!Number.isSafeInteger(input.revision)) fail(400, "需要文档版本");
      const d = active(id, input.parseId);
      const validated = validateSnapshot(file(id), d.type, input.snapshot);
      return op.commit(() => {
        const parse = randomUUID();
        if (
          !sql(
            "UPDATE documents SET active=?,revision=revision+1,updated=? WHERE owner=? AND id=? AND active=? AND revision=? AND status='active'",
          ).run(parse, now(), owner, id, input.parseId, input.revision).changes
        )
          stale();
        publish(id, parse, validated);
        return { id: parse, revision: d.revision + 1 };
      });
    }
    function saveAnchor(id, input, anchorId) {
      return operation("anchor", [id, anchorId], input).commit(() => {
        active(id, input.parseId);
        const anchor = anchorFor(version(id), input);
        if (!anchorId) {
          const key = randomUUID();
          run(
            "INSERT INTO anchors VALUES(?,?,?,?,?,1,?)",
            id,
            key,
            input.parseId,
            json(anchor),
            now(),
          );
          return { id: key, revision: 1 };
        }
        const old = get(
          "SELECT * FROM anchors WHERE owner=? AND doc=? AND id=?",
          id,
          anchorId,
        );
        if (!old) missing();
        if (
          input.confirm !== true ||
          anchor.resolutionState !== "exact" ||
          anchor.quoteSnapshot !== JSON.parse(old.body).quoteSnapshot
        )
          fail(400, "修复需确认相同摘录及精确范围");
        if (old.revision !== input.revision) stale();
        run(
          "INSERT INTO anchor_repairs VALUES(?,?,?,?,?,?,?,?)",
          id,
          anchorId,
          old.revision,
          old.body,
          json(anchor),
          "confirmed",
          now(),
        );
        sql(
          "UPDATE anchors SET parse=?,body=?,revision=revision+1,updated=? WHERE owner=? AND doc=? AND id=?",
        ).run(input.parseId, json(anchor), now(), owner, id, anchorId);
        return { id: anchorId, revision: old.revision + 1 };
      });
    }
    function anchors(id, anchorId) {
      const d = doc(id, true);
      const parse = d.status === "active" ? version(id) : null;
      const rows = anchorId
        ? [
            get(
              "SELECT * FROM anchors WHERE owner=? AND doc=? AND id=?",
              id,
              anchorId,
            ) ?? missing(),
          ]
        : all(
            "SELECT * FROM anchors WHERE owner=? AND doc=? ORDER BY updated DESC LIMIT 100",
            id,
          );
      return rows.map((row) => {
        const a = JSON.parse(row.body);
        return {
          id: row.id,
          revision: row.revision,
          anchor: a,
          target: resolveAnchor(a, parse, d.status),
        };
      });
    }
    function savePosition(id, input) {
      if (input.intent !== "reading") fail(400, "预览不保存阅读位置");
      return operation("position", id, input).commit(() => {
        active(id, input.parseId);
        const anchor = positionFor(version(id), input);
        const old = get(
          "SELECT revision FROM reading_positions WHERE owner=? AND doc=?",
          id,
        );
        if ((old?.revision ?? 0) !== input.revision) stale();
        const revision = input.revision + 1;
        run(
          "INSERT INTO reading_positions VALUES (?,?,?,?,?,?) ON CONFLICT(owner,doc) DO UPDATE SET parse=excluded.parse,body=excluded.body,revision=excluded.revision,updated=excluded.updated",
          id,
          input.parseId,
          json(anchor),
          revision,
          now(),
        );
        return { id, revision };
      });
    }
    function position(id) {
      const d = doc(id, true);
      const row = get(
        "SELECT * FROM reading_positions WHERE owner=? AND doc=?",
        id,
      );
      if (!row) return null;
      const anchor = JSON.parse(row.body);
      const parse = d.status === "active" ? version(id) : null;
      return {
        revision: row.revision,
        anchor,
        target: resolveAnchor(anchor, parse, d.status),
      };
    }
    const knowledge = knowledgeFor({ get, all, run });
    const repo = {
      doc,
      file: (id) => file(id),
      ...lifecycleFor({
        knowledge,
        connection,
        owner,
        operation,
        get,
        all,
        run,
        file,
      }),
      upload,
      registerExample,
      reparse,
      version,
      saveAnchor,
      anchors,
      savePosition,
      position,
      list: () =>
        all(
          "SELECT " +
            documentFields +
            ",(SELECT count(*) FROM text_segments WHERE owner=documents.owner AND doc=documents.id AND parse=documents.active) AS segmentCount FROM documents WHERE owner=? AND status='active' AND id NOT LIKE 'example-%' ORDER BY updated DESC LIMIT 100",
        ),
      ...studyFor({
        knowledge,
        connection,
        owner,
        get,
        all,
        run,
        operation,
        doc,
        version,
        active,
        update(table, fields, ...args) {
          const id = args.pop();
          sql(
            "UPDATE " + table + " SET " + fields + " WHERE owner=? AND id=?",
          ).run(...args, owner, id);
        },
        bumpLinks(table, field, links, label, id) {
          run(
            "UPDATE " +
              table +
              " SET revision=revision+1 WHERE owner=? AND id IN (SELECT " +
              field +
              " FROM " +
              links +
              " WHERE owner=? AND " +
              label +
              "=?)",
            owner,
            id,
          );
        },
      }),
      ...translationsFor({
        get,
        all,
        run,
        transaction,
        active,
        doc,
        operation,
      }),
    };
    repo.assistant = assistantFor({
      repo,
      get,
      all,
      run,
      operation,
      owner,
      connection,
    });
    return repo;
  };
}
