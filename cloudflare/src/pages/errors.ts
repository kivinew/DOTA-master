/** Critical-errors page — port of templates/errors.html. */
import { html, RawHtml } from "../lib/format";
import { heroImgUrl } from "../lib/refdata";

export interface ErrorEntry {
  date: string;
  match_id: string | null;
  hero: string;
  result: string;
  kills: number;
  deaths: number;
  assists: number;
  errors: string[];
}

export interface ErrorsPageData {
  errors: ErrorEntry[];
  totalGames: number;
  bundle: any;
}

export function renderErrors(data: ErrorsPageData): RawHtml {
  const { errors, totalGames, bundle } = data;

  const cards = errors.slice(0, 50).map(
    (entry) => html`<article class="errors-match">
        <div class="errors-match-info">
            <div class="errors-identity">
                <img class="errors-portrait" src="${heroImgUrl(entry.hero, bundle)}" alt="" loading="lazy" onerror="this.style.display='none'">
                <div class="errors-identity-text">
                    <h3>${entry.hero}</h3>
                    <span>${entry.date ? entry.date.slice(0, 10) : "Дата неизвестна"}</span>
                </div>
            </div>
            <div class="errors-match-meta">
                <span class="errors-result">${entry.result === "win" ? "Победа" : "Поражение"}</span>
                <div class="errors-kda"><span>K / D / A</span><strong>${entry.kills} / ${entry.deaths} / ${entry.assists}</strong></div>
            </div>
            ${entry.match_id ? html`<a class="errors-match-link" href="/match/${entry.match_id}">Открыть матч <span aria-hidden="true">→</span></a>` : ""}
        </div>
        <div class="errors-findings">
            <div class="errors-findings-heading">На что обратить внимание <span>${entry.errors.length}</span></div>
            <ul>${entry.errors.map((text) => html`<li>${text}</li>`)}</ul>
        </div>
    </article>`,
  );

  return html`<div class="errors-page">
    <a href="/" class="back-btn">← Дашборд</a>
    <header class="errors-heading">
        <h1 class="page-title">Критические ошибки</h1>
        <p>Матчи, на которые стоит обратить внимание. Используй подсказки как повод для разбора, а не как окончательную оценку игры.</p>
    </header>

    ${errors.length
      ? html`<div class="errors-summary" aria-label="Сводка по матчам с ошибками">
        <div class="errors-summary-number">${errors.length}</div>
        <div><strong>Игр с ошибками</strong><span>из ${totalGames} сохранённых матчей</span></div>
    </div>
    <section class="errors-section" aria-labelledby="errors-list-title">
        <div class="errors-section-heading">
            <div><h2 id="errors-list-title">Матчи для разбора</h2><p>Самые свежие — в начале списка</p></div>
            <span class="errors-count">Матчей: ${errors.length}</span>
        </div>
        ${errors.length > 50 ? html`<p class="errors-limit">Показано последних матчей: 50 из ${errors.length}.</p>` : ""}
        <div class="errors-matches">${cards}</div>
    </section>
    <section class="errors-advice" aria-labelledby="errors-advice-title">
        <h2 id="errors-advice-title">Как использовать подсказки</h2>
        <div class="errors-advice-grid">
            <div class="errors-advice-card"><h3>Разбор смертей</h3><p>После игры с 8 и более смертями пересмотри моменты в реплее: обрати внимание на позицию, обзор и поддержку команды.</p></div>
            <div class="errors-advice-card"><h3>Данные для анализа</h3><p>GPM, XPM, last hits и RoTL помогают уточнить картину. Если показатель не собран, выводы по нему могут быть недоступны.</p></div>
        </div>
    </section>`
      : totalGames
        ? html`<section class="errors-empty"><h2>Ошибок по доступным данным не найдено</h2><p>Это не означает, что данных достаточно для полного анализа: некоторые показатели могут отсутствовать.</p><a href="/games" class="btn">История матчей →</a></section>`
        : html`<section class="errors-empty"><h2>Пока нет сохранённых матчей</h2><p>После загрузки игр здесь появятся моменты, на которые стоит обратить внимание.</p><a href="/games" class="btn">Открыть матчи →</a></section>`}
</div>`;
}
