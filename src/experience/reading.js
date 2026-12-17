import { flatText, textRange } from "../precise-highlight.js";
import { t } from "./locale.js";
const verbs = new Set(
  "read write want ask use think learn reflect connect create find explore build know understand make take share see say show start have has had do does did can could would will may is was are were be been being look keep need save grow remember change understand work become go give help move run teach like love discuss study improve consider choose believe test explain opens creates makes means helps helps".split(
    " ",
  ),
);
const nouns = new Set(
  "reading reader book books page pages document documents person people way world word words language time day life story stories idea ideas note notes thought thoughts author question questions text knowledge memory mind meaning problem example examples experience process system data model models attention learning research information science context curiosity answer answers student students teacher water city home brain paper paragraph translation sentence sentences ability child children result results theory reason line lines".split(
    " ",
  ),
);
export function classify(text) {
  const ranges = [];
  let prev = "";
  for (const match of text.matchAll(/[a-z]+(?:'[a-z]+)?/gi)) {
    const word = match[0].toLowerCase();
    const verb =
      verbs.has(word) ||
      verbs.has(word.replace(/(ing|ed|s)$/, "")) ||
      (word.length > 5 && /(ize|ised|ifies|ates|ating|ized)$/.test(word));
    const noun =
      nouns.has(word) ||
      (word.length > 5 &&
        /(tions?|ments?|ness|ities|ism|ships?|ences?)$/.test(word));
    const kind =
      verb && (!noun || prev === "to") ? "verb" : noun ? "noun" : null;
    if (kind)
      ranges.push({ kind, start: match.index, end: match.index + word.length });
    prev = word;
  }
  return ranges;
}
export function languageLayer({ left, parse, signal }, host) {
  let cache;
  const box = document.createElement("span");
  box.className = "pos";
  host.append(box);
  const flags = {};
  function draw() {
    if (!CSS.highlights) {
      box.title = t("当前浏览器不支持词性标识");
      return;
    }
    if (!cache && Object.values(flags).some(Boolean)) {
      cache = { noun: [], verb: [] };
      for (const s of parse.segments) {
        if (!s.reliable) continue;
        const flat = flatText(left, s.id);
        if (flat.text !== s.text) continue;
        for (const { kind, start, end } of classify(s.text))
          cache[kind].push(textRange(flat, start, end));
      }
    }
    for (const kind of ["noun", "verb"]) {
      const ranges = flags[kind] ? cache[kind] : [];
      const high = new Highlight();
      for (const r of ranges) if (r) high.add(r);
      CSS.highlights.set(kind, high);
    }
  }
  left.addEventListener(
    "pdf-rendered",
    () => {
      cache = null;
      if (Object.values(flags).some(Boolean)) draw();
    },
    { signal },
  );
  for (const kind of ["noun", "verb"]) {
    const label = document.createElement("label"),
      input = document.createElement("input");
    input.type = "checkbox";
    input.disabled = !CSS.highlights;
    label.append(input, t(kind === "noun" ? "名词" : "动词"));
    label.title = t("仅本机英文词性推测，可能有误");
    input.onchange = () => {
      flags[kind] = input.checked;
      draw();
    };
    box.append(label);
  }
  signal.addEventListener(
    "abort",
    () => {
      box.remove();
      for (const kind of ["noun", "verb"]) CSS.highlights?.delete(kind);
    },
    { once: true },
  );
}
export function markdownTools(textarea) {
  const tools = document.createElement("div");
  tools.className = "md-tools";
  textarea.before(tools);
  for (const [label, before, after] of [
    ["B", "**", "**"],
    ["I", "*", "*"],
    ["H2", "## ", ""],
    ["❝", "> ", ""],
    ["•", "- ", ""],
    ["</>", "`", "`"],
    ["↗", "[", "](https://)"],
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.title = before + "…" + after;
    b.onclick = () => {
      const { selectionStart: start, selectionEnd: end, value } = textarea;
      textarea.setRangeText(
        before + value.slice(start, end) + after,
        start,
        end,
      );
      textarea.focus();
      textarea.setSelectionRange(start + before.length, end + before.length);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    };
    tools.append(b);
  }
}
export function matchesMark(mark, category, style, color) {
  return (
    (!category || mark.categories.includes(category)) &&
    (!style || mark.style === style) &&
    (!color || mark.color === color)
  );
}
