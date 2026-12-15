import Database from "better-sqlite3";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  createHmac,
} from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  realpathSync,
  lstatSync,
  existsSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { openIsolatedDatabase } from "./db/connection.js";
import { digest } from "../domain/snapshot.js";
import { watermark, drainPurge, replay } from "./purge.js";

const temp = (prefix) => mkdtempSync(join(realpathSync(tmpdir()), prefix));
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const read = (root, path) => {
  const file = join(root, path);
  check(lstatSync(file).isFile(), "Missing regular file");
  return readFileSync(file);
};
function write(root, path, bytes) {
  mkdirSync(dirname(join(root, path)), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, path), bytes, {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}
function keyFor(key, purpose) {
  check(
    Buffer.isBuffer(key) && key.length === 32,
    "External 256-bit recovery key required",
  );
  return createHmac("sha256", key).update(purpose).digest();
}
function seal(bytes, key, path) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(path));
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function open(bytes, key, path) {
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(path));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
}
function configPaths(root) {
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^[a-f0-9]{24}$/.test(e.name))
    .map((e) => e.name + "/api.json")
    .filter((p) => existsSync(join(root, p)))
    .sort();
}
export function checkConfigs(root, paths) {
  const key = read(root, "encryption.key");
  check(key.length === 32, "Invalid recovered master key");
  let decrypted = 0;
  for (const path of paths) {
    const data = JSON.parse(read(root, path));
    if (data === null) continue;
    const cipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(data.iv, "base64"),
    );
    cipher.setAuthTag(Buffer.from(data.tag, "base64"));
    const value = JSON.parse(
      Buffer.concat([
        cipher.update(Buffer.from(data.text, "base64")),
        cipher.final(),
      ]),
    );
    check(
      typeof value.apiKey === "string" && value.apiKey.length,
      "Invalid model config",
    );
    decrypted++;
  }
  return decrypted;
}
function originals(db) {
  return db
    .prepare(
      "SELECT owner,id,bytes,sha256 FROM documents WHERE id NOT LIKE 'example-%' ORDER BY owner,id",
    )
    .all()
    .map((row) => {
      check(
        /^[a-f0-9]{24}$/.test(row.owner) && /^[a-f0-9-]{36}$/.test(row.id),
        "Invalid original ID",
      );
      return { ...row, path: row.owner + "/" + row.id + ".bin" };
    });
}
function verify(db, root) {
  check(
    db.pragma("integrity_check", { simple: true }) === "ok" &&
      !db.pragma("foreign_key_check").length,
    "Database integrity failed",
  );
  const rows = originals(db);
  for (const row of rows) {
    const bytes = read(root, row.path);
    check(
      row.bytes === bytes.length && digest(bytes) === row.sha256,
      "Original SHA-256 mismatch",
    );
  }
  const decrypted = checkConfigs(root, configPaths(root));
  return {
    integrity: "ok",
    foreignKeyErrors: 0,
    originals: rows.length,
    decrypted,
  };
}
function signature(manifest, key) {
  return createHmac("sha256", keyFor(key, "manifest"))
    .update(JSON.stringify(manifest))
    .digest("hex");
}
function unpack(folder, key, target, commit) {
  const { manifest, mac } = JSON.parse(read(folder, "manifest.json"));
  check(
    mac === signature(manifest, key) &&
      manifest.complete &&
      manifest.commit === commit,
    "Unverified manifest or application version",
  );
  for (const [i, { path, size, sha256 }] of manifest.files.entries()) {
    check(
      /^(rrc\.sqlite3|encryption\.key|[a-f0-9]{24}\/(api\.json|[a-f0-9-]{36}\.bin))$/.test(
        path,
      ),
      "Invalid manifest path",
    );
    const bytes = open(
      read(folder, i + ".enc"),
      keyFor(key, manifest.id),
      path,
    );
    check(
      bytes.length === size && digest(bytes) === sha256,
      "Backup checksum mismatch",
    );
    write(target, path, bytes);
  }
  const db = new Database(join(target, "rrc.sqlite3"), {
    readonly: true,
    fileMustExist: true,
  });
  try {
    check(
      manifest.schema === db.pragma("user_version", { simple: true }) &&
        JSON.stringify(manifest.watermark) === JSON.stringify(watermark(db)),
      "Snapshot version mismatch",
    );
    verify(db, target);
  } finally {
    db.close();
  }
  return manifest;
}
export function backupStatus(db) {
  return (
    db
      .prepare("SELECT success,failure FROM backup_status WHERE id=1")
      .get() ?? { success: null, failure: null }
  );
}
// Only explicitly provisioned isolated stores. The recovery key is never put into the bundle.
export async function backup(connection, { destination, key, commit }) {
  const { db, directory } = connection;
  const scratch = temp("rrc-backup-");
  let staging;
  const id = randomUUID();
  try {
    check(/^[0-9a-f]{40}$/.test(commit), "Application commit required");
    const wrapping = keyFor(key, id);
    check(
      !realpathSync(destination).startsWith(directory),
      "Use a separate backup destination",
    );
    check(
      !key.equals(read(directory, "encryption.key")),
      "Use an independent recovery key",
    );
    staging = mkdtempSync(join(destination, ".partial-"));
    const paths = ["encryption.key", ...configPaths(directory)];
    const hashes = paths.map((p) => digest(read(directory, p)));
    // Online backup captures the exact set of immutable originals. If purge
    // wins the race, fail this backup rather than publishing a partial set.
    const file = join(scratch, "online.sqlite3");
    await db.backup(file);
    const copy = new Database(file, { readonly: true, fileMustExist: true });
    const manifest = { id, commit, time: new Date().toISOString(), files: [] };
    try {
      manifest.schema = copy.pragma("user_version", { simple: true });
      manifest.watermark = watermark(copy);
      function add(path, bytes) {
        write(
          staging,
          manifest.files.length + ".enc",
          seal(bytes, wrapping, path),
        );
        manifest.files.push({
          path,
          size: bytes.length,
          sha256: digest(bytes),
        });
      }
      add("rrc.sqlite3", read(scratch, "online.sqlite3"));
      for (const row of originals(copy)) {
        const bytes = read(directory, row.path);
        check(
          bytes.length === row.bytes && digest(bytes) === row.sha256,
          "Original SHA-256 mismatch",
        );
        add(row.path, bytes);
      }
      check(
        JSON.stringify(paths.slice(1)) ===
          JSON.stringify(configPaths(directory)),
        "Configuration changed",
      );
      paths.forEach((path, i) => {
        const bytes = read(directory, path);
        check(hashes[i] === digest(bytes), "Configuration changed");
        add(path, bytes);
      });
    } finally {
      copy.close();
    }
    manifest.complete = true;
    write(
      staging,
      "manifest.json",
      JSON.stringify({ manifest, mac: signature(manifest, key) }),
    );
    unpack(staging, key, scratch, commit);
    drainPurge(connection);
    const folder = join(destination, id);
    renameSync(staging, folder);
    db.prepare(
      "INSERT INTO backup_status VALUES(1,?,NULL) ON CONFLICT(id) DO UPDATE SET success=excluded.success,failure=NULL",
    ).run(manifest.time);
    return { folder, manifest };
  } catch (e) {
    db.prepare(
      "INSERT INTO backup_status VALUES(1,NULL,?) ON CONFLICT(id) DO UPDATE SET failure=excluded.failure",
    ).run(new Date().toISOString());
    throw e;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    if (staging && existsSync(staging))
      rmSync(staging, { recursive: true, force: true });
  }
}
// Restore never replaces a running directory. Require a trusted, current
// watermark from outside the bundle, and check it again after replay.
export function restore({ folder, key, commit, journal, latest }) {
  const directory = temp("rrc-b0-");
  let connection;
  try {
    const manifest = unpack(folder, key, directory, commit);
    connection = openIsolatedDatabase(directory);
    const expected = latest();
    const replayed = replay(connection, journal, expected);
    const report = verify(connection.db, directory);
    check(
      JSON.stringify(latest()) === JSON.stringify(expected),
      "Purge watermark advanced",
    );
    return {
      connection,
      report: {
        ...report,
        snapshot: manifest.id,
        sourceSchema: manifest.schema,
        restoredSchema: connection.db.pragma("user_version", { simple: true }),
        replayed,
        watermark: expected.seq,
      },
    };
  } catch (e) {
    connection?.close();
    rmSync(directory, { recursive: true, force: true });
    throw e;
  }
}
export function scheduleBackups(connection, options, intervalMs, alert) {
  if (
    !Number.isInteger(intervalMs) ||
    intervalMs < 1000 ||
    intervalMs > 2147483647
  )
    throw Error("Invalid backup interval");
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await backup(connection, options);
    } catch {
      alert("隔离备份失败，请核对备份状态");
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
