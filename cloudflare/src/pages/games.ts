/** Games history + live matches — port of templates/games.html. */
import { fixed, html, metricClass, RawHtml, raw } from "../lib/format";
import { heroImgUrl } from "../lib/refdata";
import { sourceSwitcher } from "../lib/layout";
import type { FreshMatch, Game } from "../lib/types";

export interface GamesPageData {
  games: Game[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  allHeroes: string[];
  today: string;
  weekAgo: string;
  gamesToday: number;
  freshMatches: FreshMatch[];
  sourceNote?: string;
  freshSource?: string;
  live?: boolean;
  accountId?: string | null;
  currentSource: string;
  stratzEnabled: boolean;
  query: Record<string, string>;
  bundle: any;
}

function pageLink(page: number, query: Record<string, string>): string {
  const params = new URLSearchParams();
  params.set("page", String(page));
  for (const key of ["hero", "result", "date_from", "date_to", "min_kda", "max_kda"]) {
    const value = query[key];
    if (value) params.set(key, value);
  }
  return `/games?${params.toString()}`;
}

export function renderGames(data: GamesPageData): RawHtml {
  const srcLabel = data.freshSource === "stratz" ? "Stratz" : "OpenDota";
  const srcHost = data.freshSource === "stratz" ? "api.stratz.com" : "api.opendota.com";
  const { games, total, page, perPage, allHeroes, freshMatches, query, bundle } = data;
  const totalPages = data.totalPages;
  const latest = freshMatches.length ? freshMatches[0].date : null;
  const title = `Игры (страница ${page}${totalPages > 1 ? ` из ${totalPages}` : ""})`;

  const rows = games.map((game, index) => {
    const rowNumber = (page - 1) * perPage + index + 1;
    const kda = (game.kills + game.assists) / Math.max(game.deaths, 1);
    const clickable = Boolean(game.match_id);
    const sourceBadge =
      game.source === "stratz"
        ? html`<span class="badge badge-src-stratz">Stratz</span>`
        : game.source === "opendota" || game.source === "opendota_web"
          ? html`<span class="badge badge-src-opendota">OpenDota</span>`
          : html`<span class="muted">—</span>`;
    return html`<tr class="${clickable ? "match-row-clickable" : ""}"
        ${clickable ? raw(`data-match-id="${game.match_id}" tabindex="0" role="link" onclick="window.location.href='/match/${game.match_id}'" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); window.location.href='/match/${game.match_id}'; }"`) : ""}>
        <td class="muted">${rowNumber}</td>
        <td class="muted fs-sm">${game.date ? game.date.slice(0, 10) : "—"}</td>
        <td>
            <div class="hero-cell">
                <img class="hero-thumb" src="${heroImgUrl(game.hero, bundle)}" alt="${game.hero}" onerror="this.style.display='none'">
                <span>${game.hero}</span>
            </div>
        </td>
        <td class="center">${game.result === "win" ? html`<span class="result-win">V</span>` : html`<span class="result-loss">X</span>`}</td>
        <td class="num">${game.kills}</td>
        <td class="num ${metricClass("deaths", game.deaths)}">${game.deaths}</td>
        <td class="num">${game.assists}</td>
        <td class="num ${metricClass("kda", kda)}">${fixed(kda)}</td>
        <td class="muted fs-sm">${game.game_mode ? game.game_mode : "—"}</td>
        <td class="center fs-sm">${game.role || "—"}</td>
        <td class="center fs-xs">${sourceBadge}</td>
        <td class="center">${game.notes ? html`<span class="fs-xs gold" title="${game.notes}">📝</span>` : ""}</td>
    </tr>`;
  });

  const liveRows = freshMatches.slice(0, 10).map((match, index) => {
    const kda = (match.K + match.A) / Math.max(match.D, 1);
    return html`<tr class="match-row-clickable" data-match-id="${match.match_id}" tabindex="0" role="link"
        onclick="window.location.href='/match/${match.match_id}'"
        onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); window.location.href='/match/${match.match_id}'; }">
        <td class="muted">${index + 1}</td>
        <td class="mono fs-xs"><a href="/match/${match.match_id}" class="gold">${match.match_id}</a></td>
        <td>
            <div class="hero-cell">
                <img class="hero-thumb" src="${heroImgUrl(match.hero, bundle)}" alt="${match.hero}" onerror="this.style.display='none'">
                <span>${match.hero}</span>
            </div>
        </td>
        <td class="center">${match.result === "win" ? html`<span class="result-win">V</span>` : html`<span class="result-loss">X</span>`}</td>
        <td class="num">${match.K}</td>
        <td class="num ${metricClass("deaths", match.D)}">${match.D}</td>
        <td class="num">${match.A}</td>
        <td class="num ${metricClass("kda", kda)}">${fixed(kda)}</td>
        <td class="mono fs-sm">${match.duration}</td>
        <td class="center fs-sm">${match.side}</td>
        <td class="muted fs-sm">${match.game_mode}</td>
        <td class="muted fs-xs">${match.time_ago}</td>
    </tr>`;
  });

  const pagination =
    total > perPage
      ? html`<div class="pagination">
        <button${page <= 1 ? raw(" disabled") : ""} onclick="location.href='${pageLink(page - 1, query)}'">← Назад</button>
        ${Array.from({ length: totalPages }, (_, index) => index + 1)
          .slice(Math.max(0, page - 4), Math.max(0, page - 4) + 9)
          .map(
            (number) =>
              html`<button class="${number === page ? "active" : ""}" onclick="location.href='${pageLink(number, query)}'">${number}</button>`,
          )}
        <button${page * perPage >= total ? raw(" disabled") : ""} onclick="location.href='${pageLink(page + 1, query)}'">Вперёд →</button>
    </div>`
      : "";

  const isToday = query.date_from === data.today && query.date_to === data.today;
  const isWeek = query.date_from === data.weekAgo;

  return html`<a href="/" class="back-btn">← Назад к дашборду</a>
<h1 class="page-title">Игры</h1>
<p class="page-subtitle">История матчей из базы DOTA_MASTER (${total} игр) и живые матчи из OpenDota</p>

${sourceSwitcher(data.currentSource, data.stratzEnabled)}

<div class="dota-section" style="margin-bottom: 1.5rem;">
    <div class="dota-section-title">Фильтры</div>
    <div class="filter-row mb-md" style="display: flex; flex-wrap: wrap; gap: .5rem;">
        <a href="/games?date_from=${data.today}&date_to=${data.today}" class="btn${isToday ? " btn-primary" : ""}">Сегодня${data.gamesToday ? ` (${data.gamesToday})` : ""}</a>
        <a href="/games?date_from=${data.weekAgo}" class="btn${isWeek ? " btn-primary" : ""}">7 дней</a>
        <a href="/games" class="btn">Без фильтра</a>
    </div>
    <form id="games-filter-form" class="filter-form" method="GET" action="/games">
        <div class="filter-row" style="display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-end;">
            <div class="filter-group" style="flex: 1; min-width: 180px;">
                <label for="hero-filter" class="muted fs-xs" style="display: block; margin-bottom: 0.3rem;">Герой</label>
                <select id="hero-filter" name="hero" class="filter-select" style="width: 100%; padding: 0.5rem; background: var(--dota-input-bg); border: 1px solid var(--dota-input-border); border-radius: 4px; color: var(--dota-text); font-size: 0.85rem;">
                    <option value="">— Все герои —</option>
                    ${allHeroes.map(
                      (hero) =>
                        html`<option value="${hero}"${query.hero === hero ? raw(" selected") : ""}>${hero}</option>`,
                    )}
                </select>
            </div>
            <div class="filter-group" style="flex: 1; min-width: 150px;">
                <label for="result-filter" class="muted fs-xs" style="display: block; margin-bottom: 0.3rem;">Результат</label>
                <select id="result-filter" name="result" class="filter-select" style="width: 100%; padding: 0.5rem; background: var(--dota-input-bg); border: 1px solid var(--dota-input-border); border-radius: 4px; color: var(--dota-text); font-size: 0.85rem;">
                    <option value="">— Все —</option>
                    <option value="win"${query.result === "win" ? raw(" selected") : ""}>✅ Победа</option>
                    <option value="loss"${query.result === "loss" ? raw(" selected") : ""}>❌ Поражение</option>
                </select>
            </div>
            <div class="filter-group" style="flex: 1; min-width: 140px;">
                <label for="date-from" class="muted fs-xs" style="display: block; margin-bottom: 0.3rem;">Дата от</label>
                <input type="date" id="date-from" name="date_from" value="${query.date_from ?? ""}" class="filter-input" style="width: 100%; padding: 0.5rem; background: var(--dota-input-bg); border: 1px solid var(--dota-input-border); border-radius: 4px; color: var(--dota-text); font-size: 0.85rem;">
            </div>
            <div class="filter-group" style="flex: 1; min-width: 140px;">
                <label for="date-to" class="muted fs-xs" style="display: block; margin-bottom: 0.3rem;">Дата до</label>
                <input type="date" id="date-to" name="date_to" value="${query.date_to ?? ""}" class="filter-input" style="width: 100%; padding: 0.5rem; background: var(--dota-input-bg); border: 1px solid var(--dota-input-border); border-radius: 4px; color: var(--dota-text); font-size: 0.85rem;">
            </div>
            <div class="filter-group" style="flex: 1; min-width: 140px;">
                <label for="min-kda" class="muted fs-xs" style="display: block; margin-bottom: 0.3rem;">Мин. KDA</label>
                <input type="number" id="min-kda" name="min_kda" step="0.1" min="0" value="${query.min_kda ?? ""}" class="filter-input" placeholder="0.0" style="width: 100%; padding: 0.5rem; background: var(--dota-input-bg); border: 1px solid var(--dota-input-border); border-radius: 4px; color: var(--dota-text); font-size: 0.85rem;">
            </div>
            <div class="filter-group" style="flex: 1; min-width: 140px;">
                <label for="max-kda" class="muted fs-xs" style="display: block; margin-bottom: 0.3rem;">Макс. KDA</label>
                <input type="number" id="max-kda" name="max_kda" step="0.1" min="0" value="${query.max_kda ?? ""}" class="filter-input" placeholder="99.9" style="width: 100%; padding: 0.5rem; background: var(--dota-input-bg); border: 1px solid var(--dota-input-border); border-radius: 4px; color: var(--dota-text); font-size: 0.85rem;">
            </div>
            <div class="filter-group" style="min-width: 120px;">
                <button type="submit" class="btn btn-primary" style="width: 100%; padding: 0.5rem 1rem;">🔍 Применить</button>
            </div>
            <div class="filter-group" style="min-width: 120px;">
                <a href="/games" class="btn" style="width: 100%; text-align: center; padding: 0.5rem 1rem;">✕ Сбросить</a>
            </div>
        </div>
    </form>
</div>

<div class="dota-section" id="live">
    <div class="dota-section-title">Свежие матчи из ${srcLabel} (${freshMatches.length})</div>
    <details>
    <summary>Показать свежие матчи и состояние источника</summary>
    <p class="muted fs-sm">Это отдельный ответ API: он может включать матчи из истории и не зависит от фильтров ниже.</p>
    ${!freshMatches.length
      ? html`<div class="tip-box warn">
        <strong>${data.sourceNote === "error" ? `⚠️ ${srcLabel} не отвечает` : "📭 Данные ещё не загружены"}</strong><br>
        ${data.sourceNote === "error"
          ? html`Запрос к <span class="mono">${srcHost}</span> не удался — проверьте токен и <a href="/api/diagnose">/api/diagnose</a>. Ниже — история из D1, она доступна всегда.`
          : html`${srcLabel} вернул пустой список матчей для аккаунта <span class="mono">${data.accountId ?? "—"}</span>.`}
    </div>`
      : html`<p class="muted fs-sm mb-md">
        ${data.live ? `Живой ответ ${srcLabel}` : "Данные из кэша — обновляются в фоне"}
        · Account ID <span class="mono">${data.accountId ?? "—"}</span>${latest ? ` · последний матч: ${latest}` : ""}
    </p>
    <table class="dota-table">
        <thead><tr><th>#</th><th>Match ID</th><th>Герой</th><th class="center">Результат</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">KDA</th><th>Длительность</th><th>Сторона</th><th>Режим</th><th>Когда</th></tr></thead>
        <tbody>${liveRows}</tbody>
    </table>
    ${freshMatches.length > 10 ? html`<p class="muted fs-xs mt-sm">Показаны последние 10 из ${freshMatches.length} живых матчей.</p>` : ""}`}
    </details>
    <div class="mt-sm"><a href="/games?refresh=1#live" class="btn btn-primary">Обновить из ${srcLabel}</a></div>
</div>

${games.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">${title}${data.gamesToday ? ` · сегодня ${data.today.slice(8, 10)}.${data.today.slice(5, 7)}` : ""}</div>
    <table class="dota-table">
        <thead><tr><th>#</th><th>Дата</th><th>Герой</th><th class="center">Результат</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">KDA</th><th>Режим</th><th class="center">Роль</th><th class="center">Источник</th><th class="center">Заметка</th></tr></thead>
        <tbody>${rows}</tbody>
    </table>
    ${pagination}
</div>`
    : html`<div class="dota-section">
    <div class="empty-state">
        <div class="icon">📭</div>
        <p>Игр не найдено. Попробуйте изменить фильтры или подождите автообновления.</p>
    </div>
</div>`}`;
}
