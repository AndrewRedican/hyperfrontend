import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What marks a database file as the stores' own: the bytes `hfs1` read as a number, kept in the file's header. */
export const APPLICATION_ID = 1751544625

// note: Every table of records carries a tenant and a created time; times are whole milliseconds, far below 2^53.
const SCHEMA_1 = `
CREATE TABLE meta (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
INSERT INTO meta (name, value) VALUES ('readable_from', 1);   -- the oldest schema number whose release can still use this file

CREATE TABLE counters (
  tenant TEXT NOT NULL,
  name   TEXT NOT NULL,           -- 'audit', 'metadata' or 'jobs'
  value  INTEGER NOT NULL,
  PRIMARY KEY (tenant, name)
) STRICT, WITHOUT ROWID;

CREATE TABLE kv (
  tenant     TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  PRIMARY KEY (tenant, key)
) STRICT, WITHOUT ROWID;
CREATE INDEX kv_expiry ON kv (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE audit (
  tenant        TEXT NOT NULL,
  seq           INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  action        TEXT NOT NULL,
  actor_issuer  TEXT,
  actor_subject TEXT,
  actor_tenant  TEXT,
  actor_kind    TEXT,
  actor_id      TEXT,
  actor_via     TEXT,              -- the gateway key that forwarded the credential, or NULL
  target        TEXT,
  detail        TEXT NOT NULL,     -- JSON text of the detail object
  PRIMARY KEY (tenant, seq)
) STRICT, WITHOUT ROWID;
CREATE INDEX audit_action ON audit (tenant, action, seq);
CREATE INDEX audit_target ON audit (tenant, target, seq) WHERE target IS NOT NULL;
CREATE INDEX audit_actor  ON audit (tenant, actor_issuer, actor_subject, seq) WHERE actor_subject IS NOT NULL;

CREATE TABLE documents (
  tenant     TEXT NOT NULL,
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  version    INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  value      TEXT NOT NULL,        -- JSON text
  PRIMARY KEY (tenant, collection, id)
) STRICT, WITHOUT ROWID;

CREATE TABLE jobs (
  seq          INTEGER PRIMARY KEY,                 -- the order of enqueueing, across tenants; never leaves the store
  tenant       TEXT NOT NULL,
  id           INTEGER NOT NULL,                    -- the tenant's own sequence
  queue        TEXT NOT NULL,
  state        TEXT NOT NULL CHECK (state IN ('ready', 'leased', 'dead')),
  run_at       INTEGER NOT NULL,
  lease_until  INTEGER,
  attempts     INTEGER NOT NULL,                    -- the budget spent
  deliveries   INTEGER NOT NULL,                    -- the fence: grows at every lease, and goes down once, inside the transaction of that lease, for a row that ends dead and was handed to nobody
  max_attempts INTEGER NOT NULL,
  retry        TEXT NOT NULL,                       -- JSON text of the resolved policy
  payload      TEXT NOT NULL,                       -- JSON text
  created_at   INTEGER NOT NULL,
  ended_at     INTEGER,                             -- when it died
  UNIQUE (tenant, id)
) STRICT;
CREATE INDEX jobs_due    ON jobs (queue, state, run_at, seq);
CREATE INDEX jobs_leases ON jobs (lease_until) WHERE state = 'leased';
CREATE INDEX jobs_ended  ON jobs (ended_at) WHERE ended_at IS NOT NULL;

PRAGMA application_id = ${APPLICATION_ID};
`

/**
 * The scripts that build the schema, in order: script `n` takes a file from schema `n - 1` to schema `n`, and a release's schema number is the length of the list.
 * Every script after the first only adds a table, an index or a column that may be null, so the release before it keeps working on the file.
 * A script that removes or renames also raises the `readable_from` row of `meta` to its own number, and every release below it then refuses the file.
 */
export const MIGRATIONS: readonly string[] = /*#__PURE__*/ freeze([SCHEMA_1])
