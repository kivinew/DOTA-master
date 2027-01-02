/** Match overview — simplified port of templates/match_overview.html. */
import { fixed, formatDuration, gameModeName, html, metricClass, RawHtml } from "../lib/format";
import { heroImgUrl, heroNameById, itemIconUrl } from "../lib/refdata";
import { detectErrors } from "../lib/stats";
import type { Game } from "../lib/types";

export interface MatchPageData {
  matchId: string;
  details: Record<string, any> | null;
  local: Game | null;
  accountId: number;
  items: { names: Record<string, string>; icons: string[] };
  bundle: any;
}

const TEAM_LABEL: Record<number, string> = { 0: "Radiant", 1: "Dire" };

function playerTeam(player: Record<string, any>): number {
  const slot = Number(player?.player_slot ?? 0);
  return slot <= 4 ? 0 : 1;
}

export function renderMatch(data: MatchPageData): RawHtml {
  const { matchId, details, local, accountId, items, bundle } = data;

  if (!details) {
    return html`<a href="/games" class="back-btn">← Игры</a>
<h1 class="page-title">Матч ${matchId}</h1>
<div class="dota-section">
    <div class="tip-box warn">
        ⚠️ <strong>Детали матча недоступны.</strong>
        OpenDota не вернул данные для <span class="mono">${matchId}</span>, либо матч ещё не проиндексирован.
        ${local ? html`<br>Локальная запись: ${local.hero} · ${local.date} · ${local.kills}/${local.deaths}/${local.assists}.` : ""}
        <div class="mt-sm">
            <a class="btn" href="/match/${matchId}">Повторить</a>
            <a class="btn" href="https://www.opendota.com/matches/${matchId}" target="_blank" rel="noopener">Открыть на OpenDota</a>
        </div>
    </div>
</div>`;
  }

  const players: any[] = Array.isArray(details.players) ? details.players : [];
  let player = players.find((entry) => Number(entry?.account_id) === accountId) ?? null;
  if (!player && local?.player_slot != null) {
    player = players.find((entry) => Number(entry?.player_slot) === Number(local.player_slot)) ?? null;
  }
  if (!player && local?.hero_id != null) {
    const candidates = players.filter((entry) => String(entry?.hero_id) === String(local.hero_id));
    if (candidates.length === 1) player = candidates[0];
  }
  if (!player) {
    return html`<a href="/games" class="back-btn">← Игры</a>
<h1 class="page-title">Матч ${matchId}</h1>
<div class="dota-section">
    <div class="tip-box warn">
        ⚠️ Матч получен, но данные игрока не найдены. Проверьте <span class="mono">DOTA_ACCOUNT_ID</span> (${accountId}).
        <div class="mt-sm"><a class="btn" href="https://www.opendota.com/matches/${matchId}" target="_blank" rel="noopener">Открыть на OpenDota</a></div>
    </div>
</div>`;
  }

  const heroName = heroNameById(player.hero_id, bundle);
  const heroSlot = playerTeam(player);
  const radiantWin = Boolean(details.radiant_win);
  const won = heroSlot === 0 ? radiantWin : !radiantWin;
  const kda = (Number(player.kills ?? 0) + Number(player.assists ?? 0)) / Math.max(Number(player.deaths ?? 0), 1);
  const duration = Number(details.duration ?? 0);
  const lhpm = duration ? (Number(player.last_hits ?? 0) / duration) * 60 : 0;

  const localGame: Game = {
    date: local?.date ?? "",
    hero: heroName,
    role: "",
    result: won ? "win" : "loss",
    kills: Number(player.kills ?? 0),
    deaths: Number(player.deaths ?? 0),
    assists: Number(player.assists ?? 0),
    rotl: 0,
    last_hits: Number(player.last_hits ?? 0),
    gpm: Number(player.gold_per_min ?? 0),
    xpm: Number(player.xp_per_min ?? 0),
    game_mode: String(details.game_mode ?? ""),
    draft_allies: "",
    draft_enemies: "",
    notes: "",
    source: "opendota",
  };
  const notes = detectErrors(localGame);

  const itemIcons = (slots: any[]) =>
    slots
      .filter((id) => id != null && Number(id) > 0)
      .map(
        (id) => html`<img class="draft-item-img" src="${itemIconUrl(id, items)}" alt="${items.names?.[String(id)] ?? id}"
            loading="lazy" onerror="this.onerror=null;this.src='/static/items/item_placeholder.svg';" data-tooltip="${items.names?.[String(id)] ?? ""}">`,
      );

  const teamTable = (team: number) => {
    const roster = players.filter((entry) => playerTeam(entry) === team);
    const rows = roster.map(
      (entry) => html`<tr class="${Number(entry.player_slot) === Number(player.player_slot) ? "is-you" : ""}">
        <td>
            <div class="hero-cell">
                <img class="hero-thumb" src="${heroImgUrl(heroNameById(entry.hero_id, bundle), bundle)}" alt="" onerror="this.style.display='none'">
                <span>${heroNameById(entry.hero_id, bundle) || "—"}</span>
            </div>
        </td>
        <td class="num">${Number(entry.kills ?? 0)}/${Number(entry.deaths ?? 0)}/${Number(entry.assists ?? 0)}</td>
        <td class="num">${Number(entry.gold_per_min ?? 0)}</td>
        <td class="num">${Number(entry.xp_per_min ?? 0)}</td>
        <td class="num">${Number(entry.last_hits ?? 0)}</td>
        <td class="num ${metricClass("deaths", entry.deaths)}">${Number(entry.deaths ?? 0)}</td>
        <td class="items-cell">${itemIcons([entry.item_0, entry.item_1, entry.item_2, entry.item_3, entry.item_4, entry.item_5])}</td>
    </tr>`,
    );
    return html`<div class="dota-section">
        <div class="dota-section-title">${TEAM_LABEL[team]}${(team === 0 ? radiantWin : !radiantWin) ? " · победа" : ""}</div>
        <table class="dota-table">
            <thead><tr><th>Герой</th><th class="num">K/D/A</th><th class="num">GPM</th><th class="num">XPM</th><th class="num">LH</th><th class="num">Смерти</th><th>Предметы</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>
    </div>`;
  };

  const draft = Array.isArray(details.picks_bans) && details.picks_bans.length
    ? html`<div class="dota-section">
    <div class="dota-section-title">Драфт</div>
    <div class="draft-list">
        ${details.picks_bans
          .filter((entry: any) => entry && entry.is_pick)
          .map(
            (entry: any) => html`<span class="draft-item" data-tooltip="${heroNameById(entry.hero_id, bundle)}">
                <img class="draft-item-img" src="${heroImgUrl(heroNameById(entry.hero_id, bundle), bundle)}" alt="" onerror="this.style.display='none'">
            </span>`,
          )}
    </div>
</div>`
    : "";

  return html`<a href="/games" class="back-btn">← Игры</a>
<div class="hero-large">
    <img class="hero-portrait-large" src="${heroImgUrl(heroName, bundle)}" alt="${heroName}" onerror="this.style.display='none'">
    <div class="hero-info">
        <h1>${heroName} <span class="${won ? "result-win" : "result-loss"}">${won ? "V" : "X"}</span></h1>
        <div class="hero-meta">
            Матч <a class="gold" href="https://www.opendota.com/matches/${matchId}" target="_blank" rel="noopener">${matchId}</a>
            · ${gameModeName(details.game_mode)} · ${formatDuration(duration)}
            · ${local?.date ?? (details.start_time ? new Date(Number(details.start_time) * 1000).toISOString().slice(0, 10) : "—")}
        </div>
    </div>
</div>

<div class="stats-grid">
    <div class="stat-card ${won ? "green" : "red"}">
        <div class="stat-label">Результат</div>
        <div class="stat-value ${won ? "stat-good" : "stat-bad"}">${won ? "Победа" : "Поражение"}</div>
        <div class="stat-sub">${TEAM_LABEL[heroSlot]}</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">K / D / A</div>
        <div class="stat-value">${Number(player.kills ?? 0)} / ${Number(player.deaths ?? 0)} / ${Number(player.assists ?? 0)}</div>
        <div class="stat-sub">KDA ${fixed(kda)}</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">GPM</div>
        <div class="stat-value ${metricClass("gpm", player.gold_per_min)}">${Number(player.gold_per_min ?? 0)}</div>
        <div class="stat-sub">XPM ${Number(player.xp_per_min ?? 0)}</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">Last hits</div>
        <div class="stat-value ${metricClass("lhpm", lhpm)}">${Number(player.last_hits ?? 0)}</div>
        <div class="stat-sub">${fixed(lhpm)} в минуту</div>
    </div>
    <div class="stat-card">
        <div class="stat-label">Смерти</div>
        <div class="stat-value ${metricClass("deaths", player.deaths)}">${Number(player.deaths ?? 0)}</div>
        <div class="stat-sub">${Number(player.level ?? 0) ? `уровень ${Number(player.level)}` : "уровень —"}</div>
    </div>
</div>

<div class="dota-section">
    <div class="dota-section-title">Разбор</div>
    ${notes.length
      ? html`<ul class="advice-list">${notes.map((note) => html`<li>${note}</li>`)}</ul>`
      : html`<p class="muted fs-sm">Критических маркеров по этому матчу нет.</p>`}
</div>

${teamTable(0)}
${teamTable(1)}
${draft}`;
}
