import { digest } from "./snapshot.js";

// Pure compatibility projection only. Never opens legacy files or writes to a store.
// A legacy block ID lacks verified offsets. Keep its quote pending mapping.
export function legacyStudy(documentId, record) {
  const { kind, id, body, quote, blockId, createdAt, updatedAt, deletedAt } =
    record;
  const result = { original: structuredClone(record) };
  if (
    !["annotation", "note"].includes(kind) ||
    typeof id !== "string" ||
    !id ||
    typeof body !== "string" ||
    typeof quote !== "string" ||
    !quote.trim() ||
    (kind === "note" && !body.trim())
  )
    return { ...result, needsReview: true };
  if (kind === "annotation" && deletedAt)
    return { ...result, tombstone: true, needsReview: !!body.trim() };
  const derived = (type) =>
    digest(JSON.stringify([documentId, kind, id, type]));
  const anchor = () => ({
    documentId,
    blockId,
    quoteSnapshot: quote,
    resolutionState: "unresolved",
    ranges: [],
  });
  if (kind === "annotation")
    result.annotation = {
      id,
      style: "highlight",
      color: "#d4bd55",
      anchor: anchor(),
      createdAt,
      updatedAt,
    };
  if (body.trim()) {
    result.note = {
      id: kind === "note" ? id : derived("note"),
      createdAt,
      updatedAt,
      deletedAt,
      body: body
        .replace(/[\\\x60*_{}\[\]()#+.!|<>~&=$-]/g, "\\$&")
        .replace(/\n/g, "  \n"),
      references: [{ id: derived("reference"), anchor: anchor() }],
    };
  }
  return result;
}
