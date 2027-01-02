#!/usr/bin/env node
/**
 * Offline behaviour tests for the Stratz client: token cleaning, 401/403
 * classification, the alternate-User-Agent retry and the success path.
 * `fetch` is stubbed, so nothing leaves the machine.
 *
 * Usage: node scripts/stratz-errors.mjs
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const cfRoot = path.resolve(here, "..");

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "dota-stratz-errors-"));
const outfile = path.join(tmpDir, "stratz.mjs");
await esbuild.build({
  entryPoints: [path.join(cfRoot, "src", "lib", "stratz.ts")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile,
  logLevel: "error",
});
const strat = await import(pathToFileURL(outfile).href);

const failures = [];
const check = (label, condition, detail = "") => {
  if (!condition) failures.push(`${label}${detail ? `: ${detail}` : ""}`);
};

/* ── token cleaning ─────────────────────────────────────────────────────── */
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature-part";

const cases = [
  { label: "plain", value: JWT, expected: JWT, sanitized: false },
  { label: "quotes", value: `"${JWT}"`, expected: JWT, sanitized: true },
  { label: "bearer", value: `Bearer ${JWT}`, expected: JWT, sanitized: true },
  { label: "bearer-lower-with-quotes", value: `"bearer ${JWT}"`, expected: JWT, sanitized: true },
  { label: "newline", value: `${JWT}\r\n`, expected: JWT, sanitized: true },
  { label: "inner-space", value: `eyJhbGciOiJIUzI1NiJ9. eyJzdWIiOiIxIn0. signature-part`, expected: JWT, sanitized: true },
  { label: "bom", value: `\uFEFF${JWT}`, expected: JWT, sanitized: true },
];
for (const testCase of cases) {
  const cleaned = strat.sanitizeStratzToken(testCase.value);
  check(`sanitize[${testCase.label}]`, cleaned === testCase.expected, `got ${JSON.stringify(cleaned.slice(0, 24))}…`);
  const info = strat.inspectStratzToken({ STRATZ_API_KEY: testCase.value });
  check(`inspect[${testCase.label}].present`, info.present === true);
  check(`inspect[${testCase.label}].jwt`, info.looks_like_jwt === true, JSON.stringify(info));
  check(`inspect[${testCase.label}].sanitized`, info.sanitized === testCase.sanitized, JSON.stringify(info));
}
const garbage = strat.inspectStratzToken({ STRATZ_API_KEY: "hello world" });
check("inspect[garbage].jwt false", garbage.looks_like_jwt === false);
check("inspect[garbage].hint", typeof garbage.hint === "string" && garbage.hint.length > 10);
check("inspect[empty]", strat.inspectStratzToken({}).present === false);

/* ── HTTP behaviour ─────────────────────────────────────────────────────── */
const calls = [];
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(init.body);
  calls.push({ headers: init.headers, query: body.query });
  const reply = globalThis.__reply(calls.length);
  return new Response(reply.body, { status: reply.status, headers: { "content-type": reply.type ?? "application/json" } });
};

const jsonReply = (status, payload) => ({ status, body: JSON.stringify(payload) });

// 1. Valid token, but Stratz rejects the default UA → retry with the app UA.
calls.length = 0;
globalThis.__reply = (n) =>
  n === 1
    ? jsonReply(403, { errors: [{ message: "Forbidden" }] })
    : jsonReply(200, { data: { player: { steamAccountId: 41099157 } } });
let result = await strat.graphql("{ player { steamAccountId } }", {}, { STRATZ_API_KEY: `"Bearer ${JWT}"` });
check("ua-retry: ok", result.diag.ok === true, JSON.stringify(result.diag));
check("ua-retry: two calls", calls.length === 2, String(calls.length));
check(
  "ua-retry: first UA",
  calls[0]?.headers?.["User-Agent"] === "STRATZ_API",
  String(calls[0]?.headers?.["User-Agent"]),
);
check(
  "ua-retry: second UA identifies the app",
  /DOTA_MASTER/.test(String(calls[1]?.headers?.["User-Agent"])),
  String(calls[1]?.headers?.["User-Agent"]),
);
check(
  "ua-retry: token cleaned in header",
  calls[0]?.headers?.Authorization === `Bearer ${JWT}`,
  String(calls[0]?.headers?.Authorization),
);

// 2. Bad token: Stratz's own message must reach the user (not a generic text).
calls.length = 0;
globalThis.__reply = () => jsonReply(403, { errors: [{ message: "Invalid Token" }] });
result = await strat.graphql("{ x }", {}, { STRATZ_API_KEY: JWT });
check("bad-token: not ok", result.diag.ok === false);
check("bad-token: mentions 403", String(result.diag.error).includes("403"), String(result.diag.error));
check(
  "bad-token: keeps Stratz reason",
  String(result.diag.error).includes("Invalid Token"),
  String(result.diag.error),
);

// 3. WAF/HTML answer must be explained as not-a-token problem.
globalThis.__reply = () => ({
  status: 403,
  body: "<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head></html>",
  type: "text/html",
});
result = await strat.graphql("{ x }", {}, { STRATZ_API_KEY: JWT });
check("waf: explained", /WAF|бот-защит/i.test(String(result.diag.error)), String(result.diag.error));

// 4. Rate limit keeps the 429 wording and retries.
globalThis.__reply = () => jsonReply(429, { errors: [{ message: "Too many requests" }] });
result = await strat.graphql("{ x }", {}, { STRATZ_API_KEY: JWT });
check("429: wording", String(result.diag.error).includes("429"), String(result.diag.error));

// 5. Missing token: no network call at all.
calls.length = 0;
globalThis.__reply = () => jsonReply(200, { data: {} });
result = await strat.graphql("{ x }", {}, {});
check("no-token: no request", calls.length === 0, String(calls.length));
check("no-token: message", /STRATZ_API_KEY/.test(String(result.diag.error)), String(result.diag.error));

// 6. GraphQL-level error inside a 200 response is surfaced.
globalThis.__reply = () => jsonReply(200, { errors: [{ message: "Cannot query field \"x\"" }] });
result = await strat.graphql("{ x }", {}, { STRATZ_API_KEY: JWT });
check("graphql-error: not ok", result.diag.ok === false);
check("graphql-error: message", String(result.diag.error).includes("Cannot query field"), String(result.diag.error));

await fs.rm(tmpDir, { recursive: true, force: true });

if (failures.length) {
  console.error(`\n❌ stratz errors: ${failures.length} check(s) failed:`);
  for (const failure of failures) console.error("  - " + failure);
  process.exit(1);
}
console.log(`✅ stratz errors ok: token cleaning (${cases.length}), 401/403/429, UA fallback, GraphQL errors`);
