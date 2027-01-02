/** Dark Carnival reference page — port of templates/dark_carnival.html. */
import { html, RawHtml } from "../lib/format";

export interface DarkCarnivalData {
  meta?: { build?: number | string; generated?: string; counts?: Record<string, number> };
  communityStats?: { meta?: { sourceUpdatedAt?: string } };
}

export function renderDarkCarnival(database: DarkCarnivalData | null): RawHtml {
  const counts = database?.meta?.counts ?? {};
  const augments = Number(counts.abilityAugments ?? 0) + Number(counts.souvenirAugments ?? 0);

  return html`<h1 class="page-title">🎪 Балаган безумия</h1>
<p class="page-subtitle">Dark Carnival · Act II: Cosmic Chaos · справочник героев, сувениров, примочек и сборок</p>

<section class="dota-section">
    <div class="dota-section-title">Снимок базы · патч 7.42b</div>
    <p>Кооперативный PvE-режим на четверых: состав команды, сувениры и предложения лавки меняются от забега к забегу. База сверена с данными клиента Dota 2, build ${database?.meta?.build ?? "—"}, на ${database?.meta?.generated ?? "—"}.</p>
    <div class="stats-row">
        <div class="stat-card"><div class="stat-label">Герои</div><div class="stat-value">${counts.heroes ?? "—"}</div></div>
        <div class="stat-card"><div class="stat-label">Сувениры в базе</div><div class="stat-value">${counts.souvenirs ?? "—"}</div></div>
        <div class="stat-card"><div class="stat-label">Реликвии / Antique</div><div class="stat-value">${counts.antiques ?? "—"}</div></div>
        <div class="stat-card"><div class="stat-label">Примочки</div><div class="stat-value">${augments || "—"}</div></div>
    </div>
    <p class="muted fs-sm">Число сувениров включает определения, которые не входят в пул; шанс получить конкретный сувенир по отдельности клиентом не опубликован. Мы не подменяем неизвестные шансы выдуманными процентами.</p>
</section>

<section class="dota-section">
    <div class="dota-section-title">Выбери героя</div>
    <label for="dc-hero-select">Герой в текущем забеге</label>
    <select id="dc-hero-select" aria-label="Выбрать героя">
        <option value="">Загрузка списка…</option>
    </select>
    <p id="dc-hero-summary" class="muted mt-sm" aria-live="polite">Подключаем базу…</p>
</section>

<nav class="dota-section" aria-label="Разделы справочника" id="dc-tabs">
    <div class="dota-section-title">Справочник</div>
    <div class="stats-row">
        <button class="btn btn-primary" type="button" data-dc-tab="hero">Герой и пул</button>
        <button class="btn" type="button" data-dc-tab="souvenirs">Сувениры</button>
        <button class="btn" type="button" data-dc-tab="items">Предметы и рецепты</button>
        <button class="btn" type="button" data-dc-tab="augments">Примочки</button>
        <button class="btn" type="button" data-dc-tab="catalog">Каталог иконок</button>
        <button class="btn" type="button" data-dc-tab="community">Статистика забегов</button>
        <button class="btn" type="button" data-dc-tab="odds">Шансы и правила</button>
    </div>
</nav>

<div id="dc-status" class="note-box" role="status">Если база не загрузилась, обновите страницу или проверьте подключение.</div>

<section class="dota-section" data-dc-panel="hero">
    <div class="dota-section-title">Пул выбранного героя</div>
    <div id="dc-hero-detail"><p class="muted">Выберите героя, чтобы увидеть способности, предметы лавки, сувениры и доступные реликвии.</p></div>
</section>

<section class="dota-section" data-dc-panel="souvenirs" hidden>
    <div class="dota-section-title">Сувениры выбранного героя</div>
    <p class="muted fs-sm">Main и Flex — типы пула, а не уровни редкости. В начальном выборе появляются три карты из разных пулов. Для конкретной карты шанс не задан в доступных игровых данных.</p>
    <label for="dc-souvenir-search">Поиск по названию или описанию</label>
    <input id="dc-souvenir-search" type="search" maxlength="100" placeholder="Например: Frostburn Skull">
    <div id="dc-souvenir-list" class="mt-md"></div>
</section>

<section class="dota-section" data-dc-panel="items" hidden>
    <div class="dota-section-title">Предметы лавки и реликвии</div>
    <p class="muted fs-sm">Обычные предметы доступны из пула героя; событийные реликвии собираются из компонентов и рецептов. Список рецепта — маршрут сборки, не обещание появления в конкретном реролле.</p>
    <label for="dc-item-search">Поиск по названию / компоненту</label>
    <input id="dc-item-search" type="search" maxlength="100" placeholder="Например: Ballista">
    <div id="dc-item-list" class="mt-md"></div>
</section>

<section class="dota-section" data-dc-panel="augments" hidden>
    <div class="dota-section-title">Примочки</div>
    <p class="muted fs-sm">Значения приведены по уровням из датасета клиента. Обычные примочки вставляются в свободные сокеты предметов; сувенирные усиливают соответствующий сувенир. На сложности Jester и выше могут встречаться Eldritch-модификаторы с отрицательным эффектом.</p>
    <label for="dc-augment-search">Поиск по примочке, способности или сувениру</label>
    <input id="dc-augment-search" type="search" maxlength="100" placeholder="Например: spell damage">
    <div id="dc-augment-list" class="mt-md"></div>
</section>

<section class="dota-section" data-dc-panel="catalog" hidden>
    <div class="dota-section-title">Каталог иконок</div>
    <p class="muted fs-sm">Все иконки, которые доступны в этой сборке: предметы лавки, реликвии, сувениры и примочки. Локальные файлы имеют приоритет; внешние URL используются только как резервная опция.</p>
    <label for="dc-catalog-search">Поиск по названию</label>
    <input id="dc-catalog-search" type="search" maxlength="100" placeholder="Например: Frostburn Skull">
    <div class="stats-row mt-sm" role="group" aria-label="Фильтр каталога">
        <button class="btn btn-primary" type="button" data-dc-catalog-filter="all" aria-pressed="true">Все</button>
        <button class="btn" type="button" data-dc-catalog-filter="items" aria-pressed="false">Предметы лавки</button>
        <button class="btn" type="button" data-dc-catalog-filter="antiques" aria-pressed="false">Реликвии</button>
        <button class="btn" type="button" data-dc-catalog-filter="souvenirs" aria-pressed="false">Сувениры</button>
        <button class="btn" type="button" data-dc-catalog-filter="augments" aria-pressed="false">Примочки</button>
    </div>
    <div id="dc-catalog-list" class="mt-md"></div>
</section>

<section class="dota-section" data-dc-panel="community" hidden>
    <div class="dota-section-title">Статистика реальных забегов</div>
    <p class="muted fs-sm">Снимок SweetDotaHub: обновлено на портале ${database?.communityStats?.meta?.sourceUpdatedAt ?? "—"}. Портал сообщает о пересчёте каждые 10 минут, но этот справочник хранит датированный снимок — он не подключён к live-источнику.</p>
    <div id="dc-community-summary"></div>
    <div id="dc-community-detail" class="mt-md"></div>
</section>

<section class="dota-section" data-dc-panel="odds" hidden>
    <div class="dota-section-title">Шансы, экономика и механики</div>
    <div id="dc-odds-detail"></div>
</section>

<section class="dota-section">
    <div class="dota-section-title">Примеры синергий из гайдов</div>
    <ul>
        <li><strong>Hoodwink:</strong> Conifer Caltrops усиливает Scurry; связка с длительностью Scurry, уроном и скоростью атаки помогает зачищать волны.</li>
        <li><strong>Gyrocopter:</strong> Napalm Array и усиления Flak Cannon / Call Down поддерживают массовый урон и урон по боссам.</li>
        <li><strong>Crystal Maiden:</strong> Arctic Coat и Frosty Locket меняют применение Freezing Field и Crystal Nova; полезно сочетать с выживаемостью.</li>
        <li><strong>Dark Seer:</strong> защитные предметы и примочки Wall of Replica помогают переживать волны и наносить стабильный урон.</li>
    </ul>
    <p class="muted fs-sm">Это ориентиры из опубликованных гайдов, а не гарантированная мета или готовая универсальная сборка.</p>
</section>

<section class="dota-section">
    <div class="dota-section-title">Источники и оговорки</div>
    <p>Основной структурированный снимок: <a href="https://github.com/stasjan11/midway-of-madness-wiki" target="_blank" rel="noopener">midway-of-madness-wiki</a>; данные построены по файлам клиента Dota 2 / GameTracking-Dota2. Динамическая статистика забегов основана на датированном снимке <a href="https://sweetdotahub.ru/balagan/" target="_blank" rel="noopener">SweetDotaHub</a>. Подробное происхождение и ограничения — в <span class="mono">data/DARK_CARNIVAL_DATABASE.md</span>.</p>
    <p class="muted fs-sm">Данные — статический снимок, а не live API. Баланс, цены и составы пулов меняются патчами.</p>
</section>

<script src="/static/js/dark-carnival.js?v=3" defer></script>`;
}
