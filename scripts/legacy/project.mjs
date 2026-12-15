import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest, validateSnapshot } from "../../server/domain/snapshot.js";
import { anchorFor } from "../../server/domain/anchors.js";
import { legacyStudy } from "../../server/domain/legacy-study.js";
import { alignedResult } from "../../alignment.mjs";
import { alignmentSpecVersion } from "../../src/snapshot.js";
import { parseFile } from "../../src/versioned-reader.js";
import { hash, check } from "./inspect.mjs";

const json = JSON.stringify;
// Purge journal requires UUID-shaped IDs for every independently deletable asset.
function derived(key) {
  const h = hash(key);
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    "8" + h.slice(13, 16),
    "a" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
}
async function parse(item) {
  const { d } = item;
  const bytes = item.bytes();
  const format = /\.txt$/i.test(d.name) ? "txt" : d.type;
  const pdf =
    format === "pdf" ? await import("pdfjs-dist/legacy/build/pdf.mjs") : null;
  const snap = await parseFile(
    new Blob([bytes]),
    d.name,
    pdf && {
      version: pdf.version,
      getDocument: (o) => pdf.getDocument({ ...o, verbosity: 0 }),
    },
  );
  const { metadata, rows } = validateSnapshot(bytes, format, snap);
  const trusted = rows.map((s, i) => {
    const old = d.segments[i];
    return (
      s.reliable &&
      old?.id === s.id &&
      (old.page ?? null) === (s.page ?? null) &&
      old.text === s.text
    );
  });
  return {
    format,
    metadata,
    segments: rows,
    full: rows.map((s) => s.text).join("\n"),
    id: snap.snapshotHash,
    sha: snap.sha256,
    trusted,
    pageCount: snap.pageCount,
  };
}

function locate(d, p, n) {
  const { blockId, quote } = n;
  const old = d.segments.find((s) => s.id === blockId);
  const fallback = (resolutionState) => ({
    legacyBlockId: blockId,
    quoteSnapshot: quote,
    parseId: p.id,
    ranges: [],
    resolutionState,
    pageHint: old?.page ?? undefined,
  });
  const full = p.full;
  const start = full.indexOf(quote);
  if (start < 0 || !old) return fallback("unresolved");
  if (full.indexOf(quote, start + 1) >= 0) return fallback("ambiguous");
  const ranges = [];
  let offset = 0;
  for (const [i, s] of p.segments.entries()) {
    const a = Math.max(0, start - offset),
      b = Math.min(s.text.length, start + quote.length - offset);
    if (a < b) {
      if (!p.trusted[i] || (!ranges.length && s.id !== blockId))
        return fallback("degraded");
      ranges.push({
        segmentKey: s.id,
        start: a,
        end: b,
        exact: s.text.slice(a, b),
      });
    }
    offset += s.text.length + 1;
  }
  try {
    const a = anchorFor(p, { parseId: p.id, ranges, quoteSnapshot: quote });
    if (a.resolutionState === "exact") return { ...a, legacyBlockId: blockId };
  } catch (e) {
    if (e.status !== 400) throw e;
  }
  return fallback("degraded");
}
function validated(source, translation, alignment) {
  try {
    const r = alignedResult(
      source,
      alignment.map((a) => translation.slice(a.targetStart, a.targetEnd)),
    );
    if (r.translation === translation && json(r.alignment) === json(alignment))
      return alignment;
  } catch {
    /* The legacy array stays in the historical snapshot. */
  }
  return [];
}

export async function project(input, { directory, db }, fault) {
  const { accounts, examples, language, report } = input;
  report.review = [];
  const write = (key, b) =>
    writeFileSync(join(directory, key), b, { flag: "wx", mode: 0o600 });
  write("encryption.key", input.key());
  const shared = new Map();
  for (const [id, item] of examples) {
    const snapshot = await parse(item);
    shared.set(id, snapshot);
    if (
      snapshot.trusted.length !== item.d.segments.length ||
      snapshot.trusted.includes(false)
    )
      report.review.push({
        key: hash(["public", id]),
        kind: "example",
        state: "source-review",
      });
  }
  for (const { owner, docs, api } of accounts) {
    mkdirSync(join(directory, owner), { mode: 0o700 });
    if (api) write(owner + "/api.json", api());
    const run = (sql, ...params) => db.prepare(sql).run(owner, ...params);
    const record = (doc, kind, id, v, state, products = {}) => {
      run(
        "INSERT INTO migration_map VALUES(?,?,?,?,?,?,?)",
        doc,
        kind,
        id,
        hash(v),
        state,
        json(products),
      );
      if (
        !["active", "exact", "deleted", "aligned", "tombstone"].includes(state)
      )
        report.review.push({ key: hash([owner, doc, kind, id]), kind, state });
    };
    record("", "account", owner, api ? digest(api()) : null, "active");
    for (const { d, study = {}, pub, bytes } of docs.values()) {
      const p = shared.get(d.id) ?? (await parse({ d, bytes }));
      const stamp = d.createdAt ?? "unknown";
      if (!pub) {
        const original = bytes();
        check(digest(original) === p.sha, "original-changed");
        write(owner + "/" + d.id + ".bin", original);
      }
      run(
        "INSERT INTO documents(owner,id,name,format,bytes,sha256,active,revision,created,updated,status,trashed) VALUES(?,?,?,?,?,?,?,1,?,?,?,?)",
        d.id,
        d.name,
        p.format,
        d.bytes,
        p.sha,
        p.id,
        stamp,
        d.deletedAt ?? stamp,
        d.deletedAt ? "unavailable" : "active",
        d.deletedAt ?? null,
      );
      record(d.id, "document", d.id, d, d.deletedAt ? "deleted" : "active", {
        active: p.id,
        sha: p.sha,
      });
      const { translations = {}, alignments = {} } = study;
      const legacy = {
        parserName: "legacy-v1",
        processingKind: d.type,
        sha256: p.sha,
        translations,
        alignments,
        language,
      };
      for (const [id, meta, segments] of [
        [p.id, p.metadata, p.segments],
        ["legacy-v1", json(legacy), d.segments],
      ]) {
        run(
          "INSERT INTO parse_versions VALUES(?,?,?,?,?)",
          d.id,
          id,
          meta,
          stamp,
        );
        segments.forEach((s, i) =>
          run(
            "INSERT INTO text_segments VALUES(?,?,?,?,?,?,?)",
            d.id,
            id,
            s.id,
            i,
            json(s),
            digest(s.text),
          ),
        );
      }
      if (p.trusted.length !== d.segments.length || p.trusted.includes(false))
        record(d.id, "mapping", d.id, d.segments, "source-review");
      for (const key of new Set([
        ...Object.keys(translations),
        ...Object.keys(alignments),
      ])) {
        const i = d.segments.findIndex((s) => s.id === key),
          s = d.segments[i];
        const translation = Object.hasOwn(translations, key)
          ? translations[key]
          : null;
        const raw = Object.hasOwn(alignments, key) ? alignments[key] : [];
        const current = p.trusted[i] && language !== "unknown";
        const alignment =
          s && translation ? validated(s.text, translation, raw) : [];
        const id = hash([owner, d.id, key, "translation"]);
        const state =
          !s || !translation
            ? "orphan"
            : !current
              ? "historical"
              : alignment.length
                ? "aligned"
                : raw.length
                  ? "invalid-alignment"
                  : "unaligned";
        record(
          d.id,
          "translation",
          key,
          [translation, raw],
          state,
          s && translation ? { id } : {},
        );
        if (!s || !translation) continue;
        const parseId = current ? p.id : "legacy-v1",
          sourceHash = digest(s.text);
        const body = {
          translation,
          alignment,
          parseId,
          segmentKey: key,
          sourceHash,
          targetLanguage: language,
          alignmentSpecVersion,
          generation: 0,
          range: null,
          model: "unknown",
          created: "unknown",
        };
        run(
          "INSERT INTO translations VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
          d.id,
          parseId,
          key,
          language,
          "all",
          0,
          id,
          sourceHash,
          alignmentSpecVersion,
          json(body),
          "unknown",
        );
      }
      for (const n of study.notes ?? []) {
        const { note, annotation, tombstone, needsReview } = legacyStudy(
          d.id,
          n,
        );
        const products = {};
        if (tombstone) {
          record(
            d.id,
            n.kind,
            n.id,
            n,
            needsReview ? "deleted-body-review" : "tombstone",
          );
          continue;
        }
        const a = locate(d, p, n);
        const unique = (table, id) =>
          id.length !== 36 ||
          db
            .prepare("SELECT 1 FROM " + table + " WHERE owner=? AND id=?")
            .get(owner, id)
            ? derived([owner, d.id, n.kind, id, table])
            : id;
        const times = (table, id) =>
          db
            .prepare(
              "UPDATE " +
                table +
                " SET created=?,updated=? WHERE owner=? AND id=?",
            )
            .run(n.createdAt, n.updatedAt, owner, id);
        function anchor(id) {
          run(
            "INSERT INTO study_anchors(owner,id,doc,parse,body) VALUES(?,?,?,?,?)",
            id,
            d.id,
            p.id,
            json(a),
          );
          times("study_anchors", id);
        }
        if (annotation) {
          const id = (products.annotation = unique(
            "study_anchors",
            annotation.id,
          ));
          anchor(id);
          run(
            "INSERT INTO annotations(owner,id,style,color,revision) VALUES(?,?,?,?,1)",
            id,
            annotation.style,
            annotation.color,
          );
          times("annotations", id);
        }
        if (note) {
          const id = (products.note = unique("notes", note.id));
          run(
            "INSERT INTO notes VALUES(?,?,'',?,0,1,?,?,?)",
            id,
            note.body,
            n.createdAt,
            n.updatedAt,
            n.deletedAt ?? null,
          );
          const ref = (products.reference = derived([
            owner,
            note.references[0].id,
          ]));
          anchor(ref);
          run(
            "INSERT INTO note_references(owner,id,note,source,reflection,ordinal,revision) VALUES(?,?,?,?,'',0,1)",
            ref,
            id,
            d.name,
          );
          times("note_references", ref);
        }
        record(d.id, n.kind, n.id, n, a.resolutionState, {
          ...products,
          deleted: !!n.deletedAt,
        });
      }
      fault?.("document");
    }
  }
}
