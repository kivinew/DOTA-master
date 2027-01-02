/**
 * Aggregation engine — direct port of analysis/stats_engine.py,
 * analysis/hero_strategies.py and the report pieces of macro_analyzer.py.
 */
import { gameModeLabel, mean, pyRound, recordGameMode } from "./format";
import type { Game, GlobalStats, HeroFactorReport, HeroRow, HeroStats } from "./types";

/** Same thresholds as macro_analyzer.BENCHMARKS. */
export const BENCHMARKS = {
  gpm: { low: 350, mid: 450 },
  xpm: { low: 450, mid: 550 },
  lhpm: { low: 4.0, mid: 6.0 },
  dpm: { low: 300, mid: 450 },
  td: { low: 800, mid: 1500 },
  deaths: { good: 4, warn: 7 },
  kda: { low: 2.0, mid: 3.0 },
};

/** Ивент-режим (ID 19): PvP-статистики нет, KDA не считается ошибкой. */
function isEventGame(game: Game): boolean {
  try {
    return recordGameMode(game as unknown as Record<string, any>, { legacyOpendotaLive: true }) === "19";
  } catch {
    return false;
  }
}

function metric(game: Game, key: keyof Game): number {
  const raw = game?.[key];
  const value = Number(raw ?? 0);
  if (!Number.isFinite(value)) return 0;
  return value;
}

/** Critical-mistake markers for one match (stats_engine.detect_errors). */
export function detectErrors(game: Game): string[] {
  if (!game || typeof game !== "object") return [];
  const errors: string[] = [];
  const deaths = metric(game, "deaths");
  const kills = metric(game, "kills");
  const assists = metric(game, "assists");
  const rotl = metric(game, "rotl");
  const gpm = metric(game, "gpm");
  const xpm = metric(game, "xpm");
  const result = String(game.result ?? "").trim().toLowerCase();

  if (!isEventGame(game) && deaths > 0 && (kills + assists) / deaths < 0.5 && result === "loss") {
    errors.push(
      `Низкий KDA (${pyRound((kills + assists) / deaths, 2)}) в проигравшей игре — выбывание из фокуса`,
    );
  }
  if (rotl > 0 && rotl < 10) {
    errors.push(`RoTL=${rotl} — почти нет урона по линии, трудно влияет на карту`);
  }
  if (deaths >= 8) {
    errors.push(`${deaths} смертей — перебор, нужно пересмотреть позиционирование`);
  }
  if (gpm > 0 && xpm > 0 && gpm < xpm * 0.6) {
    errors.push(`GPM (${gpm}) значительно ниже XPM (${xpm}) — недополучали фарм при наличии доступа к линиям`);
  }
  return errors;
}

function kdaOf(game: Game): number {
  return (game.kills + game.assists) / Math.max(game.deaths, 1);
}

/** Aggregate a game list (stats_engine.global_stats). */
export function globalStats(games: Game[]): GlobalStats {
  if (!games.length) {
    return {
      total_games: 0,
      total_wins: 0,
      total_losses: 0,
      win_rate: 0,
      avg_kd: 0,
      avg_kda: 0,
      avg_gpm: 0,
      avg_xpm: 0,
      avg_lh: 0,
      avg_deaths: 0,
      by_hero: [],
    };
  }
  const wins = games.filter((g) => g.result === "win");
  const losses = games.filter((g) => g.result === "loss");
  const kdVals = games.map((g) => g.kills + g.assists - g.deaths);
  const kdaVals = games.map(kdaOf);

  const byHero = new Map<string, Game[]>();
  for (const game of games) {
    const list = byHero.get(game.hero) ?? [];
    list.push(game);
    byHero.set(game.hero, list);
  }

  const heroRows: HeroRow[] = [];
  for (const [hero, list] of byHero) {
    const heroWins = list.filter((g) => g.result === "win");
    const heroGpms = list.filter((g) => g.gpm).map((g) => g.gpm);
    const heroXpms = list.filter((g) => g.xpm).map((g) => g.xpm);
    const heroLh = list.filter((g) => g.last_hits).map((g) => g.last_hits);
    const heroKd = list.map((g) => g.kills + g.assists - g.deaths);
    heroRows.push({
      hero,
      games: list.length,
      wins: heroWins.length,
      losses: list.length - heroWins.length,
      win_rate: pyRound((heroWins.length / list.length) * 100, 1),
      avg_kd: pyRound(mean(heroKd), 2),
      avg_gpm: pyRound(mean(heroGpms), 1),
      avg_xpm: pyRound(mean(heroXpms), 1),
      avg_lh: pyRound(mean(heroLh), 1),
      avg_dpm: 0,
      avg_tower_damage: 0,
    });
  }
  heroRows.sort((a, b) => b.games - a.games || a.hero.localeCompare(b.hero));

  return {
    total_games: games.length,
    total_wins: wins.length,
    total_losses: losses.length,
    win_rate: pyRound((wins.length / games.length) * 100, 1),
    avg_kd: pyRound(mean(kdVals), 2),
    avg_kda: pyRound(mean(kdaVals), 2),
    avg_gpm: pyRound(mean(games.map((g) => g.gpm)), 1),
    avg_xpm: pyRound(mean(games.map((g) => g.xpm)), 1),
    avg_lh: pyRound(mean(games.map((g) => g.last_hits)), 1),
    avg_deaths: pyRound(mean(games.map((g) => g.deaths)), 1),
    by_hero: heroRows,
  };
}

/** Per-hero aggregate (stats_engine.hero_stats). */
export function heroStats(hero: string, games: Game[]): HeroStats {
  if (!games.length) return { hero, games: 0 };
  const wins = games.filter((g) => g.result === "win");
  const losses = games.filter((g) => g.result === "loss");
  const kd = games.map((g) => g.kills + g.assists - g.deaths);
  return {
    hero,
    games: games.length,
    wins: wins.length,
    losses: losses.length,
    win_rate: pyRound((wins.length / games.length) * 100, 1),
    avg_kd: pyRound(mean(kd), 2),
    avg_rotl: pyRound(mean(games.map((g) => g.rotl)), 2),
    avg_gpm: pyRound(mean(games.map((g) => g.gpm)), 1),
    avg_xpm: pyRound(mean(games.map((g) => g.xpm)), 1),
    avg_last_hits: pyRound(mean(games.map((g) => g.last_hits)), 1),
    avg_deaths: pyRound(mean(games.map((g) => g.deaths)), 1),
    max_deaths_in_game: Math.max(...games.map((g) => g.deaths)),
    game_list: games,
  };
}

function topDraftAllies(games: Game[], limit = 5): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const game of games) {
    if (!game.draft_allies) continue;
    for (const raw of game.draft_allies.split(",")) {
      const hero = raw.trim();
      if (!hero) continue;
      counts.set(hero, (counts.get(hero) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

/** What separates wins from losses for one hero (hero_strategies.analyze_hero_factors). */
export function analyzeHeroFactors(hero: string, games: Game[], minGames = 3): HeroFactorReport {
  if (games.length < minGames) {
    return { hero, enough_games: false, games: games.length };
  }
  const wins = games.filter((g) => g.result === "win");
  const losses = games.filter((g) => g.result === "loss");
  if (!wins.length || !losses.length) {
    return {
      hero,
      enough_games: true,
      games: games.length,
      wins: wins.length,
      losses: losses.length,
      note: "All wins or all losses — no comparison possible",
    };
  }
  const avg = (list: Game[], pick: (game: Game) => number) => mean(list.map(pick));
  const factors: Record<string, number> = {
    kills: pyRound(avg(wins, (g) => g.kills) - avg(losses, (g) => g.kills), 2),
    deaths: pyRound(avg(wins, (g) => g.deaths) - avg(losses, (g) => g.deaths), 2),
    assists: pyRound(avg(wins, (g) => g.assists) - avg(losses, (g) => g.assists), 2),
    rotl: pyRound(avg(wins, (g) => g.rotl) - avg(losses, (g) => g.rotl), 2),
    gpm: pyRound(avg(wins, (g) => g.gpm) - avg(losses, (g) => g.gpm), 2),
    xpm: pyRound(avg(wins, (g) => g.xpm) - avg(losses, (g) => g.xpm), 2),
    last_hits: pyRound(avg(wins, (g) => g.last_hits) - avg(losses, (g) => g.last_hits), 2),
    duration: pyRound(avg(wins, (g) => g.duration ?? 0) - avg(losses, (g) => g.duration ?? 0), 1),
  };
  return {
    hero,
    enough_games: true,
    games: games.length,
    wins: wins.length,
    losses: losses.length,
    win_rate: heroStats(hero, games).win_rate,
    factors,
    top_win_allies: topDraftAllies(wins),
    top_loss_allies: topDraftAllies(losses),
  };
}

/** Markdown strategy report for one hero (hero_strategies.hero_strategies_report). */
export function heroStrategyReport(hero: string, games: Game[]): string {
  const report = analyzeHeroFactors(hero, games);
  if (!report.enough_games) {
    return `Недостаточно данных для героя ${hero} (играй как минимум 3 игры).`;
  }
  const stats = heroStats(hero, games);
  const lines = [
    `# Стратегия для ${hero}`,
    "",
    `**Всего игр:** ${stats.games}`,
    `**Побед:** ${stats.wins}  **Поражений:** ${stats.losses}`,
    `**Win Rate:** ${stats.win_rate}%`,
    `**Средний KDA:** ${stats.avg_kd}`,
    `**Средний RoTL:** ${stats.avg_rotl}`,
    `**Средний GPM/XPM:** ${stats.avg_gpm} / ${stats.avg_xpm}`,
    `**Средний Last Hits:** ${stats.avg_last_hits}`,
    "",
  ];
  if (report.factors) {
    lines.push("## Что отличает победы от поражений", "| Показатель | Разница (win - loss) |", "|---|---|");
    for (const [key, value] of Object.entries(report.factors)) {
      const suffix = value > 0 ? "(лучше в победах)" : value < 0 ? "(хуже в победах)" : "(без разницы)";
      const sign = value > 0 ? "+" : "";
      lines.push(`| ${key} | ${sign}${value} ${suffix} |`);
    }
    lines.push("");
  }
  if ((report.top_win_allies?.length ?? 0) || (report.top_loss_allies?.length ?? 0)) {
    lines.push(
      "## Частые союзники",
      "**В победах:** " + (report.top_win_allies ?? []).map(([h, c]) => `${h} (${c})`).join(", "),
      "**В поражениях:** " + (report.top_loss_allies ?? []).map(([h, c]) => `${h} (${c})`).join(", "),
      "",
    );
  }
  const deaths = report.factors?.deaths ?? 0;
  const gpm = report.factors?.gpm ?? 0;
  const rotl = report.factors?.rotl ?? 0;
  const advice: string[] = [];
  if (deaths > 0) {
    advice.push(`В победах больше смертей (на ${pyRound(deaths, 1)} больше в среднем) — возможно, агрессивный стиль работает.`);
  }
  if (deaths < 0) {
    advice.push(`В победах меньше смертей (на ${pyRound(Math.abs(deaths), 1)} меньше в среднем) — позиционирование играет роль.`);
  }
  if (gpm > 0) advice.push(`В победах выше GPM (на +${pyRound(gpm, 1)}) — фарм критичен.`);
  if (gpm < 0) advice.push(`В победах ниже GPM (на ${pyRound(gpm, 1)}) — возможно, статистика сбита или GPM не решает.`);
  if (rotl > 0) advice.push(`В победах выше RoTL (на +${pyRound(rotl, 1)}) — урон по линии помогает.`);
  lines.push("## Выводы");
  if (advice.length) lines.push(...advice.map((item) => `- ${item}`));
  else {
    lines.push(
      "- Нет чётких различий между победными и проигрышными играми — нужно больше данных или фокус на таких факторах, как team fight и поддержка.",
    );
  }
  lines.push("");
  return lines.join("\n");
}

/* ── macro report ─────────────────────────────────────────────────────────── */

export interface MacroMatchRow {
  match_id: string;
  date: string;
  hero: string;
  result: string;
  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  gpm: number;
  xpm: number;
  lhpm: number;
  duration: string;
  notes: string[];
}

export interface MacroAnalysis {
  source: "local";
  matches_analyzed: number;
  summary: {
    win_rate: number;
    avg_kda: number;
    avg_gpm: number;
    avg_xpm: number;
    avg_lhpm: number;
    avg_deaths: number;
  };
  trend: Array<{ bucket: string; games: number; win_rate: number; avg_kda: number }>;
  matches: MacroMatchRow[];
  error_counts: Array<{ text: string; count: number }>;
  recommendations: string[];
  report_markdown: string;
}

/** Benchmark verdict for one metric, mirroring macro_analyzer.score_value. */
export function scoreMetric(metric: keyof typeof BENCHMARKS, value: number): "low" | "mid" | "high" | "good" | "warn" | "bad" {
  const bench = BENCHMARKS[metric] as Record<string, number>;
  if (metric === "deaths") {
    if (value <= bench.good) return "good";
    if (value <= bench.warn) return "warn";
    return "bad";
  }
  if (value < bench.low) return "low";
  if (value < bench.mid) return "mid";
  return "high";
}

const VERDICT_LABEL: Record<string, string> = {
  low: "ниже нормы",
  mid: "средне",
  high: "сильный показатель",
  good: "в норме",
  warn: "на границе",
  bad: "много",
};

export function macroAnalysis(games: Game[], maxMatches = 100): MacroAnalysis {
  const sample = games.slice(0, maxMatches);
  const stats = globalStats(sample);
  const rows: MacroMatchRow[] = sample.map((game) => {
    const lhpm = game.duration ? (game.last_hits / game.duration) * 60 : 0;
    return {
      match_id: String(game.match_id ?? ""),
      date: game.date,
      hero: game.hero,
      result: game.result,
      kills: game.kills,
      deaths: game.deaths,
      assists: game.assists,
      kda: pyRound(kdaOf(game), 2),
      gpm: game.gpm,
      xpm: game.xpm,
      lhpm: pyRound(lhpm, 1),
      duration: game.duration ? `${Math.floor((game.duration ?? 0) / 60)} мин` : "—",
      notes: detectErrors(game),
    };
  });

  // Daily buckets keep the trend readable for small histories.
  const buckets = new Map<string, Game[]>();
  for (const game of [...sample].reverse()) {
    const key = (game.date || "—").slice(0, 10);
    const list = buckets.get(key) ?? [];
    list.push(game);
    buckets.set(key, list);
  }
  const trend = [...buckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bucket, list]) => {
      const aggregate = globalStats(list);
      return {
        bucket,
        games: list.length,
        win_rate: aggregate.win_rate,
        avg_kda: aggregate.avg_kda,
      };
    });

  const errorMap = new Map<string, number>();
  for (const row of rows) {
    for (const note of row.notes) errorMap.set(note, (errorMap.get(note) ?? 0) + 1);
  }
  const errorCounts = [...errorMap.entries()]
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count);

  const avgLhpm = mean(rows.map((row) => row.lhpm).filter((value) => value > 0));
  const recommendations: string[] = [];
  if (stats.avg_deaths > BENCHMARKS.deaths.warn) {
    recommendations.push(
      `Средние смерти ${stats.avg_deaths} при границе ${BENCHMARKS.deaths.warn} — сократи риски: не стой на линиях без видения и не открывайся первым.`,
    );
  }
  if (avgLhpm && avgLhpm < BENCHMARKS.lhpm.mid) {
    recommendations.push(
      `Last hits в минуту ${pyRound(avgLhpm, 1)} ниже среднего (${BENCHMARKS.lhpm.mid}) — добивай линии перед ротацией, не теряй волны.`,
    );
  }
  if (stats.avg_gpm < BENCHMARKS.gpm.mid) {
    recommendations.push(
      `Средний GPM ${stats.avg_gpm} ниже среднего (${BENCHMARKS.gpm.mid}) — планируй фарм-маршруты между файтами.`,
    );
  }
  if (!recommendations.length) {
    recommendations.push("Показатели в пределах бенчмарков — дальше работает качество решений в драфте и файтах.");
  }

  const reportMarkdown = buildMacroMarkdown({ stats, rows, errorCounts, recommendations, trend });
  return {
    source: "local",
    matches_analyzed: sample.length,
    summary: {
      win_rate: stats.win_rate,
      avg_kda: stats.avg_kda,
      avg_gpm: stats.avg_gpm,
      avg_xpm: stats.avg_xpm,
      avg_lhpm: pyRound(avgLhpm, 1),
      avg_deaths: stats.avg_deaths,
    },
    trend,
    matches: rows,
    error_counts: errorCounts,
    recommendations,
    report_markdown: reportMarkdown,
  };
}

function buildMacroMarkdown(input: {
  stats: GlobalStats;
  rows: MacroMatchRow[];
  errorCounts: Array<{ text: string; count: number }>;
  recommendations: string[];
  trend: MacroAnalysis["trend"];
}): string {
  const { stats, rows, errorCounts, recommendations, trend } = input;
  const lines = [
    "# DOTA_MASTER — макро-отчёт",
    "",
    `Матчей в выборке: **${rows.length}**`,
    "",
    "## Сводка",
    `- Win Rate: **${stats.win_rate}%** (${stats.total_wins}W / ${stats.total_losses}L)`,
    `- Средний KDA: **${stats.avg_kda}**`,
    `- GPM / XPM: **${stats.avg_gpm} / ${stats.avg_xpm}**`,
    `- Средние смерти: **${stats.avg_deaths}**`,
    "",
    "## Тренд по дням",
    "| Дата | Игр | WR | KDA |",
    "|---|---|---|---|",
  ];
  for (const point of trend) {
    lines.push(`| ${point.bucket} | ${point.games} | ${point.win_rate}% | ${point.avg_kda} |`);
  }
  lines.push("", "## Ошибки");
  if (errorCounts.length) {
    for (const item of errorCounts.slice(0, 15)) lines.push(`- ${item.count}× ${item.text}`);
  } else {
    lines.push("- Критических маркеров не найдено.");
  }
  lines.push("", "## Рекомендации");
  for (const item of recommendations) lines.push(`- ${item}`);
  lines.push("", "## Последние матчи", "| Дата | Герой | Результат | K/D/A | KDA | GPM |", "|---|---|---|---|---|---|");
  for (const row of rows.slice(0, 25)) {
    lines.push(
      `| ${row.date} | ${row.hero} | ${row.result === "win" ? "Победа" : row.result === "loss" ? "Поражение" : "—"} | ${row.kills}/${row.deaths}/${row.assists} | ${row.kda} | ${row.gpm} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** Mode filter options for the dashboard (app.py:index). */
export function modeOptions(games: Game[], liveGames: Array<Record<string, any>>) {
  const keys = new Set<string>();
  for (const game of games) keys.add(recordGameMode(game as unknown as Record<string, any>));
  for (const live of liveGames) keys.add(recordGameMode(live, { legacyOpendotaLive: true }));
  return [...keys]
    .map((key) => ({ key, label: gameModeLabel(key) }))
    .sort((a, b) => {
      if (a.key === "unknown") return 1;
      if (b.key === "unknown") return -1;
      return a.label.toLowerCase().localeCompare(b.label.toLowerCase());
    });
}

