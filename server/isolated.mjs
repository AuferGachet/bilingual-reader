import { scheduleBackups } from "./infrastructure/backup.js";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
// Explicit local sandbox launcher after npm run build. Uses the existing
// localhost Hub, never inherits a production DATA_DIR or model credentials.
import { createServer } from "../server.mjs";
import { openIsolatedDatabase } from "./infrastructure/db/connection.js";
import { documentRepository } from "./infrastructure/repositories/documents.js";

const connection = openIsolatedDatabase(process.argv[2]);
if (process.env.RRC_ISOLATED_JOURNAL_DIR)
  connection.journal = process.env.RRC_ISOLATED_JOURNAL_DIR;
const server = createServer({
  env: { DATA_DIR: connection.directory },
  reader: documentRepository(connection),
});
// Opt in only when the isolated operator supplies storage, cadence and an external key.
if (process.env.RRC_ISOLATED_BACKUP_DIR) {
  const stop = scheduleBackups(
    connection,
    {
      destination: process.env.RRC_ISOLATED_BACKUP_DIR,
      key: readFileSync(process.env.RRC_ISOLATED_RECOVERY_KEY_FILE),
      commit: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
    },
    Number(process.env.RRC_ISOLATED_BACKUP_INTERVAL_MS),
    (message) => console.error(message),
  );
  server.on("close", stop);
}
server.on("close", () => connection.close());
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => server.close());
server.listen(3031, "127.0.0.1", () =>
  console.log(
    "Isolated reader http://127.0.0.1:3031/reader/",
    connection.directory,
  ),
);
