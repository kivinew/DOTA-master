/**
 * DOTA_MASTER on Cloudflare Workers.
 *
 * Flask (app.py) -> Worker fetch handler, games/games.json -> D1, the
 * auto-update thread -> Cron Triggers, static/ + data/ -> Workers Assets.
 */
import {
  allGames,
  cachedMatch,
  distinctHeroes,
  gameByMatchId,
  getJsonSetting,
  heroGames,
  queryGames,
  storeMatch,
} from "./lib/db";
import { html, sanitizeString, shiftDays, todayIso } from "./lib/format";
import { layout } from "./lib/layout";
import {
  countersBundle,
  darkCarnivalData,
  heroBundle,
  isKnownHero,
  itemsBundle,
} from "./lib/refdata";
import { analyzeHeroFactors, detectErrors, globalStats, macroAnalysis } from "./lib/stats";
import {
  fetchJsonDetailed,
  fetchMatchDetails,
  invalidateFreshCache,
  opendotaApiKey,
} from "./lib/opendota";
import {
  graphql,
  hasStratzToken,
  inspectStratzToken,
  invalidateStratzFresh,
  stratzMatchDetails,
} from "./lib/stratz";
import {
  getAutoUpdateStatus,
  getFetchSource,
  loadFreshForSource,
  runSync,
  setAutoUpdateEnabled,
  setFetchSource,
  scheduledSync,
  VALID_SOURCES,
  type FetchSource,
} from "./lib/sync";
import { renderDashboard } from "./pages/dashboard";
import { renderGames } from "./pages/games";
import { renderHero } from "./pages/hero";
import { renderHeroes } from "./pages/heroes";
import { renderErrors, type ErrorEntry } from "./pages/errors";
import { renderMacro } from "./pages/macro";
import { renderApiPage } from "./pages/api";
import { renderDarkCarnival, type DarkCarnivalData } from "./pages/darkCarnival";
import { renderMatch } from "./pages/match";
import type { Env } from "./lib/types";

/* ── security headers (app.py:add_security_headers) ───────────────────────── */

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: https://cdn.opendota.com https://cdn.cloudflare.steamstatic.com https://steamcdn-a.akamaihd.net",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function withSecurityHeaders(response: Response, noStore = false): Response {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-XSS-Protection", "1; mode=block");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  if (noStore) headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

/* ── rate limiting (app.py:_check_rate_limit) ─────────────────────────────── */

const RATE_LIMIT_WINDOW_MS = 60_000;
const rateStore = new Map<string, number[]>();

function checkRateLimit(key: string, maxRequests: number): boolean {
  const now = Date.now();
  const hits = (rateStore.get(key) ?? []).filter((time) => now - time < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= maxRequests) {
    rateStore.set(key, hits);
    return false;
  }
  hits.push(now);
  rateStore.set(key, hits);
  if (rateStore.size > 5000) rateStore.clear();
  return true;
}

/* ── helpers ──────────────────────────────────────────────────────────────── */

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

function apiError(message: string, status: number): Response {
  return json({ status: "error", message }, status);
}

function page(content: string, options: Omit<Parameters<typeof layout>[0], "content">): Response {
  return new Response(layout({ ...options, content }), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

function notFoundPage(path: string): Response {
  const body = html`<a href="/" class="back-btn">← Дашборд</a>
<h1 class="page-title">404 — страница не найдена</h1>
<div class="dota-section">
    <div class="tip-box warn">
        Маршрут <span class="mono">${path}</span> не существует.
        <div class="mt-sm"><a class="btn btn-primary" href="/">На дашборд</a> <a class="btn" href="/api">API</a></div>
    </div>
</div>`;
  return new Response(
    layout({ title: "DOTA_MASTER — 404", path, content: body }),
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

const DEVICE_CLIENT_IP = "CF-Connecting-IP";
const OPENDOTA_API = "https://api.opendota.com/api";

async function readParams(request: Request): Promise<{ params: URLSearchParams; form: URLSearchParams }> {
  const url = new URL(request.url);
  const params = url.searchParams;
  let form = new URLSearchParams();
  if (request.method === "POST") {
    const contentType = request.headers.get("Content-Type") ?? "";
    try {
      if (contentType.includes("application/json")) {
        const body = (await request.json()) as Record<string, unknown>;
        form = new URLSearchParams(
          Object.entries(body ?? {}).map(([key, value]) => [key, String(value ?? "")] as [string, string]),
        );
      } else {
        const text = await request.text();
        form = new URLSearchParams(text);
      }
    } catch {
      form = new URLSearchParams();
    }
  }
  return { params, form };
}

function pick(params: URLSearchParams, form: URLSearchParams, key: string): string {
  return params.get(key) ?? form.get(key) ?? "";
}

function numberParam(value: string): number | null {
  if (value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function requireWriteToken(env: Env, params: URLSearchParams, form: URLSearchParams, request: Request): boolean {
  if (!env.SYNC_TOKEN) return true;
  const provided = pick(params, form, "token") || request.headers.get("x-sync-token") || "";
  return provided === env.SYNC_TOKEN;
}

/* ── main handler ─────────────────────────────────────────────────────────── */

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;
    const isApi = path === "/api" || path.startsWith("/api/");

    // Rate limiting: 100 GET / 20 write per minute per IP+path for /api/*.
    if (path.startsWith("/api/")) {
      const clientIp = request.headers.get(DEVICE_CLIENT_IP) ?? "unknown";
      const max = ["POST", "PUT", "DELETE", "PATCH"].includes(request.method) ? 20 : 100;
      if (!checkRateLimit(`${clientIp}:${path}`, max)) {
        return withSecurityHeaders(apiError("Rate limit exceeded. Please slow down.", 429));
      }
    }

    if (request.method === "OPTIONS") {
      return withSecurityHeaders(new Response(null, { status: 204 }));
    }

    try {
      const response = await route(request, env, path, origin, _ctx);
      const noStore = ["/", "/games", "/games/", "/errors", "/errors/"].includes(path) || path.startsWith("/match/");
      return withSecurityHeaders(response, noStore);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("worker error", path, message);
      if (isApi) return withSecurityHeaders(apiError("Internal error", 500));
      return withSecurityHeaders(
        new Response(
          layout({
            title: "DOTA_MASTER — ошибка",
            path,
            content: html`<h1 class="page-title">500 — внутренняя ошибка</h1>
<div class="dota-section"><div class="tip-box warn">${message}</div></div>`,
          }),
          { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } },
        ),
        true,
      );
    }
  },

  /** Cron Trigger entry point: replaces analysis/auto_update.py. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // ASSETS resolves by pathname, so the origin is only a placeholder.
    ctx.waitUntil(scheduledSync(env, "https://dota-master.internal"));
  },
};

async function route(
  request: Request,
  env: Env,
  path: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const waitUntil = ctx.waitUntil.bind(ctx);
  const { params, form } = await readParams(request);
  const accountId = env.DOTA_ACCOUNT_ID || "41099157";
  const steamId64 = env.DOTA_STEAM_ID64 || "76561198001364885";
  const stratzEnabled = Boolean(env.STRATZ_API_KEY);
  const bundle = await heroBundle(env, origin);

  const baseLayout = {
    stratzEnabled,
    accountId,
    steamId64,
  };

  /* ── pages ──────────────────────────────────────────────────────────────── */

  if (path === "/" && request.method === "GET") {
    const currentSource = await getFetchSource(env);
    const [games, fresh] = await Promise.all([
      allGames(env.DB),
      loadFreshForSource(env, accountId, bundle, { source: currentSource, waitUntil }),
    ]);
    const dashboardGames = games.map((game) => ({
      ...game,
      result: game.result,
    }));
    const selectedMode = params.get("game_mode")?.trim() ?? "";
    if (selectedMode.length > 205) return new Response("Некорректный режим игры", { status: 400 });
    const content = renderDashboard({
      games: dashboardGames,
      freshMatches: fresh.fresh_matches,
      freshSource: fresh.fresh_source,
      selectedMode,
      currentSource,
      stratzEnabled,
      bundle,
    });
    return page(content.value, {
      ...baseLayout,
      title: "DOTA_MASTER — Статистика игр",
      path,
      extraCss: ["css/dashboard.css"],
    });
  }

  if ((path === "/games" || path === "/games/") && request.method === "GET") {
    const pageNum = Math.max(1, Number(params.get("page") ?? 1) || 1);
    const perPage = 50;
    const heroFilter = sanitizeString(params.get("hero") ?? "", 50);
    const resultFilter = ["win", "loss"].includes(params.get("result") ?? "") ? params.get("result")! : "";
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const dateFrom = datePattern.test(params.get("date_from") ?? "") ? params.get("date_from")! : "";
    const dateTo = datePattern.test(params.get("date_to") ?? "") ? params.get("date_to")! : "";
    const minKdaRaw = numberParam(params.get("min_kda") ?? "");
    const maxKdaRaw = numberParam(params.get("max_kda") ?? "");
    const minKda = minKdaRaw != null && minKdaRaw >= 0 && minKdaRaw <= 1000 ? minKdaRaw : null;
    const maxKda = maxKdaRaw != null && maxKdaRaw >= 0 && maxKdaRaw <= 1000 ? maxKdaRaw : null;

    if (params.get("refresh")) await invalidateFreshCache(env.DB);

    const currentSource = await getFetchSource(env);
    const [{ games, total }, allHeroesList, fresh, allGamesList] = await Promise.all([
      queryGames(
        env.DB,
        { hero: heroFilter, result: resultFilter, dateFrom, dateTo, minKda, maxKda },
        pageNum,
        perPage,
      ),
      distinctHeroes(env.DB),
      loadFreshForSource(env, accountId, bundle, {
        source: currentSource,
        refresh: Boolean(params.get("refresh")),
        waitUntil,
      }),
      allGames(env.DB),
    ]);

    const today = todayIso();
    const weekAgo = shiftDays(today, -6);
    const gamesToday = allGamesList.filter((game) => (game.date ?? "").slice(0, 10) === today).length;
    const freshSorted = [...fresh.fresh_matches].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

    const content = renderGames({
      games,
      total,
      page: pageNum,
      perPage,
      totalPages: Math.max(1, Math.ceil(total / perPage)),
      allHeroes: allHeroesList,
      today,
      weekAgo,
      gamesToday,
      freshMatches: freshSorted,
      freshSource: fresh.fresh_source,
      sourceNote: fresh.source_note,
      live: fresh.live,
      accountId: fresh.account_id,
      currentSource,
      stratzEnabled,
      query: {
        hero: heroFilter,
        result: resultFilter,
        date_from: dateFrom,
        date_to: dateTo,
        min_kda: params.get("min_kda") ?? "",
        max_kda: params.get("max_kda") ?? "",
      },
      bundle,
    });
    return page(content.value, {
      ...baseLayout,
      title: "DOTA_MASTER — Все игры",
      path,
    });
  }

  if ((path === "/fresh" || path === "/fresh/") && request.method === "GET") {
    const target = params.get("refresh") ? "/games?refresh=1#live" : "/games#live";
    return Response.redirect(new URL(target, origin).toString(), 302);
  }

  if ((path === "/report" || path === "/report/") && request.method === "GET") {
    return Response.redirect(new URL("/macro", origin).toString(), 302);
  }

  if ((path === "/errors" || path === "/errors/") && request.method === "GET") {
    const games = await allGames(env.DB);
    const entries: ErrorEntry[] = [];
    for (const game of games) {
      const errors = detectErrors(game);
      if (!errors.length) continue;
      entries.push({
        date: game.date,
        match_id: game.match_id ?? null,
        hero: game.hero,
        result: game.result,
        kills: game.kills,
        deaths: game.deaths,
        assists: game.assists,
        errors,
      });
    }
    const content = renderErrors({ errors: entries, totalGames: games.length, bundle });
    return page(content.value, {
      ...baseLayout,
      title: "DOTA_MASTER — Критические ошибки",
      path,
      extraCss: ["css/errors.css"],
    });
  }

  if (path === "/macro" && request.method === "GET") {
    const games = await allGames(env.DB);
    const analysis = macroAnalysis(games, 100);
    return page(renderMacro(analysis).value, {
      ...baseLayout,
      title: "DOTA_MASTER — Анализ матчей",
      path,
    });
  }

  if (path === "/macro/report.md" && request.method === "GET") {
    const games = await allGames(env.DB);
    const analysis = macroAnalysis(games, 100);
    return new Response(analysis.report_markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="macro-report.md"',
      },
    });
  }

  if (path === "/heroes" && request.method === "GET") {
    const games = await allGames(env.DB);
    const stats = globalStats(games);
    return page(renderHeroes({ stats, bundle }).value, {
      ...baseLayout,
      title: "DOTA_MASTER — Герои",
      path,
    });
  }

  if (path.startsWith("/hero/") && request.method === "GET") {
    const hero = decodeURIComponent(path.slice("/hero/".length)).trim();
    if (!hero) return notFoundPage(path);
    const [games, counters] = await Promise.all([heroGames(env.DB, hero), countersBundle(env, origin)]);
    const stats = globalStats(games);
    const content = renderHero({ hero, games, allGamesCount: stats.total_games, counters, bundle });
    return page(content.value, {
      ...baseLayout,
      title: `DOTA_MASTER — ${hero}`,
      path,
    });
  }

  if (path.startsWith("/match/") && request.method === "GET") {
    const matchId = path.slice("/match/".length).replace(/\/$/, "");
    if (!/^\d+$/.test(matchId)) return notFoundPage(path);
    const local = await gameByMatchId(env.DB, matchId);
    const requestedSource = ["stratz", "opendota"].includes(params.get("source") ?? "")
      ? (params.get("source") as FetchSource)
      : await getFetchSource(env);
    let details = await cachedMatch(env.DB, matchId);
    if (!details) {
      const tryStratz = async () =>
        hasStratzToken(env) ? await stratzMatchDetails(matchId, bundle, env) : null;
      const tryOpenDota = async () => await fetchMatchDetails(matchId);
      const order = requestedSource === "stratz" ? [tryStratz, tryOpenDota] : [tryOpenDota, tryStratz];
      for (const loader of order) {
        const result = await loader();
        if (result) {
          details = result;
          break;
        }
      }
      if (details) await storeMatch(env.DB, matchId, details);
    }
    const items = await itemsBundle(env, origin);
    const iconManifest = items as unknown as { names?: Record<string, string>; icons?: string[] };
    const content = renderMatch({
      matchId,
      details,
      local,
      accountId: Number(accountId),
      items: { names: iconManifest.names ?? {}, icons: iconManifest.icons ?? [] },
      bundle,
    });
    return page(content.value, {
      ...baseLayout,
      title: `DOTA_MASTER — Матч ${matchId}`,
      path,
      extraCss: ["css/match-detail.css"],
    });
  }

  if (path === "/dark-carnival" && request.method === "GET") {
    const database = (await darkCarnivalData(env, origin)) as DarkCarnivalData | null;
    return page(renderDarkCarnival(database).value, {
      ...baseLayout,
      title: "DOTA_MASTER — Балаган безумия",
      path,
    });
  }

  if (path === "/api" && request.method === "GET") {
    return page(renderApiPage(origin).value, {
      ...baseLayout,
      title: "DOTA_MASTER — API документация",
      path,
    });
  }

  /* ── JSON API ───────────────────────────────────────────────────────────── */

  if (path === "/healthz") {
    // `features` — быстрый способ понять, какая версия Worker'а задеплоена:
    // если нужного пункта нет, на сайте старая сборка (см. npm run verify:remote).
    return json({
      status: "healthy",
      service: "DOTA_MASTER",
      version: "1.1",
      features: ["stratz", "diagnose", "fetch-source", "auto-update"],
      build: env.BUILD ?? null,
    });
  }

  if (path === "/api/dark-carnival/data") {
    const database = await darkCarnivalData(env, origin);
    return json(database ?? { status: "error", message: "Справочник недоступен" }, database ? 200 : 500, {
      "Cache-Control": "public, max-age=300",
    });
  }

  if (path === "/api/games") {
    const pageNum = Math.max(1, Number(params.get("page") ?? 1) || 1);
    const perPage = Math.min(Math.max(1, Number(params.get("per_page") ?? 50) || 50), 200);
    const heroFilter = sanitizeString(params.get("hero") ?? "", 50);
    const resultFilter = ["win", "loss"].includes(params.get("result") ?? "") ? params.get("result")! : "";
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const dateFrom = datePattern.test(params.get("date_from") ?? "") ? params.get("date_from")! : "";
    const dateTo = datePattern.test(params.get("date_to") ?? "") ? params.get("date_to")! : "";
    const minKdaRaw = numberParam(params.get("min_kda") ?? "");
    const maxKdaRaw = numberParam(params.get("max_kda") ?? "");
    const { games, total } = await queryGames(
      env.DB,
      {
        hero: heroFilter,
        result: resultFilter,
        dateFrom,
        dateTo,
        minKda: minKdaRaw != null && minKdaRaw >= 0 && minKdaRaw <= 1000 ? minKdaRaw : null,
        maxKda: maxKdaRaw != null && maxKdaRaw >= 0 && maxKdaRaw <= 1000 ? maxKdaRaw : null,
      },
      pageNum,
      perPage,
    );
    return json({
      status: "success",
      page: pageNum,
      per_page: perPage,
      total,
      total_pages: Math.max(1, Math.ceil(total / perPage)),
      games,
    });
  }

  const heroGamesMatch = /^\/api\/games\/(.+)$/.exec(path);
  if (heroGamesMatch) {
    const hero = sanitizeString(decodeURIComponent(heroGamesMatch[1]), 50);
    if (!isKnownHero(hero, bundle) && !(await heroGames(env.DB, hero)).length) {
      return apiError("Invalid hero name", 400);
    }
    const games = await heroGames(env.DB, hero);
    return json({ status: "success", hero, games, total: games.length });
  }

  if (path === "/api/stats") {
    const games = await allGames(env.DB);
    return json({ status: "success", stats: globalStats(games) });
  }

  const heroStatsMatch = /^\/api\/hero\/([^/]+)\/stats$/.exec(path);
  if (heroStatsMatch) {
    const hero = sanitizeString(decodeURIComponent(heroStatsMatch[1]), 50);
    if (!isKnownHero(hero, bundle) && !(await heroGames(env.DB, hero)).length) {
      return apiError("Invalid hero name", 400);
    }
    const games = await heroGames(env.DB, hero);
    const stats = globalStats(games);
    const row = stats.by_hero.find((entry) => entry.hero.toLowerCase() === hero.toLowerCase());
    return json({
      status: "success",
      hero,
      stats: row
        ? { ...row, game_list: games }
        : { hero, games: 0 },
    });
  }

  const heroAnalysisMatch = /^\/api\/hero\/([^/]+)\/analysis$/.exec(path);
  if (heroAnalysisMatch) {
    const hero = sanitizeString(decodeURIComponent(heroAnalysisMatch[1]), 50);
    if (!isKnownHero(hero, bundle) && !(await heroGames(env.DB, hero)).length) {
      return apiError("Invalid hero name", 400);
    }
    const games = await heroGames(env.DB, hero);
    return json({ status: "success", hero, analysis: analyzeHeroFactors(hero, games) });
  }

  if (path === "/api/errors") {
    const games = await allGames(env.DB);
    const errors = games
      .map((game) => ({ game, errors: detectErrors(game) }))
      .filter((entry) => entry.errors.length)
      .map(({ game, errors: texts }) => ({
        date: game.date,
        match_id: game.match_id,
        hero: game.hero,
        result: game.result,
        kills: game.kills,
        deaths: game.deaths,
        assists: game.assists,
        errors: texts,
      }));
    return json({ status: "success", errors, total: errors.length });
  }

  if (path === "/api/diagnose") {
    // One-shot health check for the OpenDota integration: what the Worker's
    // egress actually gets back (status, timing, body prefix, rate-limit hints).
    const recent = await fetchJsonDetailed(`${OPENDOTA_API}/players/${accountId}/recentMatches`, {
      env,
      retries: 1,
    });
    const list = await fetchJsonDetailed(
      `${OPENDOTA_API}/players/${accountId}/matches?limit=5&sort=start_time`,
      { env, retries: 1 },
    );
    return json({
      status: "success",
      account_id: accountId,
      api_key_present: Boolean(opendotaApiKey(env)),
      assets_ok: Boolean(bundle),
      endpoints: {
        recentMatches: {
          ...recent.diag,
          items: Array.isArray(recent.data) ? recent.data.length : null,
        },
        matches: {
          ...list.diag,
          items: Array.isArray(list.data) ? list.data.length : null,
        },
      },
      stratz: {
        token_present: hasStratzToken(env),
        token: inspectStratzToken(env),
        probe: await (async () => {
          if (!hasStratzToken(env)) {
            return { ok: false, error: "STRATZ_API_KEY не задан", ...(inspectStratzToken(env).hint ? { hint: inspectStratzToken(env).hint } : {}) };
          }
          const probe = await graphql(
            `query { player(steamAccountId: ${Number(accountId)}) { steamAccountId } }`,
            {},
            env,
            1,
          );
          return {
            ok: probe.diag.ok,
            status: probe.diag.status,
            ms: probe.diag.ms,
            error: probe.diag.error ?? null,
            body_prefix: probe.diag.body_prefix ?? null,
            player: probe.data?.player?.steamAccountId ?? null,
          };
        })(),
      },
      last_sync_debug: await getJsonSetting(env.DB, "last_fetch_debug"),
    });
  }

  if (path === "/api/fresh_matches") {
    const fresh = await loadFreshForSource(env, accountId, bundle, {
      refresh: Boolean(params.get("refresh")),
      waitUntil,
    });
    const sorted = [...fresh.fresh_matches].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    return json({
      status: "success",
      fresh_matches: sorted,
      account_id: fresh.account_id,
      source: fresh.fresh_source,
      ...(fresh.source_note ? { source_note: fresh.source_note } : {}),
    });
  }

  if (path === "/api/macro") {
    const limit = Math.max(1, Math.min(Number(params.get("limit") ?? 100) || 100, 500));
    const games = await allGames(env.DB);
    return json({ status: "success", ...macroAnalysis(games, limit) });
  }

  if (path === "/api/fetch-source") {
    if (request.method === "POST") {
      if (!requireWriteToken(env, params, form, request)) return apiError("Invalid token", 403);
      const requested = pick(params, form, "source");
      if (String(requested).trim().toLowerCase() === "stratz" && !hasStratzToken(env)) {
        return json({
          status: "error",
          message:
            "STRATZ_API_KEY не задан. Получите бесплатный токен на https://stratz.com/api и выполните " +
            "`npx wrangler secret put STRATZ_API_KEY`, затем редеплойте.",
        });
      }
      const previous = await getFetchSource(env);
      const source = await setFetchSource(env, requested);
      if (source !== previous) {
        await invalidateFreshCache(env.DB);
        await invalidateStratzFresh(env.DB);
      }
      return json({ status: "success", source });
    }
    return json({
      status: "success",
      source: await getFetchSource(env),
      valid: VALID_SOURCES,
      stratz_enabled: stratzEnabled,
      opendota_key: Boolean(opendotaApiKey(env)),
    });
  }

  if (path === "/api/fetch" && request.method === "POST") {
    if (!requireWriteToken(env, params, form, request)) return apiError("Invalid token", 403);
    const requested = sanitizeString(pick(params, form, "source") || (await getFetchSource(env)), 20).toLowerCase();
    if (!VALID_SOURCES.includes(requested as any)) return apiError("Unknown source", 400);
    const maxRaw = Number(pick(params, form, "max") || 30);
    const max = Math.min(Math.max(1, Number.isFinite(maxRaw) ? maxRaw : 30), 100);
    const source = requested as FetchSource;
    if (source === "stratz" && !hasStratzToken(env)) {
      return json({
        status: "error",
        message:
          "STRATZ_API_KEY не задан. Получите бесплатный токен на https://stratz.com/api и выполните " +
          "`npx wrangler secret put STRATZ_API_KEY`, затем редеплойте.",
      });
    }
    const result = await runSync(env, origin, { max, source });
    await setFetchSource(env, source);
    if (result.error) {
      return json({ status: "error", message: `Ошибка загрузки из ${source}: ${result.error}` });
    }
    return json({
      status: "success",
      source,
      added: result.added,
      fetched: result.fetched,
      message: `Добавлено ${result.added} новых матчей из ${source}`,
    });
  }

  if (path === "/api/auto-update/status") {
    return json({ status: "success", data: await getAutoUpdateStatus(env) });
  }

  if (path === "/api/auto-update/start" && request.method === "POST") {
    if (!requireWriteToken(env, params, form, request)) return apiError("Invalid token", 403);
    await setAutoUpdateEnabled(env, true);
    return json({ status: "success", message: "Автообновление запущено", scheduler: "cloudflare-cron" });
  }

  if (path === "/api/auto-update/stop" && request.method === "POST") {
    if (!requireWriteToken(env, params, form, request)) return apiError("Invalid token", 403);
    await setAutoUpdateEnabled(env, false);
    return json({ status: "success", stopped: true });
  }

  if (path.startsWith("/api/github-updater/")) {
    return json(
      {
        status: "error",
        message:
          "GitHub updater не нужен на Cloudflare: код обновляется через `wrangler deploy` (CI/CD или вручную). Эндпоинт оставлен для совместимости.",
      },
      501,
    );
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return json({ status: "error", message: "Method not allowed" }, 405);
  }

  // Anything else: let the assets binding try, then fall back to a 404 page.
  if (path.startsWith("/api")) return apiError("Not found", 404);
  return notFoundPage(path);
}

