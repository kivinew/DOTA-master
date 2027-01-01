/** "Анализ и отчёт" page (port of templates/macro.html, D1-backed). */
import { fixed, html, metricClass, raw, RawHtml } from "../lib/format";
import type { MacroAnalysis } from "../lib/stats";

export function renderMacro(analysis: MacroAnalysis): RawHtml {
  if (!analysis.matches_analyzed) {
    return html`<a href="/" class="back-btn">← Дашборд</a>
<h1 class="page-title">Анализ и отчёт</h1>
<p class="page-subtitle">Макро-анализ по последним матчам, бенчмарки, ошибки и рекомендации</p>
<div class="dota-section">
    <div class="empty-state">
        <div class="icon">📭</div>
        <p>Нет данных для анализа.</p>
        <p class="mt-sm"><a href="/games?refresh=1#live" class="btn btn-primary">🔄 Загрузить матчи</a></p>
    </div>
</div>`;
  }

  const summary = analysis.summary;
  const score = (metric: string, value: number) => metricClass(metric, value);

  return html`<a href="/" class="back-btn">← Дашборд</a>
<h1 class="page-title">Анализ и отчёт</h1>
<p class="page-subtitle">Сводка, тренд, ошибки и рекомендации по последним ${analysis.matches_analyzed} матчам из Cloudflare D1</p>

<div class="dota-section">
    <div class="dota-section-title">Сводка (${analysis.matches_analyzed} матчей)</div>
    <div class="stats-grid">
        <div class="stat-card">
            <div class="stat-label">Винрейт</div>
            <div class="stat-value ${score("win_rate", summary.win_rate)}">${summary.win_rate}%</div>
            <div class="stat-sub">за последние игры</div>
        </div>
        <div class="stat-card">
            <div class="stat-label">Средний GPM</div>
            <div class="stat-value ${score("gpm", summary.avg_gpm)}">${summary.avg_gpm}</div>
            <div class="stat-sub">цель: 600+</div>
        </div>
        <div class="stat-card">
            <div class="stat-label">Средний XPM</div>
            <div class="stat-value ${score("xpm", summary.avg_xpm)}">${summary.avg_xpm}</div>
            <div class="stat-sub">цель: 700+</div>
        </div>
        <div class="stat-card">
            <div class="stat-label">Средний KDA</div>
            <div class="stat-value ${score("kda", summary.avg_kda)}">${summary.avg_kda}</div>
            <div class="stat-sub">цель: 3.5+</div>
        </div>
        <div class="stat-card">
            <div class="stat-label">Смертей за игру</div>
            <div class="stat-value ${score("deaths", summary.avg_deaths)}">${summary.avg_deaths}</div>
            <div class="stat-sub">цель: ≤4</div>
        </div>
        <div class="stat-card">
            <div class="stat-label">Last hits в минуту</div>
            <div class="stat-value ${score("lhpm", summary.avg_lhpm)}">${fixed(summary.avg_lhpm)}</div>
            <div class="stat-sub">цель: 6+</div>
        </div>
    </div>
    <div class="mt-sm">
        <a class="btn btn-primary" href="/macro/report.md">⬇️ Скачать отчёт .md</a>
        <a class="btn" href="/api/macro">JSON API</a>
    </div>
</div>

<div class="dota-section">
    <div class="dota-section-title">Тренд по дням</div>
    ${analysis.trend.length
      ? html`<table class="dota-table">
        <thead><tr><th>Дата</th><th class="num">Игр</th><th class="num">WR</th><th class="num">KDA</th></tr></thead>
        <tbody>${analysis.trend.map(
          (point) => html`<tr>
            <td class="mono fs-sm">${point.bucket}</td>
            <td class="num">${point.games}</td>
            <td class="num ${score("win_rate", point.win_rate)}">${point.win_rate}%</td>
            <td class="num ${score("kda", point.avg_kda)}">${point.avg_kda}</td>
        </tr>`,
        )}</tbody>
    </table>`
      : html`<p class="muted fs-sm">Пока недостаточно данных для тренда.</p>`}
</div>

<div class="dota-section">
    <div class="dota-section-title">Рекомендации</div>
    <ul class="advice-list">${analysis.recommendations.map((item) => html`<li>${item}</li>`)}</ul>
</div>

${analysis.error_counts.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Частые проблемы</div>
    <div class="error-list">
        ${analysis.error_counts.slice(0, 15).map(
          (item) => html`<div class="error-item"><span class="error-name">${item.text}</span><span class="error-count">${item.count}</span></div>`,
        )}
    </div>
</div>`
    : ""}

<div class="dota-section">
    <div class="dota-section-title">Последние матчи</div>
    <table class="dota-table">
        <thead><tr><th>Дата</th><th>Герой</th><th class="center">Результат</th><th class="num">K / D / A</th><th class="num">KDA</th><th class="num">GPM</th><th class="num">LH/м</th><th>Длительность</th><th>Маркеры</th></tr></thead>
        <tbody>${analysis.matches.slice(0, 30).map(
          (row) => html`<tr class="${row.match_id ? "match-row-clickable" : ""}"${row.match_id ? raw(` onclick="window.location.href='/match/${row.match_id}'"`) : ""}>
            <td class="muted fs-sm">${row.date.slice(0, 10)}</td>
            <td>${row.hero}</td>
            <td class="center">${row.result === "win" ? html`<span class="result-win">V</span>` : html`<span class="result-loss">X</span>`}</td>
            <td class="num">${row.kills} / ${row.deaths} / ${row.assists}</td>
            <td class="num ${score("kda", row.kda)}">${row.kda}</td>
            <td class="num ${score("gpm", row.gpm)}">${row.gpm}</td>
            <td class="num ${score("lhpm", row.lhpm)}">${fixed(row.lhpm)}</td>
            <td class="muted fs-sm">${row.duration}</td>
            <td class="muted fs-xs">${row.notes.length ? `${row.notes.length}` : "—"}</td>
        </tr>`,
        )}</tbody>
    </table>
</div>`;
}
