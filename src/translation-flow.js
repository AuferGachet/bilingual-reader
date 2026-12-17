// Reflow only the view. Stored offsets and exported text refer to the raw translation.
export function translationFlow(segment, text) {
  if (!segment.page || segment.literal || !/\p{Script=Han}/u.test(text))
    return text;
  const lines = text.split(/\r?\n/);
  const structured =
    /^(?:\s*(?:[-+*•●▪◦]|\d+[.)、]|#{1,6})\s|\s*\|| {4}|\t)|\t|\|.*\|/;
  return lines
    .map((line, i) => {
      const prev = lines[i - 1];
      if (!i) return line;
      if (
        !prev.trim() ||
        !line.trim() ||
        structured.test(line) ||
        structured.test(prev)
      )
        return "\n" + line;
      const join =
        /[\p{Script=Han}，。；：？！、”）》】]$/u.test(prev) ||
        /^[\p{Script=Han}，。；：？！、“（《【]/u.test(line);
      return (join ? "" : " ") + line;
    })
    .join("");
}
