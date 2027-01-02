/** Shared types for the DOTA_MASTER Worker. */

/** One stored match, mirroring the record schema from AGENTS.md rule 4. */
export interface Game {
  id?: number;
  date: string;
  date_full?: string;
  hero: string;
  hero_id?: number | null;
  role: string;
  result: string; // "win" | "loss" | ""
  kills: number;
  deaths: number;
  assists: number;
  rotl: number;
  last_hits: number;
  gpm: number;
  xpm: number;
  denies?: number;
  level?: number;
  net_worth?: number;
  game_mode: string;
  lobby_type?: string;
  duration?: number;
  draft_allies: string;
  draft_enemies: string;
  notes: string;
  match_id?: string | null;
  player_slot?: number | null;
  source: string;
}

/** Fresh (live) match row rendered on the dashboard and /games. */
export interface FreshMatch {
  match_id: string;
  hero: string;
  K: number;
  D: number;
  A: number;
  result: string;
  duration: string;
  side: string;
  game_mode: string;
  date: string;
  time_ago: string;
  hero_id?: number | null;
}

export interface HeroRow {
  hero: string;
  games: number;
  wins: number;
  losses: number;
  win_rate: number;
  avg_kd: number;
  avg_gpm: number;
  avg_xpm: number;
  avg_lh: number;
  avg_dpm: number;
  avg_tower_damage: number;
}

export interface GlobalStats {
  total_games: number;
  total_wins: number;
  total_losses: number;
  win_rate: number;
  avg_kd: number;
  avg_kda: number;
  avg_gpm: number;
  avg_xpm: number;
  avg_lh: number;
  avg_deaths: number;
  by_hero: HeroRow[];
}

export interface HeroStats {
  hero: string;
  games: number;
  wins?: number;
  losses?: number;
  win_rate?: number;
  avg_kd?: number;
  avg_rotl?: number;
  avg_gpm?: number;
  avg_xpm?: number;
  avg_last_hits?: number;
  avg_deaths?: number;
  max_deaths_in_game?: number;
  game_list?: Game[];
}

export interface HeroFactorReport {
  hero: string;
  enough_games: boolean;
  games: number;
  wins?: number;
  losses?: number;
  win_rate?: number;
  note?: string;
  factors?: Record<string, number>;
  top_win_allies?: Array<[string, number]>;
  top_loss_allies?: Array<[string, number]>;
}

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  DOTA_ACCOUNT_ID?: string;
  DOTA_STEAM_ID64?: string;
  DOTA_MAX_MATCHES?: string;
  DOTA_UPDATE_INTERVAL?: string;
  DOTA_MASTER_SECRET?: string;
  SYNC_TOKEN?: string;
  STRATZ_API_KEY?: string;
  /** Необязательная метка сборки (показывается в /healthz). */
  BUILD?: string;
  OPENDOTA_API_KEY?: string;
}
