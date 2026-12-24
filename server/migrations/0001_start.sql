-- One row for each house. `id` is a fingerprint of the address made from the key,
-- so nothing here helps to find or open a house. `version` is the SHA-256 of the locked house.
CREATE TABLE houses (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  file TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,
  saves INTEGER NOT NULL
) WITHOUT ROWID;

-- Every file in KV has a row here first, so the space in use is always known.
CREATE TABLE files (
  name TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  day TEXT NOT NULL,
  first INTEGER NOT NULL,
  at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX files_at ON files (at);

CREATE TABLE used (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  bytes INTEGER NOT NULL,
  day TEXT NOT NULL,
  writes INTEGER NOT NULL,
  made INTEGER NOT NULL
);
INSERT INTO used VALUES (1, 0, '', 0, 0);

CREATE TRIGGER file_added AFTER INSERT ON files BEGIN
  UPDATE used SET
    bytes = bytes + NEW.size,
    writes = CASE WHEN day = NEW.day THEN writes ELSE 0 END + 1,
    made = CASE WHEN day = NEW.day THEN made ELSE 0 END + NEW.first,
    day = NEW.day;
END;
CREATE TRIGGER file_removed AFTER DELETE ON files BEGIN
  UPDATE used SET bytes = bytes - OLD.size;
END;
