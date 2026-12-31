-- Optional, disposable index. The original and the v1 character offsets stay intact.
CREATE TABLE IF NOT EXISTS epub_parts (
 id INTEGER PRIMARY KEY,
 book INTEGER NOT NULL REFERENCES books ON DELETE CASCADE,
 start INTEGER NOT NULL, stop INTEGER NOT NULL,
 kind TEXT NOT NULL, destination TEXT NOT NULL DEFAULT '', target INTEGER,
 alt TEXT NOT NULL DEFAULT '', width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS epub_at ON epub_parts(book, start);
