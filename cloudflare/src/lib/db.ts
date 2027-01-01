/**
 * D1 access layer — the Workers replacement for analysis/stats_engine.py's
 * _load_games/_save_games. Every read/write of match history goes through here.
 */
import type { Game } from "./types";

const GAME_COLUMNS = [
  "date",
  "date_full",
  "hero",
  "hero_id",
  "role",
  "result",
  "kills",
  "deaths",
  "assists",
  "rotl",
  "last_hits",
  "gpm",
  "xpm",
  "denies",
  "level",
  "net_worth",
  "game_mode",
  "lobby_type",
  "duration",
  "draft_allies",
  "draft_enemies",
  "notes",
  "match_id",
  "player_slot",
  "source",
] as const;

const SELECT_LIST = `id, ${GAME_COLUMNS.join(", ")}`;
const ORDER = "ORDER BY date DESC, date_full DESC, id DESC";

export function rowToGame(row: Record<string, any>): Game {
  return {
    id: row.id as number,
    date: String(row.date ?? ""),
    date_full: String(row.date_full ?? ""),
    hero: String(row.hero ?? ""),
    hero_id: row.hero_id == null ? null : Number(row.hero_id),
    role: String(row.role ?? ""),
    result: String(row.result ?? ""),
    kills: Number(row.kills ?? 0),
    deaths: Number(row.deaths ?? 0),
    assists: Number(row.assists ?? 0),
    rotl: Number(row.rotl ?? 0),
    last_hits: Number(row.last_hits ?? 0),
    gpm: Number(row.gpm ?? 0),
    xpm: Number(row.xpm ?? 0),
    denies: Number(row.denies ?? 0),
    level: Number(row.level ?? 0),
    net_worth: Number(row.net_worth ?? 0),
    game_mode: String(row.game_mode ?? ""),
    lobby_type: String(row.lobby_type ?? ""),
    duration: Number(row.duration ?? 0),
    draft_allies: String(row.draft_allies ?? ""),
    draft_enemies: String(row.draft_enemies ?? ""),
    notes: String(row.notes ?? ""),
    match_id: row.match_id == null ? null : String(row.match_id),
    player_slot: row.player_slot == null ? null : Number(row.player_slot),
    source: String(row.source ?? ""),
  };
}

export interface GameFilters {
  hero?: string;
  result?: string;
  dateFrom?: string;
  dateTo?: string;
  minKda?: number | null;
  maxKda?: number | null;
}

function whereClause(filters: GameFilters): { sql: string; bindings: unknown[] } {
  const parts: string[] = [];
  const bindings: unknown[] = [];
  if (filters.hero) {
    parts.push("hero = ?");
    bindings.push(filters.hero);
  }
  if (filters.result) {
    parts.push("result = ?");
    bindings.push(filters.result);
  }
  if (filters.dateFrom) {
    parts.push("substr(date, 1, 10) >= ?");
    bindings.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    parts.push("substr(date, 1, 10) <= ?");
    bindings.push(filters.dateTo);
  }
  if (filters.minKda != null) {
    parts.push("(kills + assists) * 1.0 / max(deaths, 1) >= ?");
    bindings.push(filters.minKda);
  }
  if (filters.maxKda != null) {
    parts.push("(kills + assists) * 1.0 / max(deaths, 1) <= ?");
    bindings.push(filters.maxKda);
  }
  return { sql: parts.length ? `WHERE ${parts.join(" AND ")}` : "", bindings };
}

export async function queryGames(
  db: D1Database,
  filters: GameFilters,
  page = 1,
  perPage = 50,
): Promise<{ games: Game[]; total: number }> {
  const { sql, bindings } = whereClause(filters);
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM games ${sql}`)
    .bind(...bindings)
    .first<{ total: number }>();
  const total = Number(countRow?.total ?? 0);
  const offset = Math.max(0, (page - 1) * perPage);
  const { results } = await db
    .prepare(`SELECT ${SELECT_LIST} FROM games ${sql} ${ORDER} LIMIT ? OFFSET ?`)
    .bind(...bindings, perPage, offset)
    .all<Record<string, any>>();
  return { games: (results ?? []).map(rowToGame), total };
}

export async function allGames(db: D1Database, limit = 20000): Promise<Game[]> {
  const { results } = await db
    .prepare(`SELECT ${SELECT_LIST} FROM games ${ORDER} LIMIT ?`)
    .bind(limit)
    .all<Record<string, any>>();
  return (results ?? []).map(rowToGame);
}

export async function heroGames(db: D1Database, hero: string): Promise<Game[]> {
  const { results } = await db
    .prepare(`SELECT ${SELECT_LIST} FROM games WHERE lower(hero) = lower(?) ${ORDER}`)
    .bind(hero)
    .all<Record<string, any>>();
  return (results ?? []).map(rowToGame);
}

export async function gameByMatchId(db: D1Database, matchId: string | number): Promise<Game | null> {
  const row = await db
    .prepare(`SELECT ${SELECT_LIST} FROM games WHERE match_id = ? LIMIT 1`)
    .bind(String(matchId))
    .first<Record<string, any>>();
  return row ? rowToGame(row) : null;
}

export async function distinctHeroes(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT hero FROM games WHERE hero <> '' ORDER BY hero")
    .all<{ hero: string }>();
  return (results ?? []).map((row) => row.hero);
}

function dedupeKey(game: Game): string {
  return [game.date ?? "", String(game.hero ?? "").trim().toLowerCase(), game.kills, game.deaths].join("|");
}

/**
 * Insert new matches with the same dedupe rules as stats_engine.merge_games:
 * match_id first, otherwise (date, hero, kills, deaths).
 */
export async function upsertGames(db: D1Database, incoming: Game[]): Promise<number> {
  if (!incoming.length) return 0;

  const existingIds = new Set<string>();
  const { results: idRows } = await db
    .prepare("SELECT match_id FROM games WHERE match_id IS NOT NULL")
    .all<{ match_id: string }>();
  for (const row of idRows ?? []) existingIds.add(String(row.match_id));

  const existingKeys = new Set<string>();
  const { results: keyRows } = await db
    .prepare("SELECT date, hero, kills, deaths FROM games")
    .all<{ date: string; hero: string; kills: number; deaths: number }>();
  for (const row of keyRows ?? []) {
    existingKeys.add(
      [String(row.date ?? ""), String(row.hero ?? "").trim().toLowerCase(), row.kills, row.deaths].join("|"),
    );
  }

  const statements: D1PreparedStatement[] = [];
  let added = 0;
  for (const game of incoming) {
    const matchId = game.match_id == null || game.match_id === "" ? null : String(game.match_id);
    const key = dedupeKey(game);
    if (matchId && existingIds.has(matchId)) continue;
    if (existingKeys.has(key)) continue;
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO games (${GAME_COLUMNS.join(",")}) VALUES (${GAME_COLUMNS.map(() => "?").join(",")})`,
        )
        .bind(
          game.date ?? "",
          game.date_full ?? "",
          game.hero ?? "",
          game.hero_id ?? null,
          game.role ?? "",
          game.result ?? "",
          Number(game.kills ?? 0),
          Number(game.deaths ?? 0),
          Number(game.assists ?? 0),
          Number(game.rotl ?? 0),
          Number(game.last_hits ?? 0),
          Number(game.gpm ?? 0),
          Number(game.xpm ?? 0),
          Number(game.denies ?? 0),
          Number(game.level ?? 0),
          Number(game.net_worth ?? 0),
          game.game_mode ?? "",
          game.lobby_type ?? "",
          Number(game.duration ?? 0),
          game.draft_allies ?? "",
          game.draft_enemies ?? "",
          game.notes ?? "",
          matchId,
          game.player_slot ?? null,
          game.source ?? "",
        ),
    );
    if (matchId) existingIds.add(matchId);
    existingKeys.add(key);
    added += 1;
  }

  for (let i = 0; i < statements.length; i += 40) {
    await db.batch(statements.slice(i, i + 40));
  }
  return added;
}

/* ── settings ─────────────────────────────────────────────────────────────── */

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
    )
    .bind(key, value)
    .run();
}

export async function getJsonSetting<T>(db: D1Database, key: string): Promise<T | null> {
  const raw = await getSetting(db, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setJsonSetting(db: D1Database, key: string, value: unknown): Promise<void> {
  await setSetting(db, key, JSON.stringify(value));
}

/* ── sync bookkeeping ─────────────────────────────────────────────────────── */

export interface SyncRun {
  id: number;
  started_at: string;
  finished_at: string | null;
  source: string;
  added: number;
  error: string | null;
}

export async function startSyncRun(db: D1Database, source: string): Promise<number> {
  const result = await db
    .prepare("INSERT INTO sync_runs (started_at, source) VALUES (datetime('now'), ?)")
    .bind(source)
    .run();
  return Number(result.meta?.last_row_id ?? 0);
}

export async function finishSyncRun(
  db: D1Database,
  id: number,
  added: number,
  error: string | null,
): Promise<void> {
  await db
    .prepare("UPDATE sync_runs SET finished_at = datetime('now'), added = ?, error = ? WHERE id = ?")
    .bind(added, error, id)
    .run();
}

export async function recentSyncRuns(db: D1Database, limit = 10): Promise<SyncRun[]> {
  const { results } = await db
    .prepare("SELECT id, started_at, finished_at, source, added, error FROM sync_runs ORDER BY id DESC LIMIT ?")
    .bind(limit)
    .all<SyncRun>();
  return results ?? [];
}

/* ── OpenDota match cache ─────────────────────────────────────────────────── */

export async function cachedMatch(
  db: D1Database,
  matchId: string,
  maxAgeSeconds = 900,
): Promise<Record<string, any> | null> {
  const row = await db
    .prepare("SELECT payload, fetched_at FROM match_cache WHERE match_id = ?")
    .bind(matchId)
    .first<{ payload: string; fetched_at: number }>();
  if (!row) return null;
  if (Math.floor(Date.now() / 1000) - Number(row.fetched_at) > maxAgeSeconds) return null;
  try {
    return JSON.parse(row.payload) as Record<string, any>;
  } catch {
    return null;
  }
}

export async function storeMatch(db: D1Database, matchId: string, payload: unknown): Promise<void> {
  await db
    .prepare(
      "INSERT INTO match_cache (match_id, payload, fetched_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(match_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at",
    )
    .bind(matchId, JSON.stringify(payload), Math.floor(Date.now() / 1000))
    .run();
}
