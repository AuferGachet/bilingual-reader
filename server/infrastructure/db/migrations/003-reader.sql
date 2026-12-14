CREATE TABLE documents (
 owner TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, format TEXT NOT NULL,
 bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, active TEXT NOT NULL,
 revision INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','unavailable','deleted')),
 PRIMARY KEY(owner,id),
 FOREIGN KEY(owner,id,active) REFERENCES parse_versions(owner,doc,id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE TABLE parse_versions (
 owner TEXT NOT NULL, doc TEXT NOT NULL, id TEXT NOT NULL, metadata TEXT NOT NULL,
 created TEXT NOT NULL, PRIMARY KEY(owner,doc,id),
 FOREIGN KEY(owner,doc) REFERENCES documents(owner,id)
) STRICT;
CREATE TABLE text_segments (
 owner TEXT NOT NULL, doc TEXT NOT NULL, parse TEXT NOT NULL, key TEXT NOT NULL,
 ordinal INTEGER NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL,
 PRIMARY KEY(owner,doc,parse,key), UNIQUE(owner,doc,parse,ordinal),
 FOREIGN KEY(owner,doc,parse) REFERENCES parse_versions(owner,doc,id)
) STRICT;
CREATE TRIGGER immutable_parse BEFORE UPDATE ON parse_versions
 BEGIN SELECT RAISE(ABORT,'immutable parse'); END;
CREATE TRIGGER immutable_segment BEFORE UPDATE ON text_segments
 BEGIN SELECT RAISE(ABORT,'immutable segment'); END;
CREATE TRIGGER immutable_original BEFORE UPDATE OF sha256,bytes,format ON documents
 BEGIN SELECT RAISE(ABORT,'immutable original'); END;
CREATE TABLE anchors (
 owner TEXT NOT NULL, doc TEXT NOT NULL, id TEXT NOT NULL, parse TEXT NOT NULL,
 body TEXT NOT NULL, revision INTEGER NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(owner,doc,id), FOREIGN KEY(owner,doc,parse) REFERENCES parse_versions(owner,doc,id)
) STRICT;
CREATE TABLE anchor_repairs (
 owner TEXT NOT NULL, doc TEXT NOT NULL, anchor TEXT NOT NULL, revision INTEGER NOT NULL,
 previous TEXT NOT NULL, target TEXT NOT NULL, evidence TEXT NOT NULL, created TEXT NOT NULL,
 PRIMARY KEY(owner,doc,anchor,revision),
 FOREIGN KEY(owner,doc,anchor) REFERENCES anchors(owner,doc,id)
) STRICT;
CREATE TABLE reading_positions (
 owner TEXT NOT NULL, doc TEXT NOT NULL, parse TEXT NOT NULL,
 body TEXT NOT NULL, revision INTEGER NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(owner,doc), FOREIGN KEY(owner,doc,parse) REFERENCES parse_versions(owner,doc,id)
) STRICT;
CREATE TABLE translation_tasks (
 owner TEXT NOT NULL, doc TEXT NOT NULL, parse TEXT NOT NULL, key TEXT NOT NULL,
 language TEXT NOT NULL, scope TEXT NOT NULL, generation INTEGER NOT NULL, operation TEXT NOT NULL, digest TEXT NOT NULL,
 PRIMARY KEY(owner,doc,parse,key,language,scope,generation), UNIQUE(owner,operation),
 FOREIGN KEY(owner,doc,parse,key) REFERENCES text_segments(owner,doc,parse,key)
) STRICT;
CREATE TABLE translations (
 owner TEXT NOT NULL, doc TEXT NOT NULL, parse TEXT NOT NULL, key TEXT NOT NULL,
 language TEXT NOT NULL, scope TEXT NOT NULL, generation INTEGER NOT NULL, id TEXT NOT NULL,
 source_hash TEXT NOT NULL, alignment_spec TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL,
 PRIMARY KEY(owner,doc,parse,key,language,scope,generation), UNIQUE(owner,id),
 FOREIGN KEY(owner,doc,parse,key) REFERENCES text_segments(owner,doc,parse,key)
) STRICT;
