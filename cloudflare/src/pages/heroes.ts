/** Heroes catalog page — port of templates/heroes.html. */
import { fixed, html, metricClass, RawHtml } from "../lib/format";
import { heroImgUrl, heroMeta } from "../lib/refdata";
import type { GlobalStats, HeroRow } from "../lib/types";

const ATTR_GROUPS: Array<[string, string]> = [
  ["str", "Сила"],
  ["agi", "Ловкость"],
  ["int", "Интеллект"],
  ["all", "Универсал"],
];

export interface HeroesPageData {
  stats: GlobalStats;
  bundle: any;
}

export function renderHeroes(data: HeroesPageData): RawHtml {
  const { stats, bundle } = data;
  const grouped: Record<string, HeroRow[]> = { str: [], agi: [], int: [], all: [] };
  for (const row of stats.by_hero) {
    const meta = heroMeta(row.hero, bundle);
    const key = meta.attr in grouped ? meta.attr : "all";
    grouped[key].push(row);
  }

  const body = ATTR_GROUPS.filter(([key]) => grouped[key].length)
    .map(([key, label]) => {
      const rows = grouped[key].map(
        (row) => html`<tr class="match-row-clickable" data-hero="${row.hero}" tabindex="0" role="link"
            onclick="window.location.href='/hero/${encodeURIComponent(row.hero)}'"
            onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); window.location.href='/hero/${encodeURIComponent(row.hero)}'; }">
            <td>
                <div class="hero-cell">
                    <img class="hero-thumb" src="${heroImgUrl(row.hero, bundle)}" alt="" loading="lazy" onerror="this.style.display='none'">
                    <a href="/hero/${encodeURIComponent(row.hero)}" class="gold">${row.hero}</a>
                </div>
            </td>
            <td class="num">${row.games}</td>
            <td class="num">${row.wins} / ${row.losses}</td>
            <td class="num ${metricClass("win_rate", row.win_rate)}">${row.win_rate}%</td>
            <td class="num ${metricClass("kda", row.avg_kd)}">${row.avg_kd}</td>
            <td class="num ${metricClass("gpm", row.avg_gpm)}">${row.avg_gpm}</td>
            <td class="num ${metricClass("xpm", row.avg_xpm)}">${row.avg_xpm}</td>
            <td class="num ${metricClass("lhpm", row.avg_lh)}">${row.avg_lh}</td>
            <td class="num">—</td>
            <td class="num">—</td>
        </tr>`,
      );
      return html`<tbody>
        <tr class="stratz-team-heading"><th colspan="10" scope="rowgroup">${label} · ${grouped[key].length}</th></tr>
        ${rows}
    </tbody>`;
    });

  return html`<a href="/" class="back-btn">← Дашборд</a>
<h1 class="page-title">Герои</h1>
<p class="page-subtitle">Твоя статистика по героям — винрейт, KDA и средние показатели</p>

${stats.by_hero.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Детальная таблица</div>
    <table class="dota-table">
        <thead>
            <tr>
                <th>Герой</th><th class="num">Игры</th><th class="num">Победы / поражения</th><th class="num">WR</th>
                <th class="num">KDA</th><th class="num">GPM</th><th class="num">XPM</th><th class="num">LH/м</th>
                <th class="num">DPM</th><th class="num">Башни</th>
            </tr>
        </thead>
        ${body}
    </table>
    <p class="muted fs-xs mt-sm">DPM и урон по башням доступны только для матчей с полными деталями — колонки показаны для совместимости с Flask-версией.</p>
</div>`
    : html`<div class="dota-section">
    <div class="empty-state">
        <div class="icon">📭</div>
        <p>Статистика появится после первых сохранённых игр.</p>
        <p class="mt-sm"><a href="/games" class="btn btn-primary">Открыть игры</a></p>
    </div>
</div>`}`;
}
