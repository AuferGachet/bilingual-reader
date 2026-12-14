// Stable source offsets; document/paragraph IDs stay unchanged for existing notes.
export function sourceUnits(text) {
  const result = [];
  const graphemes = new Intl.Segmenter("und", {
    granularity: "grapheme",
  }).segment(text);
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  for (const line of text.matchAll(/[^\n]+/g)) {
    for (const sentence of segmenter.segment(line[0])) {
      let start = line.index + sentence.index,
        end = start + sentence.segment.length;
      while (start < end && /\s/.test(text[start])) start++;
      while (end > start && /\s/.test(text[end - 1])) end--;
      while (end - start > 240) {
        let cut = start + 240;
        const clause = text.slice(start, cut).search(/[,;:]\s+[^,;:]*$/);
        if (clause > 60) cut = start + clause + 1;
        else {
          const space = text.lastIndexOf(" ", cut);
          if (space > start + 60) cut = space;
        }
        const boundary = graphemes.containing(cut);
        cut =
          boundary.index > start
            ? boundary.index
            : boundary.index + boundary.segment.length;
        result.push({ start, end: cut, source: text.slice(start, cut) });
        start = cut;
        while (start < end && /\s/.test(text[start])) start++;
      }
      if (end > start)
        result.push({ start, end, source: text.slice(start, end) });
    }
  }
  return result;
}
export function alignedResult(source, translations) {
  const units = sourceUnits(source);
  if (
    !Array.isArray(translations) ||
    translations.length !== units.length ||
    translations.some(
      (t) => typeof t !== "string" || !t.trim() || t.length > 20000,
    )
  )
    throw Error("模型没有返回完整的短句对齐译文，请重试。");
  let translation = "",
    alignment = [];
  units.forEach((u, i) => {
    if (i)
      translation += source.slice(units[i - 1].end, u.start).includes("\n")
        ? "\n"
        : " ";
    const target = translations[i].trim(),
      start = translation.length;
    translation += target;
    alignment.push({
      sourceStart: u.start,
      sourceEnd: u.end,
      targetStart: start,
      targetEnd: translation.length,
    });
  });
  return { translation, alignment };
}
// Match rendered text to source in order, skipping Markdown syntax and whitespace.
export function renderedOffsets(source, rendered) {
  const searchable = source.replace(
    /\]\([^)]*\)/g,
    (match) => "]" + " ".repeat(match.length - 1),
  );
  let cursor = 0;
  const map = [];
  for (let i = 0; i < rendered.length; i++) {
    const c = rendered[i];
    if (/\s/.test(c)) {
      map.push(null);
      continue;
    }
    let at = searchable.indexOf(c, cursor);
    if (at < 0) {
      map.push(null);
      continue;
    }
    map.push(at);
    cursor = at + 1;
  }
  return map;
}
export function overlappingUnits(alignment, start, end) {
  return alignment.filter((a) => a.sourceStart < end && a.sourceEnd > start);
}
