// The submitted snapshot must survive edits, reloads and a second lost reply.
// Replaying the identical operation returns its owner-scoped transaction receipt.
export async function submitEdit(
  value,
  pending,
  {
    send,
    readNote,
    checkpoint,
    expectedRevision = (request) => request.revision + 1,
  },
) {
  async function post(request) {
    let receipt;
    try {
      receipt = await send(request);
    } catch (error) {
      // Explicit validation rejections have no committed receipt.
      if ([400, 404, 409, 413].includes(error.status)) checkpoint(value, null);
      throw error;
    }
    if (
      !receipt?.id ||
      receipt.revision !== expectedRevision(request) ||
      (request.id && receipt.id !== request.id)
    )
      throw Error("尚未收到有效保存回执");
    return receipt;
  }
  if (pending) {
    const receipt = await post(pending);
    if (pending.operationId === value.operationId) return receipt;
    const next = { ...value, id: receipt.id, revision: receipt.revision };
    if (pending.kind === "note" && pending.source) {
      // Create and append both put the new reference last. Use that fact only
      // at the exact acknowledged revision, before any reorder or deletion.
      const note = await readNote(receipt.id);
      const ref = note?.references.at(-1);
      if (
        note?.revision !== receipt.revision ||
        !ref ||
        ref.documentId !== pending.source.documentId ||
        ref.anchor.parseId !== pending.source.parseId ||
        ref.anchor.quoteSnapshot !== pending.source.quoteSnapshot
      )
        throw Object.assign(Error("来源已变化，请对照最新记录"), {
          status: 409,
        });
      next.referenceId = ref.id;
      next.referenceRevision = ref.revision;
      if (pending.action === "append") next.action = "reference";
    } else if (pending.kind === "note" && pending.referenceId) {
      next.referenceRevision = pending.referenceRevision + 1;
    }
    if (pending.kind === "relation") {
      // The acknowledged endpoints may already be reversed or normalized.
      // Never apply the same reversal a second time on a lost response.
      if (
        value.fromNoteId !== pending.fromNoteId ||
        value.toNoteId !== pending.toNoteId
      )
        throw Object.assign(
          Error("此前关系已保存，端点发生变化，请核对后另建"),
          { status: 409 },
        );
      let from = pending.fromNoteId,
        to = pending.toNoteId;
      if (pending.reverse || (pending.direction === "both" && from > to))
        [from, to] = [to, from];
      next.fromNoteId = from;
      next.toNoteId = to;
      next.reverse =
        next.direction === "single" &&
        (value.reverse ? value.toNoteId : value.fromNoteId) !== from;
    }
    Object.assign(value, next);
    delete value.source;
    delete value.confirmDuplicate;
  }
  const request = structuredClone(value);
  checkpoint(value, request);
  return post(request);
}
