import { localDrafts } from "../local-drafts.js";
import { submitEdit } from "../study-submit.js";

// Persist only the recovery handle and receipt expectations, never model output.
// A separate namespace keeps these entries out of the ordinary note editor.
export function adoptionJournal(owner, call, storage) {
  const drafts = localDrafts("adoption:" + owner, storage);
  function pending() {
    return drafts.list()[0];
  }
  async function submit(request, draft) {
    let entry = draft;
    const receipt = await submitEdit(request, draft?.pending, {
      checkpoint(value, snapshot) {
        if (snapshot) entry = drafts.save(value, entry, snapshot);
        else drafts.clear(entry);
      },
      expectedRevision: (r) => r.revision + 1 + r.attachments,
      send: ({ operationId }) =>
        call("adopt", { ticket: operationId, confirm: true }),
    });
    return { receipt, entry };
  }
  return {
    pending,
    clear: drafts.clear,
    start({ ticket, target, sources }) {
      if (pending()) throw Error("请先核对此前的采纳结果");
      // Each distinct attached reference bumps the note revision once.
      const attachments = target.attach
        ? new Set(
            sources
              .filter((s) => s.ranges)
              .map((s) => JSON.stringify([s.documentId, s.parseId, s.ranges])),
          ).size
        : 0;
      return submit({
        operationId: ticket,
        id: target.id,
        kind: target.kind,
        revision: target.revision ?? 0,
        attachments,
      });
    },
    async check(entry) {
      const r = entry.pending;
      const state = await call("adoptionStatus", { ticket: r.operationId });
      if (state.status === "committed") {
        const result = state.receipt;
        if (
          !result?.id ||
          (r.id && r.id !== result.id) ||
          result.revision !== r.revision + 1 + r.attachments
        )
          throw Error("采纳回执与原提交不一致");
      } else if (!["pending", "expired"].includes(state.status))
        throw Error("尚未收到有效采纳状态");
      return state;
    },
    retry: (entry) => submit(entry.payload, entry),
  };
}
