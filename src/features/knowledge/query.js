export function searchNotes({ notes, tags }, f) {
  const names = new Map(tags.map((t) => [t.id, t.name]));
  const term = f.query?.trim().toLocaleLowerCase();
  const key = f.sort?.startsWith("created") ? "created" : "updated";
  const dir = f.sort?.endsWith("Asc") ? 1 : -1;
  return notes
    .filter((n) => {
      if ((f.favorite && !n.favorite) || (f.untagged && n.tags.length))
        return false;
      if (
        f.tags?.length &&
        !f.tags[f.any ? "some" : "every"]((id) => n.tags.includes(id))
      )
        return false;
      if (
        f.source === "free"
          ? n.references.length
          : f.source && !n.references.some((r) => r.documentId === f.source)
      )
        return false;
      return (
        !term ||
        [
          n.title,
          n.body,
          ...n.tags.map((id) => names.get(id)),
          ...n.references.flatMap((r) => [
            r.anchor.quoteSnapshot,
            r.reflection,
          ]),
        ].some((v) => v?.toLocaleLowerCase().includes(term))
      );
    })
    .sort(
      (a, b) => dir * a[key].localeCompare(b[key]) || a.id.localeCompare(b.id),
    );
}

// Both renderers consume this same projection. Never traverse a filtered-out endpoint.
export function project(
  notes,
  relations,
  { type, center, global, depth = 1, isolation },
) {
  const ids = new Set(notes.map((n) => n.id));
  let edges = relations.filter(
    (e) =>
      (!type || e.typeId === type) &&
      ids.has(e.fromNoteId) &&
      ids.has(e.toNoteId),
  );
  const neighbors = new Map();
  for (const { fromNoteId: a, toNoteId: b } of edges) {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!neighbors.has(x)) neighbors.set(x, new Set());
      neighbors.get(x).add(y);
    }
  }
  const visible = global ? ids : new Set(ids.has(center) ? [center] : []);
  if (!global) {
    let frontier = [...visible];
    for (let i = 0; i < depth && frontier.length; i++) {
      const next = [];
      for (const x of frontier)
        for (const y of neighbors.get(x) ?? [])
          if (!visible.has(y)) {
            visible.add(y);
            next.push(y);
          }
      frontier = next;
    }
  }
  for (const id of visible)
    if (
      (isolation === "only" && neighbors.has(id)) ||
      (isolation === "hide" && !neighbors.has(id))
    )
      visible.delete(id);
  return {
    nodes: notes.filter((n) => visible.has(n.id)),
    edges: edges.filter(
      (e) => visible.has(e.fromNoteId) && visible.has(e.toNoteId),
    ),
  };
}
export function reviewSequence(notes, random) {
  const ids = notes.map((n) => n.id);
  if (random)
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  return { ids, index: 0 };
}
export function prune(sequence, live) {
  const { ids, index } = sequence;
  const before = ids.slice(0, index).filter((id) => live.has(id)).length;
  const remaining = ids.filter((id) => live.has(id));
  return {
    ids: remaining,
    index: Math.max(0, Math.min(before, remaining.length - 1)),
  };
}

// Refresh an existing round only against a completed, matching search.
export function reconcileRound(round, filtered, random) {
  if (!round) return reviewSequence(filtered, random);
  return prune(round, new Set(filtered.map((n) => n.id)));
}
