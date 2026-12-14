CREATE TABLE relation_types (
 owner TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
 description TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('both','single')),
 system INTEGER NOT NULL CHECK(system IN (0,1)), archived TEXT, revision INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(owner,id), UNIQUE(owner,name), UNIQUE(owner,id,direction)
) STRICT;
CREATE TABLE note_relations (
 owner TEXT NOT NULL, id TEXT NOT NULL, fromNoteId TEXT NOT NULL, toNoteId TEXT NOT NULL,
 typeId TEXT NOT NULL, direction TEXT NOT NULL, explanation TEXT NOT NULL,
 revision INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(owner,id), UNIQUE(owner,typeId,fromNoteId,toNoteId),
 CHECK(fromNoteId<>toNoteId AND (direction='single' OR fromNoteId<toNoteId)),
 FOREIGN KEY(owner,fromNoteId) REFERENCES notes(owner,id) ON DELETE CASCADE,
 FOREIGN KEY(owner,toNoteId) REFERENCES notes(owner,id) ON DELETE CASCADE,
 FOREIGN KEY(owner,typeId,direction) REFERENCES relation_types(owner,id,direction)
) STRICT;
CREATE INDEX by_source ON note_relations(owner,fromNoteId);
CREATE INDEX by_target ON note_relations(owner,toNoteId);
