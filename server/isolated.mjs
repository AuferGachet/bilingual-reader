// Explicit local sandbox launcher after npm run build. Uses the existing
// localhost Hub, never inherits a production DATA_DIR or model credentials.
import { createServer } from "../server.mjs";
import { openIsolatedDatabase } from "./infrastructure/db/connection.js";
import { documentRepository } from "./infrastructure/repositories/documents.js";

const connection = openIsolatedDatabase(process.argv[2]);
const server = createServer({
  env: { DATA_DIR: connection.directory },
  reader: documentRepository(connection),
});
server.on("close", () => connection.close());
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => server.close());
server.listen(3031, "127.0.0.1", () =>
  console.log(
    "Isolated reader http://127.0.0.1:3031/reader/",
    connection.directory,
  ),
);
