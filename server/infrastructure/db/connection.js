import Database from "better-sqlite3";
import { lstatSync, mkdtempSync, realpathSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, basename, join, resolve } from "node:path";
import { migrate } from "./migrations/index.js";

// Conservative WAL-reset fix floor. No unverified backports.
export function requireSafeWal(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("Invalid SQLite version");
  const [major, minor, patch] = version.split(".").map(Number);
  if (major < 3 || (major === 3 && (minor < 51 || (minor === 51 && patch < 3))))
    throw new Error("SQLite >= 3.51.3 required for WAL");
}

// B0: only create a fresh private sandbox or reopen one by its directory.
// Never default to the application's DATA_DIR or create a missing file on reopen.
export function openIsolatedDatabase(directory) {
  const root = realpathSync(tmpdir());
  const create = directory === undefined;
  const dir = create ? mkdtempSync(join(root, "rrc-b0-")) : resolve(directory);
  if (dirname(dir) !== root || !/^rrc-b0-[a-zA-Z0-9]{6}$/.test(basename(dir)))
    throw new Error("Expected an isolated B0 directory");
  const sandbox = lstatSync(dir);
  if (!sandbox.isDirectory())
    throw new Error("Expected an isolated B0 directory");
  // Windows ACLs are not represented by POSIX uid and mode bits.
  if (
    !create &&
    process.platform !== "win32" &&
    typeof process.geteuid === "function"
  ) {
    if (sandbox.uid !== process.geteuid())
      throw new Error("Unexpected isolated directory owner");
    if ((sandbox.mode & 0o077) !== 0)
      throw new Error("Isolated directory must be private");
  }
  const file = join(dir, "rrc.sqlite3");
  if (!create) {
    const stat = lstatSync(file);
    if (!stat.isFile() || !stat.size || stat.nlink !== 1)
      throw new Error("Invalid isolated database file");
  }
  let db;
  try {
    db = new Database(file, { fileMustExist: !create, timeout: 5000 });
    const version = db.prepare("SELECT sqlite_version()").pluck().get();
    requireSafeWal(version);
    const settings = {
      foreign_keys: ["ON", 1],
      journal_mode: ["WAL", "wal"],
      synchronous: ["FULL", 2],
      busy_timeout: [5000, 5000],
      wal_autocheckpoint: [1000, 1000],
    };
    for (const [key, [value, expected]] of Object.entries(settings)) {
      db.pragma(`${key} = ${value}`);
      if (db.pragma(key, { simple: true }) !== expected)
        throw new Error(`Unexpected SQLite setting: ${key}`);
    }
    migrate(db, { initialize: create });
    return {
      db,
      directory: dir,
      version,
      close() {
        if (!db.open) return;
        try {
          db.pragma("wal_checkpoint(PASSIVE)");
        } finally {
          db.close();
        }
      },
    };
  } catch (error) {
    db?.close();
    // A failed native binding load leaves an empty sandbox. Never remove data.
    if (create && !db) {
      try {
        rmdirSync(dir);
      } catch {
        // Preserve a nonempty directory and the original startup error.
      }
    }
    throw error;
  }
}
