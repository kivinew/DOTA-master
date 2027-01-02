/**
 * Stratz GraphQL client — port of analysis/stratz_fetcher.py.
 *
 * Бесплатный токен: https://stratz.com/api (вход через Steam, без подписки).
 * Тот же 32-битный steamAccountId, что и OpenDota account_id, поэтому записи
 * нормализуются в общий формат и сразу попадают во всю статистику.
 */
import {
  formatDuration,
  gameModeKey,
  gameModeLabel,
  localDateParts,
  timeAgo,
} from "./format";
import { getSetting, setJsonSetting } from "./db";
import { heroNameById } from "./refdata";
import type { FetchDiagnostics } from "./opendota";
import type { FreshMatch, Game } from "./types";

export const STRATZ_ENDPOINT = "https://api.stratz.com/graphql";
const REQUEST_TIMEOUT_MS = 12000;

interface EnvLike {
  STRATZ_API_KEY?: string;
}

/**
 * Токен Stratz копируют из браузера, поэтому в секрете часто оказываются
 * кавычки, `Bearer ` или переносы строк — из-за них API отвечает 401/403.
 * Чистим такие артефакты, чтобы не «винить» правильный токен.
 */
export function sanitizeStratzToken(raw: unknown): string {
  let value = String(raw ?? "").replace(/^\uFEFF/, "");
  value = value.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/^Bearer\s+/i, "").trim();
  return value.replace(/\s+/g, "").slice(0, 4096);
}

export interface StratzTokenInfo {
  present: boolean;
  length: number;
  raw_length: number;
  sanitized: boolean;
  had_quotes: boolean;
  had_bearer_prefix: boolean;
  had_inner_whitespace: boolean;
  had_outer_whitespace: boolean;
  looks_like_jwt: boolean;
  hint: string | null;
}

/** Диагностика токена без раскрытия его значения. */
export function inspectStratzToken(env?: EnvLike): StratzTokenInfo {
  const raw = String(env?.STRATZ_API_KEY ?? "");
  const trimmed = raw.trim();
  const cleaned = sanitizeStratzToken(raw);
  const hadQuotes =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"));
  const hadBearerPrefix = /^Bearer\s+/i.test(trimmed.replace(/^["']|["']$/g, ""));
  const hadInnerWhitespace = /\s/.test(trimmed);
  const hadOuterWhitespace = raw !== trimmed;
  const looksLikeJwt = cleaned.startsWith("eyJ") && cleaned.split(".").length === 3;
  let hint: string | null = null;
  if (!cleaned) hint = "STRATZ_API_KEY пуст — токен не задан";
  else if (!looksLikeJwt)
    hint =
      "токен не похож на токен Stratz (обычно начинается с «eyJ» и состоит из трёх частей через точку) — " +
      "проверьте, что скопирован именно Token со страницы stratz.com/api";
  return {
    present: cleaned.length > 0,
    length: cleaned.length,
    raw_length: raw.length,
    sanitized: hadQuotes || hadBearerPrefix || hadInnerWhitespace || hadOuterWhitespace,
    had_quotes: hadQuotes,
    had_bearer_prefix: hadBearerPrefix,
    had_inner_whitespace: hadInnerWhitespace,
    had_outer_whitespace: hadOuterWhitespace,
    looks_like_jwt: looksLikeJwt,
    hint,
  };
}

export function stratzToken(env?: EnvLike): string {
  return sanitizeStratzToken(env?.STRATZ_API_KEY);
}

export function hasStratzToken(env?: EnvLike): boolean {
  return stratzToken(env).length > 0;
}

/* ── GraphQL ─────────────────────────────────────────────────────────────── */

export interface StratzResult {
  data: any;
  diag: FetchDiagnostics;
}

/**
 * POST a GraphQL query. Mirrors http.post_json: retry on 429/5xx, stop on 401
 * (bad/absent token) and on GraphQL-level errors in the body.
 *
 * On 401/403 the request is retried once with an identifying User-Agent: STRATZ
 * sits behind a WAF, and a rejected UA looks exactly like a rejected token.
 */
export async function graphql(
  query: string,
  variables: Record<string, unknown>,
  env?: EnvLike,
  retries = 2,
): Promise<StratzResult> {
  const token = stratzToken(env);
  let diag: FetchDiagnostics = {
    url: STRATZ_ENDPOINT,
    status: null,
    ok: false,
    ms: 0,
    error: token ? undefined : "STRATZ_API_KEY не задан — добавьте секрет",
  };
  if (!token) return { data: null, diag };

  const userAgents = [PRIMARY_USER_AGENT, FALLBACK_USER_AGENT];

  for (let attempt = 0; attempt < retries; attempt += 1) {
    const started = Date.now();
    try {
      const response = await fetch(STRATZ_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": userAgents[0],
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      diag = {
        url: STRATZ_ENDPOINT,
        status: response.status,
        ok: response.ok,
        ms: Date.now() - started,
        body_prefix: text.slice(0, 240),
        retry_after: response.headers.get("retry-after"),
        cf_ray: response.headers.get("cf-ray"),
      };
      if (response.status === 429 || response.status >= 500) {
        diag.error = response.status === 429 ? "429 Too Many Requests (Stratz)" : `HTTP ${response.status}`;
        await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        // Same token, different UA: isolates a WAF/UA rejection from a bad token.
        let retried: StratzResult | null = null;
        if (attempt === 0 && text.trim().length > 0) {
          retried = await graphqlWithUserAgent(query, variables, token, userAgents[1], started);
          if (retried.diag.ok) return retried;
        }
        const body = retried?.diag.body_prefix ?? text;
        diag = {
          ...(retried?.diag ?? diag),
          ok: false,
          error: describeAuthFailure(response.status, body),
        };
        return { data: null, diag };
      }
      if (!response.ok) {
        diag.error = `HTTP ${response.status}`;
        return { data: null, diag };
      }
      let payload: any;
      try {
        payload = JSON.parse(text);
      } catch {
        diag.error = "invalid JSON";
        return { data: null, diag };
      }
      if (payload?.errors?.length) {
        diag.ok = false;
        diag.error =
          "GraphQL: " +
          payload.errors
            .map((entry: any) => String(entry?.message ?? entry))
            .join("; ")
            .slice(0, 300);
        return { data: null, diag };
      }
      return { data: payload?.data ?? null, diag };
    } catch (error) {
      diag = {
        url: STRATZ_ENDPOINT,
        status: null,
        ok: false,
        ms: Date.now() - started,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      };
      await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
    }
  }
  return { data: null, diag };
}

const PRIMARY_USER_AGENT = "STRATZ_API";
const FALLBACK_USER_AGENT = "DOTA_MASTER/1.0 (+https://github.com/kivinew/DOTA-master)";

/** One-shot POST with an explicit User-Agent (used to classify 401/403). */
async function graphqlWithUserAgent(
  query: string,
  variables: Record<string, unknown>,
  token: string,
  userAgent: string,
  startedAt: number,
): Promise<StratzResult> {
  try {
    const response = await fetch(STRATZ_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": userAgent,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    const diag: FetchDiagnostics = {
      url: STRATZ_ENDPOINT,
      status: response.status,
      ok: response.ok,
      ms: Date.now() - startedAt,
      body_prefix: text.slice(0, 240),
      retry_after: response.headers.get("retry-after"),
      cf_ray: response.headers.get("cf-ray"),
    };
    if (!response.ok) return { data: null, diag };
    const payload = JSON.parse(text);
    if (payload?.errors?.length) {
      return {
        data: null,
        diag: {
          ...diag,
          ok: false,
          error: "GraphQL: " + payload.errors.map((e: any) => String(e?.message ?? e)).join("; ").slice(0, 300),
        },
      };
    }
    return { data: payload?.data ?? null, diag };
  } catch (error) {
    return {
      data: null,
      diag: {
        url: STRATZ_ENDPOINT,
        status: null,
        ok: false,
        ms: Date.now() - startedAt,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      },
    };
  }
}

/** Понятное объяснение отказа по авторизации: токен это или WAF. */
export function describeAuthFailure(status: number, body: string): string {
  const raw = String(body ?? "");
  const snippet = raw.replace(/\s+/g, " ").trim().slice(0, 160);
  const looksHtml = /^\s*<(!doctype|html|head|body)/i.test(raw);
  if (looksHtml) {
    return `HTTP ${status}: ответ не от Stratz API (похоже на WAF/бот-защиту Cloudflare) — ${snippet}`;
  }
  let reason = "";
  try {
    const parsed = JSON.parse(raw);
    reason = String(parsed?.errors?.[0]?.message ?? parsed?.message ?? parsed?.error ?? "");
  } catch {
    /* not JSON */
  }
  const detail = (reason || snippet || "без тела ответа").slice(0, 160);
  if (status === 401) return `HTTP 401: Stratz не принял токен — ${detail}`;
  return `HTTP 403: Stratz отклонил запрос (токен или доступ) — ${detail}`;
}

/* ── queries ─────────────────────────────────────────────────────────────── */

const PLAYER_MATCHES_QUERY = `
query PlayerMatches($accountId: Long!, $take: Int!) {
  player(steamAccountId: $accountId) {
    matches(request: { take: $take }) {
      id
      startDateTime
      durationSeconds
      gameMode
      lobbyType
      didRadiantWin
      players {
        playerSlot
        heroId
        isRadiant
        isVictory
        steamAccountId
        kills
        deaths
        assists
        numLastHits
        numDenies
        goldPerMinute
        experiencePerMinute
        level
        networth
      }
    }
  }
}
`;

/** startDateTime может быть ISO-строкой или unix timestamp (UTC). */
export function parseStartTimestamp(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return value;
  const text = String(value);
  const numeric = Number(text);
  if (Number.isFinite(numeric) && /^\d+(\.\d+)?$/.test(text)) return numeric;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed / 1000 : null;
}

interface BundleLike {
  by_id: Record<string, { localized_name: string }>;
}

function heroDisplay(heroId: unknown, bundle: BundleLike | null): string {
  if (!heroId) return "Unknown";
  const name = heroNameById(heroId, bundle as any);
  return name || `Hero_${heroId}`;
}

/** Stratz отдаёт режим как enum-строку ("ALL_PICK"); приводим к числовому id. */
function normalizeModeValue(value: unknown): string {
  if (value == null || value === "") return "";
  const text = String(value);
  if (/^\d+$/.test(text)) return text;
  const key = gameModeKey(text);
  return /^\d+$/.test(key) ? key : text;
}

function myPlayer(match: Record<string, any>, accountId: number): Record<string, any> | null {
  const players: any[] = Array.isArray(match?.players) ? match.players : [];
  const me = players.find((entry) => Number(entry?.steamAccountId) === accountId);
  if (me) return me;
  const radiant = players.find((entry) => entry?.isRadiant);
  return radiant ?? players[0] ?? null;
}

/** normalize_stratz_match → тот же формат, что у OpenDota (source="stratz"). */
export function normalizeStratzMatch(
  match: Record<string, any>,
  accountId: number,
  bundle: BundleLike | null,
): Game | null {
  try {
    const matchId = match?.id;
    if (!matchId) return null;

    let date = "";
    let dateFull = "";
    const startTs = parseStartTimestamp(match.startDateTime);
    if (startTs != null) {
      const parts = localDateParts(Math.floor(startTs));
      date = parts.iso;
      dateFull = parts.full;
    }

    const me = myPlayer(match, accountId) ?? {};
    const heroId = Number(me.heroId ?? 0);
    const isRadiant = me.isRadiant !== false;
    const result = me.isVictory ? "win" : "loss";

    return {
      date,
      date_full: dateFull,
      hero: heroDisplay(heroId, bundle),
      hero_id: heroId || null,
      role: "",
      result,
      kills: Number(me.kills ?? 0),
      deaths: Number(me.deaths ?? 0),
      assists: Number(me.assists ?? 0),
      rotl: 0,
      last_hits: Number(me.numLastHits ?? 0),
      gpm: Number(me.goldPerMinute ?? 0),
      xpm: Number(me.experiencePerMinute ?? 0),
      denies: Number(me.numDenies ?? 0),
      level: Number(me.level ?? 0),
      net_worth: Number(me.networth ?? 0),
      game_mode: normalizeModeValue(match.gameMode),
      lobby_type: match.lobbyType == null ? "" : String(match.lobbyType),
      duration: Number(match.durationSeconds ?? 0),
      draft_allies: "",
      draft_enemies: "",
      notes: "",
      match_id: String(matchId),
      player_slot: Number(me.playerSlot ?? 0),
      source: "stratz",
    };
  } catch {
    return null;
  }
}

export interface StratzMatchesResult {
  matches: Game[];
  raw: any[];
  diag: FetchDiagnostics;
}

/** get_player_matches: до 100 матчей за один GraphQL-запрос. */
export async function getPlayerMatches(
  accountId: number,
  maxMatches = 100,
  bundle: BundleLike | null = null,
  env?: EnvLike,
): Promise<StratzMatchesResult> {
  const take = Math.min(Math.max(1, Math.trunc(maxMatches) || 100), 100);
  const { data, diag } = await graphql(PLAYER_MATCHES_QUERY, { accountId, take }, env);
  const player = data?.player;
  if (!player) {
    return { matches: [], raw: [], diag: { ...diag, ok: diag.ok && false, error: diag.ok ? "Stratz: player не найден (профиль приватный?)" : diag.error } };
  }
  const rawMatches: any[] = Array.isArray(player.matches) ? player.matches : [];
  const sorted = [...rawMatches].sort(
    (a, b) => (parseStartTimestamp(b.startDateTime) ?? 0) - (parseStartTimestamp(a.startDateTime) ?? 0),
  );
  const matches: Game[] = [];
  for (const match of sorted) {
    const normalized = normalizeStratzMatch(match, accountId, bundle);
    if (normalized) matches.push(normalized);
    if (matches.length >= maxMatches) break;
  }
  return { matches, raw: sorted, diag };
}

/** get_fresh_view: строки для секции «Свежие матчи». */
export async function stratzFreshView(
  accountId: number,
  limit = 20,
  bundle: BundleLike | null = null,
  env?: EnvLike,
): Promise<FreshMatch[]> {
  const result = await getPlayerMatches(accountId, Math.min(limit, 100), bundle, env);
  if (!result.matches.length && !result.diag.ok) {
    throw new Error(result.diag.error ?? "Stratz недоступен");
  }
  const now = Date.now();
  return result.raw.slice(0, limit).map((match) => {
    const me = myPlayer(match, accountId) ?? {};
    const isRadiant = me.isRadiant !== false;
    const dur = Number(match.durationSeconds ?? 0);
    const ts = parseStartTimestamp(match.startDateTime);
    const mode = normalizeModeValue(match.gameMode);
    return {
      match_id: String(match.id ?? ""),
      hero: heroDisplay(me.heroId, bundle),
      hero_id: me.heroId ?? null,
      K: Number(me.kills ?? 0),
      D: Number(me.deaths ?? 0),
      A: Number(me.assists ?? 0),
      result: me.isVictory ? "win" : "loss",
      duration: formatDuration(dur),
      side: isRadiant ? "Radiant" : "Dire",
      game_mode: mode ? gameModeLabel(gameModeKey(mode)) : "",
      date: ts ? localDateParts(Math.floor(ts)).iso + " " + localDateParts(Math.floor(ts)).full.slice(11, 16) : "",
      time_ago: ts ? timeAgo(Math.floor(ts), now) : "",
    };
  });
}

/* ── match details ───────────────────────────────────────────────────────── */

const MATCH_DETAILS_QUERY = `
query MatchDetails($matchId: Long!) {
  match(id: $matchId) {
    id startDateTime durationSeconds gameMode lobbyType didRadiantWin
    players {
      playerSlot heroId isRadiant isVictory steamAccountId
      kills deaths assists numLastHits numDenies goldPerMinute
      experiencePerMinute level networth
      heroDamage towerDamage item0Id item1Id item2Id item3Id item4Id item5Id neutral0Id
      abilities { abilityId }
    }
  }
}
`;
const MATCH_DETAILS_WITH_DRAFT_QUERY = MATCH_DETAILS_QUERY.replace(
  "    players {\n",
  "    pickBans { isPick heroId bannedHeroId order isRadiant wasBannedSuccessfully }\n    players {\n",
).replace(
  "      abilities { abilityId }\n",
  "      abilities { abilityId }\n      steamAccount { name }\n      heroHealing imp\n",
);
const MATCH_DETAILS_WITHOUT_ABILITIES_QUERY = MATCH_DETAILS_QUERY.replace("      abilities { abilityId }\n", "");
const MATCH_DETAILS_BASIC_QUERY = `
query MatchDetails($matchId: Long!) {
  match(id: $matchId) {
    id startDateTime durationSeconds gameMode lobbyType didRadiantWin
    players {
      playerSlot heroId isRadiant isVictory steamAccountId
      kills deaths assists numLastHits numDenies goldPerMinute
      experiencePerMinute level networth
    }
  }
}
`;
const MATCH_DRAFT_QUERY = `
query MatchDraft($matchId: Long!) {
  match(id: $matchId) {
    id
    pickBans { isPick heroId bannedHeroId order isRadiant wasBannedSuccessfully }
  }
}
`;
const MATCH_DRAFT_BASIC_QUERY = `
query MatchDraft($matchId: Long!) {
  match(id: $matchId) {
    id
    pickBans { isPick heroId order isRadiant }
  }
}
`;

/** Stratz playerSlot (0–9) → Valve-слоты (0–4 Radiant, 128–132 Dire). */
function valveSlot(player: Record<string, any>): number | null {
  const slot = player?.playerSlot;
  if (typeof slot !== "number") return null;
  if (slot >= 5 && slot <= 9 && player.isRadiant !== true) return slot - 5 + 128;
  if ((slot >= 0 && slot <= 4) || (slot >= 128 && slot <= 132)) return slot;
  return null;
}

const DETAIL_FIELD_MAP: Record<string, string> = {
  heroId: "hero_id",
  steamAccountId: "account_id",
  kills: "kills",
  deaths: "deaths",
  assists: "assists",
  numLastHits: "last_hits",
  numDenies: "denies",
  goldPerMinute: "gold_per_min",
  experiencePerMinute: "xp_per_min",
  level: "level",
  networth: "net_worth",
  heroDamage: "hero_damage",
  towerDamage: "tower_damage",
  heroHealing: "hero_healing",
  imp: "imp",
  neutral0Id: "item_neutral",
  ...Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`item${index}Id`, `item_${index}`])),
};

/**
 * get_match_details: Stratz → формат OpenDota (players, picks_bans, start_time).
 * Пробует расширенные запросы и постепенно упрощает их, как Python-версия.
 */
export async function stratzMatchDetails(
  matchId: string | number,
  bundle: BundleLike | null,
  env?: EnvLike,
): Promise<Record<string, any> | null> {
  if (!hasStratzToken(env)) return null;
  const variables = { matchId: Number(matchId) };
  const attempts = [
    MATCH_DETAILS_WITH_DRAFT_QUERY,
    MATCH_DETAILS_QUERY,
    MATCH_DETAILS_WITHOUT_ABILITIES_QUERY,
    MATCH_DETAILS_BASIC_QUERY,
  ];
  let data: any = null;
  let usedDraftQuery = false;
  for (const [index, query] of attempts.entries()) {
    const result = await graphql(query, variables, env);
    if (result.data) {
      data = result.data;
      usedDraftQuery = index === 0;
      break;
    }
  }
  const raw = data?.match;
  if (!raw || String(raw.id) !== String(matchId)) return null;

  let draftData = raw.pickBans ?? null;
  if (usedDraftQuery) {
    const draftResult = (await graphql(MATCH_DRAFT_QUERY, variables, env)).data ?? null;
    const fallbackDraft = draftResult ? null : (await graphql(MATCH_DRAFT_BASIC_QUERY, variables, env)).data ?? null;
    const draftMatch = (draftResult ?? fallbackDraft)?.match;
    if (draftMatch && String(draftMatch.id) === String(matchId) && "pickBans" in draftMatch) {
      draftData = draftMatch.pickBans;
    }
  }
  if (draftData != null && !Array.isArray(draftData)) draftData = null;

  const players: Record<string, any>[] = [];
  for (const player of Array.isArray(raw.players) ? raw.players : []) {
    if (!player || typeof player !== "object") continue;
    const slot = valveSlot(player);
    if (slot == null) continue;
    const mapped: Record<string, any> = { player_slot: slot };
    for (const [source, target] of Object.entries(DETAIL_FIELD_MAP)) {
      if (player[source] != null) mapped[target] = player[source];
    }
    mapped.items_available = Array.from({ length: 6 }, (_, i) => player[`item${i}Id`]).some(
      (value) => value != null,
    );
    if (player.steamAccount?.name) mapped.personaname = String(player.steamAccount.name);
    if (Array.isArray(player.abilities)) {
      mapped.ability_upgrades_arr = player.abilities
        .map((ability: any) => ability?.abilityId)
        .filter((value: any) => value != null);
    }
    if (player.isVictory != null) mapped.win = player.isVictory ? 1 : 0;
    mapped.hero_name = heroDisplay(mapped.hero_id, bundle);
    players.push(mapped);
  }

  const picksBans: Record<string, any>[] = [];
  for (const pick of Array.isArray(draftData) ? draftData : []) {
    if (!pick || typeof pick !== "object") continue;
    if (pick.isPick !== true && pick.isPick !== false) continue;
    const heroId = pick.isPick ? pick.heroId : pick.bannedHeroId ?? pick.heroId;
    if (!heroId) continue;
    picksBans.push({
      hero_id: heroId,
      is_pick: pick.isPick,
      is_radiant: pick.isRadiant ?? null,
      order: pick.order ?? null,
      successful: pick.wasBannedSuccessfully ?? null,
    });
  }
  picksBans.sort((a, b) => {
    const left = typeof a.order === "number" ? a.order : 0;
    const right = typeof b.order === "number" ? b.order : 0;
    return left - right;
  });

  return {
    match_id: Number(matchId),
    duration: Number(raw.durationSeconds ?? 0),
    radiant_win: Boolean(raw.didRadiantWin),
    game_mode: normalizeModeValue(raw.gameMode),
    lobby_type: raw.lobbyType == null ? "" : String(raw.lobbyType),
    players,
    picks_bans: picksBans,
    source: "stratz",
    start_time: parseStartTimestamp(raw.startDateTime),
    draft_status: draftPicksStatus(draftData),
  };
}

function draftPicksStatus(draftData: unknown): "available" | "unavailable" {
  return Array.isArray(draftData) ? "available" : "unavailable";
}

/* ── cached fresh matches for Stratz ─────────────────────────────────────── */

export const STRATZ_FRESH_KEY = "fresh_cache_stratz";

export async function loadStratzFresh(
  db: D1Database,
  accountId: number,
  bundle: BundleLike | null,
  options: { refresh?: boolean; waitUntil?: (promise: Promise<unknown>) => void; env?: EnvLike } = {},
): Promise<{ matches: FreshMatch[]; cached: boolean; error?: string }> {
  const cachedRaw = await getSetting(db, STRATZ_FRESH_KEY);
  let parsed: { matches: FreshMatch[]; fetched_at: number } | null = null;
  if (cachedRaw) {
    try {
      parsed = JSON.parse(cachedRaw);
    } catch {
      parsed = null;
    }
  }
  const fresh = parsed && Date.now() - parsed.fetched_at < 60_000;
  if (parsed && !options.refresh && fresh) return { matches: parsed.matches, cached: true };

  const refreshTask = async () => {
    try {
      const matches = await stratzFreshView(accountId, 20, bundle, options.env);
      await setJsonSetting(db, STRATZ_FRESH_KEY, { matches, fetched_at: Date.now() });
    } catch {
      /* keep stale data */
    }
  };

  if (parsed && !options.refresh && options.waitUntil) {
    options.waitUntil(refreshTask());
    return { matches: parsed.matches, cached: true };
  }
  try {
    const matches = await stratzFreshView(accountId, 20, bundle, options.env);
    await setJsonSetting(db, STRATZ_FRESH_KEY, { matches, fetched_at: Date.now() });
    return { matches, cached: false };
  } catch (error) {
    return {
      matches: parsed?.matches ?? [],
      cached: Boolean(parsed),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function invalidateStratzFresh(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM settings WHERE key = ?").bind(STRATZ_FRESH_KEY).run();
}
