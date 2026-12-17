import { parseTranslation, translationMessages } from "../../../model.mjs";
import { randomUUID } from "node:crypto";
import { alignedResult, sourceUnits } from "../../../alignment.mjs";
import { alignmentSpecVersion } from "../../../src/snapshot.js";
import { fail } from "../../../store.mjs";
import { anchorFor } from "../../domain/anchors.js";

const where =
  "owner=? AND doc=? AND parse=? AND key=? AND language=? AND scope=?";
const stale = () => fail(409, "翻译任务已过期");
function checkedAlignment(text, result, offset) {
  const units = sourceUnits(text);
  if (
    !units.length ||
    !Array.isArray(result?.alignment) ||
    result.alignment.length !== units.length ||
    typeof result.translation !== "string"
  )
    fail(502, "短句对齐无效");
  const mapped = alignedResult(
    text,
    result.alignment.map((a) =>
      result.translation.slice(a.targetStart, a.targetEnd),
    ),
  );
  if (
    mapped.translation !== result.translation ||
    mapped.alignment.some((a, i) =>
      Object.keys(a).some((k) => a[k] !== result.alignment[i][k]),
    )
  )
    fail(502, "短句对齐无效");
  for (const a of mapped.alignment) {
    a.sourceStart += offset;
    a.sourceEnd += offset;
  }
  return mapped;
}
export function translationsFor({
  get,
  all,
  run,
  transaction,
  active,
  doc,
  operation,
}) {
  function translations(id, parseId) {
    const d = doc(id);
    const rows = all(
      `SELECT t.* FROM translations t WHERE owner=? AND doc=? AND parse=?
 AND generation=(SELECT max(generation) FROM translations WHERE owner=t.owner AND doc=t.doc AND parse=t.parse AND key=t.key AND language=t.language AND scope=t.scope) ORDER BY created`,
      id,
      parseId ?? d.activeParseId,
    );
    return rows.map((r) => ({
      ...JSON.parse(r.body),
      stale:
        r.parse !== d.activeParseId ||
        r.alignment_spec !== alignmentSpecVersion,
    }));
  }
  async function translate(id, input, model, signal) {
    const { parseId, segmentKey, sourceHash, targetLanguage, range } = input;
    if (
      !["zh-CN", "en"].includes(targetLanguage) ||
      input.alignmentSpecVersion !== alignmentSpecVersion
    )
      fail(400, "目标语言或对齐版本无效");
    const { browserResult, ...request } = input;
    const direct = request.browser === true;
    if (
      browserResult !== undefined &&
      (!direct ||
        typeof browserResult !== "string" ||
        browserResult.length > 200000)
    )
      fail(400, "翻译响应无效");
    // Bind both browser phases to this document revision, including trash/restore.
    const op = operation(
      "translate",
      id,
      direct
        ? { ...request, documentRevision: active(id, parseId).revision }
        : request,
    );
    const cached = (ref) =>
      JSON.parse(
        get("SELECT body FROM translations WHERE owner=? AND id=?", ref.id)
          .body,
      );
    const task = transaction(() => {
      const documentRevision = active(id, parseId).revision;
      const prior = op.previous();
      if (prior) return { result: cached(prior) };
      const row = get(
        "SELECT hash,body FROM text_segments WHERE owner=? AND doc=? AND parse=? AND key=?",
        id,
        parseId,
        segmentKey,
      );
      if (!row || row.hash !== sourceHash) stale();
      const segment = JSON.parse(row.body);
      if (range) {
        const checked = anchorFor(
          { id: parseId, segments: [segment] },
          { parseId, ranges: [range], quoteSnapshot: range.exact },
        );
        if (checked.resolutionState !== "exact") fail(400, "选区不能精确定位");
      }
      const text = range ? range.exact : segment.text;
      if (!text.trim() || text.length > 16000) fail(400, "空段落或文字过长");
      const scope = range ? range.start + ":" + range.end : "all";
      const params = [id, parseId, segmentKey, targetLanguage, scope];
      const reserved = get(
        "SELECT generation FROM translation_tasks WHERE owner=? AND operation=?",
        op.op,
      );
      if (browserResult !== undefined) {
        if (!reserved) stale();
        return {
          generation: reserved.generation,
          params,
          text,
          documentRevision,
        };
      }
      if (reserved) fail(409, "任务已提交，请使用新操作重试");
      if (!input.refresh) {
        const existing = get(
          "SELECT * FROM translations WHERE " +
            where +
            " AND source_hash=? AND alignment_spec=? ORDER BY generation DESC LIMIT 1",
          ...params,
          sourceHash,
          alignmentSpecVersion,
        );
        if (existing)
          return {
            result: cached(
              op.commit(() => ({
                id: existing.id,
                revision: existing.generation,
              })),
            ),
          };
      }
      const generation = get(
        "SELECT coalesce(max(generation),0)+1 AS n FROM translation_tasks WHERE " +
          where,
        ...params,
      ).n;
      run(
        "INSERT INTO translation_tasks VALUES(?,?,?,?,?,?,?,?,?)",
        ...params,
        generation,
        op.op,
        op.hash,
      );
      return { generation, params, text, documentRevision };
    });
    if (task.result) return task.result;
    // Never hold the SQLite writer lock over a model call.
    const { params, text, generation } = task;
    if (signal?.aborted) stale();
    if (direct && browserResult === undefined)
      return {
        browser: true,
        messages: translationMessages(text, targetLanguage),
      };
    const result = checkedAlignment(
      text,
      direct
        ? parseTranslation(text, browserResult)
        : await model(text, targetLanguage, signal),
      range?.start ?? 0,
    );
    const ref = op.commit(() => {
      // Trash and restore both advance revision. Keep task history to avoid reusing generations.
      if (active(id, parseId).revision !== task.documentRevision) stale();
      const head = get(
        "SELECT generation,operation,digest FROM translation_tasks WHERE " +
          where +
          " ORDER BY generation DESC LIMIT 1",
        ...params,
      );
      const source = get(
        "SELECT hash FROM text_segments WHERE owner=? AND doc=? AND parse=? AND key=?",
        id,
        parseId,
        segmentKey,
      );
      if (
        signal?.aborted ||
        head?.generation !== generation ||
        head.operation !== op.op ||
        head.digest !== op.hash ||
        source?.hash !== sourceHash
      )
        stale();
      const key = randomUUID();
      const body = {
        ...result,
        parseId,
        segmentKey,
        sourceHash,
        targetLanguage,
        alignmentSpecVersion,
        generation,
        range: range ?? null,
      };
      run(
        "INSERT INTO translations VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        ...params,
        generation,
        key,
        sourceHash,
        alignmentSpecVersion,
        JSON.stringify(body),
        new Date().toISOString(),
      );
      return { id: key, revision: generation };
    });
    return cached(ref);
  }
  function staleKeys(id) {
    const d = doc(id);
    return all(
      "SELECT DISTINCT key,language FROM translations WHERE owner=? AND doc=? AND (parse<>? OR alignment_spec<>?)",
      id,
      d.activeParseId,
      alignmentSpecVersion,
    );
  }
  return { translations, translate, staleKeys };
}
