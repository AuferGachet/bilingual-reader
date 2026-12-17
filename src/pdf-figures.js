// Derive groups from the saved PDF text layer without rewriting snapshot IDs.
const caption =
  /^(?:fig(?:ure)?\.?|图)\s*[A-Z]?\d+(?:\.\d+)*[a-z]?\s*(?:[|:：.。—–-](?!\d)|$)/i;
export function figureLabels(segments) {
  const groups = new Map();
  const headers = new Set();
  let page;
  for (const s of segments) {
    if (s.page && s.page !== page) {
      page = s.page;
      headers.add(s.text.trim());
    }
  }
  for (const [i, s] of segments.entries()) {
    const cap = s.mapping?.[0];
    if (!s.page || !cap?.height || !caption.test(s.text.trim())) continue;
    let start = i;
    while (start > 0) {
      const label = segments[start - 1],
        first = label.mapping?.[0],
        text = label.text.trim();
      if (
        label.page !== s.page ||
        !first ||
        caption.test(text) ||
        (headers.has(text) &&
          text.length > 40 &&
          first.transform[5] - cap.transform[5] > cap.height * 4) ||
        text.length > 250 ||
        (/[.!?。！？]\s*$/.test(text) && text.length > 50) ||
        !(
          first.height > 0 &&
          first.height < cap.height * 0.94 &&
          first.transform[5] > cap.transform[5] + cap.height
        )
      )
        break;
      start--;
    }
    const labels = segments.slice(start, i);
    if (
      labels.length < 4 ||
      labels.filter((x) => x.text.length <= 40).length < labels.length * 0.5
    )
      continue;
    const group = { labels, include: false };
    for (const item of labels) groups.set(item, group);
  }
  return groups;
}
export function translationQueue(segments, groups) {
  return segments.filter(
    (s) => s.text.trim() && groups.get(s)?.include !== false,
  );
}
