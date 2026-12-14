import { createHash } from "node:crypto";
import { pdfPage, specs, textParse } from "../../src/snapshot.js";
import { fail } from "../../store.mjs";
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
const invalid = () => fail(400, "解析快照或原件校验失败");

function validatePDF(meta, segments) {
  if (
    meta.parserName !== "pdfjs" ||
    !/^\d+\.\d+\.\d+$/.test(meta.parserVersion) ||
    !Number.isInteger(meta.pageCount) ||
    meta.pageCount < 1 ||
    meta.pageCount > 80 ||
    Object.entries(specs).some(([k, v]) => meta[k] !== v)
  )
    invalid();
  const pages = Array.from({ length: meta.pageCount }, () => []);
  let prev = 0,
    count = 0;
  for (const s of segments) {
    if (
      !Number.isInteger(s.page) ||
      s.page < 1 ||
      s.page > meta.pageCount ||
      s.page < prev ||
      !Array.isArray(s.mapping) ||
      !s.mapping.length
    )
      invalid();
    prev = s.page;
    const items = pages[prev - 1];
    for (const m of s.mapping) {
      if (
        ++count > 100000 ||
        !Number.isInteger(m.index) ||
        m.index < items.length ||
        m.index > 100000 ||
        typeof m.str !== "string" ||
        !m.str.isWellFormed() ||
        !["ltr", "rtl", "ttb"].includes(m.dir)
      )
        invalid();
      items[m.index] = m;
    }
  }
  const expected = pages.flatMap((items, i) => pdfPage(items, i + 1));
  if (JSON.stringify(expected) !== JSON.stringify(segments)) invalid();
}

export function validateSnapshot(bytes, format, snapshot) {
  try {
    const { snapshotHash, ...body } = snapshot;
    const { segments, ...meta } = body;
    if (
      !Array.isArray(segments) ||
      segments.length > 10000 ||
      digest(bytes) !== meta.sha256 ||
      digest(JSON.stringify(body)) !== snapshotHash
    )
      invalid();
    if (format === "pdf") {
      if (bytes.subarray(0, 5).toString() !== "%PDF-") invalid();
      validatePDF(meta, segments);
    } else {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (text.length > 400000 || text.includes("\0")) invalid();
      const expected = { ...textParse(text, format), sha256: meta.sha256 };
      if (JSON.stringify(expected) !== JSON.stringify(body)) invalid();
    }
    let total = 0;
    const rows = segments.map((s) => {
      if (!s.text.isWellFormed() || (total += s.text.length) > 2000000)
        invalid();
      return { ...s, sourceHash: digest(s.text) };
    });
    return { metadata: JSON.stringify({ ...meta, snapshotHash }), rows };
  } catch {
    invalid();
  }
}
