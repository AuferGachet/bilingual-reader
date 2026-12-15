-- Reconciliation identifiers only. No excerpts, configuration or note bodies.
CREATE TABLE migration_map (
 owner TEXT NOT NULL, doc TEXT NOT NULL, kind TEXT NOT NULL, legacy_id TEXT NOT NULL,
 checksum TEXT NOT NULL, state TEXT NOT NULL, products TEXT NOT NULL,
 PRIMARY KEY(owner,doc,kind,legacy_id)
) STRICT, WITHOUT ROWID;
CREATE TABLE migration_run (
 version INTEGER PRIMARY KEY, schema_version INTEGER NOT NULL, input_hash TEXT NOT NULL,
 output_hash TEXT NOT NULL, origin TEXT NOT NULL, manifest TEXT NOT NULL
) STRICT;
