CREATE TABLE notes (
 owner TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
 favorite INTEGER NOT NULL, revision INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
 deleted TEXT, PRIMARY KEY(owner,id)
) STRICT;
CREATE INDEX notes_by_date ON notes(owner,deleted,updated DESC);

-- Each asset has an independent anchor, separate from standalone bookmarks.
CREATE TABLE study_anchors (
 owner TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, parse TEXT NOT NULL,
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
CREATE TABLE annotation_categories (
 owner TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL COLLATE NOCASE,
 description TEXT NOT NULL,color TEXT NOT NULL,defaultStyle TEXT NOT NULL,
 archived INTEGER NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(owner,id),UNIQUE(owner,name)
) STRICT;
CREATE TABLE annotation_category_links (
 owner TEXT NOT NULL,annotation TEXT NOT NULL,category TEXT NOT NULL,
 PRIMARY KEY(owner,annotation,category),
 FOREIGN KEY(owner,annotation) REFERENCES annotations(owner,id) ON DELETE CASCADE,
 FOREIGN KEY(owner,category) REFERENCES annotation_categories(owner,id) ON DELETE CASCADE
) STRICT;
CREATE TABLE note_tags (
 owner TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL COLLATE NOCASE,
 color TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(owner,id),UNIQUE(owner,name)
) STRICT;
CREATE TABLE note_tag_links (
 owner TEXT NOT NULL,note TEXT NOT NULL,tag TEXT NOT NULL,PRIMARY KEY(owner,note,tag),
 FOREIGN KEY(owner,note) REFERENCES notes(owner,id) ON DELETE CASCADE,
 FOREIGN KEY(owner,tag) REFERENCES note_tags(owner,id) ON DELETE CASCADE
) STRICT;
