(() => {
  'use strict';

  const state = { data: null, hero: null, tab: 'hero', catalogFilter: 'all' };
  const byId = (id) => document.getElementById(id);
  const select = byId('dc-hero-select');
  const status = byId('dc-status');
  const PLACEHOLDER_ICON = '/static/items/item_placeholder.svg';
  const AUGMENT_ICON = '/static/items/augment_placeholder.svg';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function plain(value) {
    return String(value == null ? '' : value)
      .replace(/<br\s*\/?\s*>/gi, ' · ')
      .replace(/<\/(?:p|div|h[1-6]|li)>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"').replace(/&#0*39;/gi, "'")
      .replace(/\s+/g, ' ').trim();
  }

  function money(value) {
    return Number.isFinite(Number(value)) ? `${Number(value).toLocaleString('ru-RU')} золота` : 'цена не указана';
  }

  function antiquePrice(item) {
    if (item && item.cost) return item.cost;
    if (item && item.totalCost != null) return item.totalCost;
    return null;
  }

  function statsSummary(stats) {
    if (Array.isArray(stats)) return stats.map((entry) => `${plain(entry.label || entry.key)}: ${plain(entry.value)}`).join(' · ');
    if (stats && typeof stats === 'object') return Object.entries(stats).map(([key, value]) => `${plain(key)}: ${plain(value)}`).join(' · ');
    return '';
  }

  function iconSrc(item, fallback) {
    const url = item && (item.icon_url || item.icon);
    return url || fallback || PLACEHOLDER_ICON;
  }

  function iconImg(item, label, fallback) {
    const src = iconSrc(item, fallback);
    const remote = /^https?:/i.test(src);
    return `<img class="draft-item-img" src="${esc(src)}" alt="${esc(label || '')}" loading="lazy"${remote ? ' referrerpolicy="no-referrer"' : ''} onerror="this.onerror=null;this.src='${esc(PLACEHOLDER_ICON)}'">`;
  }

  function setStatus(text, error) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('error-pill', Boolean(error));
  }

  function currentHero() {
    return state.data.heroes.find((hero) => hero.id === state.hero) || state.data.heroes[0];
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('[data-dc-panel]').forEach((panel) => {
      panel.hidden = panel.getAttribute('data-dc-panel') !== tab;
    });
    document.querySelectorAll('[data-dc-tab]').forEach((button) => {
      const active = button.getAttribute('data-dc-tab') === tab;
      button.classList.toggle('btn-primary', active);
      button.setAttribute('aria-pressed', String(active));
    });
    if (tab === 'hero') renderHero();
    if (tab === 'souvenirs') renderSouvenirs();
    if (tab === 'items') renderItems();
    if (tab === 'augments') renderAugments();
    if (tab === 'catalog') renderCatalog();
    if (tab === 'community') renderCommunity();
    if (tab === 'odds') renderOdds();
  }

  function renderHero() {
    const hero = currentHero();
    const freeText = hero.unlockCost === 0 ? 'Бесплатно' : `${hero.unlockCost} Cogs`;
    const detail = byId('dc-hero-detail');
    byId('dc-hero-summary').textContent = `${hero.name} · ${hero.attrRu || hero.attrEn} · ${hero.melee ? 'ближний бой' : 'дальний бой'} · ${freeText} · Main: ${(hero.main || []).length}, Flex: ${(hero.flex || []).length}, предметов: ${(hero.items || []).length}, Antique: ${(hero.antiqueIds || []).length}`;

    const changes = (hero.changes || []).map((change) => `<li>${esc(change.oldName || change.old)} → <strong>${esc(change.newName || change.new)}</strong></li>`).join('');
    const abilities = (hero.abilities || []).map((ability) => `<span class="error-pill">${esc(ability.name || ability.id)}</span>`).join(' ');
    const roles = (hero.roles || []).map(esc).join(' · ');
    const iconSlug = hero.id;
    const communityHero = (state.data.communityStats.heroes || []).find((row) => row.id === hero.id);
    const community = communityHero ? `<h3>Результаты по порталу SweetDotaHub</h3><p><strong>${esc(communityHero.winRatePct)}%</strong> побед · ${Number(communityHero.runs).toLocaleString('ru-RU')} забегов в выборке${communityHero.bestBuild ? ` · лучшая статистическая прокачка: ${esc(communityHero.bestBuild)} (${esc(communityHero.bestBuildWinRatePct)}%)` : ''}${communityHero.bestPartner ? ` · лучший дуэт: ${esc(communityHero.bestPartner)} (${esc(communityHero.bestPartnerWinRatePct)}%)` : ''}</p><p class="muted fs-sm">Агрегаты наблюдательные: показатель сборки/дуэта не означает, что он сам по себе вызвал победу.</p>` : '<p class="muted">Для героя нет статистики в снимке SweetDotaHub.</p>';

    detail.innerHTML = `
      <div class="stats-row">
        <div class="stat-card"><div class="stat-label">Атрибут</div><div class="stat-value">${esc(hero.attrRu || hero.attrEn)}</div></div>
        <div class="stat-card"><div class="stat-label">Разблокировка</div><div class="stat-value">${esc(freeText)}</div></div>
        <div class="stat-card"><div class="stat-label">Сувениры пула</div><div class="stat-value">${(hero.main || []).length + (hero.flex || []).length}</div></div>
      </div>
      <p><img class="hero-thumb-sm" src="/static/heroes/${encodeURIComponent(iconSlug)}.png" alt="" loading="lazy" onerror="this.hidden=true"> <strong>${esc(hero.name)}</strong> <span class="muted">${roles ? `· ${roles}` : ''}</span></p>
      ${community}
      <h3>Изменения способностей в режиме</h3>
      ${changes ? `<ul>${changes}</ul>` : '<p class="muted">Отдельные изменения в этой выборке не отмечены.</p>'}
      <h3>Способности / event-набор</h3><p>${abilities || '<span class="muted">Данные не указаны</span>'}</p>
      <p class="muted fs-sm">Пул героя — это возможный набор забега. Он не означает, что каждый сувенир или предмет обязательно появится в одной игре.</p>`;
  }

  function souvenirMap() {
    return new Map(state.data.souvenirs.map((item) => [item.id, item]));
  }

  function souvenirCard(item, tier) {
    const label = tier === 'main' ? (item.exclusive ? 'Main · эксклюзив героя' : 'Main · общий') : 'Flex';
    const augmentText = (item.augments || []).map((augment) => {
      const stats = statsSummary(augment.stats);
      return `<li>${esc(augment.name || item.name)}${stats ? ` — ${esc(stats)}` : ''}</li>`;
    }).join('');
    return `<article class="match-preview"><h3>${iconImg(item, item.name)} ${esc(item.nameRu || item.name)} <span class="muted fs-sm">(${esc(item.name)})</span></h3>
      <p><span class="error-pill">${esc(label)}</span></p>
      <p>${esc(plain(item.descRu || item.desc) || 'Описание отсутствует в снимке.')}</p>
      ${augmentText ? `<details><summary>Примочки сувенира (${(item.augments || []).length})</summary><ul>${augmentText}</ul></details>` : ''}
    </article>`;
  }

  function renderSouvenirs() {
    if (!state.data) return;
    const hero = currentHero();
    const query = (byId('dc-souvenir-search').value || '').trim().toLocaleLowerCase();
    const map = souvenirMap();
    const groups = [['Main', hero.main || [], 'main'], ['Flex', hero.flex || [], 'flex']];
    const output = groups.map(([title, ids, tier]) => {
      const records = ids.map((id) => map.get(id)).filter(Boolean).filter((item) => {
        const haystack = `${item.name || ''} ${item.nameRu || ''} ${plain(item.desc || '')} ${plain(item.descRu || '')}`.toLocaleLowerCase();
        return !query || haystack.includes(query);
      });
      return `<h3>${esc(title)} <span class="muted fs-sm">(${records.length} / ${ids.length})</span></h3>${records.length ? records.map((item) => souvenirCard(item, tier)).join('') : '<p class="muted">Совпадений нет.</p>'}`;
    }).join('');
    byId('dc-souvenir-list').innerHTML = output;
  }

  function routeText(route) {
    if (!Array.isArray(route) || !route.length) return 'Маршрут компонентов не указан';
    return route.map((part) => `${part.name}${part.cost != null ? ` (${money(part.cost)})` : ''}`).join(' + ');
  }

  function renderItems() {
    if (!state.data) return;
    const hero = currentHero();
    const query = (byId('dc-item-search').value || '').trim().toLocaleLowerCase();
    const shopItems = (hero.items || []).filter((item) => `${item.name} ${item.id}`.toLocaleLowerCase().includes(query));
    const antiques = state.data.antiques.filter((item) => (hero.antiqueIds || []).includes(item.id)).filter((item) => {
      const recipeText = (item.alternatives || []).map(routeText).join(' ');
      return `${item.name} ${item.id} ${recipeText} ${plain(item.desc || '')}`.toLocaleLowerCase().includes(query);
    });
    const shopHTML = shopItems.map((item) => `<tr><td>${iconImg(item, item.name)} ${esc(item.name)}</td><td>${esc(money(item.cost))}</td></tr>`).join('');
    const antiquesHTML = antiques.map((item) => {
      const routes = (item.alternatives || []).map((route, index) => `<li>Маршрут ${index + 1}: ${esc(routeText(route))}</li>`).join('');
      const recipe = item.recipe ? `<li>${esc(item.recipe.name || 'Рецепт')}: ${esc(money(item.recipe.cost))}</li>` : '';
      const desc = plain(item.desc || '');
      const sockets = item.sockets == null ? 'слоты не указаны' : `${item.sockets} слотов`;
      const components = item.totalCost != null && item.cost && item.totalCost !== item.cost ? `Сумма компонентов: ${money(item.totalCost)}` : '';
      return `<article class="match-preview"><h3>${iconImg(item, item.name)} ${esc(item.name)} <span class="muted fs-sm">${esc(money(antiquePrice(item)))}</span></h3>
        <p>Слоты примочек: ${esc(sockets)}${item.category ? ` · ${esc(item.category)}` : ''}</p>
        ${components ? `<p class="muted fs-sm">${esc(components)}</p>` : ''}
        <details><summary>Рецепт и свойства</summary>${routes || recipe ? `<ul>${routes}${recipe}</ul>` : '<p class="muted">Маршрут не указан.</p>'}<p>${esc(desc)}</p></details></article>`;
    }).join('');
    byId('dc-item-list').innerHTML = `<h3>Обычные предметы лавки <span class="muted fs-sm">(${shopItems.length} / ${(hero.items || []).length})</span></h3>
      ${shopItems.length ? `<div class="stratz-table-scroll"><table class="dota-table"><thead><tr><th>Предмет</th><th>Цена по данным клиента</th></tr></thead><tbody>${shopHTML}</tbody></table></div>` : '<p class="muted">Совпадений нет.</p>'}
      <h3>Доступные герою реликвии / Antique <span class="muted fs-sm">(${antiques.length} / ${(hero.antiqueIds || []).length})</span></h3>${antiquesHTML || '<p class="muted">Для героя не найдено реликвий в снимке.</p>'}`;
  }

  function augmentCard(name, desc, detail, kind, icon) {
    return `<article class="match-preview"><h3>${iconImg(icon, name, AUGMENT_ICON)}${esc(name)} <span class="muted fs-sm">${esc(kind || '')}</span></h3>
      ${desc ? `<p>${esc(plain(desc))}</p>` : ''}${detail ? `<p class="muted fs-sm">${esc(detail)}</p>` : ''}</article>`;
  }

  function renderAugments() {
    if (!state.data) return;
    const hero = currentHero();
    const query = (byId('dc-augment-search').value || '').trim().toLocaleLowerCase();
    const cards = [];
    (state.data.abilityAugments[hero.id] || []).forEach((augment) => {
      cards.push({name: augment.name || augment.abilityName || augment.id, desc: '', detail: statsSummary(augment.stats), kind: `Способность · ${augment.abilityName || ''}`, icon: augment});
    });
    const heroSouvenirs = [...(hero.main || []), ...(hero.flex || [])];
    const seenSouvenirs = new Set();
    souvenirMap().forEach((item) => {
      if (!heroSouvenirs.includes(item.id) || seenSouvenirs.has(item.id)) return;
      seenSouvenirs.add(item.id);
      (item.augments || []).forEach((augment) => {
        const stats = statsSummary(augment.stats);
        cards.push({name: augment.name || item.name, desc: '', detail: stats, kind: `Сувенир · ${item.nameRu || item.name}`, icon: item});
      });
    });
    const general = state.data.generalAugments || {};
    ['socket', 'eventNpc', 'eldritch', 'tools'].forEach((group) => (general[group] || []).forEach((augment) => {
      cards.push({name: augment.name || augment.id, desc: augment.desc || '', detail: augment.stats ? Object.entries(augment.stats).map(([key, value]) => `${key}: ${value}`).join(' · ') : '', kind: group === 'eldritch' ? 'Eldritch' : group === 'eventNpc' ? 'Событийная' : group === 'tools' ? 'Инструмент' : 'Общая', icon: null});
    }));
    const matches = cards.filter((card) => `${card.name} ${card.kind} ${plain(card.desc)} ${card.detail}`.toLocaleLowerCase().includes(query));
    byId('dc-augment-list').innerHTML = `<p class="muted fs-sm">Для выбранного героя: ${((state.data.abilityAugments[hero.id] || []).length)} модификаторов способностей, сувенирные и общие эффекты. Примочки показаны по уровням из набора данных.</p>
      ${matches.length ? matches.map((card) => augmentCard(card.name, card.desc, card.detail, card.kind, card.icon)).join('') : '<p class="muted">Совпадений нет.</p>'}`;
  }

  function catalogEntries() {
    if (!state.data) return [];
    const entries = [];
    const itemById = new Map();
    const itemHeroes = new Map();
    state.data.heroes.forEach((hero) => {
      (hero.items || []).forEach((item) => {
        if (!itemById.has(item.id)) itemById.set(item.id, item);
        if (!itemHeroes.has(item.id)) itemHeroes.set(item.id, new Set());
        itemHeroes.get(item.id).add(hero.id);
      });
    });
    itemById.forEach((item, id) => {
      const count = itemHeroes.get(id) ? itemHeroes.get(id).size : 0;
      entries.push({category: 'items', id: item.id, name: item.name, icon: item, detail: `${money(item.cost)} · ${count} ${count === 1 ? 'герой' : 'героев'}`});
    });
    (state.data.antiques || []).forEach((item) => {
      const sockets = item.sockets == null ? 'слоты не указаны' : `${item.sockets} слотов`;
      entries.push({category: 'antiques', id: item.id, name: item.name, icon: item, detail: `${sockets} · ${money(antiquePrice(item))}`});
    });
    (state.data.souvenirs || []).forEach((item) => {
      const pools = [];
      if ((item.main || []).length) pools.push('Main');
      if ((item.flex || []).length) pools.push('Flex');
      entries.push({category: 'souvenirs', id: item.id, name: item.name, nameRu: item.nameRu, icon: item, detail: pools.join(' · ') || 'общий'});
    });
    const seenAugments = new Set();
    Object.values(state.data.abilityAugments || {}).forEach((augments) => {
      (augments || []).forEach((augment) => {
        if (!augment.id || seenAugments.has(augment.id)) return;
        seenAugments.add(augment.id);
        entries.push({category: 'augments', id: augment.id, name: augment.name || augment.abilityName || augment.id, icon: augment, detail: `Способность · ${augment.abilityName || ''}`, stats: statsSummary(augment.stats)});
      });
    });
    (state.data.souvenirs || []).forEach((souvenir) => {
      (souvenir.augments || []).forEach((augment) => {
        if (!augment.id || seenAugments.has(augment.id)) return;
        seenAugments.add(augment.id);
        entries.push({category: 'augments', id: augment.id, name: augment.name || souvenir.name, icon: souvenir, detail: `Сувенир · ${souvenir.nameRu || souvenir.name}`, stats: statsSummary(augment.stats)});
      });
    });
    const general = state.data.generalAugments || {};
    const groupLabels = {socket: 'Общая', eventNpc: 'Событийная', eldritch: 'Eldritch', tools: 'Инструмент'};
    ['socket', 'eventNpc', 'eldritch', 'tools'].forEach((group) => {
      (general[group] || []).forEach((augment) => {
        if (!augment.id || seenAugments.has(augment.id)) return;
        seenAugments.add(augment.id);
        entries.push({category: 'augments', id: augment.id, name: augment.name || augment.id, icon: null, detail: groupLabels[group] || group, stats: augment.stats ? Object.entries(augment.stats).map(([key, value]) => `${key}: ${value}`).join(' · ') : ''});
      });
    });
    return entries;
  }

  function renderCatalog() {
    if (!state.data) return;
    const list = byId('dc-catalog-list');
    if (!list) return;
    const search = byId('dc-catalog-search');
    const query = search && search.value ? search.value.trim().toLocaleLowerCase() : '';
    const entries = catalogEntries().filter((entry) => {
      if (state.catalogFilter !== 'all' && entry.category !== state.catalogFilter) return false;
      if (!query) return true;
      const haystack = `${entry.name || ''} ${entry.nameRu || ''} ${entry.detail || ''} ${entry.stats || ''}`.toLocaleLowerCase();
      return haystack.includes(query);
    });
    if (!entries.length) {
      list.innerHTML = '<p class="muted">Совпадений нет.</p>';
      return;
    }
    list.innerHTML = entries.map((entry) => {
      const ru = entry.category === 'souvenirs' && entry.nameRu ? ` <span class="muted fs-sm">(${esc(entry.nameRu)})</span>` : '';
      const stats = entry.stats ? `<p class="muted fs-sm">${esc(entry.stats)}</p>` : '';
      return `<article class="match-preview"><h3>${iconImg(entry.icon, entry.name, entry.category === 'augments' ? AUGMENT_ICON : undefined)} ${esc(entry.name)}${ru}</h3><p class="muted fs-sm">${esc(entry.detail)}</p>${stats}</article>`;
    }).join('');
  }

  function renderCommunity() {
    if (!state.data) return;
    const stats = state.data.communityStats;
    const meta = stats.meta;
    const selected = currentHero();
    const rows = [...stats.heroes].sort((a, b) => b.winRatePct - a.winRatePct).map((hero, index) => `
      <tr${hero.id === selected.id ? ' aria-current="true"' : ''}>
        <td>${index + 1}. ${esc(hero.name)}</td><td>${Number(hero.runs).toLocaleString('ru-RU')}</td><td><strong>${esc(hero.winRatePct)}%</strong></td>
        <td>${hero.bestBuild ? `${esc(hero.bestBuild)} · ${esc(hero.bestBuildWinRatePct)}%` : '—'}</td>
        <td>${hero.bestPartner ? `${esc(hero.bestPartner)} · ${esc(hero.bestPartnerWinRatePct)}%` : '—'}</td>
      </tr>`).join('');
    const pairs = stats.bestPairs.map((pair) => `<tr><td>${pair.heroes.map(esc).join(' + ')}</td><td>${esc(pair.winRatePct)}%</td><td>${Number(pair.runs).toLocaleString('ru-RU')}</td></tr>`).join('');
    const itemData = stats.winnerItemUse[selected.id];
    const itemRows = itemData ? itemData.items.map((item) => `<tr><td>${esc(item.name)}</td><td>${esc(item.type)}</td><td>${esc(item.winInventoryPct)}%</td></tr>`).join('') : '';
    const heroPageSlug = {shredder: 'timbersaw', windrunner: 'windranger', bex: 'bex-bogg'}[selected.id] || selected.id.replace(/_/g, '-');
    byId('dc-community-summary').innerHTML = `
      <div class="stats-row">
        <div class="stat-card"><div class="stat-label">Забегов в общей выборке</div><div class="stat-value">${Number(meta.totalRuns).toLocaleString('ru-RU')}</div></div>
        <div class="stat-card"><div class="stat-label">Победы в режиме</div><div class="stat-value">${esc(meta.overallWinRatePct)}%</div></div>
        <div class="stat-card"><div class="stat-label">Средняя длительность победы</div><div class="stat-value">${esc(meta.averageWinDurationMinutes)} мин</div></div>
      </div>
      <h3>Доля побед и сигналы по героям</h3>
      <p class="muted fs-sm">В таблице указаны объём выборки героя и самый успешный наблюдаемый навык/дуэт в срезе портала. Выборка по навыку/дуэту — отдельный фильтр и не равна общему числу забегов героя.</p>
      <div class="stratz-table-scroll"><table class="dota-table"><thead><tr><th>Герой</th><th>Забеги</th><th>Победы</th><th>Лучшая прокачка по срезу</th><th>Лучший дуэт</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    byId('dc-community-detail').innerHTML = `
      <h3>Сильные пары по выборке SweetDotaHub</h3>
      <div class="stratz-table-scroll"><table class="dota-table"><thead><tr><th>Дуэт</th><th>Победы</th><th>Забегов</th></tr></thead><tbody>${pairs}</tbody></table></div>
      ${itemData ? `<h3>Предметы в победных забегах: ${esc(selected.name)}</h3><p class="muted fs-sm">${itemData.winsSample ? `Выборка побед: ${Number(itemData.winsSample).toLocaleString('ru-RU')}. ` : ''}Доля — насколько часто предмет лежал в инвентаре в конце победного забега; это не вероятность выпадения и не причинный эффект предмета.</p><div class="stratz-table-scroll"><table class="dota-table"><thead><tr><th>Предмет</th><th>Категория</th><th>Встречался в победных инвентарях</th></tr></thead><tbody>${itemRows}</tbody></table></div>` : '<p class="muted">Для этого героя портал не включён в сохранённый пример распределения предметов. Открой источник, чтобы посмотреть его актуальную карточку.</p>'}
      <p><a href="${esc(`https://sweetdotahub.ru/balagan/${heroPageSlug}/`)}" target="_blank" rel="noopener">Открыть актуальную карточку ${esc(selected.name)} на SweetDotaHub ↗</a></p>
      <p class="muted fs-sm">Источник обновляется динамически; данные в этой сборке — датированный снимок, не live-API. Сверяйте патч и дату перед тем, как переносить статистику в билд.</p>`;
  }

  function renderOdds() {
    if (!state.data) return;
    const mode = state.data.mode || {};
    const weights = mode.shopWeights || {};
    const lto = weights.ltoTypeWeights || {};
    const ltoRows = Object.entries(lto).map(([name, value]) => `<tr><td>${esc(name)}</td><td>${esc(value)} условных весов</td></tr>`).join('');
    const chance = (key) => `${(Number(weights[key] || 0) * 100).toLocaleString('ru-RU')}%`;
    const difficultyRows = (mode.difficulties || []).map((item) => `<tr><td>${esc(item.name)}</td><td>+${esc(item.damageBonusPct)}%</td><td>+${esc(item.healthBonusPct)}%</td><td>${esc(item.modifier)}</td></tr>`).join('');
    byId('dc-odds-detail').innerHTML = `
      <h3>Что известно о шансах</h3>
      <ul>
        <li>Базовые клиентские шансы появления примочки на предмете: Uncommon — ${esc(chance('uncommonAffixChance'))}, Rare — ${esc(chance('rareAffixChance'))}, Legendary — ${esc(chance('baseLegendaryAffixChance'))}.</li>
        <li>Для Legendary в конфигурации также есть нарастающая добавка ${esc(chance('escalatingLegendaryAffixChance'))}; итог зависит от состояния забега и улучшений.</li>
        <li>Для сувениров известны пулы героя и три типа стартового предложения (эксклюзивный/Main/Flex), но точная вероятность конкретного сувенира внутри пула не опубликована.</li>
        <li>Ограниченное предложение (LTO) выбирает тип награды по клиентским весам ниже. Это именно веса, не нормированные проценты наблюдаемого выпадения; сумма может не равняться 100.</li>
        <li>Crumpy предлагает случайный сувенир или примочку; точные вероятности вариантов и равномерность выбора не подтверждены.</li>
      </ul>
      <h3>Вес типа награды LTO (клиентская конфигурация)</h3>
      <div class="stratz-table-scroll"><table class="dota-table"><thead><tr><th>Тип</th><th>Вес</th></tr></thead><tbody>${ltoRows}</tbody></table></div>
      <h3>Экономика режима</h3>
      <ul>
        <li>Забег рассчитан на ${esc(mode.players)} игроков; на старте указано ${esc(mode.lives)} жизни.</li>
        <li>В магазине ${esc(mode.shopSlots)} стандартных слота; скидка в конфигурации — ${esc(mode.discountPct)}%. Дополнительная жизнь стоит ${esc(mode.lifePrice)} золота.</li>
        <li>Начальная цена переброса: ${esc(mode.rerollStart)}; значения роста из конфигурации: ${esc(mode.rerollStep)} и квадратичный коэффициент ${esc(mode.rerollQuadratic)}. Итоговая цена может также учитывать пройденных боссов и улучшения.</li>
        <li>На Jester и выше начинают появляться Eldritch-модификаторы; читайте отрицательные эффекты до установки примочки.</li>
      </ul>
      <h3>Сложности и рост врагов</h3>
      <div class="stratz-table-scroll"><table class="dota-table"><thead><tr><th>Уровень</th><th>Урон врагов</th><th>Здоровье врагов</th><th>Особенность (кратко)</th></tr></thead><tbody>${difficultyRows}</tbody></table></div>
      <p class="muted fs-sm">Речь о шансах/весах из извлечённых файлов клиента, не об официально подтверждённой частоте выдачи сервером. Данные не позволяют честно вычислить шанс любого сувенира или конкретного предмета лавки в следующем предложении.</p>`;
  }

  function init() {
    document.querySelectorAll('[data-dc-tab]').forEach((button) => button.addEventListener('click', () => setTab(button.getAttribute('data-dc-tab'))));
    select.addEventListener('change', () => {
      state.hero = select.value;
      renderCurrent();
    });
    byId('dc-souvenir-search').addEventListener('input', renderSouvenirs);
    byId('dc-item-search').addEventListener('input', renderItems);
    byId('dc-augment-search').addEventListener('input', renderAugments);
    document.querySelectorAll('[data-dc-catalog-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        state.catalogFilter = button.getAttribute('data-dc-catalog-filter') || 'all';
        document.querySelectorAll('[data-dc-catalog-filter]').forEach((candidate) => {
          const active = candidate === button;
          candidate.classList.toggle('btn-primary', active);
          candidate.setAttribute('aria-pressed', String(active));
        });
        renderCatalog();
      });
    });
    const catalogSearch = byId('dc-catalog-search');
    if (catalogSearch) catalogSearch.addEventListener('input', renderCatalog);

    fetch('/api/dark-carnival/data', {headers: {Accept: 'application/json'}})
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data) => {
        state.data = data;
        const heroes = [...data.heroes].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
        select.innerHTML = heroes.map((hero) => `<option value="${esc(hero.id)}">${esc(hero.name)}${hero.unlockCost === 0 ? ' · бесплатно' : ` · ${esc(hero.unlockCost)} Cogs`}</option>`).join('');
        const requestedHero = new URLSearchParams(window.location.search).get('hero');
        state.hero = heroes.some((hero) => hero.id === requestedHero) ? requestedHero : heroes[0].id;
        select.value = state.hero;
        setStatus(`База готова · build ${data.meta.build} · patch ${data.meta.patch} · снимок ${data.meta.generated}.`, false);
        renderCurrent();
      })
      .catch(() => setStatus('Не удалось загрузить справочник. Обновите страницу; если ошибка повторяется, проверьте /api/dark-carnival/data.', true));
  }

  function renderCurrent() {
    if (state.tab === 'hero') renderHero();
    if (state.tab === 'souvenirs') renderSouvenirs();
    if (state.tab === 'items') renderItems();
    if (state.tab === 'augments') renderAugments();
    if (state.tab === 'catalog') renderCatalog();
    if (state.tab === 'community') renderCommunity();
    if (state.tab === 'odds') renderOdds();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
