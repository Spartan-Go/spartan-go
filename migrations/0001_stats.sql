-- The usage counters (src/lib/server/statsStore.js). Counters only: docs/privacy.md says what is kept.
--
--   key      a short path such as daily/2026-11-14/3, totals/5, classes (no dots, lowercase)
--   value    the counters, as JSON text
--   version  goes up by one on every write; a ping writes only if the version is still the one it read, so two
--            pings landing together cannot lose each other's count
CREATE TABLE IF NOT EXISTS stats_kv (
	key     TEXT    NOT NULL PRIMARY KEY,
	value   TEXT    NOT NULL,
	version INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
