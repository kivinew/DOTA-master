/**
 * Formatting helpers: the JS twins of the Jinja globals from
 * analysis/template_utils.py and analysis/game_modes.py.
 */

/** Game-mode IDs -> labels (analysis/template_utils.py GAME_MODES). */
export const GAME_MODES: Record<number, string> = {
  1: "All Pick",
  2: "Режим капитанов",
  3: "Random Draft",
  4: "Single Draft",
  5: "All Random",
  6: "Intro",
  7: "Diretide",
  8: "Обратный режим капитанов",
  9: "Greeviling",
  10: "Tutorial",
  11: "Mid Only",
  12: "Least Played",
  13: "Limited Heroes",
  14: "Compendium",
  15: "Custom",
  16: "Captains Draft",
  17: "Balanced Draft",
  18: "Ability Draft",
  19: "Ивент",
  20: "All Random Deathmatch",
  21: "1v1 Mid",
  22: "All Draft",
  23: "Turbo",
  24: "Mutation",
};

const MODE_LABEL_TO_ID: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [id, label] of Object.entries(GAME_MODES)) {
    map[normalizeWords(label)] = id;
  }
  Object.assign(map, {
    ap: "1",
    cm: "2",
    rd: "3",
    sd: "4",
    ar: "5",
    "all draft": "22",
    "ranked all pick": "22",
    turbo: "23",
    "captains mode": "2",
    "reverse captains mode": "8",
    event: "19",
  });
  return map;
})();

const UNKNOWN_MODES = new Set([
  "",
  "0",
  "unknown",
  "unknown mode",
  "none",
  "null",
  "n/a",
  "неизвестно",
  "—",
  "-",
]);

function normalizeWords(value: string): string {
  return value.trim().replace(/[\s_-]+/g, " ").toLowerCase();
}

/** Stable identifier for a game mode (analysis/game_modes.game_mode_key). */
export function gameModeKey(value: unknown, opts: { legacyOpendotaLive?: boolean } = {}): string {
  if (value == null || typeof value === "boolean") return "unknown";
  const text = String(value).trim();
  if (text.length > 200) return "unknown";
  const normalized = normalizeWords(text);
  if (UNKNOWN_MODES.has(normalized)) return "unknown";
  if (/^\d+$/.test(text)) return String(Number(text));
  if (opts.legacyOpendotaLive) {
    const match = /^(turbo|ranked|normal|coop|mode \d+|режим \d+)(?: (?:herald|guardian|crusader|archon|legend) \[\d+\])?$/.exec(
      normalized,
    );
    if (match) {
      const label = match[1];
      if (label.startsWith("mode ") || label.startsWith("режим ")) {
        const number = Number(label.split(" ").pop());
        return number ? String(number) : "unknown";
      }
      return ({ turbo: "23", ranked: "22", normal: "1", coop: "4" } as Record<string, string>)[label];
    }
  }
  const withoutPrefix = normalized.replace(/^dota gamemode /, "");
  if (withoutPrefix in MODE_LABEL_TO_ID) return MODE_LABEL_TO_ID[withoutPrefix];
  return `text:${withoutPrefix}`;
}

/** Mode id for a stored/fresh record (analysis/game_modes.record_game_mode). */
export function recordGameMode(
  record: Record<string, any>,
  opts: { legacyOpendotaLive?: boolean } = {},
): string {
  if (record && Object.prototype.hasOwnProperty.call(record, "game_mode_id")) {
    return gameModeKey(record.game_mode_id);
  }
  return gameModeKey(record?.game_mode, opts);
}

export function gameModeLabel(key: string): string {
  if (key === "unknown") return "Режим не указан";
  if (/^\d+$/.test(key)) return GAME_MODES[Number(key)] ?? `Режим ${key}`;
  if (key.startsWith("text:")) return key.slice(5);
  return "Неизвестный фильтр";
}

/** Readable mode name for a raw value (template_utils.game_mode_name). */
export function gameModeName(value: unknown): string {
  if (typeof value === "string" && !/^\d+$/.test(value)) return value;
  const id = Number(value);
  if (!Number.isFinite(id)) return String(value ?? "");
  return GAME_MODES[id] ?? `Режим ${value}`;
}

const METRIC_GOOD: Record<string, number> = {
  win_rate: 55,
  kda: 3.5,
  gpm: 600,
  xpm: 700,
  lhpm: 70,
  dpm: 500,
  tower_damage: 3000,
  level: 25,
  kill_part: 30,
  damage_part: 30,
  last_hits_total: 250,
};
const METRIC_NEUTRAL: Record<string, number> = {
  win_rate: 45,
  kda: 2,
  gpm: 450,
  xpm: 550,
  lhpm: 50,
  dpm: 350,
  tower_damage: 1500,
  level: 20,
  kill_part: 20,
  damage_part: 20,
  last_hits_total: 150,
};
const METRIC_INVERSE = new Set(["deaths", "deaths_per_min"]);
const METRIC_COUNTS = new Set([
  "games",
  "wins",
  "losses",
  "total_games",
  "kills",
  "assists",
  "g",
  "k",
  "a",
  "d",
]);

const METRIC_ALIASES: Record<string, string> = {
  wr: "win_rate",
  winrate: "win_rate",
  win_rate_pct: "win_rate",
  avg_kd: "kda",
  kda_avg: "kda",
  kd: "kda",
  avg_gpm: "gpm",
  avg_xpm: "xpm",
  avg_lh: "lhpm",
  avg_last_hits: "last_hits_total",
  last_hits: "last_hits_total",
  avg_dpm: "dpm",
  avg_tower_damage: "tower_damage",
  towers: "tower_damage",
  avg_deaths: "deaths",
};

function normalizeMetric(metric: string | null | undefined): string {
  if (metric == null) return "";
  const key = String(metric).trim().toLowerCase();
  return METRIC_ALIASES[key] ?? key;
}

/** CSS status class for a metric (template_utils.metric_class). */
export function metricClass(metric: string | null | undefined, value: unknown): string {
  if (value == null) return "";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "";
  const key = normalizeMetric(metric);
  if (METRIC_INVERSE.has(key)) {
    if (numeric <= 3) return "stat-good";
    if (numeric <= 6) return "stat-neutral";
    return "stat-bad";
  }
  if (METRIC_COUNTS.has(key)) return "";
  const good = METRIC_GOOD[key];
  if (good == null) return "";
  const neutral = METRIC_NEUTRAL[key] ?? good;
  if (numeric >= good) return "stat-good";
  if (numeric >= neutral) return "stat-neutral";
  return "stat-bad";
}

/** Python's round(): banker's rounding on the binary float, halves to even. */
export function pyRound(value: number, precision = 0): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** precision;
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded: number;
  if (Math.abs(diff - 0.5) < 1e-9) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else {
    rounded = Math.round(scaled);
  }
  return rounded / factor;
}

/** "%.1f" (Jinja `|format`) with the same trailing-zero behaviour. */
export function fixed(value: unknown, digits = 1): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return (0).toFixed(digits);
  return numeric.toFixed(digits);
}

export function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** `html` tagged template: interpolated values are escaped unless wrapped in raw(). */
export class RawHtml {
  constructor(public readonly value: string) {}
  toString(): string {
    return this.value;
  }
}
export const raw = (value: string): RawHtml => new RawHtml(value);

function interpolate(value: unknown): string {
  if (value == null || value === false) return "";
  if (value instanceof RawHtml) return value.value;
  if (Array.isArray(value)) return value.map(interpolate).join("");
  return escapeHtml(value);
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): RawHtml {
  let out = strings[0];
  for (let i = 0; i < values.length; i += 1) out += interpolate(values[i]) + strings[i + 1];
  return new RawHtml(out);
}

/** mm:ss from a match duration in seconds. */
export function formatDuration(seconds: unknown): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** "12 мин назад" style label (analysis/web_fetcher._time_ago). */
export function timeAgo(timestamp: number, now = Date.now()): string {
  if (!timestamp) return "—";
  const diff = Math.max(0, Math.floor(now / 1000) - Number(timestamp));
  if (diff < 60) return `${diff} сек назад`;
  if (diff < 3600) return `${Math.floor(diff / 60)} мин назад`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч назад`;
  return `${Math.floor(diff / 86400)} дн назад`;
}

/** Player timezone: UTC+7, no DST (analysis/web_fetcher.LOCAL_TZ). */
export const LOCAL_TZ_OFFSET_MINUTES = 7 * 60;

export function localDateParts(timestamp: number): { iso: string; full: string } {
  const shifted = new Date((Number(timestamp) + LOCAL_TZ_OFFSET_MINUTES * 60) * 1000);
  const iso = shifted.toISOString().slice(0, 10);
  const full = `${shifted.toISOString().slice(0, 10)} ${shifted.toISOString().slice(11, 19)} +07`;
  return { iso, full };
}

export function todayIso(now = Date.now()): string {
  return localDateParts(Math.floor(now / 1000)).iso;
}

export function shiftDays(iso: string, days: number): string {
  const base = new Date(`${iso}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/** Sanitize user input the way app.py:sanitize_string did. */
export function sanitizeString(value: unknown, maxLen = 100): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function safeNumber(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}
