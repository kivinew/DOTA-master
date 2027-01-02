#!/usr/bin/env node
/**
 * Smoke test for a running deployment (or `wrangler dev`).
 *
 * Usage: node scripts/smoke.mjs [baseUrl]
 *   baseUrl defaults to http://127.0.0.1:8787
 */
const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");

const checks = [
  { path: "/healthz", status: 200, json: true },
  { path: "/api", status: 200 },
  { path: "/", status: 200 },
  { path: "/games", status: 200 },
  { path: "/errors", status: 200 },
  { path: "/macro", status: 200 },
  { path: "/heroes", status: 200 },
  { path: "/dark-carnival", status: 200 },
  { path: "/api/stats", status: 200, json: true },
  { path: "/api/games?per_page=5", status: 200, json: true },
  { path: "/api/errors", status: 200, json: true },
  { path: "/api/fresh_matches", status: 200, json: true },
  { path: "/api/macro?limit=10", status: 200, json: true },
  { path: "/api/dark-carnival/data", status: 200, json: true },
  { path: "/api/fetch-source", status: 200, json: true },
  { path: "/api/auto-update/status", status: 200, json: true },
  { path: "/api/games/NotAHero", status: 400, json: true },
  { path: "/does-not-exist", status: 404 },
  { path: "/static/css/dota.css", status: 200 },
  { path: "/static/js/fetch-source.js", status: 200 },
  { path: "/data/heroes.json", status: 200 },
];

let failed = 0;
for (const check of checks) {
  try {
    const response = await fetch(base + check.path, { redirect: "manual" });
    const okStatus = response.status === check.status;
    let okBody = true;
    if (okStatus && check.json) {
      const body = await response.json();
      okBody = body !== null && typeof body === "object" && !("undefined" in body);
    }
    if (okStatus && okBody) {
      console.log(`✅ ${response.status} ${check.path}`);
    } else {
      failed += 1;
      console.log(`❌ ${response.status} (expected ${check.status}) ${check.path}`);
    }
  } catch (error) {
    failed += 1;
    console.log(`❌ ${check.path} — ${error.message}`);
  }
}

if (failed) {
  console.error(`\n${failed} check(s) failed against ${base}`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} checks passed against ${base}`);
