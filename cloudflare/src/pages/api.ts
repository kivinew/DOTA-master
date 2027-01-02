/** API documentation page — port of templates/api.html. */
import { html, RawHtml } from "../lib/format";

interface Endpoint {
  method: string;
  path: string;
  description: string;
  example: string;
}

const ENDPOINTS: Endpoint[] = [
  {
    method: "GET",
    path: "/api/games",
    description: "Игры с пагинацией и фильтрами (per_page ≤ 200)",
    example: `{
  "status": "success",
  "page": 1,
  "per_page": 50,
  "total": 43,
  "total_pages": 1,
  "games": [ { "date": "2026-09-13", "hero": "Invoker", "result": "win", "kills": 12, "deaths": 5 } ]
}`,
  },
  { method: "GET", path: "/api/games/<hero>", description: "Все игры конкретного героя", example: `{ "status": "success", "hero": "Invoker", "games": [...], "total": 36 }` },
  { method: "GET", path: "/api/stats", description: "Общая статистика по всем играм", example: `{ "status": "success", "stats": { "total_games": 43, "win_rate": 53.5, "avg_kda": 3.1 } }` },
  { method: "GET", path: "/api/hero/<hero>/stats", description: "Статистика по герою", example: `{ "status": "success", "hero": "Invoker", "stats": { "games": 36, "win_rate": 55.6 } }` },
  { method: "GET", path: "/api/hero/<hero>/analysis", description: "Факторы победы/поражения по герою", example: `{ "status": "success", "hero": "Invoker", "analysis": { "enough_games": true, "factors": { "gpm": 42.1 } } }` },
  { method: "GET", path: "/api/errors", description: "Матчи с критическими ошибками", example: `{ "status": "success", "errors": [ { "hero": "Invoker", "errors": ["8 смертей — перебор"] } ], "total": 7 }` },
  { method: "GET", path: "/api/fresh_matches", description: "Свежие матчи из OpenDota (кэш 60 c)", example: `{ "status": "success", "fresh_matches": [ { "match_id": "8123456789", "hero": "Invoker", "K": 12, "D": 5, "A": 9 } ] }` },
  { method: "GET", path: "/api/macro", description: "Макро-анализ и markdown-отчёт", example: `{ "status": "success", "matches_analyzed": 100, "recommendations": ["..."], "report_markdown": "# DOTA_MASTER" }` },
  { method: "GET", path: "/api/dark-carnival/data", description: "Справочник Dark Carnival (снимок)", example: `{ "meta": { "build": 7031, "counts": { "heroes": 31 } }, "heroes": [...] }` },
  { method: "GET", path: "/api/fetch-source", description: "Текущий источник матчей и доступность Stratz", example: `{ "status": "success", "source": "opendota", "valid": ["opendota", "stratz"], "stratz_enabled": false }` },
  { method: "POST", path: "/api/fetch-source", description: "Переключить источник (form или JSON)", example: `POST source=opendota → { "status": "success", "source": "opendota" }` },
  { method: "POST", path: "/api/fetch", description: "Разовая загрузка матчей из OpenDota в D1 (max 1..100)", example: `POST source=opendota&max=30 → { "status": "success", "added": 4, "message": "Добавлено 4 новых матчей из opendota" }` },
  { method: "GET", path: "/api/auto-update/status", description: "Состояние автообновления и последние запуски", example: `{ "status": "success", "data": { "enabled": true, "scheduler": "cloudflare-cron", "recent_runs": [...] } }` },
  { method: "POST", path: "/api/auto-update/start", description: "Включить крон-синхронизацию", example: `{ "status": "success", "message": "Автообновление запущено" }` },
  { method: "POST", path: "/api/auto-update/stop", description: "Выключить крон-синхронизацию", example: `{ "status": "success", "stopped": true }` },
  {
    method: "GET",
    path: "/api/diagnose",
    description: "Диагностика OpenDota: что реально видит Worker (статус, время, тело ответа, 429)",
    example: `{
  "status": "success",
  "account_id": "41099157",
  "api_key_present": false,
  "endpoints": {
    "recentMatches": { "status": 429, "ok": false, "ms": 210, "error": "429 Too Many Requests …" }
  },
  "last_sync_debug": { "status": 429, "matches": 0 }
}`,
  },
  { method: "GET", path: "/healthz", description: "Проверка живости сервиса", example: `{ "status": "healthy", "service": "DOTA_MASTER", "version": "1.0" }` },
];

export function renderApiPage(host: string): RawHtml {
  return html`<a href="/" class="back-btn">← Дашборд</a>
<h1 class="page-title">API документация</h1>
<p class="page-subtitle">DOTA_MASTER REST API — программный доступ к статистике</p>

<div class="dota-section">
    <div class="dota-section-title">Базовый URL</div>
    <div class="code-block"><span class="cmd">${host}/api</span></div>
    <p class="muted fs-sm mt-sm">
        Все эндпоинты возвращают JSON. Ответы имеют формат <code>{"status": "success", ...}</code> или
        <code>{"status": "error", "message": "..."}</code>. Запись (<code>POST</code>) защищена параметром
        <code>token</code>, если задан секрет <code>SYNC_TOKEN</code>.
    </p>
</div>

<div class="dota-section">
    <div class="dota-section-title">Эндпоинты</div>
    ${ENDPOINTS.map(
      (endpoint) => html`<div class="endpoint">
        <div class="endpoint-header">
            <span class="method-badge method-${endpoint.method.toLowerCase()}">${endpoint.method}</span>
            <span class="endpoint-path">${endpoint.path}</span>
        </div>
        <div class="endpoint-desc">${endpoint.description}</div>
        <div class="endpoint-example">${endpoint.example}</div>
    </div>`,
    )}
</div>`;
}
