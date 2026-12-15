import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { digest } from "../../server/domain/snapshot.js";
import { legacyStudy } from "../../server/domain/legacy-study.js";
import { checkConfigs } from "../../server/infrastructure/backup.js";

export function check(ok, code) {
  if (!ok) throw Object.assign(Error(code), { reason: code });
}
export function sandbox(dir, pattern) {
  check(
    dir &&
      resolve(dir) === dir &&
      dirname(dir) === realpathSync(tmpdir()) &&
      pattern.test(basename(dir)),
    "unsafe-directory",
  );
}
export function tree(root) {
  const files = new Map(),
    dirs = [];
  function walk(path) {
    const stat = lstatSync(join(root, path));
    check(
      stat.isDirectory() &&
        (process.platform === "win32" ||
          (stat.uid === process.geteuid() && (path || !(stat.mode & 63)))),
      "unsafe-directory",
    );
    if (path) dirs.push(path);
    for (const name of readdirSync(join(root, path)).sort()) {
      const key = path ? path + "/" + name : name;
      const f = join(root, key),
        s = lstatSync(f);
      if (s.isDirectory()) walk(key);
      else {
        check(s.isFile() && s.nlink === 1, "unsafe-file");
        files.set(key, () => readFileSync(f));
      }
    }
  }
  walk("");
  return { files, dirs };
}
export const hash = (v) => digest(JSON.stringify(v));
const uuid = (v) =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const validId = (v) => typeof v === "string" && /^[a-zA-Z0-9-]{1,60}$/.test(v);
const date = (v) =>
  typeof v === "string" &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
function fields(o, keys) {
  check(o && typeof o === "object" && !Array.isArray(o), "bad-object");
  check(
    Object.keys(o).every((k) => keys.split(" ").includes(k)),
    "unknown-field",
  );
}
function manifestFor(files) {
  const manifest = [];
  for (const [k, get] of files) {
    const b = get();
    manifest.push({ file: hash(k), bytes: b.length, sha256: digest(b) });
  }
  return manifest;
}

// SHA of the frozen tree for an independently approved offline copy.
export function inventoryDigest(source) {
  sandbox(source, /^rrc-legacy-[a-zA-Z0-9]{6}$/);
  const { files, dirs } = tree(source);
  return hash([manifestFor(files), dirs]);
}
export function inspect(source, approvedDigest) {
  sandbox(source, /^rrc-legacy-[a-zA-Z0-9]{6}$/);
  const { files, dirs } = tree(source);
  const read = (k) => {
    check(files.has(k), "missing-file");
    return files.get(k)();
  };
  function json(k) {
    const b = read(k);
    try {
      return JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(b));
    } catch {
      check(false, "bad-json");
    }
  }
  const marker = json("snapshot.json");
  fields(marker, "kind version producer");
  check(
    (approvedDigest
      ? marker.kind === "offline-copy" && /^[a-f0-9]{64}$/.test(approvedDigest)
      : marker.kind === "synthetic") && marker.version === 1,
    "synthetic-only",
  );
  const manifest = manifestFor(files),
    issues = [],
    accounts = [],
    examples = new Map(),
    used = new Set([
      "snapshot.json",
      "public/examples.json",
      "data/encryption.key",
    ]);
  const report = { accounts: [], totals: {}, issues, manifest };
  function guard(key, fn) {
    try {
      fn();
    } catch (e) {
      issues.push({ file: hash(key), code: e.reason || "invalid-record" });
    }
  }
  report.input = hash([manifest, dirs]);
  if (approvedDigest)
    check(report.input === approvedDigest, "copy-digest-mismatch");
  for (const d of dirs)
    if (!/^(public|data(\/[0-9a-f]{24})?)$/.test(d))
      issues.push({ file: hash(d), code: "unknown-directory" });
  check(
    dirs.includes("data") && dirs.includes("public"),
    "missing-directories",
  );
  guard("data/encryption.key", () =>
    check(read("data/encryption.key").length === 32, "invalid-key"),
  );
  function doc(d, bin, pub) {
    fields(
      d,
      "id name type bytes segments createdAt public deletedAt" +
        (pub ? " file" : ""),
    );
    check(
      typeof d.name === "string" &&
        d.name &&
        d.bytes > 0 &&
        Number.isSafeInteger(d.bytes) &&
        (d.type === "md"
          ? /\.(md|markdown|txt)$/i.test(d.name)
          : d.type === "pdf" && /\.pdf$/i.test(d.name)),
      "invalid-format",
    );
    check(
      pub
        ? d.id === "example-" + d.type && !d.deletedAt
        : uuid(d.id) &&
            !d.public &&
            date(d.createdAt) &&
            (!d.deletedAt || date(d.deletedAt)),
      "invalid-metadata",
    );
    check(files.has(bin), "missing-original");
    used.add(bin);
    const bytes = read(bin);
    check(bytes.length === d.bytes, "size-mismatch");
    if (d.type === "pdf")
      check(bytes.subarray(0, 5).toString() === "%PDF-", "invalid-pdf");
    else {
      let value;
      try {
        value = new TextDecoder("utf8", { fatal: true }).decode(bytes);
      } catch {
        check(false, "invalid-utf8");
      }
      check(!value.includes("\0"), "invalid-text");
    }
    check(Array.isArray(d.segments), "invalid-segments");
    const ids = new Set();
    for (const s of d.segments) {
      fields(s, "id text literal page" + (pub ? " translation alignment" : ""));
      check(
        validId(s.id) &&
          !ids.has(s.id) &&
          typeof s.text === "string" &&
          s.text.isWellFormed() &&
          (s.page == null || (Number.isInteger(s.page) && s.page > 0)) &&
          (s.literal === undefined || typeof s.literal === "boolean"),
        "invalid-segment",
      );
      ids.add(s.id);
    }
    return { d, bytes: files.get(bin), pub };
  }
  guard("public/examples.json", () => {
    for (const d of json("public/examples.json")) {
      check(
        !examples.has(d.id) && d.file === "example." + d.type,
        "invalid-example",
      );
      examples.set(d.id, doc(d, "public/" + d.file, true));
    }
  });
  report.examples = examples.size;
  report.builtIn = { translations: 0, alignments: 0 };
  for (const { d } of examples.values())
    for (const segment of d.segments) {
      if (segment.translation) report.builtIn.translations++;
      if (segment.alignment?.length) report.builtIn.alignments++;
    }
  for (const dir of dirs.filter((d) => /^data\/[a-f0-9]{24}$/.test(d))) {
    const owner = dir.slice(5),
      docs = new Map(),
      counts = {
        documents: 0,
        deletedDocuments: 0,
        overlays: 0,
        notes: 0,
        deletedNotes: 0,
        annotations: 0,
        withBody: 0,
        deletedAnnotations: 0,
        deletedWithBody: 0,
        translations: 0,
        alignments: 0,
        configs: 0,
      };
    report.accounts.push({ owner: hash(owner), counts });
    const api = dir + "/api.json";
    if (files.has(api)) {
      used.add(api);
      guard(api, () => {
        const v = json(api);
        if (v !== null) {
          fields(v, "iv tag text");
          check(
            Buffer.from(v.iv, "base64").length === 12 &&
              Buffer.from(v.tag, "base64").length === 16,
            "invalid-ciphertext",
          );
        }
        try {
          counts.configs = checkConfigs(join(source, "data"), [
            owner + "/api.json",
          ]);
        } catch {
          check(false, "config-decryption");
        }
      });
    }
    const keys = [...files.keys()].filter(
      (k) => k.startsWith(dir + "/") && k !== api,
    );
    for (const k of keys.filter(
      (k) => k.endsWith(".json") && !k.endsWith(".study.json"),
    )) {
      used.add(k);
      guard(k, () => {
        const d = json(k);
        check(
          k === dir + "/" + d.id + ".json" && !docs.has(d.id),
          "id-mismatch",
        );
        docs.set(d.id, doc(d, k.slice(0, -5) + ".bin", false));
        counts[d.deletedAt ? "deletedDocuments" : "documents"]++;
      });
    }
    for (const k of keys.filter((k) => k.endsWith(".study.json"))) {
      used.add(k);
      guard(k, () => {
        const id = k.slice(dir.length + 1, -11);
        if (examples.has(id)) {
          docs.set(id, { ...examples.get(id) });
          counts.overlays++;
        }
        const study = json(k);
        check(docs.has(id), "orphan-study");
        fields(study, "notes translations alignments");
        check(Array.isArray(study.notes), "invalid-notes");
        const ids = new Set();
        for (const n of study.notes) {
          check(!ids.has(n.id), "duplicate-study-id");
          fields(n, "id kind body quote blockId createdAt updatedAt deletedAt");
          check(
            uuid(n.id) &&
              validId(n.blockId) &&
              date(n.createdAt) &&
              date(n.updatedAt) &&
              (!n.deletedAt || date(n.deletedAt)),
            "invalid-note",
          );
          ids.add(n.id);
          const result = legacyStudy(id, n);
          check(
            (!result.needsReview || result.tombstone) &&
              typeof n.quote === "string" &&
              n.quote.trim(),
            "invalid-study",
          );
          const key =
            n.kind === "note"
              ? n.deletedAt
                ? "deletedNotes"
                : "notes"
              : n.deletedAt
                ? n.body.trim()
                  ? "deletedWithBody"
                  : "deletedAnnotations"
                : n.body.trim()
                  ? "withBody"
                  : "annotations";
          counts[key]++;
        }
        for (const field of ["translations", "alignments"]) {
          const dict = Object.hasOwn(study, field) ? study[field] : {};
          check(
            dict && typeof dict === "object" && !Array.isArray(dict),
            "invalid-translation",
          );
          for (const [key, v] of Object.entries(dict)) {
            check(
              validId(key) &&
                (field === "translations"
                  ? typeof v === "string" && v.trim()
                  : Array.isArray(v)),
              "invalid-translation",
            );
            counts[field]++;
          }
        }
        docs.get(id).study = study;
      });
    }
    accounts.push({ owner, docs, api: files.get(api) });
    for (const [k, v] of Object.entries(counts))
      report.totals[k] = (report.totals[k] || 0) + v;
  }
  if (!accounts.length) issues.push({ code: "no-account-directories" });
  for (const k of files.keys())
    if (!used.has(k)) issues.push({ file: hash(k), code: "orphan-or-unknown" });
  return {
    report,
    accounts,
    examples,
    key: files.get("data/encryption.key"),
    language: marker.producer === "reader-v1-zh" ? "zh-CN" : "unknown",
  };
}
