/** Dashboard — port of templates/index.html. */
import { fixed, html, metricClass, pyRound, RawHtml, raw, recordGameMode } from "../lib/format";
import { globalStats, modeOptions } from "../lib/stats";
import { heroImgUrl, slugFromName } from "../lib/refdata";
import { sourceSwitcher } from "../lib/layout";
import type { FreshMatch, Game } from "../lib/types";

export interface DashboardData {
  games: Game[];
  freshMatches: FreshMatch[];
  freshSource: string;
  selectedMode: string;
  currentSource: string;
  stratzEnabled: boolean;
  bundle: any;
}

export function renderDashboard(data: DashboardData): RawHtml {
  const { games, freshMatches, selectedMode, currentSource, stratzEnabled, bundle } = data;
  const bundleLike = bundle as Parameters<typeof heroImgUrl>[1];

  const options = modeOptions(games, freshMatches as unknown as Array<Record<string, any>>);
  const filteredGames = selectedMode
    ? games.filter((game) => recordGameMode(game as unknown as Record<string, any>) === selectedMode)
    : games;
  const filteredLive = selectedMode
    ? freshMatches.filter(
        (match) => recordGameMode(match as unknown as Record<string, any>, { legacyOpendotaLive: true }) === selectedMode,
      )
    : freshMatches;

  const stats = globalStats(filteredGames);
  const topHeroes = stats.by_hero.slice(0, 8);
  const modeLabel = selectedMode ? options.find((option) => option.key === selectedMode)?.label ?? "Неизвестный фильтр" : "Все режимы";
  const freshSorted = [...filteredLive].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const hasSavedGames = games.length > 0;
  const hasLiveGames = freshMatches.length > 0;

  const modeOptionTags = [
    html`<option value=""${selectedMode ? "" : raw(" selected")}>Все режимы</option>`,
    ...options.map(
      (option) =>
        html`<option value="${option.key}"${selectedMode === option.key ? raw(" selected") : ""}>${option.label}</option>`,
    ),
  ];
  if (selectedMode && !options.some((option) => option.key === selectedMode)) {
    modeOptionTags.push(html`<option value="${selectedMode}" selected>${modeLabel}</option>`);
  }

  return html`<section class="dashboard-hero" aria-labelledby="dashboard-title">
    <div class="dashboard-hero-copy">
        <span class="eyebrow"><span class="live-dot"></span> ЛИЧНАЯ АНАЛИТИКА · ${currentSource === "stratz" ? "STRATZ" : "OPEN DOTA"}</span>
        <h1 id="dashboard-title">Каждый матч<br><em>рассказывает историю.</em></h1>
        <p>Разбирай победы, находи точки роста и возвращайся на поле боя сильнее.</p>
        <div class="dashboard-actions">
            <a href="/games" class="btn btn-primary">Матчи и история <span aria-hidden="true">→</span></a>
            <a href="/macro" class="btn btn-ghost">Анализ и отчёт</a>
        </div>
    </div>
    <div class="dashboard-hero-mark" aria-hidden="true"><span>✦</span></div>
    <div class="dashboard-hero-caption"><span>STRATEGY · PERFORMANCE · VICTORY</span><span>01 / OVERVIEW</span></div>
</section>

${sourceSwitcher(currentSource, stratzEnabled)}

<section class="dota-section dashboard-filter" aria-labelledby="dashboard-filter-heading">
    <div class="dota-section-title" id="dashboard-filter-heading">Фильтр дашборда</div>
    <form method="get" action="/" class="dashboard-filter-form">
        <div class="dashboard-filter-field">
            <label for="dashboard-game-mode">Тип игры</label>
            <select id="dashboard-game-mode" name="game_mode">${modeOptionTags}</select>
        </div>
        <button class="btn btn-primary" type="submit">Применить</button>
        ${selectedMode ? html`<a class="btn" href="/">Сбросить</a>` : ""}
    </form>
    <p class="muted fs-sm dashboard-filter-note">Фильтр действует только на дашборд: статистику сохранённых игр, героев и свежие матчи. Тип игры — режим, не категория лобби или ранг. Другие страницы и загрузка не меняются.</p>
</section>

${stats.total_games > 0
    ? html`<div class="dashboard-section-heading">
    <div><span class="eyebrow">ТВОИ ПОКАЗАТЕЛИ · ${modeLabel}</span><h2>Обзор статистики</h2></div>
    <a class="text-link" href="/games">Все матчи${selectedMode ? " (без фильтра)" : ""} <span aria-hidden="true">↗</span></a>
</div>
<div class="stats-row">
    <div class="stat-card win-card">
        <div class="stat-label">Побед</div>
        <div class="stat-value">${stats.total_wins}</div>
        <div class="stat-sub"><span class="${metricClass("win_rate", stats.win_rate)}">${fixed(stats.win_rate)}</span>% Win Rate</div>
    </div>
    <div class="stat-card loss-card">
        <div class="stat-label">Поражений</div>
        <div class="stat-value">${stats.total_losses}</div>
        <div class="stat-sub">${pyRound(100 - stats.win_rate, 1)}% Loss Rate</div>
    </div>
    <div class="stat-card kda-card">
        <div class="stat-label">Средний KDA</div>
        <div class="stat-value ${metricClass("kda", stats.avg_kda)}">${fixed(stats.avg_kda)}</div>
        <div class="stat-sub">K+A / D</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">Всего игр</div>
        <div class="stat-value">${stats.total_games}</div>
        <div class="stat-sub">${selectedMode ? "по выбранному режиму" : "в базе"}</div>
    </div>
</div>`
    : ""}

${topHeroes.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Герои (топ по играм)</div>
    <div class="hero-grid">
        ${topHeroes.map((hero) => {
          const slug = slugFromName(hero.hero, bundleLike);
          return html`<a href="/hero/${encodeURIComponent(hero.hero)}" class="hero-card"${selectedMode ? raw(' title="Страница героя показывает все режимы"') : ""}>
            <div class="hero-card-top">
                <img class="hero-portrait" src="${heroImgUrl(hero.hero, bundleLike)}" alt="${hero.hero}" data-slug="${slug}"
                     onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2280%22>👾</text></svg>'">
            </div>
            <div class="hero-card-body">
                <div class="hero-card-name">${hero.hero}</div>
                <div class="hero-card-stats">
                    <span class="hero-card-games">${hero.games} игр</span>
                    <span class="hero-card-wr ${hero.win_rate >= 55 ? "win" : hero.win_rate >= 45 ? "neutral" : "loss"}">${fixed(hero.win_rate)}% WR</span>
                </div>
            </div>
        </a>`;
        })}
    </div>
</div>`
    : ""}

${freshSorted.length || (selectedMode && hasLiveGames)
    ? html`<div class="dota-section">
    <div class="dota-section-title">Свежие матчи из ${data.freshSource === "stratz" ? "Stratz" : "OpenDota"} (из последних 20)</div>
    ${selectedMode && !freshSorted.length ? html`<p class="muted fs-sm">Среди последних 20 матчей нет матчей выбранного режима.</p>` : ""}
    ${freshSorted.slice(0, 10).map(
      (match) => html`<a href="/match/${match.match_id}" class="match-preview-link">
        <div class="match-preview">
            <img class="match-preview-portrait" src="${heroImgUrl(match.hero, bundleLike)}" alt="${match.hero}" onerror="this.style.display='none'">
            <div class="match-preview-info">
                <div class="match-preview-header">
                    <span class="match-preview-hero">${match.hero}</span>
                    <span class="match-preview-result ${match.result === "win" ? "win" : "loss"}">${String(match.result).toUpperCase()}</span>
                </div>
                <div class="match-preview-kda">${match.K} / ${match.D} / ${match.A}</div>
                <div class="match-preview-meta">${match.duration} · ${match.side} · ${match.game_mode}</div>
            </div>
        </div>
    </a>`,
    )}
    ${freshSorted.length > 10
      ? html`<div class="tc mt-sm"><a href="/games#live" class="btn btn-primary">Свежие матчи${selectedMode ? " без фильтра" : ""} →</a></div>`
      : ""}
</div>`
    : ""}

${stats.total_games > 0
    ? html`<div class="dota-section">
    <div class="dota-section-title">Краткий анализ</div>
    <div class="tip-box">
        ${topHeroes[0] && topHeroes[0].games >= 3
          ? html`<strong>Основной герой:</strong> ${topHeroes[0].hero} — ${topHeroes[0].games} игр, WR <span class="${metricClass("win_rate", topHeroes[0].win_rate)}">${fixed(topHeroes[0].win_rate)}</span>%<br>`
          : ""}
        ${stats.avg_gpm > 0
          ? html`<strong>Средний GPM:</strong> <span class="${metricClass("gpm", stats.avg_gpm)}">${fixed(stats.avg_gpm)}</span> | <strong>XPM:</strong> <span class="${metricClass("xpm", stats.avg_xpm)}">${fixed(stats.avg_xpm)}</span><br>`
          : ""}
    </div>
    <p class="muted fs-sm mt-sm">* Статистика рассчитана по сохранённым играм в Cloudflare D1. GPM/XPM/last_hits могут отсутствовать.</p>
</div>`
    : selectedMode && hasSavedGames
      ? html`<div class="dota-section"><div class="tip-box">В сохранённой истории нет игр выбранного режима. Выберите другой режим или <a href="/">сбросьте фильтр</a>.</div></div>`
      : html`<div class="dota-section">
    <div class="tip-box warn">
        📊 <strong>В базе пока нет игр.</strong><br>
        ${hasLiveGames
          ? html`Свежие матчи уже загружены — в статистику они попадут после сохранения в D1 (крон-задача делает это каждые 5 минут, либо нажмите «Загрузить» выше).`
          : html`Крон-задача подтянет игры с ${data.freshSource === "stratz" ? "Stratz" : "OpenDota"} автоматически. Если этого не происходит — откройте <a href="/api/diagnose">/api/diagnose</a> и проверьте токен источника (<span class="mono">STRATZ_API_KEY</span>) и привязку D1.`}
        <div class="mt-sm">
            <a href="/games?refresh=1#live" class="btn btn-primary">Загрузить матчи</a>
            <a href="/games" class="btn">Все игры</a>
        </div>
    </div>
</div>`}`;
}
