import { fail } from "../../../store.mjs";

const presets = [
  ["similar", "相似", "Similar", "both"],
  ["supports", "支持", "Supports"],
  ["questions", "质疑", "Questions"],
  ["supplements", "补充", "Supplements"],
  ["extends", "延伸", "Extends"],
  ["responds", "回应", "Responds to"],
].map(([id, name, en, direction = "single"]) => ({
  id,
  name,
  en,
  direction,
  system: true,
  description: id === "extends" ? "A 在 B 的基础上发展" : "",
}));
const missing = () => fail(404, "记录不存在");
const invalid = () => fail(400, "请检查关系参数");
function field(value, limit = 2000) {
  if (typeof value !== "string" || value.length > limit) invalid();
  return value.trim();
}
const columns =
  "e.id,e.fromNoteId,e.toNoteId,e.typeId,e.direction,e.explanation,e.created,e.updated,e.revision";
export function knowledgeFor({ get, all, run }) {
  function graph(after, only) {
    const relationTypes = [
      ...presets,
      ...all(
        "SELECT id,name,description,direction,archived,revision,created,updated FROM relation_types WHERE owner=? AND system=0 ORDER BY name",
      ),
    ];
    const relations = all(
      `SELECT ${columns} FROM note_relations e
 JOIN notes a ON a.owner=e.owner AND a.id=e.fromNoteId
 JOIN notes b ON b.owner=e.owner AND b.id=e.toNoteId
 WHERE e.owner=? AND a.deleted IS NULL AND b.deleted IS NULL AND e.id>? ${only ? "AND e.id=?" : ""} ORDER BY e.id LIMIT ?`,
      after ?? "",
      ...(only ? [only] : []),
      after === undefined ? -1 : 501,
    );
    const more = after !== undefined && relations.length > 500;
    if (more) relations.pop();
    return {
      relationTypes,
      relations,
      ...(more ? { next: relations.at(-1).id } : {}),
    };
  }
  function incident(id) {
    return all(
      `SELECT ${columns},t.name,n.title,substr(n.body,1,48) AS sample FROM note_relations e
 JOIN relation_types t ON t.owner=e.owner AND t.id=e.typeId
 JOIN notes n ON n.owner=? AND n.owner=e.owner AND n.id=CASE WHEN e.fromNoteId=? THEN e.toNoteId ELSE e.fromNoteId END
 WHERE (e.fromNoteId=? OR e.toNoteId=?) ORDER BY e.id`,
      id,
      id,
      id,
    );
  }
  function writeType(id, x, old, stamp) {
    if (old?.system) missing();
    const used = get(
      "SELECT 1 FROM note_relations WHERE owner=? AND typeId=?",
      id,
    );
    if (x.action === "delete") {
      if (used) fail(409, "请先处理使用此类型的关系，包括回收站中的关系");
      run("DELETE FROM relation_types WHERE owner=? AND id=?", id);
      return;
    }
    if (x.action !== "save") invalid();
    const name = field(x.name ?? old?.name, 80),
      description = field(x.description ?? old?.description ?? ""),
      direction = x.direction ?? old?.direction;
    if (
      !name ||
      !["single", "both"].includes(direction) ||
      (x.archived !== undefined && typeof x.archived !== "boolean")
    )
      invalid();
    if (used && direction !== old.direction) fail(409, "方向变更请新建类型");
    if (
      presets.some(
        (p) => p.name === name || p.en.toLowerCase() === name.toLowerCase(),
      ) ||
      get(
        "SELECT 1 FROM relation_types WHERE owner=? AND name=? AND id<>?",
        name,
        id,
      )
    )
      fail(409, "类型名称已存在");
    const archived =
      x.archived === false
        ? null
        : (old?.archived ?? (x.archived ? stamp : null));
    run(
      `INSERT INTO relation_types VALUES(?,?,?,?,?,0,?,?,?,?)
 ON CONFLICT(owner,id) DO UPDATE SET name=excluded.name,description=excluded.description,direction=excluded.direction,archived=excluded.archived,revision=excluded.revision,updated=excluded.updated`,
      id,
      name,
      description,
      direction,
      archived,
      x.revision + 1,
      old?.created ?? stamp,
      stamp,
    );
  }
  function write(id, x, old) {
    const stamp = new Date().toISOString();
    if (x.kind === "relationType") return writeType(id, x, old, stamp);
    // Owners may remove an incident edge even when one endpoint is in trash.
    if (x.action === "delete") {
      run("DELETE FROM note_relations WHERE owner=? AND id=?", id);
      return;
    }
    if (x.action !== "save") invalid();
    let from = field(x.fromNoteId ?? old?.fromNoteId, 100),
      to = field(x.toNoteId ?? old?.toNoteId, 100);
    if (
      !get(
        "SELECT count(*)=2 AS ok FROM notes WHERE owner=? AND deleted IS NULL AND id IN (?,?)",
        from,
        to,
      ).ok
    )
      missing();
    if (old && (old.fromNoteId !== from || old.toNoteId !== to)) invalid();
    const typeId = field(x.typeId ?? old?.typeId, 100);
    const preset = presets.find((p) => p.id === typeId);
    if (preset)
      run(
        "INSERT OR IGNORE INTO relation_types VALUES(?,?,?,?,?,1,NULL,1,?,?)",
        typeId,
        preset.name,
        preset.description,
        preset.direction,
        stamp,
        stamp,
      );
    const type = get(
      "SELECT direction,archived FROM relation_types WHERE owner=? AND id=?",
      typeId,
    );
    if (!type) missing();
    if (type.archived && (old?.typeId !== typeId || x.reverse))
      fail(409, "类型已归档");
    if (x.direction !== undefined && x.direction !== type.direction) invalid();
    if (x.reverse !== undefined && typeof x.reverse !== "boolean") invalid();
    if (x.reverse && (!old || type.direction !== "single")) invalid();
    if (x.reverse || (type.direction === "both" && from > to))
      [from, to] = [to, from];
    if (
      get(
        "SELECT 1 FROM note_relations WHERE owner=? AND typeId=? AND fromNoteId=? AND toNoteId=? AND id<>?",
        typeId,
        from,
        to,
        id,
      )
    )
      fail(409, "该关系已存在");
    run(
      `INSERT INTO note_relations VALUES(?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(owner,id) DO UPDATE SET fromNoteId=excluded.fromNoteId,toNoteId=excluded.toNoteId,typeId=excluded.typeId,direction=excluded.direction,explanation=excluded.explanation,revision=excluded.revision,updated=excluded.updated`,
      id,
      from,
      to,
      typeId,
      type.direction,
      field(x.explanation ?? old?.explanation ?? ""),
      x.revision + 1,
      old?.created ?? stamp,
      stamp,
    );
  }
  return { graph, incident, write };
}
