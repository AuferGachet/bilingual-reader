-- A deleted source retains only a detached quote. NULL parse releases the snapshot FK.
CREATE TEMP TABLE old_study_anchors AS SELECT * FROM study_anchors;
CREATE TEMP TABLE old_note_references AS SELECT * FROM note_references;
CREATE TEMP TABLE old_annotations AS SELECT * FROM annotations;
CREATE TEMP TABLE old_annotation_category_links AS SELECT * FROM annotation_category_links;
DROP TABLE annotation_category_links;
DROP TABLE annotations;
DROP TABLE note_references;
DROP TABLE study_anchors;
CREATE TABLE study_anchors (
 owner TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, parse TEXT,
 body TEXT NOT NULL, history TEXT NOT NULL DEFAULT '[]', PRIMARY KEY(owner,id),
 FOREIGN KEY(owner,doc,parse) REFERENCES parse_versions(owner,doc,id)
) STRICT;
CREATE TABLE note_references (
 owner TEXT NOT NULL, id TEXT NOT NULL, note TEXT NOT NULL, source TEXT NOT NULL,
 reflection TEXT NOT NULL, ordinal INTEGER NOT NULL, revision INTEGER NOT NULL,
 PRIMARY KEY(owner,id), FOREIGN KEY(owner,id) REFERENCES study_anchors(owner,id),
 FOREIGN KEY(owner,note) REFERENCES notes(owner,id)
) STRICT;
CREATE INDEX references_by_note ON note_references(owner,note,ordinal);
CREATE TABLE annotations (
 owner TEXT NOT NULL, id TEXT NOT NULL, style TEXT NOT NULL CHECK(style IN ('highlight','solid','dashed','wavy','dotted','double')),
 color TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(owner,id),
 FOREIGN KEY(owner,id) REFERENCES study_anchors(owner,id)
) STRICT;
CREATE TABLE annotation_category_links (
 owner TEXT NOT NULL,annotation TEXT NOT NULL,category TEXT NOT NULL,
 PRIMARY KEY(owner,annotation,category),
 FOREIGN KEY(owner,annotation) REFERENCES annotations(owner,id) ON DELETE CASCADE,
 FOREIGN KEY(owner,category) REFERENCES annotation_categories(owner,id) ON DELETE CASCADE
) STRICT;
INSERT INTO study_anchors SELECT * FROM old_study_anchors;
DROP TABLE old_study_anchors;
INSERT INTO note_references SELECT * FROM old_note_references;
DROP TABLE old_note_references;
INSERT INTO annotations SELECT * FROM old_annotations;
DROP TABLE old_annotations;
INSERT INTO annotation_category_links SELECT * FROM old_annotation_category_links;
DROP TABLE old_annotation_category_links;

ALTER TABLE documents ADD COLUMN trashed TEXT;
CREATE TABLE preferences(owner TEXT PRIMARY KEY, body TEXT NOT NULL, revision INTEGER NOT NULL,updated TEXT NOT NULL) STRICT;
CREATE TABLE purge_origin(id TEXT PRIMARY KEY) STRICT;
INSERT INTO purge_origin VALUES(lower(hex(randomblob(24))));
CREATE TABLE purge_ledger(seq INTEGER PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, stamp TEXT NOT NULL, receipts TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, UNIQUE(owner,kind,id)) STRICT;
CREATE TABLE backup_status(id INTEGER PRIMARY KEY CHECK(id=1),success TEXT, failure TEXT) STRICT;

ALTER TABLE annotations ADD COLUMN created TEXT;
ALTER TABLE annotations ADD COLUMN updated TEXT;
CREATE TRIGGER annotations_created AFTER INSERT ON annotations BEGIN
 UPDATE annotations SET created=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;
CREATE TRIGGER annotations_updated AFTER UPDATE OF revision ON annotations BEGIN
 UPDATE annotations SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;

ALTER TABLE note_references ADD COLUMN created TEXT;
ALTER TABLE note_references ADD COLUMN updated TEXT;
CREATE TRIGGER note_references_created AFTER INSERT ON note_references BEGIN
 UPDATE note_references SET created=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;
CREATE TRIGGER note_references_updated AFTER UPDATE OF revision ON note_references BEGIN
 UPDATE note_references SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;

ALTER TABLE note_tags ADD COLUMN created TEXT;
ALTER TABLE note_tags ADD COLUMN updated TEXT;
CREATE TRIGGER note_tags_created AFTER INSERT ON note_tags BEGIN
 UPDATE note_tags SET created=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;
CREATE TRIGGER note_tags_updated AFTER UPDATE OF revision ON note_tags BEGIN
 UPDATE note_tags SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;

ALTER TABLE annotation_categories ADD COLUMN created TEXT;
ALTER TABLE annotation_categories ADD COLUMN updated TEXT;
CREATE TRIGGER annotation_categories_created AFTER INSERT ON annotation_categories BEGIN
 UPDATE annotation_categories SET created=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;
CREATE TRIGGER annotation_categories_updated AFTER UPDATE OF revision ON annotation_categories BEGIN
 UPDATE annotation_categories SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;

ALTER TABLE study_anchors ADD COLUMN created TEXT;
ALTER TABLE study_anchors ADD COLUMN updated TEXT;
CREATE TRIGGER study_anchors_created AFTER INSERT ON study_anchors BEGIN
 UPDATE study_anchors SET created=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;
CREATE TRIGGER study_anchors_updated AFTER UPDATE OF body ON study_anchors BEGIN
 UPDATE study_anchors SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner=NEW.owner AND id=NEW.id;
END;
