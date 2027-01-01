#!/usr/bin/env node
/**
 * Parity check: the Worker's TypeScript aggregation must match the Python
 * originals in analysis/stats_engine.py and analysis/hero_strategies.py for the
 * same fixtures. Runs fully offline.
 *
 * Usage: node scripts/parity-test.mjs [games.json]
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const cfRoot = path.resolve(here, "..");
const repoRoot = path.resolve(cfRoot, "..");

const fixtureArg = process.argv[2];
const candidates = [
  fixtureArg,
  path.join(cfRoot, "fixtures", "demo-games.json"),
  path.join(cfRoot, ".wrangler", "sample-games.json"),
  path.join(repoRoot, "games", "games.json"),
].filter(Boolean);

let fixturePath = null;
for (const candidate of candidates) {
  try {
    await fs.access(candidate);
    fixturePath = candidate;
    break;
  } catch {
    /* try next */
  }
}
if (!fixturePath) {
  console.error("No games fixture found. Pass a path: node scripts/parity-test.mjs games.json");
  process.exit(1);
}

const games = JSON.parse(await fs.readFile(fixturePath, "utf8"));
console.log(`fixture: ${fixturePath} (${games.length} rows)`);

// 1. Bundle the TS modules for Node.
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "dota-parity-"));
const bundlePath = path.join(tmpDir, "stats.mjs");
await esbuild.build({
  entryPoints: [path.join(cfRoot, "src", "lib", "stats.ts")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: bundlePath,
  logLevel: "error",
});
const js = await import(pathToFileURL(bundlePath).href);

// 2. Ask Python for the same aggregates.
const pyScript = `
import json, sys
sys.path.insert(0, ${JSON.stringify(repoRoot)})
from analysis.stats_engine import global_stats, detect_errors
from analysis.hero_strategies import analyze_hero_factors
games = json.load(open(${JSON.stringify(fixturePath)}, encoding="utf-8"))
clean = []
for g in games:
    g = dict(g)
    for key in ("kills", "deaths", "assists", "last_hits"):
        g[key] = int(g.get(key) or 0)
    for key in ("rotl", "gpm", "xpm"):
        g[key] = float(g.get(key) or 0)
    g.setdefault("hero", "Unknown hero")
    g.setdefault("result", (g.get("result") or "").lower())
    clean.append(g)
stats = global_stats(clean)
hero = clean[0]["hero"] if clean else "Invoker"
print(json.dumps({
    "stats": stats,
    "errors": [detect_errors(g) for g in clean],
    "hero": hero,
    "factors": analyze_hero_factors(hero),
}, ensure_ascii=False))
`;
const python = spawnSync("python3", ["-c", pyScript], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (python.status !== 0) {
  console.error(python.stderr || "python3 failed");
  process.exit(1);
}
const py = JSON.parse(python.stdout);

// 3. Compare.
const jsStats = js.globalStats(games);
const jsErrors = games.map((game) => js.detectErrors(game));
const heroName = py.hero;
const heroGamesList = games.filter((game) => String(game.hero).toLowerCase() === heroName.toLowerCase());
const jsFactors = js.analyzeHeroFactors(heroName, heroGamesList);

const failures = [];
const close = (a, b) => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.01;
  return JSON.stringify(a) === JSON.stringify(b);
};
const compare = (label, expected, actual) => {
  if (!close(expected, actual)) failures.push(`${label}: python=${JSON.stringify(expected)} worker=${JSON.stringify(actual)}`);
};

for (const key of ["total_games", "total_wins", "total_losses", "win_rate", "avg_kd", "avg_kda", "avg_gpm", "avg_xpm", "avg_lh", "avg_deaths"]) {
  compare(`stats.${key}`, py.stats[key], jsStats[key]);
}

const pyHeroes = py.stats.by_hero ?? [];
compare("by_hero.length", pyHeroes.length, jsStats.by_hero.length);
for (const expected of pyHeroes) {
  const actual = jsStats.by_hero.find((row) => row.hero === expected.hero);
  if (!actual) {
    failures.push(`by_hero missing hero ${expected.hero}`);
    continue;
  }
  for (const key of ["games", "wins", "losses", "win_rate", "avg_kd", "avg_gpm", "avg_xpm", "avg_lh"]) {
    compare(`by_hero[${expected.hero}].${key}`, expected[key], actual[key]);
  }
}

py.errors.forEach((expected, index) => {
  compare(`errors[${index}]`, expected, jsErrors[index]);
});

for (const [key, value] of Object.entries(py.factors.factors ?? {})) {
  compare(`factors.${key}`, value, jsFactors.factors?.[key]);
}

await fs.rm(tmpDir, { recursive: true, force: true });

if (failures.length) {
  console.error(`\n❌ ${failures.length} mismatch(es):`);
  for (const failure of failures.slice(0, 40)) console.error("  - " + failure);
  process.exit(1);
}
console.log(`✅ parity ok: ${pyHeroes.length} heroes, ${games.length} matches, ${py.errors.flat().length} error markers`);
