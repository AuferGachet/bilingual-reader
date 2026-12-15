import { randomUUID } from "node:crypto";
import { fail } from "../../../store.mjs";
import { anchorFor } from "../../domain/anchors.js";
import { digest } from "../../domain/snapshot.js";
import { recordPurge, drainPurge } from "../purge.js";
import { modes } from "../../../src/experience/ai-presets.js";

const missing = () => fail(404, "记录不存在或不可用");
export const stale = () => fail(409, "材料、配置或目标已变化，请重新预览确认");
export function field(value, max = 10000, required = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    value.includes("\0") ||
    (required && !value.trim())
  )
    fail(400, "请检查输入及长度");
  return value;
}
export const hash = (value) => digest(JSON.stringify(value));
const tables = new Map([
  ["analysis", "analyses"],
  ["framework", "reflection_frameworks"],
]);
function unpack({ body, ...row }) {
  return { ...JSON.parse(body), ...row };
}
export function assistantFor({
  repo,
  get,
  run,
  all,
  operation,
  owner,
  connection,
}) {
  const note = (id) =>
    get(
      "SELECT id,title,revision,body FROM notes WHERE owner=? AND id=? AND deleted IS NULL",
      id,
    ) ?? missing();
  function catalog() {
    const { relations, relationTypes } = repo.graph();
    return {
      documents: all(
        "SELECT id,name FROM documents WHERE owner=? AND status='active'",
      ),
      notes: all(
        "SELECT id,title,revision,substr(body,1,60) sample FROM notes WHERE owner=? AND deleted IS NULL ORDER BY updated DESC",
      ),
      tags: all("SELECT id,name FROM note_tags WHERE owner=?"),
      links: all("SELECT note,tag FROM note_tag_links WHERE owner=?"),
      sources: all(
        "SELECT r.note,a.doc FROM note_references r JOIN study_anchors a USING(owner,id) WHERE r.owner=?",
      ),
      annotations: all(
        "SELECT a.id,s.doc,substr(json_extract(s.body,'$.quoteSnapshot'),1,55) sample FROM annotations a JOIN study_anchors s USING(owner,id) JOIN documents d ON d.owner=s.owner AND d.id=s.doc WHERE a.owner=? AND d.status='active'",
      ),
      relations,
      relationTypes,
      frameworks: list("framework"),
    };
  }
  function material(ref) {
    const kind = field(ref?.kind, 24),
      id = field(ref.id, 100, true);
    let label, text, revision, parseId, anchor, documentId;
    if (kind === "note") {
      const n = note(id);
      label = n.title || "未命名笔记";
      revision = n.revision;
      text = [
        n.title,
        n.body,
        ...all(
          "SELECT json_extract(a.body,'$.quoteSnapshot') quote,r.reflection FROM note_references r JOIN study_anchors a USING(owner,id) WHERE r.owner=? AND r.note=? ORDER BY r.ordinal",
          id,
        ).map((r) => "摘录：" + r.quote + "\n思考：" + r.reflection),
      ]
        .filter(Boolean)
        .join("\n");
    } else if (kind === "relation") {
      const g = repo.graph("", id),
        r = g.relations[0] ?? missing();
      const type = g.relationTypes.find((t) => t.id === r.typeId);
      label = type.name;
      revision = r.revision;
      text = [
        note(r.fromNoteId).title,
        r.direction === "both" ? "↔" : "→",
        note(r.toNoteId).title,
        label,
        r.explanation,
      ].join(" ");
    } else if (kind === "annotation") {
      const row =
        get("SELECT doc FROM study_anchors WHERE owner=? AND id=?", id) ??
        missing();
      const d = repo.doc(row.doc),
        a =
          get("SELECT revision FROM annotations WHERE owner=? AND id=?", id) ??
          missing();
      const raw = JSON.parse(
        get("SELECT body FROM study_anchors WHERE owner=? AND id=?", id).body,
      );
      if (raw.parseId !== d.activeParseId) stale();
      anchor = anchorFor(repo.version(d.id), raw);
      documentId = d.id;
      parseId = raw.parseId;
      revision = a.revision;
      label = d.name;
      text = [
        anchor.quoteSnapshot,
        ...all(
          "SELECT name FROM annotation_categories c JOIN annotation_category_links l ON c.owner=l.owner AND c.id=l.category WHERE c.owner=? AND annotation=?",
          id,
        ).map((c) => c.name),
      ].join("\n");
    } else {
      const d = repo.doc(id);
      label = d.name;
      revision = d.revision;
      parseId = d.activeParseId;
      documentId = id;
      if (kind === "document")
        text = repo
          .version(id)
          .segments.map((s) => s.text)
          .join("\n\n");
      else if (kind === "selection") {
        anchor = anchorFor(repo.version(id), ref);
        if (anchor.resolutionState !== "exact") stale();
        text = anchor.quoteSnapshot;
      } else if (kind === "translation") {
        text = repo
          .translations(id)
          .filter((t) => !t.stale && !t.range)
          .map(
            (t) =>
              t.segmentKey + " (" + t.targetLanguage + ") " + t.translation,
          )
          .join("\n");
      } else missing();
    }
    if (!text.trim()) fail(400, "材料无可用文本或有效译文");
    const meta = { kind, id, label, revision, parseId, documentId };
    return {
      ...meta,
      text,
      anchor,
      version: hash([meta, text, anchor?.ranges]),
    };
  }
  function locateQuote(source, quote, start) {
    if (source.kind !== "document") return;
    const parse = repo.version(source.id);
    if (parse.id !== source.parseId) stale();
    for (const segment of parse.segments) {
      if (start >= 0 && start + quote.length <= segment.text.length) {
        const ranges = [
          {
            segmentKey: segment.id,
            start,
            end: start + quote.length,
            exact: quote,
          },
        ];
        try {
          const anchor = anchorFor(parse, {
            parseId: parse.id,
            ranges,
            quoteSnapshot: quote,
          });
          if (anchor.resolutionState === "exact") return ranges;
        } catch (e) {
          if (e.status !== 400) throw e;
        }
        return;
      }
      start -= segment.text.length + 2;
    }
  }
  function list(kind) {
    const table = tables.get(kind) ?? missing();
    return all(
      "SELECT id,revision,body,created,updated FROM " +
        table +
        " WHERE owner=? ORDER BY updated DESC",
    ).map(unpack);
  }
  function asset(kind, id) {
    const table = tables.get(kind) ?? missing();
    return unpack(
      get(
        "SELECT id,revision,body,created,updated FROM " +
          table +
          " WHERE owner=? AND id=?",
        field(id, 100),
      ) ?? missing(),
    );
  }
  function write(kind, x, data) {
    const table = tables.get(kind) ?? missing();
    const op = operation("ai-" + kind, x.id ?? null, x);
    const result = connection.db
      .transaction(() => {
        let deleted = false;
        const result = op.commit(() => {
          const id = x.id ? field(x.id, 100) : randomUUID(),
            stamp = new Date().toISOString();
          if ((x.id ? asset(kind, id).revision : 0) !== x.revision) stale();
          if (x.action === "delete" && x.id) {
            run("DELETE FROM " + table + " WHERE owner=? AND id=?", id);
            deleted = true;
          } else {
            if (kind === "analysis" && (x.id || !data)) stale();
            if (kind === "framework") {
              if (!Object.hasOwn(modes, x.mode)) fail(400, "未知模式");
              data = {
                mode: x.mode,
                name: field(x.name, 120, true),
                archived: !!x.archived,
              };
              for (const k of [
                "description",
                "goal",
                "instructions",
                "steps",
                "outputStructure",
                "contextSuggestion",
              ])
                data[k] = field(x[k] ?? "", 5000, k === "instructions");
            }
            run(
              "INSERT INTO " +
                table +
                " VALUES(?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET body=excluded.body,updated=excluded.updated,revision=excluded.revision",
              id,
              x.revision + 1,
              JSON.stringify(data),
              stamp,
              stamp,
            );
          }
          return { id, revision: x.revision + 1 };
        });
        if (deleted) recordPurge(connection.db, owner, kind, result.id, op.op);
        return result;
      })
      .immediate();
    if (x.action === "delete") drainPurge(connection);
    return result;
  }
  function target(x) {
    if (!x) missing();
    const content = field(x.content, 100000, true);
    if (x.kind === "relation") {
      const a = note(field(x.fromNoteId, 100)),
        b = note(field(x.toNoteId, 100));
      const type =
        repo
          .graph()
          .relationTypes.find((t) => t.id === x.typeId && !t.archived) ??
        missing();
      if (a.id === b.id) fail(400, "请选择不同笔记");
      return {
        kind: x.kind,
        fromNoteId: a.id,
        toNoteId: b.id,
        typeId: type.id,
        content: field(content, 2000).trim(),
        label: [
          a.title || a.id,
          type.name,
          type.direction === "both" ? "↔" : "→",
          b.title || b.id,
        ].join(" "),
        versions: [a.revision, b.revision, type.revision],
      };
    }
    if (x.kind !== "note") missing();
    const n = x.id ? note(field(x.id, 100)) : null;
    return {
      kind: x.kind,
      attach: !!x.attach,
      id: n?.id,
      revision: n?.revision ?? 0,
      label: n ? n.title || n.id : "新笔记",
      title: n?.title ?? field(x.title ?? "", 500),
      content,
    };
  }
  // Use the original B6 receipt hash even after the preview ticket expires.
  function adoption(ticket) {
    return operation("ai-adopt", ticket, { ticket, operationId: ticket });
  }
  function adopt(ticket, preview, provenance) {
    return adoption(ticket).commit(() => {
      const t = target(preview);
      if (hash(t) !== hash(preview)) stale();
      const changes =
        t.kind === "note"
          ? {
              title: t.title,
              id: t.id,
              body: [t.id ? note(t.id).body : "", t.content]
                .filter(Boolean)
                .join("\n\n"),
            }
          : {
              fromNoteId: t.fromNoteId,
              toNoteId: t.toNoteId,
              typeId: t.typeId,
              explanation: t.content,
            };
      let result = repo.mutateStudy({
        ...changes,
        kind: t.kind,
        action: "save",
        revision: t.revision ?? 0,
        operationId: randomUUID(),
      });
      if (t.attach) {
        const attached = new Set();
        for (const source of provenance.sources.filter((s) => s.ranges)) {
          if (material(source).version !== source.version) stale();
          const k = hash([source.documentId, source.parseId, source.ranges]);
          if (attached.has(k)) continue;
          attached.add(k);
          result = repo.mutateStudy({
            ...result,
            operationId: randomUUID(),
            kind: "note",
            action: "append",
            source,
          });
        }
      }
      run(
        "INSERT INTO ai_provenance VALUES(?,?,?,?,?,?)",
        randomUUID(),
        t.kind === "note" ? result.id : null,
        t.kind === "relation" ? result.id : null,
        JSON.stringify({ ...provenance, content: t.content }),
        new Date().toISOString(),
      );
      return result;
    });
  }
  function task(id, status, scope, expires) {
    run(
      "INSERT INTO task_executions VALUES(?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET status=excluded.status",
      id,
      status,
      JSON.stringify(scope),
      expires,
    );
  }
  return {
    catalog,
    material,
    locateQuote,
    list,
    asset,
    write,
    target,
    adoptionReceipt: (ticket) => adoption(ticket).previous(),
    adopt,
    task,
    cleanup: () =>
      connection.db
        .prepare("DELETE FROM task_executions WHERE expires<=?")
        .run(Date.now()),
    provenance(id, kind) {
      if (kind !== "note" && kind !== "relation") fail(400, "无效的来源类型");
      if (kind === "note") note(id);
      else if (!repo.graph("", id).relations.length) missing();
      const sql =
        kind === "note"
          ? "SELECT body,created FROM ai_provenance WHERE owner=? AND note=? ORDER BY created DESC,rowid DESC"
          : "SELECT body,created FROM ai_provenance WHERE owner=? AND relation=? ORDER BY created DESC,rowid DESC";
      return all(sql, id).map(({ body, created }) => ({
        ...JSON.parse(body),
        adoptedAt: created,
      }));
    },
  };
}
