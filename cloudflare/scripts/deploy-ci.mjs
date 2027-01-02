#!/usr/bin/env node
/**
 * Деплой «одной командой» для CI (Cloudflare Workers Builds и GitHub Actions):
 *
 *   1. применить миграции D1 (идемпотентно, wrangler помнит применённые файлы);
 *   2. `wrangler deploy`;
 *   3. проверить живой сайт `verify-remote.mjs` — чтобы красная сборка означала
 *      «сайт действительно сломан», а не только «wrangler не упал».
 *
 * Usage:
 *   node scripts/deploy-ci.mjs [url]           # обычный запуск
 *   DEPLOY_CI_DRY=1 node scripts/deploy-ci.mjs [url]   # пропустить wrangler-шаги
 *
 * Переменные окружения:
 *   WORKER_URL        адрес сайта для проверки (по умолчанию dota-master.kivinew.workers.dev)
 *   SKIP_MIGRATIONS=1 не применять миграции
 *   SKIP_DEPLOY=1     не вызывать `wrangler deploy` (например, деплой уже сделан руками)
 *   SKIP_VERIFY=1     не проверять сайт после деплоя
 *   DEPLOY_CI_DRY=1   ничего не деплоить, только проверка сайта
 */
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cloudflareDir = path.resolve(here, "..");
const repoRoot = path.resolve(cloudflareDir, "..");

const url = (process.argv[2] ?? process.env.WORKER_URL ?? "https://dota-master.kivinew.workers.dev").replace(/\/$/, "");
const dry = process.env.DEPLOY_CI_DRY === "1";

function run(label, command, { optional = false } = {}) {
  console.log(`\n▶ ${label}\n  $ ${command}`);
  if (dry) {
    console.log("  (dry run: команда не выполнена)");
    return true;
  }
  const result = spawnSync(command, {
    cwd: cloudflareDir,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true", CI: "1" },
  });
  if (result.status !== 0) {
    if (optional) {
      console.warn(`  ⚠ шаг «${label}» завершился с кодом ${result.status}, продолжаю`);
      return false;
    }
    console.error(`\n❌ шаг «${label}» провален (код ${result.status}) — деплой остановлен`);
    process.exit(result.status ?? 1);
  }
  console.log(`  ✅ ${label}`);
  return true;
}

function sleep(seconds) {
  spawnSync(process.execPath, ["-e", `setTimeout(() => {}, ${seconds * 1000})`], { stdio: "ignore" });
}

console.log(`Деплой DOTA_MASTER${dry ? " (dry run)" : ""}: ${cloudflareDir}`);
console.log(`Сайт для проверки: ${url}`);

if (process.env.SKIP_MIGRATIONS !== "1") {
  // --force = не спрашивать подтверждение в неинтерактивной среде.
  run("Миграции D1", "npx wrangler d1 migrations apply dota-master --remote --force");
} else {
  console.log("\n↷ миграции пропущены (SKIP_MIGRATIONS=1)");
}

if (process.env.SKIP_DEPLOY !== "1") {
  run("Deploy Worker", "npx wrangler deploy");
} else {
  console.log("\n↷ deploy пропущен (SKIP_DEPLOY=1)");
}

if (process.env.SKIP_VERIFY === "1") {
  console.log("\n↷ проверка сайта пропущена (SKIP_VERIFY=1)");
} else {
  // CDN и cron-подсистема могут отдать старую версию долю секунды после деплоя.
  let ok = false;
  for (let attempt = 1; attempt <= 2 && !ok; attempt += 1) {
    ok = run(`Проверка сайта (попытка ${attempt})`, `node ${path.join("scripts", "verify-remote.mjs")} ${url}`, {
      optional: true,
    });
    if (!ok && attempt === 1) {
      console.log("  … жду 5 секунд и повторяю");
      sleep(5);
    }
  }
  if (!ok) {
    console.error("\n❌ сайт после деплоя не прошёл проверку — сборка помечается как упавшая");
    process.exit(1);
  }
}

console.log(`\n✅ деплой завершён: ${url}`);

// verify-remote.mjs не зависит от cwd, но напомним, откуда запускается деплой.
void repoRoot;
