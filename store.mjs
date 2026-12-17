import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  existsSync,
} from "node:fs";
import path from "node:path";
import {
  randomUUID,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
export function studyStore(data, dist) {
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const keyPath = path.join(data, "encryption.key");
  if (!existsSync(keyPath))
    writeFileSync(keyPath, randomBytes(32), { mode: 0o600, flag: "wx" });
  const key = readFileSync(keyPath);
  const read = (file, fallback) => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return fallback;
      throw e;
    }
  };
  const save = (file, value) => {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = file + "." + randomUUID() + ".tmp";
    writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    renameSync(tmp, file);
  };
  function dir(user) {
    if (!/^[a-f0-9]{24}$/.test(user?.id || "")) fail(401, "请先登录");
    const d = path.join(data, user.id);
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return d;
  }
  function valid(id) {
    if (!/^[a-zA-Z0-9-]{1,60}$/.test(id || "")) fail(404, "文档不存在");
    return id;
  }
  const publicDocs = () => read(path.join(dist, "examples.json"), []);
  function get(user, id) {
    valid(id);
    const pub = publicDocs().find((x) => x.id === id);
    if (pub) return { ...pub, public: true };
    const d = read(path.join(dir(user), id + ".json"), null);
    if (!d || d.deletedAt) fail(404, "文档不存在或无权访问");
    return d;
  }
  function state(user, id) {
    get(user, id);
    return read(path.join(dir(user), valid(id) + ".study.json"), {
      notes: [],
      translations: {},
    });
  }
  function saveState(user, id, value) {
    save(path.join(dir(user), valid(id) + ".study.json"), value);
  }
  function list(user) {
    const d = dir(user);
    return readdirSync(d)
      .filter(
        (f) =>
          f.endsWith(".json") && !f.endsWith(".study.json") && f !== "api.json",
      )
      .map((f) => read(path.join(d, f)))
      .filter((d) => !d.deletedAt)
      .map(({ segments, ...d }) => ({ ...d, segmentCount: segments.length }));
  }
  function upload(user, v) {
    const name = typeof v.name === "string" ? v.name.trim().slice(0, 180) : "";
    if (!/\.(pdf|md|markdown|txt)$/i.test(name))
      fail(400, "请选择 PDF 或 Markdown 文件");
    if (
      typeof v.content !== "string" ||
      v.content.length > 42 * 1024 * 1024 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(v.content)
    )
      fail(400, "文件编码无效或过大");
    const bytes = Buffer.from(v.content, "base64");
    if (bytes.length > 30 * 1024 * 1024 || !bytes.length)
      fail(413, "文件上限 30 MB，且不能为空");
    const type = /\.pdf$/i.test(name) ? "pdf" : "md";
    if (type === "pdf" && !bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
      fail(400, "不是有效的 PDF 文件");
    if (type === "md" && bytes.toString().length > 400000)
      fail(413, "Markdown 上限 40 万字符");
    if (!Array.isArray(v.segments) || v.segments.length > 10000)
      fail(400, "文档段落无效");
    let length = 0;
    const ids = new Set();
    const segments = v.segments.map((s) => {
      if (
        !/^[a-zA-Z0-9-]{1,60}$/.test(s.id || "") ||
        ids.has(s.id) ||
        typeof s.text !== "string" ||
        s.text.length > 400000
      )
        fail(400, "文档段落无效");
      ids.add(s.id);
      length += s.text.length;
      return {
        id: s.id,
        text: s.text,
        page:
          Number.isInteger(s.page) && s.page > 0 && s.page <= 80
            ? s.page
            : null,
        literal: s.literal === true,
      };
    });
    if (length > 2000000) fail(413, "文档文字过多，请分章上传");
    const current = list(user);
    if (
      current.length >= 100 ||
      current.reduce((a, d) => a + d.bytes, 0) + bytes.length >
        300 * 1024 * 1024
    )
      fail(413, "个人文档库上限 100 个文件或 300 MB");
    const id = randomUUID(),
      doc = {
        id,
        name,
        type,
        bytes: bytes.length,
        createdAt: new Date().toISOString(),
        segments,
        public: false,
      };
    writeFileSync(path.join(dir(user), id + ".bin"), bytes, {
      mode: 0o600,
      flag: "wx",
    });
    save(path.join(dir(user), id + ".json"), doc);
    return doc;
  }
  function file(user, id) {
    const doc = get(user, id);
    return {
      doc,
      bytes: readFileSync(
        doc.public
          ? path.join(dist, doc.file)
          : path.join(dir(user), id + ".bin"),
      ),
    };
  }
  function note(user, id, value, noteId) {
    const doc = get(user, id),
      s = state(user, id);
    if (!doc.segments.some((x) => x.id === value.blockId))
      fail(400, "引用段落不存在，请重新选择原文");
    if (
      typeof value.quote !== "string" ||
      !value.quote.trim() ||
      value.quote.length > 6000 ||
      typeof value.body !== "string" ||
      value.body.length > 12000
    )
      fail(400, "引用或笔记内容无效");
    if (!["note", "annotation"].includes(value.kind)) fail(400, "笔记类型无效");
    if (value.kind === "note" && !value.body.trim())
      fail(400, "请写下你的感悟");
    if (!noteId && s.notes.length >= 2000) fail(400, "本篇笔记已达上限");
    const prior = noteId
      ? s.notes.find((n) => n.id === noteId && !n.deletedAt)
      : null;
    if (noteId && !prior) fail(404, "笔记不存在");
    if (prior && prior.updatedAt !== value.updatedAt)
      fail(409, "这条笔记已在其他页面修改，请重新打开后编辑");
    const n = {
      id: prior?.id || randomUUID(),
      blockId: value.blockId,
      quote: value.quote.trim(),
      body: value.body.trim(),
      kind: value.kind,
      createdAt: prior?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (prior) s.notes[s.notes.indexOf(prior)] = n;
    else s.notes.push(n);
    saveState(user, id, s);
    return n;
  }
  function removeNote(user, id, noteId) {
    const s = state(user, id),
      n = s.notes.find((n) => n.id === noteId && !n.deletedAt);
    if (!n) fail(404, "笔记不存在");
    n.deletedAt = new Date().toISOString();
    saveState(user, id, s);
  }
  function translation(user, id, blockId, text, alignment = []) {
    if (!get(user, id).segments.some((s) => s.id === blockId))
      fail(400, "段落不存在");
    if (typeof text !== "string" || text.length > 100000) fail(400, "译文无效");
    const s = state(user, id);
    s.translations[blockId] = text;
    s.alignments ??= {};
    s.alignments[blockId] = alignment;
    saveState(user, id, s);
  }
  const encrypt = (value) => {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    const text = Buffer.concat([
      cipher.update(JSON.stringify(value)),
      cipher.final(),
    ]);
    return {
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      text: text.toString("base64"),
    };
  };
  function settings(user) {
    const d = read(path.join(dir(user), "api.json"), null);
    if (!d) return null;
    const cipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(d.iv, "base64"),
    );
    cipher.setAuthTag(Buffer.from(d.tag, "base64"));
    return JSON.parse(
      Buffer.concat([
        cipher.update(Buffer.from(d.text, "base64")),
        cipher.final(),
      ]).toString(),
    );
  }
  function configure(user, v) {
    if (v.clear) {
      save(path.join(dir(user), "api.json"), null);
      return;
    }
    const cfg = modelConfig(user, v);
    save(path.join(dir(user), "api.json"), encrypt(cfg));
  }
  function modelConfig(user, v) {
    let url;
    try {
      url = new URL(v.baseUrl);
    } catch {
      fail(400, "请输入有效的 API 地址");
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      fail(400, "API 地址须为无账号、查询参数的 HTTPS 地址");
    if (typeof v.model !== "string" || !v.model.trim() || v.model.length > 150)
      fail(400, "请输入模型名称");
    const old = settings(user);
    if (!v.apiKey && old && old.baseUrl !== url.href.replace(/\/$/, ""))
      fail(400, "更换 API 地址时请重新填写密钥");
    const apiKey = v.apiKey || old?.apiKey;
    if (typeof apiKey !== "string" || !apiKey.trim() || apiKey.length > 4096)
      fail(400, "请填写 API 密钥");
    return {
      baseUrl: url.href.replace(/\/$/, ""),
      model: v.model.trim(),
      apiKey: apiKey.trim(),
    };
  }
  return {
    get,
    list,
    upload,
    file,
    state,
    note,
    removeNote,
    translation,
    settings,
    configure,
    modelConfig,
    publicDocs,
  };
}
