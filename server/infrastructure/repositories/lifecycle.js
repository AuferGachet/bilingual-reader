import { randomUUID } from "node:crypto";
import { backupStatus } from "../backup.js";
import { fail } from "../../../store.mjs";
import { accountDefaults, validPreferences } from "../../../src/preferences.js";
import { drainPurge, recordPurge } from "../purge.js";
import { digest } from "../../domain/snapshot.js";
const invalid = () => fail(400, "请核对操作及确认范围");
const conflict = () => fail(409, "版本或影响范围已变化，请刷新后重新确认");
const now = () => new Date().toISOString();
export function lifecycleFor({
  knowledge,
  connection,
  owner,
  operation,
  get,
  all,
  run,
  file,
}) {
  const { db } = connection;
  function preferences() {
    const row = get("SELECT body,revision FROM preferences WHERE owner=?");
    return row
      ? { values: JSON.parse(row.body), revision: row.revision }
      : { values: structuredClone(accountDefaults), revision: 0 };
  }
  function savePreferences(x) {
    return operation("preferences", "settings", x).commit(() => {
      if (preferences().revision !== x.revision) conflict();
      if (!validPreferences(x.values)) invalid();
      run(
        "INSERT INTO preferences VALUES(?,?,?,?) ON CONFLICT(owner) DO UPDATE SET body=excluded.body,revision=excluded.revision,updated=excluded.updated",
        JSON.stringify(x.values),
        x.revision + 1,
        now(),
      );
      return { id: "settings", revision: x.revision + 1 };
    });
  }
  function impact(kind, id) {
    if (typeof id !== "string" || !["note", "document"].includes(kind))
      invalid();
    if (kind === "note") {
      const n = get(
        "SELECT title,substr(body,1,60) AS sample,revision,deleted FROM notes WHERE owner=? AND id=?",
        id,
      );
      if (!n) fail(404, "记录不存在");
      const tags = all(
        "SELECT t.id,t.name FROM note_tags t JOIN note_tag_links l USING(owner) WHERE t.owner=? AND l.tag=t.id AND l.note=? ORDER BY t.id",
        id,
      );
      const rows = all(
        "SELECT body FROM study_anchors JOIN note_references USING(owner,id) WHERE owner=? AND note=? ORDER BY ordinal",
        id,
      );
      return {
        kind,
        id,
        name:
          n.title ||
          n.sample ||
          JSON.parse(rows[0].body).quoteSnapshot.slice(0, 60),
        revision: n.revision,
        deleted: n.deleted,
        tags,
        relations: knowledge.incident(id),
        references: rows.length,
      };
    }
    if (id.startsWith("example-")) fail(403, "公开原件不可删除");
    const d = get(
      "SELECT name,revision,trashed AS deleted,bytes FROM documents WHERE owner=? AND id=?",
      id,
    );
    if (!d) fail(404, "文档不存在");
    const count = (table) =>
      get("SELECT count(*) AS n FROM " + table + " WHERE owner=? AND doc=?", id)
        .n;
    const related = (table) =>
      count(table + " JOIN study_anchors USING(owner,id)");
    return {
      kind,
      id,
      ...d,
      references: related("note_references"),
      annotations: related("annotations"),
      translations: count("translations"),
      anchors: count("anchors"),
      positions: count("reading_positions"),
    };
  }
  function trash() {
    return [
      ...all(
        "SELECT id FROM documents WHERE owner=? AND trashed IS NOT NULL",
      ).map((r) => describe("document", r.id)),
      ...all("SELECT id FROM notes WHERE owner=? AND deleted IS NOT NULL").map(
        (r) => describe("note", r.id),
      ),
    ].sort((a, b) => b.deleted.localeCompare(a.deleted));
  }
  function lifecycle(x) {
    const { action } = x;
    const batch = x.items !== undefined;
    const items = batch ? x.items : [x];
    if (
      !Array.isArray(items) ||
      !items.length ||
      items.some((r) => !r || typeof r.id !== "string") ||
      new Set(items.map((r) => r.kind + ":" + r.id)).size !== items.length ||
      (batch && !["restore", "purge"].includes(action))
    )
      invalid();
    const op = operation("lifecycle", batch ? "batch" : x.id, x);
    const result = connection.db
      .transaction(() => {
        const prior = op.previous();
        if (prior) return prior;
        const receipt = op.commit(() => {
          // Check the entire selection before deleting anything. Purging a note
          // can itself change the impact count of a selected document.
          for (const { kind, id, revision, impactHash } of items) {
            const item = impact(kind, id);
            if (item.revision !== revision) conflict();
            if (action === "purge") {
              if (!item.deleted || x.confirm !== true) invalid();
              if (impactHash !== digest(JSON.stringify(item))) conflict();
            } else if (action === "unlinkTag") {
              if (
                kind !== "note" ||
                !item.deleted ||
                !item.tags.some((t) => t.id === x.tag)
              )
                invalid();
            } else if (
              !["trash", "restore"].includes(action) ||
              !!item.deleted !== (action === "restore")
            )
              invalid();
          }
          for (const { kind, id } of items) {
            if (action === "purge") continue;
            else if (action === "unlinkTag") {
              run(
                "DELETE FROM note_tag_links WHERE owner=? AND note=? AND tag=?",
                id,
                x.tag,
              );
              db.prepare(
                "UPDATE notes SET revision=revision+1,updated=? WHERE owner=? AND id=?",
              ).run(now(), owner, id);
            } else {
              const stamp = now(),
                deleted = action === "restore" ? null : stamp;
              if (kind === "document") {
                if (!deleted) file(id, true);
                db.prepare(
                  "UPDATE documents SET status=?,trashed=?,updated=?,revision=revision+1 WHERE owner=? AND id=?",
                ).run(
                  deleted ? "unavailable" : "active",
                  deleted,
                  stamp,
                  owner,
                  id,
                );
              } else
                db.prepare(
                  "UPDATE notes SET deleted=?,updated=?,revision=revision+1 WHERE owner=? AND id=?",
                ).run(deleted, stamp, owner, id);
            }
          }
          return batch
            ? { id: "batch", revision: items.length }
            : { id: x.id, revision: x.revision + 1 };
        });
        if (action === "purge")
          for (const { kind, id } of items)
            recordPurge(db, owner, kind, id, x.operationId);
        if (action === "unlinkTag")
          recordPurge(db, owner, "noteTag", randomUUID(), x.operationId, {
            parent: x.id,
            label: x.tag,
          });
        return receipt;
      })
      .immediate();
    if (action === "purge" || action === "unlinkTag") {
      try {
        drainPurge(connection);
      } catch {
        fail(503, "删除已提交，原件清理或删除日志待重试");
      }
    }
    return result;
  }
  function describe(kind, id) {
    const item = impact(kind, id);
    return { ...item, impactHash: digest(JSON.stringify(item)) };
  }
  function exportData() {
    return connection.db.transaction(() => {
      const notes = all(
        "SELECT id,title,body,favorite,created,updated,revision FROM notes WHERE owner=? AND deleted IS NULL ORDER BY id",
      );
      for (const n of notes) {
        n.tags = all(
          "SELECT tag FROM note_tag_links WHERE owner=? AND note=?",
          n.id,
        ).map((r) => r.tag);
        n.references = all(
          "SELECT r.id,r.source,r.reflection,r.ordinal,r.revision,r.created,r.updated,s.doc,s.body,d.status FROM note_references r JOIN study_anchors s USING(owner,id) LEFT JOIN documents d ON d.owner=s.owner AND d.id=s.doc WHERE r.owner=? AND r.note=? ORDER BY r.ordinal",
          n.id,
        ).map(({ body, status, ...r }) => {
          const a = JSON.parse(body);
          return {
            ...r,
            status: status ?? "deleted",
            quote: a.quoteSnapshot,
            ...(status === "active" ? { anchor: a } : {}),
          };
        });
      }
      const documents = all(
        "SELECT id,name,bytes,format,sha256,active,revision,created,updated FROM documents WHERE owner=? AND status='active' ORDER BY id",
      );
      for (const d of documents) {
        d.versions = all(
          "SELECT id,metadata,created FROM parse_versions WHERE owner=? AND doc=?",
          d.id,
        ).map((v) => ({ ...v, metadata: JSON.parse(v.metadata) }));
        d.translations = all(
          "SELECT body FROM translations WHERE owner=? AND doc=?",
          d.id,
        ).map((r) => JSON.parse(r.body));
        d.positions = all(
          "SELECT body FROM reading_positions WHERE owner=? AND doc=?",
          d.id,
        ).map((r) => JSON.parse(r.body));
        d.bookmarks = all(
          "SELECT id,body,revision FROM anchors WHERE owner=? AND doc=?",
          d.id,
        ).map((r) => ({ ...r, body: JSON.parse(r.body) }));
        d.annotations = all(
          "SELECT a.id,style,color,a.revision,a.created,a.updated,s.body FROM annotations a JOIN study_anchors s USING(owner,id) WHERE a.owner=? AND s.doc=?",
          d.id,
        ).map(({ body, ...a }) => ({
          ...a,
          anchor: JSON.parse(body),
          categories: all(
            "SELECT category FROM annotation_category_links WHERE owner=? AND annotation=?",
            a.id,
          ).map((r) => r.category),
        }));
      }
      const data = {
        analyses: all(
          "SELECT id,revision,body,created,updated FROM analyses WHERE owner=?",
        ),
        frameworks: all(
          "SELECT id,revision,body,created,updated FROM reflection_frameworks WHERE owner=?",
        ),
        provenance: all(
          "SELECT id,note,relation,body,created FROM ai_provenance WHERE owner=? AND (note IS NULL OR EXISTS(SELECT 1 FROM notes WHERE notes.owner=ai_provenance.owner AND notes.id=note AND deleted IS NULL))",
        ),
        ...knowledge.graph(),
        documents,
        notes,
        tags: all(
          "SELECT id,name,color,revision,created,updated FROM note_tags WHERE owner=?",
        ),
        categories: all(
          "SELECT id,name,description,color,defaultStyle,archived,revision,created,updated FROM annotation_categories WHERE owner=?",
        ),
        preferences: preferences(),
      };
      const manifest = {
        format: "rrc-json-1",
        created: now(),
        relations: data.relations.length,
        notes: notes.length,
        documents: documents.length,
        references: notes.reduce((n, v) => n + v.references.length, 0),
        annotations: documents.reduce((n, v) => n + v.annotations.length, 0),
        sha256: digest(JSON.stringify(data)),
      };
      return { manifest, data };
    })();
  }
  return {
    backupStatus: () => backupStatus(db),
    exportData,
    preferences,
    savePreferences,
    lifecycle,
    impact: describe,
    trash,
  };
}
