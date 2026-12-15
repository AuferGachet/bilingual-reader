CREATE TABLE reflection_frameworks (
 owner TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,
 created TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(owner,id)
) STRICT;
CREATE TABLE analyses (
 owner TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,
 created TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(owner,id)
) STRICT;
CREATE TABLE ai_provenance (
 owner TEXT NOT NULL,id TEXT NOT NULL,note TEXT,relation TEXT,body TEXT NOT NULL,created TEXT NOT NULL,
 PRIMARY KEY(owner,id), CHECK ((note IS NULL) <> (relation IS NULL)),
 FOREIGN KEY(owner,note) REFERENCES notes(owner,id) ON DELETE CASCADE,
 FOREIGN KEY(owner,relation) REFERENCES note_relations(owner,id) ON DELETE CASCADE
) STRICT;
CREATE TABLE task_executions (
 owner TEXT NOT NULL,id TEXT NOT NULL,status TEXT NOT NULL,scope TEXT NOT NULL,
 expires INTEGER NOT NULL,PRIMARY KEY(owner,id)
) STRICT;
CREATE INDEX task_expiry ON task_executions(expires);
