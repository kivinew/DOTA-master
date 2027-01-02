-- DOTA_MASTER — initial schema for the Cloudflare Workers + D1 deployment.
-- Mirrors games/games.json (see AGENTS.md rule 4 for the record schema).

CREATE TABLE IF NOT EXISTS games (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  date          TEXT NOT NULL DEFAULT '',
  date_full     TEXT NOT NULL DEFAULT '',
  hero          TEXT NOT NULL DEFAULT '',
  hero_id       INTEGER,
  role          TEXT NOT NULL DEFAULT '',
  result        TEXT NOT NULL DEFAULT '',
  kills         INTEGER NOT NULL DEFAULT 0,
  deaths        INTEGER NOT NULL DEFAULT 0,
  assists       INTEGER NOT NULL DEFAULT 0,
  rotl          REAL NOT NULL DEFAULT 0,
  last_hits     INTEGER NOT NULL DEFAULT 0,
  gpm           REAL NOT NULL DEFAULT 0,
  xpm           REAL NOT NULL DEFAULT 0,
  denies        INTEGER NOT NULL DEFAULT 0,
  level         INTEGER NOT NULL DEFAULT 0,
  net_worth     INTEGER NOT NULL DEFAULT 0,
  game_mode     TEXT NOT NULL DEFAULT '',
  lobby_type    TEXT NOT NULL DEFAULT '',
  duration      INTEGER NOT NULL DEFAULT 0,
  draft_allies  TEXT NOT NULL DEFAULT '',
  draft_enemies TEXT NOT NULL DEFAULT '',
  notes         TEXT NOT NULL DEFAULT '',
  match_id      TEXT,
  player_slot   INTEGER,
  source        TEXT NOT NULL DEFAULT '',
  imported_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per Dota match: the same uniqueness the Flask store enforced.
CREATE UNIQUE INDEX IF NOT EXISTS idx_games_match_id ON games(match_id) WHERE match_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_games_date ON games(date DESC);
CREATE INDEX IF NOT EXISTS idx_games_hero ON games(hero);
CREATE INDEX IF NOT EXISTS idx_games_result ON games(result);

-- Small key/value store: selected fetch source, fresh-match cache, sync state.
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cached OpenDota match payloads used by /match/<id>.
CREATE TABLE IF NOT EXISTS match_cache (
  match_id   TEXT PRIMARY KEY,
  payload    TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);

-- History of background/manual syncs (replaces games/.auto_update_state.json).
CREATE TABLE IF NOT EXISTS sync_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  source      TEXT NOT NULL DEFAULT 'opendota',
  added       INTEGER NOT NULL DEFAULT 0,
  error       TEXT
);
