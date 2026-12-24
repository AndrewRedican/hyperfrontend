import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What marks a database file as a store of lines: the bytes `hfl1` read as a number, kept in the file's header. */
export const LINES_APPLICATION_ID = 1751542833

// note: Both indexes end in the row's own number, so each gives its lines in the order of their times and, within one time, of their arrival.
const SCHEMA_1 = `
CREATE TABLE meta (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
INSERT INTO meta (name, value) VALUES ('readable_from', 1);   -- the oldest schema number whose release can still use this file

CREATE TABLE lines (
  seq    INTEGER PRIMARY KEY,     -- the order of arrival, across writers; never leaves the store
  at     INTEGER NOT NULL,        -- when the line was written, by the writer's clock
  source TEXT NOT NULL,
  line   TEXT NOT NULL
) STRICT;
CREATE INDEX lines_time   ON lines (at);
CREATE INDEX lines_source ON lines (source, at);

PRAGMA application_id = ${LINES_APPLICATION_ID};
`

/** The scripts that build the schema of a store of lines, in order, under the same rules as the scripts of the four stores. */
export const LINE_MIGRATIONS: readonly string[] = /*#__PURE__*/ freeze([SCHEMA_1])
