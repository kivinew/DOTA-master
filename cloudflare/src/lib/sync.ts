/**
 * Background match sync — replaces analysis/auto_update.py (a Python thread)
 * with a Cron Trigger plus an on-demand POST /api/fetch.
 */
import {
  finishSyncRun,
  getJsonSetting,
  getSetting,
  recentSyncRuns,
  setJsonSetting,
  setSetting,
  startSyncRun,
  upsertGames,
} from "./db";
import {
  fetchMatchesFromWeb,
  gameFromDetails,
  invalidateFreshCache,
  loadFreshMatches,
  normalizeWebMatch,
  opendotaApiKey,
  type FetchDiagnostics,
} from "./opendota";
import {
  getPlayerMatches,
  hasStratzToken,
  inspectStratzToken,
  invalidateStratzFresh,
  loadStratzFresh,
} from "./stratz";
import { heroBundle } from "./refdata";
import type { Env, FreshMatch, Game } from "./types";

export const AUTO_UPDATE_ENABLED_KEY = "auto_update_enabled";

export interface SyncResult {
  source: FetchSource;
  added: number;
  fetched: number;
  error?: string;
}

/** Unified live-matches view for pages and /api/fresh_matches. */
export interface FreshViewResult {
  fresh_matches: FreshMatch[];
  account_id: string | null;
  live: boolean;
  source_note?: "empty" | "error";
  fresh_source: FetchSource;
}

/** Fetch recent matches from the selected source and append the new ones to D1. */
export async function runSync(
  env: Env,
  origin: string,
  options: { max?: number; enrich?: boolean; source?: FetchSource } = {},
): Promise<SyncResult> {
  const accountId = env.DOTA_ACCOUNT_ID || "41099157";
  const max = Math.max(1, Math.min(options.max ?? Number(env.DOTA_MAX_MATCHES ?? 50), 100));
  const source: FetchSource = options.source ?? (await getFetchSource(env));
  const bundle = await heroBundle(env, origin);
  const runId = await startSyncRun(env.DB, source);

  try {
    if (source === "stratz" && !hasStratzToken(env)) {
      const message =
        "STRATZ_API_KEY не задан — добавьте секрет: npx wrangler secret put STRATZ_API_KEY " +
        "(бесплатный токен: https://stratz.com/api)";
      await finishSyncRun(env.DB, runId, 0, message);
      return { source, added: 0, fetched: 0, error: message };
    }

    let games: Game[] = [];
    let diag: FetchDiagnostics | null = null;

    if (source === "stratz") {
      const result = await getPlayerMatches(Number(accountId), max, bundle as any, env);
      diag = result.diag;
      games = result.matches;
    } else {
      const result = await fetchMatchesFromWeb(accountId, max, env);
      diag = result.diag;
      for (const match of result.matches.slice(0, max)) {
        const game = normalizeWebMatch(match, bundle);
        if (game) games.push(game);
      }
      // Optional enrichment: pull details for the newest few matches so GPM/XPM,
      // drafts and item data are accurate (scripts/fetch.py --source api did this).
      if (options.enrich) {
        for (const game of games.slice(0, 10)) {
          if (!game.match_id) continue;
          const details = await fetchMatchDetailsSafe(game.match_id);
          if (!details) continue;
          const enriched = gameFromDetails(details, Number(accountId), bundle, game);
          if (enriched) Object.assign(game, enriched, { source: "opendota" });
        }
      }
    }

    games = games.slice(0, max);
    await setJsonSetting(env.DB, "last_fetch_debug", {
      at: new Date().toISOString(),
      provider: source,
      endpoint: diag?.url ?? null,
      status: diag?.status ?? null,
      ok: diag?.ok ?? null,
      ms: diag?.ms ?? null,
      error: diag?.error ?? null,
      retry_after: diag?.retry_after ?? null,
      body_prefix: diag?.body_prefix ?? null,
      matches: games.length,
      api_key: source === "stratz" ? hasStratzToken(env) : Boolean(opendotaApiKey(env)),
    });

    const added = await upsertGames(env.DB, games);
    await invalidateFreshCache(env.DB);
    await invalidateStratzFresh(env.DB);

    // An empty response with a failed request is an error, not "no new games".
    const rejected = source === "stratz" && (diag?.status === 401 || diag?.status === 403);
    const hint = rejected ? inspectStratzToken(env).hint : null;
    const apiError =
      !games.length && diag && !diag.ok
        ? [diag.error ?? `HTTP ${diag.status ?? "network error"}`, hint].filter(Boolean).join(" · ")
        : !games.length && !diag
          ? "источник недоступен"
          : null;
    await finishSyncRun(env.DB, runId, added, apiError);
    return { source, added, fetched: games.length, ...(apiError ? { error: apiError } : {}) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSyncRun(env.DB, runId, 0, message);
    return { source, added: 0, fetched: 0, error: message };
  }
}

/** Live matches for the selected source (OpenDota or Stratz), with caching. */
export async function loadFreshForSource(
  env: Env,
  accountId: string,
  bundle: unknown,
  options: {
    source?: FetchSource;
    refresh?: boolean;
    waitUntil?: (promise: Promise<unknown>) => void;
  } = {},
): Promise<FreshViewResult> {
  const source = options.source ?? (await getFetchSource(env));

  if (source === "stratz") {
    if (!hasStratzToken(env)) {
      return {
        fresh_matches: [],
        account_id: accountId,
        live: false,
        source_note: "error",
        fresh_source: "stratz",
      };
    }
    const result = await loadStratzFresh(env.DB, Number(accountId), bundle as any, {
      refresh: options.refresh,
      waitUntil: options.waitUntil,
      env,
    });
    return {
      fresh_matches: result.matches,
      account_id: accountId,
      live: !result.cached,
      fresh_source: "stratz",
      ...(result.error ? { source_note: "error" as const } : result.matches.length ? {} : { source_note: "empty" as const }),
    };
  }

  const payload = await loadFreshMatches(env.DB, accountId, bundle as any, {
    refresh: options.refresh,
    waitUntil: options.waitUntil,
    env,
  });
  return {
    fresh_matches: payload.fresh_matches,
    account_id: payload.account_id,
    live: payload.live,
    fresh_source: "opendota",
    ...(payload.source_note ? { source_note: payload.source_note } : {}),
  };
}

async function fetchMatchDetailsSafe(matchId: string): Promise<Record<string, any> | null> {
  const { fetchMatchDetails } = await import("./opendota");
  return fetchMatchDetails(matchId);
}

/* ── auto-update toggle (UI parity with /api/auto-update/*) ───────────────── */

export interface AutoUpdateStatus {
  enabled: boolean;
  source: FetchSource;
  interval_seconds: number;
  max_matches: number;
  account_id: string;
  scheduler: "cloudflare-cron";
  last_run: Awaited<ReturnType<typeof recentSyncRuns>>[number] | null;
  recent_runs: Awaited<ReturnType<typeof recentSyncRuns>>;
}

export async function getAutoUpdateStatus(env: Env): Promise<AutoUpdateStatus> {
  const enabledRaw = await getSetting(env.DB, AUTO_UPDATE_ENABLED_KEY);
  const runs = await recentSyncRuns(env.DB, 10);
  return {
    enabled: enabledRaw == null ? true : enabledRaw === "1",
    source: await getFetchSource(env),
    interval_seconds: Number(env.DOTA_UPDATE_INTERVAL ?? 300),
    max_matches: Number(env.DOTA_MAX_MATCHES ?? 50),
    account_id: env.DOTA_ACCOUNT_ID || "41099157",
    scheduler: "cloudflare-cron",
    last_run: runs[0] ?? null,
    recent_runs: runs,
  };
}

export async function setAutoUpdateEnabled(env: Env, enabled: boolean): Promise<void> {
  await setSetting(env.DB, AUTO_UPDATE_ENABLED_KEY, enabled ? "1" : "0");
}

export async function autoUpdateEnabled(env: Env): Promise<boolean> {
  const raw = await getSetting(env.DB, AUTO_UPDATE_ENABLED_KEY);
  return raw == null ? true : raw === "1";
}

/** Cron entry point (wrangler.jsonc triggers.crons). */
export async function scheduledSync(env: Env, origin: string): Promise<void> {
  if (!(await autoUpdateEnabled(env))) return;
  const source = await getFetchSource(env);
  await runSync(env, origin, { source });
}

/* ── fetch-source selection (OpenDota / Stratz toggle) ────────────────────── */

export type FetchSource = "opendota" | "stratz";
export const VALID_SOURCES: FetchSource[] = ["opendota", "stratz"];

export async function getFetchSource(env: Env): Promise<FetchSource> {
  const raw = await getJsonSetting<string>(env.DB, "fetch_source");
  if (raw === "stratz") return "stratz";
  // A stored "opendota" choice is stale when it can only work unauthenticated
  // (no paid key) while a Stratz token is configured: OpenDota without a key is
  // the dead end this migration exists to escape.
  if (raw === "opendota") {
    return hasStratzToken(env) && !opendotaApiKey(env) ? "stratz" : "opendota";
  }
  // Default: Stratz whenever a token is configured (OpenDota needs a paid key).
  return hasStratzToken(env) ? "stratz" : "opendota";
}

export async function setFetchSource(env: Env, source: string): Promise<FetchSource> {
  const normalized = String(source ?? "").trim().toLowerCase();
  const value: FetchSource = normalized === "stratz" ? "stratz" : "opendota";
  await setJsonSetting(env.DB, "fetch_source", value);
  return value;
}

export function isSourceAvailable(env: Env, source: FetchSource): boolean {
  return source === "stratz" ? hasStratzToken(env) : true;
}
