/**
 * OpenDota client — port of analysis/web_fetcher.py + the normalization parts of
 * analysis/fetcher.py. Retries on 429/5xx, one request at a time, same
 * User-Agent contract, same UTC+7 match dates.
 */
import {
  formatDuration,
  localDateParts,
  pyRound,
  timeAgo,
} from "./format";
import { getSetting, setJsonSetting } from "./db";
import { heroNameById } from "./refdata";
import type { Game, FreshMatch } from "./types";

const API = "https://api.opendota.com/api";
const USER_AGENT = "DOTA_MASTER/1.0 (+cloudflare-worker)";
export const FRESH_CACHE_TTL_SECONDS = 60;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Requests are bounded so a slow API degrades a page instead of hanging it. */
const REQUEST_TIMEOUT_MS = 8000;

/** OpenDota accepts an optional key that lifts the shared per-IP rate limit. */
export function opendotaApiKey(env?: { OPENDOTA_API_KEY?: string }): string {
  return String(env?.OPENDOTA_API_KEY ?? "").trim();
}

export function withApiKey(url: string, env?: { OPENDOTA_API_KEY?: string }): string {
  const key = opendotaApiKey(env);
  if (!key) return url;
  return `${url}${url.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(key)}`;
}

export interface FetchDiagnostics {
  url: string;
  status: number | null;
  ok: boolean;
  ms: number;
  error?: string;
  body_prefix?: string;
  retry_after?: string | null;
  cf_ray?: string | null;
}

/**
 * Fetch JSON and keep the transport details. OpenDota rate-limits per IP and
 * Cloudflare Workers share egress IPs, so a silent [] hid real 429s before.
 */
export async function fetchJsonDetailed(
  url: string,
  options: { retries?: number; env?: { OPENDOTA_API_KEY?: string } } = {},
): Promise<{ data: any; diag: FetchDiagnostics }> {
  const attempts = options.retries ?? 3;
  let diag: FetchDiagnostics = { url, status: null, ok: false, ms: 0 };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const started = Date.now();
    try {
      const response = await fetch(withApiKey(url, options.env), {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        cf: { cacheTtl: 0 },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      diag = {
        url,
        status: response.status,
        ok: response.ok,
        ms: Date.now() - started,
        body_prefix: text.slice(0, 240),
        retry_after: response.headers.get("retry-after"),
        cf_ray: response.headers.get("cf-ray"),
      };
      if (response.ok) {
        try {
          return { data: JSON.parse(text), diag };
        } catch {
          diag.error = "invalid JSON";
          return { data: null, diag };
        }
      }
      diag.error =
        response.status === 429
          ? "429 Too Many Requests — OpenDota лимитирует по IP (у Workers общий IP). Добавьте секрет OPENDOTA_API_KEY."
          : `HTTP ${response.status}`;
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get("retry-after") ?? 0);
        await sleep(Math.min(2000, retryAfter ? retryAfter * 1000 : 600 * (attempt + 1)));
        continue;
      }
      return { data: null, diag };
    } catch (error) {
      diag = {
        url,
        status: null,
        ok: false,
        ms: Date.now() - started,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      };
      await sleep(600 * (attempt + 1));
    }
  }
  return { data: null, diag };
}

export async function fetchJson(
  url: string,
  retries = 2,
  env?: { OPENDOTA_API_KEY?: string },
): Promise<any> {
  const { data, diag } = await fetchJsonDetailed(url, { retries, env });
  if (diag.ok) return data;
  throw new Error(diag.error ?? `OpenDota request failed (${diag.status ?? "network"})`);
}

interface HeroBundleLike {
  by_id: Record<string, { localized_name: string }>;
}

/** Python's str.title(): "Anti-Mage" stays, "QUEEN OF PAIN" -> "Queen Of Pain". */
function titleCase(value: string): string {
  return String(value ?? "").replace(/([a-zA-Zа-яА-Я]+)/g, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase());
}

function heroDisplayName(heroId: unknown, bundle: HeroBundleLike | null): string {
  const name = heroNameById(heroId, bundle as any);
  if (!name || name.startsWith("Hero ")) return name || "Unknown hero";
  return titleCase(name);
}

function sideOf(playerSlot: number): boolean {
  return playerSlot >= 0 && playerSlot <= 4;
}

export interface RecentMatchesResult {
  matches: any[];
  diag: FetchDiagnostics;
}

/** /players/{id}/recentMatches plus the catch-up query (fetch_matches_from_web). */
export async function fetchMatchesFromWeb(
  accountId: string,
  maxExtra = 30,
  env?: { OPENDOTA_API_KEY?: string },
): Promise<RecentMatchesResult> {
  const primary = await fetchJsonDetailed(`${API}/players/${accountId}/recentMatches`, { env });
  let matches: any[] = Array.isArray(primary.data) ? [...primary.data] : [];
  let diag = primary.diag;

  if (matches.length) {
    matches.sort((a, b) => (b.start_time ?? 0) - (a.start_time ?? 0));
    const newest = Number(matches[0]?.start_time ?? 0);
    const ageMinutes = newest ? (Date.now() / 1000 - newest) / 60 : 999;
    if (ageMinutes > 30) {
      const extra = await fetchFallbackMatches(accountId, maxExtra, env);
      const known = new Set(matches.map((match) => match.match_id));
      for (const match of extra.matches) if (!known.has(match.match_id)) matches.push(match);
    }
    return { matches, diag };
  }

  // recentMatches failed or was empty — try the paginated endpoint before
  // reporting a problem, and keep whichever diagnostics came first.
  const fallback = await fetchFallbackMatches(accountId, maxExtra, env);
  if (fallback.matches.length) return { matches: fallback.matches, diag: fallback.diag };
  if (!primary.diag.ok) return { matches: [], diag: primary.diag };
  return { matches: [], diag: fallback.diag.ok ? primary.diag : fallback.diag };
}

async function fetchFallbackMatches(
  accountId: string,
  maxExtra = 30,
  env?: { OPENDOTA_API_KEY?: string },
): Promise<RecentMatchesResult> {
  const limit = Math.min(Math.max(1, maxExtra), 100);
  const { data, diag } = await fetchJsonDetailed(
    `${API}/players/${accountId}/matches?limit=${limit}&sort=start_time`,
    { env },
  );
  if (!Array.isArray(data)) return { matches: [], diag };
  return { matches: [...data].sort((a, b) => (b.start_time ?? 0) - (a.start_time ?? 0)), diag };
}

/** Normalize a list-endpoint match (parse_match_from_web). */
export function normalizeWebMatch(raw: Record<string, any>, bundle: HeroBundleLike | null): Game | null {
  try {
    const matchId = raw?.match_id;
    if (!matchId) return null;
    const startTime = Number(raw.start_time ?? 0);
    const { iso, full } = startTime ? localDateParts(startTime) : { iso: "", full: "" };
    const hero = heroDisplayName(raw.hero_id, bundle);
    const playerSlot = Number(raw.player_slot ?? 0);
    const isRadiant = sideOf(playerSlot);
    const radiantWin = Boolean(raw.radiant_win);
    return {
      date: iso,
      date_full: full,
      hero,
      hero_id: raw.hero_id ?? null,
      role: "",
      result: isRadiant === radiantWin ? "win" : "loss",
      kills: Number(raw.kills ?? 0),
      deaths: Number(raw.deaths ?? 0),
      assists: Number(raw.assists ?? 0),
      rotl: 0,
      last_hits: Number(raw.last_hits ?? 0),
      gpm: Number(raw.gold_per_min ?? 0),
      xpm: Number(raw.xp_per_min ?? 0),
      denies: Number(raw.denies ?? 0),
      level: 0,
      net_worth: 0,
      game_mode: String(raw.game_mode ?? 0),
      lobby_type: String(raw.lobby_type ?? 0),
      duration: Number(raw.duration ?? 0),
      draft_allies: "",
      draft_enemies: "",
      notes: "",
      match_id: String(matchId),
      player_slot: playerSlot,
      source: "opendota_web",
    };
  } catch {
    return null;
  }
}

const MEDALS: Record<number, string> = { 1: "Herald", 2: "Guardian", 3: "Crusader", 4: "Archon", 5: "Legend" };

/** Short mode label with rank medal, e.g. "Turbo Archon [4]" (_mode_label). */
function modeLabel(gameMode: unknown, averageRank: unknown): string {
  const base =
    ({ 23: "Turbo", 22: "Ranked", 1: "Normal", 4: "Coop" } as Record<number, string>)[Number(gameMode)] ??
    undefined;
  const rank = Number(averageRank);
  if (base && Number.isFinite(rank)) {
    const medal = MEDALS[Math.floor(rank / 10)];
    const star = rank % 10 || 1;
    if (medal) return `${base} ${medal} [${star}]`;
  }
  return base ?? String(gameMode ?? "");
}

/** Live rows for the dashboard/live section (web_fetcher.get_fresh_view). */
export async function freshView(
  accountId: string,
  bundle: HeroBundleLike | null,
  limit = 20,
  env?: { OPENDOTA_API_KEY?: string },
): Promise<FreshMatch[]> {
  const result = await fetchMatchesFromWeb(accountId, 10, env);
  if (!result.matches.length && !result.diag.ok) {
    throw new Error(result.diag.error ?? `OpenDota HTTP ${result.diag.status ?? "network"}`);
  }
  const raw = result.matches.slice(0, limit);
  const now = Date.now();
  return raw
    .filter((match) => match && match.match_id)
    .map((match) => {
      const playerSlot = Number(match.player_slot ?? 0);
      const isRadiant = sideOf(playerSlot);
      const ts = Number(match.start_time ?? 0);
      return {
        match_id: String(match.match_id),
        hero: heroDisplayName(match.hero_id, bundle),
        hero_id: match.hero_id ?? null,
        K: Number(match.kills ?? 0),
        D: Number(match.deaths ?? 0),
        A: Number(match.assists ?? 0),
        result: isRadiant === Boolean(match.radiant_win) ? "win" : "loss",
        duration: formatDuration(match.duration ?? 0),
        side: isRadiant ? "Radiant" : "Dire",
        game_mode: modeLabel(match.game_mode, match.average_rank),
        date: ts ? localDateParts(ts).iso + " " + localDateParts(ts).full.slice(11, 16) : "",
        time_ago: ts ? timeAgo(ts, now) : "",
      };
    });
}

export interface FreshPayload {
  fresh_matches: FreshMatch[];
  account_id: string | null;
  live: boolean;
  source_note?: "empty" | "error";
  fresh_source: "opendota";
  fetched_at: number;
}

/**
 * Cached live matches: 60s TTL stored in D1 settings, same stale-while-
 * revalidate idea as analysis/fresh_cache.py (stale rows are served and the
 * next request refreshes them).
 */
export async function loadFreshMatches(
  db: D1Database,
  accountId: string,
  bundle: HeroBundleLike | null,
  options: {
    refresh?: boolean;
    waitUntil?: (promise: Promise<unknown>) => void;
    env?: { OPENDOTA_API_KEY?: string };
  } = {},
): Promise<FreshPayload> {
  const key = "fresh_cache_opendota";
  const cached = await getSetting(db, key);
  let parsed: FreshPayload | null = null;
  if (cached) {
    try {
      parsed = JSON.parse(cached) as FreshPayload;
    } catch {
      parsed = null;
    }
  }
  const ageMs = parsed ? Date.now() - Number(parsed.fetched_at ?? 0) : Infinity;
  if (parsed && !options.refresh && ageMs < FRESH_CACHE_TTL_SECONDS * 1000) {
    return { ...parsed, live: false };
  }

  // Stale-while-revalidate (analysis/fresh_cache.py): with a cached payload the
  // page is served immediately and the refresh happens after the response.
  if (parsed && !options.refresh && options.waitUntil) {
    options.waitUntil(refreshFreshCache(db, accountId, bundle, key, options.env));
    return { ...parsed, live: false };
  }

  try {
    const matches = await freshView(accountId, bundle, 20, options.env);
    const payload: FreshPayload = {
      fresh_matches: matches,
      account_id: accountId,
      live: true,
      fresh_source: "opendota",
      fetched_at: Date.now(),
      ...(matches.length ? {} : { source_note: "empty" as const }),
    };
    await setJsonSetting(db, key, payload);
    return payload;
  } catch (error) {
    if (parsed) return { ...parsed, live: false, source_note: parsed.fresh_matches.length ? undefined : "error" };
    return {
      fresh_matches: [],
      account_id: accountId || null,
      live: false,
      source_note: "error",
      fresh_source: "opendota",
      fetched_at: Date.now(),
    };
  }
}

async function refreshFreshCache(
  db: D1Database,
  accountId: string,
  bundle: HeroBundleLike | null,
  key: string,
  env?: { OPENDOTA_API_KEY?: string },
): Promise<void> {
  try {
    const matches = await freshView(accountId, bundle, 20, env);
    await setJsonSetting(db, key, {
      fresh_matches: matches,
      account_id: accountId,
      live: true,
      fresh_source: "opendota",
      fetched_at: Date.now(),
      ...(matches.length ? {} : { source_note: "empty" }),
    } satisfies FreshPayload);
  } catch {
    /* keep the stale payload; the next request retries */
  }
}

export async function invalidateFreshCache(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM settings WHERE key = ?").bind("fresh_cache_opendota").run();
}

/* ── match details ────────────────────────────────────────────────────────── */

export async function fetchMatchDetails(matchId: string | number): Promise<Record<string, any> | null> {
  try {
    const data = await fetchJson(`${API}/matches/${matchId}`);
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export async function fetchPlayerMatches(accountId: string, limit = 100): Promise<any[]> {
  const data = await fetchJson(`${API}/players/${accountId}/matches?limit=${Math.min(limit, 100)}`).catch(
    () => null,
  );
  return Array.isArray(data) ? data : [];
}

function extractDraft(pickBans: any[], team: number, bundle: HeroBundleLike | null): string {
  const heroes: string[] = [];
  for (const entry of pickBans ?? []) {
    if (!entry || entry.team !== team || !entry.is_pick) continue;
    if (entry.hero_name) heroes.push(titleCase(String(entry.hero_name)));
    else if (entry.hero_id) heroes.push(heroNameById(entry.hero_id, bundle as any));
  }
  return heroes.join(", ");
}

/** Enrich a stored match with the details payload (normalize_open_dota_match). */
export function gameFromDetails(
  details: Record<string, any>,
  accountId: number,
  bundle: HeroBundleLike | null,
  local?: Game | null,
): Game | null {
  const matchId = details?.match_id;
  if (!matchId) return null;
  const players: any[] = Array.isArray(details.players) ? details.players : [];
  let player = players.find((p) => Number(p?.account_id) === accountId) ?? null;
  if (!player && local) {
    const slot = local.player_slot ?? null;
    if (slot != null) player = players.find((p) => Number(p?.player_slot) === Number(slot)) ?? null;
    if (!player && local.hero_id != null) {
      const candidates = players.filter((p) => String(p?.hero_id) === String(local.hero_id));
      if (candidates.length === 1) player = candidates[0];
    }
  }
  if (!player) return null;

  const startTime = Number(details.start_time ?? 0);
  const { iso, full } = startTime ? localDateParts(startTime) : { iso: "", full: "" };
  const playerSlot = Number(player.player_slot ?? 0);
  const isRadiant = sideOf(playerSlot);
  const playerWon =
    typeof player.win === "number" ? Boolean(player.win) : isRadiant === Boolean(details.radiant_win);

  return {
    date: iso,
    date_full: full,
    hero: heroDisplayName(player.hero_id, bundle),
    hero_id: player.hero_id ?? null,
    role: "",
    result: playerWon ? "win" : "loss",
    kills: Number(player.kills ?? 0),
    deaths: Number(player.deaths ?? 0),
    assists: Number(player.assists ?? 0),
    rotl: 0,
    last_hits: Number(player.last_hits ?? 0),
    gpm: Number(player.gold_per_min ?? 0),
    xpm: Number(player.xp_per_min ?? 0),
    denies: Number(player.denies ?? 0),
    level: Number(player.level ?? 0),
    net_worth: Number(player.net_worth ?? 0),
    game_mode: String(details.game_mode ?? 0),
    lobby_type: String(details.lobby_type ?? 0),
    duration: Number(details.duration ?? 0),
    draft_allies: extractDraft(details.picks_bans, isRadiant ? 0 : 1, bundle),
    draft_enemies: extractDraft(details.picks_bans, isRadiant ? 1 : 0, bundle),
    notes: "",
    match_id: String(matchId),
    player_slot: playerSlot,
    source: "opendota",
  };
}

/** KDA used across pages. */
export function kdaOf(kills: number, deaths: number, assists: number): number {
  return pyRound((kills + assists) / Math.max(deaths, 1), 2);
}
