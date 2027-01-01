/** Hero detail — port of templates/hero.html. */
import { fixed, gameModeName, html, metricClass, RawHtml, raw } from "../lib/format";
import { counterHeroes, counterNote, heroImgUrl } from "../lib/refdata";
import { analyzeHeroFactors, heroStats } from "../lib/stats";
import type { Game, HeroStats } from "../lib/types";

export interface HeroPageData {
  hero: string;
  games: Game[];
  allGamesCount: number;
  counters: Record<string, any>;
  bundle: any;
}

const FACTOR_META: Record<string, { label: string; good: string; bad: string; neutral: string }> = {
  kills: { label: "Kills", good: "В победах больше убийств", bad: "В победах меньше убийств — фокус на ассистах", neutral: "Без разницы" },
  deaths: { label: "Deaths", good: "В победах больше смертей — агрессивный стиль", bad: "В победах меньше смертей — позиционирование важно", neutral: "Без разницы" },
  assists: { label: "Assists", good: "В победах больше ассистов — помощь команде", bad: "В победах меньше ассистов", neutral: "Без разницы" },
  rotl: { label: "RoTL", good: "Урон по линии в победах выше", bad: "Урон по линии в победах ниже", neutral: "Урон по линии (нужно собирать)" },
  gpm: { label: "GPM", good: "Золото в минуту выше в победах", bad: "Золото в минуте ниже в победах", neutral: "Золото в минуту (нужно собирать)" },
  xpm: { label: "XPM", good: "Опыт в минуту выше в победах", bad: "Опыт в минуту ниже в победах", neutral: "Опыт в минуту (нужно собирать)" },
  last_hits: { label: "Last Hits", good: "Больше добиваний в победах", bad: "Меньше добиваний в победах", neutral: "Последние удары (нужно собирать)" },
  duration: { label: "Duration", good: "Победы длиннее", bad: "Победы короче", neutral: "Длительность игры" },
};

export function renderHero(data: HeroPageData): RawHtml {
  const { hero, games, counters, bundle } = data;
  const stats: HeroStats = heroStats(hero, games);
  const factors = analyzeHeroFactors(hero, games);
  const countersList = counterHeroes(hero, counters);
  const note = counterNote(hero, counters);

  const factorRows = factors.factors
    ? Object.entries(factors.factors).map(([key, value]) => {
        const meta = FACTOR_META[key] ?? { label: key, good: "Лучше в победах", bad: "Хуже в победах", neutral: "Без разницы" };
        const className = value < 0 ? "factor-neg" : value > 0 ? "factor-pos" : "factor-neu";
        const interpretation = value < 0 ? meta.bad : value > 0 ? meta.good : meta.neutral;
        const sign = value > 0 ? "+" : "";
        return html`<tr>
            <td><strong>${meta.label}</strong></td>
            <td class="${className}">${sign}${value}</td>
            <td class="muted fs-sm">${interpretation}</td>
        </tr>`;
      })
    : [];

  const advice: string[] = [];
  const factorsValues = factors.factors ?? {};
  if ((factorsValues.deaths ?? 0) > 0) advice.push(`В победах больше смертей (на ${factorsValues.deaths} в среднем) — возможно, агрессивный стиль работает.`);
  if ((factorsValues.deaths ?? 0) < 0) advice.push(`В победах меньше смертей (на ${Math.abs(factorsValues.deaths ?? 0)} в среднем) — позиционирование играет роль.`);
  if ((factorsValues.gpm ?? 0) > 0) advice.push(`В победах выше GPM (на +${factorsValues.gpm}) — фарм критичен.`);
  if ((factorsValues.gpm ?? 0) < 0) advice.push(`В победах ниже GPM (на ${factorsValues.gpm}) — возможно, GPM не решает.`);
  if ((factorsValues.rotl ?? 0) > 0) advice.push(`В победах выше RoTL (на +${factorsValues.rotl}) — урон по линии помогает.`);
  if (!advice.length) advice.push("Нет чётких различий между победными и проигрышными играми — нужно больше данных.");

  const gameRows = games.map((game) => {
    const kda = (game.kills + game.assists) / Math.max(game.deaths, 1);
    return html`<tr class="${game.match_id ? "match-row-clickable" : ""}"${game.match_id ? raw(` onclick="window.location.href='/match/${game.match_id}'"`) : ""}>
        <td class="muted fs-sm">${game.date ? game.date.slice(0, 10) : "—"}</td>
        <td class="center">
            <img src="${heroImgUrl(game.hero, bundle)}" alt="${game.hero}" class="hero-thumb-sm" onerror="this.style.display='none'">
            ${game.result === "win" ? html`<span class="result-win">V</span>` : html`<span class="result-loss">X</span>`}
        </td>
        <td class="num">${game.kills}</td>
        <td class="num ${metricClass("deaths", game.deaths)}">${game.deaths}</td>
        <td class="num">${game.assists}</td>
        <td class="num ${metricClass("kda", kda)}">${fixed(kda)}</td>
        <td class="fs-sm muted">${gameModeName(game.game_mode) || "—"}</td>
    </tr>`;
  });

  return html`<a href="/" class="back-btn">← Дашборд</a>

<div class="hero-large">
    <img class="hero-portrait-large" src="${heroImgUrl(hero, bundle)}" alt="${hero}"
         onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2280%22>👾</text></svg>'">
    <div class="hero-info">
        <h1>${hero}</h1>
        ${!stats.games ? html`<div class="hero-meta">Недостаточно данных</div>` : ""}
    </div>
</div>

${stats.games
    ? html`<div class="stats-grid">
    <div class="stat-card green">
        <div class="stat-label">Побед</div>
        <div class="stat-value">${stats.wins}</div>
        <div class="stat-sub">${stats.losses} поражений</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">Win Rate</div>
        <div class="stat-value ${metricClass("win_rate", stats.win_rate)}">${fixed(stats.win_rate)}%</div>
        <div class="stat-sub">${stats.games} игр</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">Средний KDA</div>
        <div class="stat-value ${metricClass("kda", stats.avg_kd)}">${fixed(stats.avg_kd)}</div>
        <div class="stat-sub">K+A / D</div>
    </div>
    ${(stats.avg_gpm ?? 0) > 0
      ? html`<div class="stat-card">
        <div class="stat-label">GPM</div>
        <div class="stat-value ${metricClass("gpm", stats.avg_gpm)}">${fixed(stats.avg_gpm, 0)}</div>
        <div class="stat-sub">золото в минуту</div>
    </div>`
      : ""}
    ${(stats.avg_xpm ?? 0) > 0
      ? html`<div class="stat-card">
        <div class="stat-label">XPM</div>
        <div class="stat-value ${metricClass("xpm", stats.avg_xpm)}">${fixed(stats.avg_xpm, 0)}</div>
        <div class="stat-sub">опыт в минуту</div>
    </div>`
      : ""}
    ${(stats.avg_last_hits ?? 0) > 0
      ? html`<div class="stat-card">
        <div class="stat-label">Last Hits</div>
        <div class="stat-value ${metricClass("last_hits_total", stats.avg_last_hits)}">${fixed(stats.avg_last_hits, 0)}</div>
        <div class="stat-sub">в среднем</div>
    </div>`
      : ""}
</div>`
    : html`<div class="dota-section">
    <div class="empty-state empty-state-sm">
        <div class="icon">📊</div>
        <p>Нет сохранённых игр для ${hero}.</p>
        <p class="fs-sm mt-sm">Крон-задача подтянет матчи из OpenDota автоматически, либо нажмите «Загрузить» на дашборде.</p>
    </div>
</div>`}

${factorRows.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Что отличает победы от поражений</div>
    <table class="factor-table">
        <thead><tr><th>Показатель</th><th>Разница (win − loss)</th><th>Интерпретация</th></tr></thead>
        <tbody>${factorRows}</tbody>
    </table>
    <p class="muted fs-xs mt-sm">* Разница рассчитана как среднее значение в победах минус среднее в поражениях.</p>
</div>`
    : ""}

${countersList.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Контрпики</div>
    <p class="muted fs-sm">${note || "Герои, которые чаще всего контрят этого героя по данным локального справочника."}</p>
    <div class="hero-grid">
        ${countersList.slice(0, 12).map(
          (name) => html`<a href="/hero/${encodeURIComponent(name)}" class="hero-card">
            <div class="hero-card-top"><img class="hero-portrait" src="${heroImgUrl(name, bundle)}" alt="${name}" onerror="this.style.display='none'"></div>
            <div class="hero-card-body"><div class="hero-card-name">${name}</div></div>
        </a>`,
        )}
    </div>
</div>`
    : ""}

${stats.games
    ? html`<div class="dota-section">
    <div class="dota-section-title">Рекомендации для улучшения</div>
    <ul class="advice-list">${advice.map((item) => html`<li>${item}</li>`)}</ul>
</div>`
    : ""}

${games.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Все игры на ${hero} (${games.length})</div>
    <table class="dota-table">
        <thead><tr><th>Дата</th><th class="center">Результат</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">KDA</th><th>Режим</th></tr></thead>
        <tbody>${gameRows}</tbody>
    </table>
</div>`
    : ""}`;
}
