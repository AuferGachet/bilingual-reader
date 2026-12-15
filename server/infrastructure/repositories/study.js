import { digest } from "../../domain/snapshot.js";
import { recordPurge, drainPurge } from "../purge.js";
import { randomUUID } from "node:crypto";
import { fail } from "../../../store.mjs";
import { anchorFor, resolveAnchor } from "../../domain/anchors.js";
import { styles } from "../../../src/mark-styles.js";

const now = () => new Date().toISOString();
const invalid = (msg = "学习记录参数无效") => fail(400, msg);
function text(value, max = 200000) {
  if (typeof value !== "string" || value.length > max || value.includes("\0"))
    invalid();
  return value;
}
function color(value) {
  if (!/^#[a-f0-9]{6}$/i.test(text(value, 7))) invalid();
  return value;
}
function style(value) {
  if (!Object.hasOwn(styles, text(value, 20))) invalid();
  return value;
}
function check(row, revision) {
  if (!row || row.deleted) fail(404, "记录不存在或已删除");
  if (revision !== undefined && revision !== row.revision)
    fail(409, "版本冲突，请对照服务器记录");
  return row;
}
function ids(values, limit = 100) {
  if (
    !Array.isArray(values) ||
    values.length > limit ||
    new Set(values).size !== values.length
  )
    invalid("关联重复或过多");
  return values.map((v) => text(v, 100));
}
export function studyFor({
  knowledge,
  connection,
  owner,
  bumpLinks,
  update,
  get,
  all,
  run,
  operation,
  doc,
  version,
  active,
}) {
  const note = (id) => get("SELECT * FROM notes WHERE owner=? AND id=?", id);
  const refs = (id) =>
    all(
      "SELECT * FROM note_references WHERE owner=? AND note=? ORDER BY ordinal",
      id,
    );
  const location = (id) =>
    get("SELECT * FROM study_anchors WHERE owner=? AND id=?", id);
  const links = (id) =>
    all(
      "SELECT category FROM annotation_category_links WHERE owner=? AND annotation=?",
      id,
    ).map((x) => x.category);

  function study(documentId, window) {
    const parses = new Map();
    function source(row) {
      const { doc: id, body } = location(row.id);
      const anchor = JSON.parse(body);
      const d =
        anchor.resolutionState === "deleted"
          ? { status: "deleted" }
          : doc(id, true);
      if (d.status === "active" && !parses.has(id)) parses.set(id, version(id));
      return {
        ...row,
        documentId: id,
        anchor,
        target: resolveAnchor(anchor, parses.get(id), d.status),
      };
    }
    return {
      notes: (window
        ? all(
            `SELECT * FROM notes WHERE owner=? AND deleted IS NULL ORDER BY updated DESC,id LIMIT ?`,
            window,
          )
        : all(
            "SELECT * FROM notes WHERE owner=? AND deleted IS NULL ORDER BY updated DESC",
          )
      ).map((n) => ({
        ...n,
        tags: all(
          "SELECT tag FROM note_tag_links WHERE owner=? AND note=?",
          n.id,
        ).map((x) => x.tag),
        references: refs(n.id).map(source),
      })),
      annotations: all(
        "SELECT a.* FROM annotations a JOIN study_anchors s USING(owner,id) WHERE a.owner=? AND s.doc=? AND EXISTS (SELECT 1 FROM documents d WHERE d.owner=a.owner AND d.id=s.doc AND d.status='active')",
        documentId ?? "",
      ).map((a) => ({ ...source(a), categories: links(a.id) })),
      categories: all(
        "SELECT *, (SELECT count(*) FROM annotation_category_links WHERE owner=annotation_categories.owner AND category=annotation_categories.id) AS impact FROM annotation_categories WHERE owner=? ORDER BY name",
      ),
      tags: all("SELECT * FROM note_tags WHERE owner=? ORDER BY name"),
    };
  }
  // Read the reader sidebar independently of the whole cross-document library.
  function sidebar(documentId, limit) {
    const page = study(documentId, limit);
    const shown = new Set(page.notes.map((n) => n.id));
    page.count = get(
      "SELECT count(*) AS n FROM notes WHERE owner=? AND deleted IS NULL",
    ).n;
    page.hints = [];
    if (documentId && page.count > limit) {
      const rows = all(
        `SELECT r.id,r.note,s.body FROM note_references r JOIN notes n ON n.owner=r.owner AND n.id=r.note
        JOIN study_anchors s ON s.owner=r.owner AND s.id=r.id WHERE r.owner=? AND n.deleted IS NULL AND s.doc=?`,
        documentId,
      );
      const parse = rows.length ? version(documentId) : null;
      page.hints = rows
        .filter((r) => !shown.has(r.note))
        .map((r) => ({
          id: r.id,
          documentId,
          target: resolveAnchor(JSON.parse(r.body), parse, "active"),
        }));
    }
    return page;
  }
  function notePage(after = "", id) {
    const cursor =
      after &&
      get(
        "SELECT updated FROM notes WHERE owner=? AND id=? AND deleted IS NULL",
        after,
      );
    if (after && !cursor) fail(409, "笔记列表已变化，请刷新");
    const rows = id
      ? all(
          "SELECT * FROM notes WHERE owner=? AND deleted IS NULL AND id=?",
          id,
        )
      : all(
          "SELECT id,title,substr(body,1,180) body,favorite,created,updated,revision FROM notes WHERE owner=? AND deleted IS NULL AND (updated<? OR (updated=? AND id>?)) ORDER BY updated DESC,id LIMIT 201",
          cursor?.updated ?? "~",
          cursor?.updated ?? "~",
          after,
        );
    if (id && !rows.length) fail(404, "记录不存在");
    const more = rows.length > 200;
    if (more) rows.pop();
    const keys = JSON.stringify(rows.map((n) => n.id)),
      byId = new Map(
        rows.map((n) => [n.id, { ...n, tags: [], references: [] }]),
      );
    for (const { note, tag } of all(
      "SELECT note,tag FROM note_tag_links WHERE owner=? AND note IN (SELECT value FROM json_each(?))",
      keys,
    ))
      byId.get(note).tags.push(tag);
    const versions = new Map();
    for (const { doc: documentId, body: raw, status, ...r } of all(
      `SELECT ${id ? "r.*" : "r.note,r.source"},s.doc,${id ? "s.body" : "substr(json_extract(s.body,'$.quoteSnapshot'),1,180)"} body,d.status FROM note_references r JOIN study_anchors s USING(owner,id) LEFT JOIN documents d ON d.owner=r.owner AND d.id=s.doc WHERE r.owner=? AND r.note IN (SELECT value FROM json_each(?)) ORDER BY r.ordinal`,
      keys,
    )) {
      const note = byId.get(r.note);
      if (id) {
        if (status === "active" && !versions.has(documentId))
          versions.set(documentId, version(documentId));
        const anchor = JSON.parse(raw);
        note.references.push({
          ...r,
          documentId,
          anchor,
          target: resolveAnchor(
            anchor,
            versions.get(documentId),
            status ?? "deleted",
          ),
        });
      } else
        note.references.push({
          documentId,
          source: r.source,
          anchor: { quoteSnapshot: raw },
        });
    }
    return { notes: [...byId.values()], next: more ? rows.at(-1).id : null };
  }
  function search(term) {
    if (typeof term !== "string" || !term || term.length > 500) invalid();
    const q = term.toLowerCase();
    return all(
      `SELECT id FROM notes n WHERE owner=? AND deleted IS NULL AND (
      instr(lower(title),?) OR instr(lower(body),?) OR EXISTS(SELECT 1 FROM note_references r JOIN study_anchors s USING(owner,id) WHERE r.owner=n.owner AND r.note=n.id AND (instr(lower(r.reflection),?) OR instr(lower(json_extract(s.body,'$.quoteSnapshot')),?)))
      OR EXISTS(SELECT 1 FROM note_tag_links l JOIN note_tags t ON t.owner=l.owner AND t.id=l.tag WHERE l.owner=n.owner AND l.note=n.id AND instr(lower(t.name),?)))`,
      q,
      q,
      q,
      q,
      q,
    ).map((n) => n.id);
  }
  function locate(id, source, action = "create") {
    if (!source || typeof source !== "object") invalid();
    const d = active(text(source.documentId, 100), source.parseId);
    const a = anchorFor(version(d.id), source);
    if (a.resolutionState !== "exact") invalid("无法验证原文范围");
    if (action !== "create") {
      const old = location(id),
        before = JSON.parse(old.body);
      if (source.confirm !== true || old.doc !== d.id)
        invalid("请确认同一文档内的新位置");
      if (action === "repair" && before.quoteSnapshot !== a.quoteSnapshot)
        invalid("修复需确认相同原文");
      const history = JSON.parse(old.history);
      history.push({ action, before, after: a, confirmedAt: now() });
      update(
        "study_anchors",
        "parse=?,body=?,history=?",
        d.activeParseId,
        JSON.stringify(a),
        JSON.stringify(history),
        id,
      );
    } else
      run(
        "INSERT INTO study_anchors(owner,id,doc,parse,body) VALUES(?,?,?,?,?)",
        id,
        d.id,
        d.activeParseId,
        JSON.stringify(a),
      );
    return d.name;
  }
  function append(id, x) {
    const key = randomUUID(),
      name = locate(key, x.source);
    const previous = refs(id);
    const anchor = location(key);
    if (
      x.confirmDuplicate !== true &&
      previous.some((r) => {
        const old = location(r.id);
        return old.doc === anchor.doc && old.body === anchor.body;
      })
    )
      invalid("重复引用，请确认是否继续追加");
    run(
      "INSERT INTO note_references(owner,id,note,source,reflection,ordinal,revision) VALUES(?,?,?,?,?,?,1)",
      key,
      id,
      name,
      text(x.reflection ?? ""),
      (previous.at(-1)?.ordinal ?? 0) + 1,
    );
  }
  function editReference(id, x, events) {
    const r = check(
      get(
        "SELECT * FROM note_references WHERE owner=? AND note=? AND id=?",
        id,
        text(x.referenceId, 100),
      ),
      x.referenceRevision ?? null,
    );
    if (x.action === "remove") {
      if (r.reflection.trim() && !["keep", "discard"].includes(x.thought))
        invalid("请确认如何处理引用思考");
      events.push({
        kind: "reference",
        id: r.id,
        detail: {
          parent: id,
          keep:
            x.thought === "keep" && r.reflection.trim()
              ? digest(r.reflection)
              : null,
        },
      });
      if (x.thought === "keep")
        update("notes", "body=body||char(10,10)||?", r.reflection, id);
      run("DELETE FROM note_references WHERE owner=? AND id=?", r.id);
      run("DELETE FROM study_anchors WHERE owner=? AND id=?", r.id);
    } else {
      if (x.source) locate(r.id, x.source, "repair");
      update(
        "note_references",
        "reflection=?,revision=revision+1",
        text(x.reflection ?? r.reflection),
        r.id,
      );
    }
  }
  function writeNote(id, x, old, events) {
    const stamp = now();
    if (!old)
      run(
        "INSERT INTO notes VALUES(?,?, '', '',0,1,?,?,NULL)",
        id,
        stamp,
        stamp,
      );
    if (x.action === "save") {
      if (old && x.source) invalid("请使用追加引用");
      update(
        "notes",
        "title=?,body=?,favorite=?",
        text(x.title ?? old?.title ?? "", 500),
        text(x.body ?? old?.body ?? ""),
        Number(!!(x.favorite ?? old?.favorite)),
        id,
      );
      if (x.tags !== undefined) {
        const next = ids(x.tags);
        for (const { tag } of all(
          "SELECT tag FROM note_tag_links WHERE owner=? AND note=?",
          id,
        ))
          if (!next.includes(tag))
            events.push({
              kind: "noteTag",
              id: randomUUID(),
              detail: { parent: id, label: tag },
            });
        run("DELETE FROM note_tag_links WHERE owner=? AND note=?", id);
        for (const tag of next) {
          check(get("SELECT id FROM note_tags WHERE owner=? AND id=?", tag));
          run("INSERT INTO note_tag_links VALUES(?,?,?)", id, tag);
        }
      }
      if (!old && x.source) append(id, x);
      // Following a confirmed create, edit its thought and body atomically.
      if (old && x.referenceId) editReference(id, x, events);
    } else if (x.action === "append") append(id, x);
    else if (["reference", "remove"].includes(x.action))
      editReference(id, x, events);
    else if (x.action === "order") {
      const order = ids(x.order, Infinity),
        oldIds = refs(id).map((r) => r.id);
      if (
        order.length !== oldIds.length ||
        order.some((k) => !oldIds.includes(k))
      )
        invalid();
      order.forEach((key, i) =>
        update("note_references", "ordinal=?,revision=revision+1", i, key),
      );
    } else if (x.action === "delete") update("notes", "deleted=?", stamp, id);
    else invalid();
    if (!note(id).body.trim() && !refs(id).length)
      invalid("请保留正文或至少一条摘录，或将整条笔记移入回收站");
    if (old) update("notes", "updated=?,revision=revision+1", stamp, id);
  }
  function mark(id, x, old, events) {
    if (old) doc(location(id).doc);
    if (x.action === "delete") {
      run("DELETE FROM annotations WHERE owner=? AND id=?", id);
      run("DELETE FROM study_anchors WHERE owner=? AND id=?", id);
      return;
    }
    if (x.action === "adjustRange") {
      locate(id, x.source, "adjustRange");
      update("annotations", "revision=revision+1", id);
      return;
    }
    if (x.action !== "save") invalid();
    if (!old || x.source) locate(id, x.source, old ? "repair" : "create");
    const s = style(x.style ?? old?.style),
      c = color(x.color ?? old?.color);
    if (old)
      update("annotations", "style=?,color=?,revision=revision+1", s, c, id);
    else
      run(
        "INSERT INTO annotations(owner,id,style,color,revision) VALUES(?,?,?,?,1)",
        id,
        s,
        c,
      );
    if (x.categories !== undefined) {
      const prior = links(id),
        next = ids(x.categories);
      for (const category of prior)
        if (!next.includes(category))
          events.push({
            kind: "annotationCategory",
            id: randomUUID(),
            detail: { parent: id, label: category },
          });
      run(
        "DELETE FROM annotation_category_links WHERE owner=? AND annotation=?",
        id,
      );
      for (const category of next) {
        const row = check(
          get(
            "SELECT archived FROM annotation_categories WHERE owner=? AND id=?",
            category,
          ),
        );
        if (row.archived && !prior.includes(category)) invalid("分类已归档");
        run(
          "INSERT INTO annotation_category_links VALUES(?,?,?)",
          id,
          category,
        );
      }
    }
  }
  function label(table, id, x, old) {
    if (x.action === "delete") {
      if (
        table === "annotation_categories" &&
        x.impact !== undefined &&
        x.impact !==
          get(
            "SELECT count(*) AS n FROM annotation_category_links WHERE owner=? AND category=?",
            id,
          ).n
      )
        fail(409, "关联数量已变化，请重新确认");
      if (table === "note_tags")
        bumpLinks("notes", "note", "note_tag_links", "tag", id);
      else
        bumpLinks(
          "annotations",
          "annotation",
          "annotation_category_links",
          "category",
          id,
        );
      run("DELETE FROM " + table + " WHERE owner=? AND id=?", id);
      return;
    }
    if (x.action !== "save") invalid();
    const name = text(x.name ?? old?.name, 80).trim(),
      c = color(x.color ?? old?.color ?? "#b95176");
    if (
      !name ||
      get(
        "SELECT id FROM " + table + " WHERE owner=? AND name=? AND id<>?",
        name,
        id,
      )
    )
      invalid("名称为空或已存在");
    if (table === "note_tags") {
      if (old)
        update("note_tags", "name=?,color=?,revision=revision+1", name, c, id);
      else
        run(
          "INSERT INTO note_tags(owner,id,name,color,revision) VALUES(?,?,?,?,1)",
          id,
          name,
          c,
        );
    } else {
      const desc = text(x.description ?? old?.description ?? "", 1000),
        s = style(x.defaultStyle ?? old?.defaultStyle ?? "highlight"),
        archived = Number(!!(x.archived ?? old?.archived));
      if (old)
        update(
          "annotation_categories",
          "name=?,description=?,color=?,defaultStyle=?,archived=?,revision=revision+1",
          name,
          desc,
          c,
          s,
          archived,
          id,
        );
      else
        run(
          "INSERT INTO annotation_categories(owner,id,name,description,color,defaultStyle,archived,revision) VALUES(?,?,?,?,?,?,?,1)",
          id,
          name,
          desc,
          c,
          s,
          archived,
        );
    }
  }
  function mutateStudy(x) {
    const table = new Map([
      ["note", "notes"],
      ["annotation", "annotations"],
      ["category", "annotation_categories"],
      ["tag", "note_tags"],
      ["relation", "note_relations"],
      ["relationType", "relation_types"],
    ]).get(x.kind);
    if (
      !table ||
      (x.id !== undefined && (typeof x.id !== "string" || !x.id)) ||
      (!x.id && (x.action !== "save" || x.revision !== 0))
    )
      invalid();

    const op = operation("study", x.id ?? null, x);
    const events = [];
    let retry = true;
    const receipt = connection.db
      .transaction(() => {
        const result = op.commit(() => {
          retry = false;
          const id = x.id ? text(x.id, 100) : randomUUID();
          const old = x.id
            ? check(
                get(
                  "SELECT * FROM " +
                    table +
                    " WHERE owner=? AND id=?" +
                    (x.kind === "relationType" ? " AND system=0" : ""),
                  id,
                ),
                x.revision ?? null,
              )
            : null;
          if (x.kind === "note") writeNote(id, x, old, events);
          else if (x.kind === "annotation") mark(id, x, old, events);
          else if (x.kind === "relation" || x.kind === "relationType")
            knowledge.write(id, x, old);
          else label(table, id, x, old);
          if (x.action === "delete" && x.kind !== "note")
            events.push({ kind: x.kind, id });
          return { id, revision: x.revision + 1 };
        });
        for (const event of events)
          recordPurge(
            connection.db,
            owner,
            event.kind,
            event.id,
            op.op,
            event.detail,
          );
        return result;
      })
      .immediate();
    // A retry after a publication failure returns the receipt without redoing the mutation.
    if (
      events.length ||
      (retry &&
        (x.action === "delete" ||
          x.action === "remove" ||
          x.tags !== undefined ||
          x.categories !== undefined))
    ) {
      try {
        drainPurge(connection);
      } catch {
        fail(503, "修改已提交，删除日志待重试");
      }
    }
    return receipt;
  }
  return {
    study,
    sidebar,
    notePage,
    search,
    mutateStudy,
    graph: knowledge.graph,
  };
}
