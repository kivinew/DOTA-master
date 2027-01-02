#!/usr/bin/env node
/**
 * Seed D1 with the existing games/games.json history.
 *
 * Usage:
 *   node scripts/seed.mjs --local                 # local dev database
 *   node scripts/seed.mjs --remote                # production D1
 *   node scripts/seed.mjs --local --json path.json
 *   node scripts/seed.mjs --sql-only              # write .wrangler/seed.sql only
 *
 * Records keep the schema documented in AGENTS.md rule 4, so a dump made by
 * `python main.py report` / the Flask app imports without transformation.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cfRoot = path.resolve(here, "..");
const repoRoot = path.resolve(cfRoot, "..");

const argv = process.argv.slice(2);
const target = argv.includes("--remote") ? "remote" : "local";
const sqlOnly = argv.includes("--sql-only");
const jsonFlag = argv.indexOf("--json");
const sourcePath =
  jsonFlag !== -1 && argv[jsonFlag + 1]
    ? path.resolve(argv[jsonFlag + 1])
    : path.join(repoRoot, "games", "games.json");

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const text = (value) => (value == null ? "" : String(value));
const sqlString = (value) => `'${text(value).replace(/'/g, "''")}'`;
const sqlNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : "0";
};

/** Same normalization the Flask pages applied (app.py:_normalize_game_record). */
function normalize(record) {
  if (!record || typeof record !== "object") return null;
  const hero = text(record.hero || record.localized_name || "Unknown hero").trim();
  const rawResult = text(record.result).trim().toLowerCase();
  const result = ["win", "won", "victory"].includes(rawResult) ? "win" : rawResult ? "loss" : "";
  const matchId = record.match_id == null || record.match_id === "" ? null : String(record.match_id);
  return {
    date: text(record.date).slice(0, 10),
    date_full: text(record.date_full || record.date),
    hero,
    hero_id: record.hero_id == null ? null : num(record.hero_id),
    role: text(record.role).toLowerCase(),
    result,
    kills: num(record.kills ?? record.K),
    deaths: num(record.deaths ?? record.D),
    assists: num(record.assists ?? record.A),
    rotl: num(record.rotl ?? record.RoTL),
    last_hits: num(record.last_hits ?? record.lh),
    gpm: num(record.gpm ?? record.GPM),
    xpm: num(record.xpm ?? record.XPM),
    denies: num(record.denies),
    level: num(record.level),
    net_worth: num(record.net_worth),
    game_mode: text(record.game_mode_id ?? record.game_mode),
    lobby_type: text(record.lobby_type),
    duration: num(record.duration),
    draft_allies: text(record.draft_allies),
    draft_enemies: text(record.draft_enemies),
    notes: text(record.notes),
    match_id: matchId && matchId !== "0" ? matchId : null,
    player_slot: record.player_slot == null ? null : num(record.player_slot),
    source: text(record.source),
  };
}

async function main() {
  let raw = [];
  try {
    raw = JSON.parse(await fs.readFile(sourcePath, "utf8"));
    if (!Array.isArray(raw)) throw new Error("games file must contain a JSON array");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.warn(`No games file at ${sourcePath} — starting with an empty database.`);
      console.warn("The cron sync will fill it once the Worker is deployed.");
    } else {
      throw error;
    }
  }

  const seenIds = new Set();
  const seenKeys = new Set();
  const rows = [];
  for (const record of raw) {
    const game = normalize(record);
    if (!game) continue;
    const key = `${game.date}|${game.hero.toLowerCase()}|${game.kills}|${game.deaths}`;
    if (game.match_id) {
      if (seenIds.has(game.match_id)) continue;
      seenIds.add(game.match_id);
    } else if (seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    rows.push(game);
  }

  const lines = [];
  for (const r of rows) {
    lines.push(
      "INSERT OR IGNORE INTO games (date,date_full,hero,hero_id,role,result,kills,deaths,assists,rotl,last_hits,gpm,xpm,denies,level,net_worth,game_mode,lobby_type,duration,draft_allies,draft_enemies,notes,match_id,player_slot,source) VALUES (" +
        [
          sqlString(r.date),
          sqlString(r.date_full),
          sqlString(r.hero),
          r.hero_id == null ? "NULL" : sqlNumber(r.hero_id),
          sqlString(r.role),
          sqlString(r.result),
          sqlNumber(r.kills),
          sqlNumber(r.deaths),
          sqlNumber(r.assists),
          sqlNumber(r.rotl),
          sqlNumber(r.last_hits),
          sqlNumber(r.gpm),
          sqlNumber(r.xpm),
          sqlNumber(r.denies),
          sqlNumber(r.level),
          sqlNumber(r.net_worth),
          sqlString(r.game_mode),
          sqlString(r.lobby_type),
          sqlNumber(r.duration),
          sqlString(r.draft_allies),
          sqlString(r.draft_enemies),
          sqlString(r.notes),
          r.match_id == null ? "NULL" : sqlString(r.match_id),
          r.player_slot == null ? "NULL" : sqlNumber(r.player_slot),
          sqlString(r.source),
        ].join(",") +
        ");",
    );
  }

  const sqlFile = path.join(cfRoot, ".wrangler", "seed.sql");
  await fs.mkdir(path.dirname(sqlFile), { recursive: true });
  await fs.writeFile(sqlFile, lines.join("\n") + "\n", "utf8");
  console.log(`Prepared ${rows.length} rows -> ${sqlFile}`);

  if (sqlOnly) return;
  if (!rows.length) {
    console.log("Nothing to import; skipping D1 execute.");
    return;
  }

  const result = spawnSync(
    "npx",
    ["wrangler", "d1", "execute", "dota-master", `--${target}`, `--file=${sqlFile}`, "-y"],
    { cwd: cfRoot, stdio: "inherit" },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
