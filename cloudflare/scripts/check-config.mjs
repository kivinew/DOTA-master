#!/usr/bin/env node
/**
 * Sanity check for wrangler.jsonc before deploying.
 *
 * Catches the mistakes that cost the most time:
 *   * placeholder database_id ("0000…") left in place;
 *   * a D1 block whose binding is not `DB` (the Worker reads env.DB);
 *   * duplicated D1 blocks / two blocks for the same database;
 *   * missing migrations_dir, missing vars, missing public/ build.
 *
 * Usage: node scripts/check-config.mjs [path/to/wrangler.jsonc]
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cfRoot = path.resolve(here, "..");
const configPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(cfRoot, "wrangler.jsonc");

/** Strip // and /* *​/ comments plus trailing commas (JSONC → JSON). */
function parseJsonc(text) {
  let out = "";
  let inString = false;
  let inLine = false;
  let inBlock = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (inLine) {
      if (char === "\n") {
        inLine = false;
        out += char;
      }
      continue;
    }
    if (inBlock) {
      if (char === "*" && next === "/") {
        inBlock = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      out += char;
      if (char === "\\") {
        out += text[i + 1] ?? "";
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      inLine = true;
      i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlock = true;
      i += 1;
      continue;
    }
    out += char;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER_IDS = new Set(["00000000-0000-0000-0000-000000000000"]);

const errors = [];
const warnings = [];
const ok = [];

async function main() {
  let config;
  try {
    config = parseJsonc(await fs.readFile(configPath, "utf8"));
  } catch (error) {
    console.error(`❌ Не удалось прочитать ${configPath}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Проверяю ${path.relative(process.cwd(), configPath) || configPath}\n`);

  /* D1 bindings */
  const databases = Array.isArray(config.d1_databases) ? config.d1_databases : [];
  if (!databases.length) {
    errors.push("Нет блока d1_databases — Worker не получит базу. Добавьте базу через `npx wrangler d1 create dota-master`.");
  }

  const db = databases.find((entry) => entry?.binding === "DB");
  if (!db) {
    const names = databases.map((entry) => `"${entry?.binding}"`).join(", ") || "(пусто)";
    errors.push(
      `Нет биндинга "DB" (сейчас: ${names}). Код обращается к базе как env.DB, ` +
        `поэтому биндинг должен называться именно DB — переименуйте, а не дублируйте блок.`,
    );
  }

  if (databases.length > 1) {
    const names = databases.map((entry) => `${entry?.binding} → ${entry?.database_name}`).join("; ");
    warnings.push(
      `Блоков d1_databases: ${databases.length} (${names}). Нужен ровно один — с binding "DB". ` +
        `Лишние блоки удалите: они не используются кодом и мешают ` +
        `\`wrangler d1 migrations apply\` выбрать, откуда брать migrations_dir.`,
    );
  }

  if (db) {
    const id = String(db.database_id ?? "");
    if (!id || PLACEHOLDER_IDS.has(id)) {
      errors.push(
        `database_id всё ещё заглушка (${id || "пусто"}). Скопируйте id из вывода ` +
          `\`npx wrangler d1 create dota-master\` (или из панели Cloudflare → D1).`,
      );
    } else if (!UUID_RE.test(id)) {
      errors.push(`database_id не похож на UUID: "${id}".`);
    } else {
      ok.push(`D1: binding DB → ${db.database_name} (${id})`);
    }

    if (db.migrations_dir !== "migrations") {
      warnings.push(
        `migrations_dir = ${JSON.stringify(db.migrations_dir ?? null)}; ожидается "migrations" ` +
          `(иначе \`npm run db:migrate:remote\` не найдёт схему).`,
      );
    } else {
      ok.push("D1: migrations_dir = migrations");
    }
  }

  /* worker basics */
  if (!config.main) errors.push("Нет поля main — Wrangler не знает точку входа.");
  if (!config.assets?.directory) warnings.push("Нет assets.directory — статика (CSS/портреты) не будет отдаваться.");
  if (!config.triggers?.crons?.length) warnings.push("Нет triggers.crons — автообновление матчей не запустится.");
  if (!config.vars?.DOTA_ACCOUNT_ID) warnings.push("Нет vars.DOTA_ACCOUNT_ID — возьмётся дефолт 41099157.");
  if (config.vars?.DOTA_ACCOUNT_ID) ok.push(`vars: account_id=${config.vars.DOTA_ACCOUNT_ID}`);

  /* built assets */
  try {
    await fs.access(path.join(cfRoot, "public", "static"));
    ok.push("public/ собран (статика на месте)");
  } catch {
    warnings.push("Нет public/ — выполните `npm run build:assets` перед `npm run deploy` (deploy делает это сам).");
  }

  /* database name consistency */
  const names = new Set(databases.map((entry) => entry?.database_name).filter(Boolean));
  if (names.size > 1) {
    warnings.push(`Разные database_name в блоках: ${[...names].join(", ")} — migrations.py применит только одну.`);
  }

  for (const line of ok) console.log(`  ✅ ${line}`);
  for (const line of warnings) console.log(`  ⚠️  ${line}`);
  for (const line of errors) console.log(`  ❌ ${line}`);

  console.log("");
  if (errors.length) {
    console.log(`Итог: ${errors.length} ошибка(и) — деплой не пройдёт, исправьте wrangler.jsonc.`);
    console.log("\nПравильный блок (замените id на свой, лишние блоки удалите):\n");
    console.log(`  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "dota-master",
      "database_id": "<ваш-id-из-wrangler-d1-create>",
      "migrations_dir": "migrations"
    }
  ],`);
    process.exit(1);
  }

  console.log(
    warnings.length
      ? `Итог: конфиг рабочий, но есть ${warnings.length} предупреждение(ий).`
      : "Итог: конфиг в порядке, можно деплоить.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
