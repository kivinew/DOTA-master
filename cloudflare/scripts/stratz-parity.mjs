#!/usr/bin/env node
/**
 * Parity check for the Stratz port: `normalizeStratzMatch` (Workers) must map a
 * raw Stratz GraphQL match to the same record as `normalize_stratz_match`
 * (analysis/stratz_fetcher.py). Runs fully offline on a synthetic payload.
 *
 * Usage: node scripts/stratz-parity.mjs
 *
 * Known, intentional differences (asserted below so they cannot drift silently):
 *   - game_mode / lobby_type: the Worker stores numeric ids so the UI can label
 *     modes, the Python version keeps the raw enum string.
 *   - hero: resolved from the local heroes bundle in the Worker (skipped here).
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

const ACCOUNT_ID = 41099157;

function player(slot, heroId, radiant, victory, ours, extra = {}) {
  return {
    playerSlot: slot,
    heroId,
    isRadiant: radiant,
    isVictory: victory,
    steamAccountId: ours ? ACCOUNT_ID : 100000000 + slot,
    kills: 3 + slot,
    deaths: slot,
    assists: 7 + slot,
    numLastHits: 120 + slot * 7,
    numDenies: slot,
    goldPerMinute: 400 + slot * 11,
    experiencePerMinute: 500 + slot * 13,
    level: 18 + (slot % 5),
    networth: 12000 + slot * 500,
    ...extra,
  };
}

const fixture = [
  {
    id: 8800000001,
    startDateTime: "2027-01-02T04:05:06.000Z",
    durationSeconds: 2314,
    gameMode: "ALL_PICK",
    lobbyType: "RANKED",
    didRadiantWin: true,
    players: [
      player(0, 1, true, true, true), // our account, radiant, won
      player(1, 2, true, true, false),
      player(2, 3, false, false, false),
    ],
  },
  {
    id: 8800000002,
    // unix timestamp form: 2027-01-01T00:00:00Z
    startDateTime: 1798761600,
    durationSeconds: 3600,
    gameMode: "TURBO",
    lobbyType: "NORMAL",
    didRadiantWin: false,
    players: [
      player(0, 1, true, false, false),
      player(5, 4, false, true, true), // our account, dire, won
      player(6, 5, false, true, false),
    ],
  },
  {
    // account missing from the roster: Python falls back to the first radiant.
    id: 8800000003,
    startDateTime: "2026-12-31T20:15:00.000Z",
    durationSeconds: 1800,
    gameMode: "1",
    lobbyType: "12",
    didRadiantWin: false,
    players: [
      player(0, 6, true, false, false),
      player(1, 7, false, true, false),
    ],
  },
];

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "dota-stratz-parity-"));
const bundlePath = path.join(tmpDir, "stratz.mjs");
await esbuild.build({
  entryPoints: [path.join(cfRoot, "src", "lib", "stratz.ts")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: bundlePath,
  logLevel: "error",
  // D1Database / KV types are type-only; runtime deps are just fetch + helpers.
  external: ["node:*"],
  define: { "process.env.NODE_ENV": '"test"' },
});
const js = await import(pathToFileURL(bundlePath).href);

const pyScript = `
import json, sys
sys.path.insert(0, ${JSON.stringify(repoRoot)})
from analysis.stratz_fetcher import normalize_stratz_match
fixture = json.loads(sys.stdin.read())
out = []
for match in fixture:
    record = normalize_stratz_match(match, ${ACCOUNT_ID})
    if record is None:
        out.append(None)
    else:
        out.append({k: record.get(k) for k in sorted(record)})
print(json.dumps(out, ensure_ascii=False))
`;

const python = spawnSync("python3", ["-c", pyScript], {
  input: JSON.stringify(fixture),
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
});
if (python.status !== 0) {
  console.error(python.stderr || "python3 failed");
  process.exit(1);
}
const expected = JSON.parse(python.stdout);

const MODE_KEYS = new Set(["game_mode", "lobby_type", "hero"]);
const failures = [];
const normalize = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Math.round(value * 1000) / 1000;
  return value;
};

fixture.forEach((raw, index) => {
  const record = js.normalizeStratzMatch(raw, ACCOUNT_ID, null);
  const label = `match ${raw.id}`;
  if (!record) {
    failures.push(`${label}: worker returned null`);
    return;
  }
  const py = expected[index];
  for (const key of Object.keys(py)) {
    if (MODE_KEYS.has(key)) continue;
    const a = py[key];
    const b = record[key];
    const left = typeof a === "number" || typeof b === "number" ? normalize(a) : a;
    const right = typeof a === "number" || typeof b === "number" ? normalize(b) : b;
    const same =
      typeof left === "number" && typeof right === "number"
        ? Math.abs(left - right) < 0.001
        : String(left ?? "") === String(right ?? "");
    if (!same) failures.push(`${label}.${key}: python=${JSON.stringify(a)} worker=${JSON.stringify(b)}`);
  }
  if (String(record.match_id) !== String(py.match_id)) {
    failures.push(`${label}.match_id: python=${py.match_id} worker=${record.match_id}`);
  }
  if (record.source !== "stratz") failures.push(`${label}.source: ${record.source}`);
});

// Intentional difference: enum strings become numeric ids in the Worker.
const turbo = fixture[1];
const turboRecord = js.normalizeStratzMatch(turbo, ACCOUNT_ID, null);
if (turboRecord.game_mode !== "23") {
  failures.push(`game_mode enum mapping: TURBO -> ${JSON.stringify(turboRecord.game_mode)} (expected "23")`);
}
if (expected[1].game_mode !== "TURBO") {
  failures.push(`python game_mode changed: ${JSON.stringify(expected[1].game_mode)} (expected "TURBO")`);
}

await fs.rm(tmpDir, { recursive: true, force: true });

if (failures.length) {
  console.error(`\n❌ stratz parity: ${failures.length} mismatch(es):`);
  for (const failure of failures.slice(0, 40)) console.error("  - " + failure);
  process.exit(1);
}
console.log(`✅ stratz parity ok: ${fixture.length} matches, ${Object.keys(expected[0]).length} fields`);
