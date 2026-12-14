// A draft has its own identity, even when two tabs edit the same revision.
export function localDrafts(owner, storage = localStorage) {
  const prefix = "reader:study:" + owner + ":";
  function list() {
    return Array.from({ length: storage.length }, (_, i) => storage.key(i))
      .filter((k) => k?.startsWith(prefix))
      .map((k) => JSON.parse(storage.getItem(k)))
      .filter((d) => d?.owner === owner)
      .sort((a, b) => b.updated - a.updated);
  }
  function save(payload, previous, pending) {
    // Publish a new immutable key before removing just the version we edited.
    // Concurrent tabs can fork without a check-then-overwrite race.
    const draft = {
      owner,
      id: crypto.randomUUID(),
      baseRevision: payload.revision,
      payload: structuredClone(payload),
      pending: structuredClone(pending),
      updated: Date.now(),
    };
    storage.setItem(prefix + draft.id, JSON.stringify(draft));
    clear(previous);
    return draft;
  }
  function clear(draft) {
    if (draft?.owner === owner) storage.removeItem(prefix + draft.id);
  }
  return { list, save, clear };
}
