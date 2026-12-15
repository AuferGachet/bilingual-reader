import { check, hash } from "./inspect.mjs";
import { digest } from "../../server/domain/snapshot.js";
import { legacyStudy } from "../../server/domain/legacy-study.js";

// Check the source against actual joins, independently of the projection's row hashes.
export function reconcile(db, input) {
  const same = (actual, expected) =>
    check(hash(actual) === hash(expected), "reconciliation-failed");
  const mapping = db.prepare(
    "SELECT checksum,products,state FROM migration_map WHERE owner=? AND doc=? AND kind=? AND legacy_id=?",
  );
  for (const { owner, docs, api } of input.accounts) {
    same(
      mapping.get(owner, "", "account", owner)?.checksum,
      hash(api ? digest(api()) : null),
    );
    for (const { d, study = {}, bytes } of docs.values()) {
      const params = [owner, d.id];
      const doc = db
        .prepare(
          "SELECT name,bytes,sha256,created,trashed,status,active FROM documents WHERE owner=? AND id=?",
        )
        .get(...params);
      check(
        doc &&
          doc.name === d.name &&
          doc.bytes === d.bytes &&
          doc.sha256 === digest(bytes()) &&
          doc.created === (d.createdAt ?? "unknown") &&
          doc.trashed === (d.deletedAt ?? null) &&
          doc.status === (d.deletedAt ? "unavailable" : "active"),
        "document-mismatch",
      );
      const history = db
        .prepare(
          "SELECT metadata FROM parse_versions WHERE owner=? AND doc=? AND id='legacy-v1'",
        )
        .get(...params);
      const { translations, alignments } = JSON.parse(history.metadata);
      same(translations, study.translations ?? {});
      same(alignments, study.alignments ?? {});
      same(
        db
          .prepare(
            "SELECT body FROM text_segments WHERE owner=? AND doc=? AND parse='legacy-v1' ORDER BY ordinal",
          )
          .all(...params)
          .map((r) => JSON.parse(r.body)),
        d.segments,
      );
      for (const [key, text] of Object.entries(translations)) {
        const row = db
          .prepare(
            "SELECT parse,source_hash,body FROM translations WHERE owner=? AND doc=? AND key=?",
          )
          .get(...params, key);
        const source = d.segments.find((s) => s.id === key);
        if (!source) {
          check(!row, "orphan-promoted");
          continue;
        }
        check(
          row &&
            row.source_hash === digest(source.text) &&
            JSON.parse(row.body).translation === text,
          "translation-mismatch",
        );
        if (row.parse === doc.active) {
          const active = db
            .prepare(
              "SELECT hash FROM text_segments WHERE owner=? AND doc=? AND parse=? AND key=?",
            )
            .get(...params, doc.active, key);
          check(
            active?.hash === row.source_hash && input.language !== "unknown",
            "unverified-translation",
          );
        }
      }
      for (const n of study.notes ?? []) {
        const m = mapping.get(...params, n.kind, n.id);
        same(m?.checksum, hash(n));
        const product = JSON.parse(m.products);
        const { note, annotation } = legacyStudy(d.id, n);
        check(
          !!product.note === !!note &&
            !!product.annotation === !!annotation &&
            !!product.reference === !!note,
          "split-mismatch",
        );
        if (note) {
          const row = db
            .prepare(
              "SELECT n.body,n.created,n.updated,n.deleted,r.source,r.reflection,r.created rc,r.updated ru FROM notes n JOIN note_references r ON r.owner=n.owner AND r.note=n.id WHERE n.owner=? AND n.id=? AND r.id=?",
            )
            .get(owner, product.note, product.reference);
          check(
            row &&
              row.body === note.body &&
              row.created === n.createdAt &&
              row.updated === n.updatedAt &&
              row.deleted === (n.deletedAt ?? null) &&
              row.source === d.name &&
              !row.reflection &&
              row.rc === n.createdAt &&
              row.ru === n.updatedAt,
            "note-mismatch",
          );
        }
        if (annotation) {
          const row = db
            .prepare("SELECT * FROM annotations WHERE owner=? AND id=?")
            .get(owner, product.annotation);
          check(
            row &&
              row.style === annotation.style &&
              row.color === annotation.color &&
              row.created === n.createdAt &&
              row.updated === n.updatedAt,
            "annotation-mismatch",
          );
        }
        for (const id of [product.annotation, product.reference].filter(
          Boolean,
        )) {
          const row = db
            .prepare(
              "SELECT body,created,updated FROM study_anchors WHERE owner=? AND doc=? AND id=?",
            )
            .get(...params, id);
          const anchor = JSON.parse(row.body);
          check(
            row.created === n.createdAt &&
              row.updated === n.updatedAt &&
              anchor.quoteSnapshot === n.quote &&
              anchor.legacyBlockId === n.blockId &&
              anchor.resolutionState === m.state,
            "anchor-mismatch",
          );
        }
      }
    }
  }
}
