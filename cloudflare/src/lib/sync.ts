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
  normalizeWebMatch,
  opendotaApiKey,
} from "./opendota";
import { heroBundle } from "./refdata";
import type { Env, Game } from "./types";

export const AUTO_UPDATE_ENABLED_KEY = "auto_update_enabled";

export interface SyncResult {
  source: "opendota";
  added: number;
  fetched: number;
  error?: string;
}

/** Fetch recent matches from OpenDota and append the new ones to D1. */
export async function runSync(
  env: Env,
  origin: string,
  options: { max?: number; enrich?: boolean } = {},
): Promise<SyncResult> {
  const accountId = env.DOTA_ACCOUNT_ID || "41099157";
  const max = Math.max(1, Math.min(options.max ?? Number(env.DOTA_MAX_MATCHES ?? 50), 100));
  const bundle = await heroBundle(env, origin);
  const runId = await startSyncRun(env.DB, "opendota");
  try {
    const { matches: raw, diag } = await fetchMatchesFromWeb(accountId, max, env);
    await setJsonSetting(env.DB, "last_fetch_debug", {
      at: new Date().toISOString(),
      endpoint: diag.url,
      status: diag.status,
      ok: diag.ok,
      ms: diag.ms,
      error: diag.error ?? null,
      retry_after: diag.retry_after ?? null,
      body_prefix: diag.body_prefix ?? null,
      matches: raw.length,
      api_key: Boolean(opendotaApiKey(env)),
    });
    const limited = raw.slice(0, max);
    const games: Game[] = [];
    for (const match of limited) {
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
    const added = await upsertGames(env.DB, games);
    await invalidateFreshCache(env.DB);
    // An empty response with a failed request is an error, not "no new games".
    const apiError = !limited.length && !diag.ok ? (diag.error ?? `OpenDota HTTP ${diag.status}`) : null;
    await finishSyncRun(env.DB, runId, added, apiError);
    return { source: "opendota", added, fetched: limited.length, ...(apiError ? { error: apiError } : {}) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSyncRun(env.DB, runId, 0, message);
    return { source: "opendota", added: 0, fetched: 0, error: message };
  }
}

async function fetchMatchDetailsSafe(matchId: string): Promise<Record<string, any> | null> {
  const { fetchMatchDetails } = await import("./opendota");
  return fetchMatchDetails(matchId);
}

/* ── auto-update toggle (UI parity with /api/auto-update/*) ───────────────── */

export interface AutoUpdateStatus {
  enabled: boolean;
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
  await runSync(env, origin);
}

/* ── fetch-source selection (OpenDota / Stratz toggle) ────────────────────── */

export type FetchSource = "opendota" | "stratz";
export const VALID_SOURCES: FetchSource[] = ["opendota", "stratz"];

export async function getFetchSource(env: Env): Promise<FetchSource> {
  const raw = await getJsonSetting<string>(env.DB, "fetch_source");
  return raw === "stratz" && env.STRATZ_API_KEY ? "stratz" : "opendota";
}

export async function setFetchSource(env: Env, source: string): Promise<FetchSource> {
  const normalized = String(source ?? "").trim().toLowerCase();
  const value: FetchSource = normalized === "stratz" ? "stratz" : "opendota";
  await setJsonSetting(env.DB, "fetch_source", value);
  return value;
}
