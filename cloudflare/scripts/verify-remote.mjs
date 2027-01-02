#!/usr/bin/env node
/**
 * Проверка задеплоенного сайта: Worker ли это вообще.
 *
 * Ловит типовую ошибку настройки Cloudflare Git-сборки — когда вместо Worker'а
 * на домен выкладывается папка `templates/` из Flask-версии: тогда `/` отдаёт
 * сырой Jinja (`{% extends "base.html" %}`), а `/api/*` и `/healthz` — 404.
 *
 * Usage: node scripts/verify-remote.mjs https://dota-master.kivinew.workers.dev [--strict]
 *
 * Проверки, зависящие от внешнего сервиса (Stratz), по умолчанию считаются
 * предупреждениями: падение Stratz не значит «сайт сломан». С `--strict` они
 * тоже валят прогон.
 */
const args = process.argv.slice(2);
const strict = args.includes("--strict");
const base = (args.find((arg) => !arg.startsWith("--")) ?? "https://dota-master.kivinew.workers.dev").replace(/\/$/, "");

const results = [];
const add = (name, ok, detail, options = {}) =>
  results.push({ name, ok, detail, soft: Boolean(options.soft) });

async function get(path) {
  const started = Date.now();
  try {
    const response = await fetch(`${base}${path}`, { headers: { "User-Agent": "DOTA_MASTER-verify/1.0" } });
    const body = await response.text();
    return { status: response.status, body, ms: Date.now() - started, error: null };
  } catch (error) {
    return { status: null, body: "", ms: Date.now() - started, error: error.message };
  }
}

const root = await get("/");
const looksLikeJinja = /\{%\s*(extends|block|if|for)\b/.test(root.body.slice(0, 4000));
add("GET /", root.status === 200, root.status === 200 ? `${root.ms} ms` : `${root.error ?? `HTTP ${root.status}`}`);
add(
  "GET / отдаёт HTML приложения, а не шаблон Flask",
  !looksLikeJinja,
  looksLikeJinja ? "в ответе сырой Jinja ({% extends … %}) — задеплоены ассеты templates/, а не Worker" : "ok",
);

const health = await get("/healthz");
let healthJson = null;
try {
  healthJson = JSON.parse(health.body);
} catch {
  /* not json */
}
add(
  "GET /healthz",
  health.status === 200 && healthJson?.status === "healthy",
  health.status === 200
    ? `${healthJson?.version ?? "?"}, features: ${(healthJson?.features ?? []).join(", ") || "—"}`
    : `${health.error ?? `HTTP ${health.status}`}`,
);
if (health.status === 200 && Array.isArray(healthJson?.features)) {
  for (const feature of ["stratz", "diagnose"]) {
    add(`/healthz умеет ${feature}`, healthJson.features.includes(feature), healthJson.features.includes(feature) ? "ok" : "старая сборка Worker'а");
  }
}

const source = await get("/api/fetch-source");
let sourceJson = null;
try {
  sourceJson = JSON.parse(source.body);
} catch {
  /* not json */
}
add(
  "GET /api/fetch-source",
  source.status === 200 && sourceJson?.status === "success",
  source.status === 200 ? JSON.stringify(sourceJson ?? {}) : `${source.error ?? `HTTP ${source.status}`}`,
);

const stats = await get("/api/stats");
let statsJson = null;
try {
  statsJson = JSON.parse(stats.body);
} catch {
  /* not json */
}
const totalGames = statsJson?.stats?.total_games ?? statsJson?.total_games;
add(
  "GET /api/stats (D1)",
  stats.status === 200 && typeof totalGames === "number",
  stats.status === 200 ? `total_games=${totalGames}` : `${stats.error ?? `HTTP ${stats.status}`}`,
);

const diagnose = await get("/api/diagnose");
let diagJson = null;
try {
  diagJson = JSON.parse(diagnose.body);
} catch {
  /* not json */
}
add("GET /api/diagnose", diagnose.status === 200 && diagJson?.status === "success", `HTTP ${diagnose.status ?? diagnose.error}`);
if (diagJson?.stratz) {
  add("Stratz: токен задан", Boolean(diagJson.stratz.token_present), diagJson.stratz.token?.hint ?? "");
  const probe = diagJson.stratz.probe ?? {};
  add(
    "Stratz: пробный запрос",
    probe.ok === true,
    probe.ok ? `${probe.ms} ms, player=${probe.player ?? "?"}` : String(probe.error ?? "нет данных"),
    { soft: true },
  );
} else {
  add("Stratz: блок диагностики", false, "/api/diagnose не отдал stratz — на сайте старая версия Worker'а");
}

const width = Math.max(...results.map((row) => row.name.length));
for (const row of results) {
  const icon = row.ok ? "✅" : row.soft && !strict ? "⚠️" : "❌";
  console.log(`${icon} ${row.name.padEnd(width)}  ${row.detail}`);
}
const failed = results.filter((row) => !row.ok && !(row.soft && !strict));
const warned = results.filter((row) => !row.ok && row.soft && !strict);
if (warned.length) {
  console.log(`\n⚠️ ${warned.length} предупреждение(я): внешний сервис (Stratz) не ответил — сайт при этом здоров.`);
}
console.log(
  failed.length
    ? `\n${failed.length} проверка(и) не прошли — сайт ${base} работает не так, как ожидается.`
    : `\nВсе ${results.length - warned.length} проверок прошли: ${base} — это Worker с D1${warned.length ? " (Stratz не проверен)" : " и Stratz"}.`,
);
process.exit(failed.length ? 1 : 0);
