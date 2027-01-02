#!/usr/bin/env node
/**
 * Build the static asset bundle that Cloudflare serves from the edge.
 *
 * Cloudflare Workers map the assets directory onto "/", while the Flask app
 * served "../static" on "/static" and read "../data/*.json" from disk. This
 * script copies both trees into ./public and generates the compact lookup
 * files the Worker needs at runtime (hero catalog, portrait manifest).
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", ".."); // repository root
const out = path.resolve(here, "..", "public");

const readJson = async (p) => JSON.parse(await fs.readFile(p, "utf8"));

async function copyDir(from, to) {
  await fs.mkdir(to, { recursive: true });
  const entries = await fs.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(src, dst);
    else if (entry.isFile()) await fs.copyFile(src, dst);
  }
}

/** npc_dota_hero_queenofpain -> queenofpain (same slugs as HERO_SLUG_MAP). */
function slugFromInternalName(name) {
  return String(name || "")
    .replace(/^npc_dota_hero_/, "")
    .toLowerCase();
}

async function main() {
  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(out, { recursive: true });

  // 1. CSS / JS / portraits / item icons.
  await copyDir(path.join(root, "static"), path.join(out, "static"));

  // 2. Which portraits are bundled locally? The rest fall back to the CDN,
  //    exactly like analysis/template_utils.hero_img_url did.
  const portraitDir = path.join(root, "static", "heroes");
  const portraits = new Set();
  for (const file of await fs.readdir(portraitDir)) {
    if (/\.(png|webp|jpg)$/i.test(file)) portraits.add(file.replace(/\.[^.]+$/, ""));
  }

  // 3. Hero catalog: id -> name/slug/attr/roles (from data/heroes_cache.json).
  const catalog = await readJson(path.join(root, "data", "heroes_cache.json"));
  const heroes = catalog
    .filter((h) => h && h.localized_name)
    .map((h) => ({
      id: h.id,
      name: h.name,
      localized_name: h.localized_name,
      slug: slugFromInternalName(h.name) || h.localized_name.toLowerCase().replace(/\s+/g, "_"),
      primary_attr: h.primary_attr || "all",
      attack_type: h.attack_type || "",
      roles: Array.isArray(h.roles) ? h.roles : [],
    }));

  const byId = {};
  const byName = {};
  for (const hero of heroes) {
    byId[String(hero.id)] = hero;
    byName[hero.localized_name.toLowerCase()] = hero;
  }

  await fs.mkdir(path.join(out, "data"), { recursive: true });
  await fs.writeFile(
    path.join(out, "data", "heroes.json"),
    JSON.stringify({ heroes, by_id: byId, by_name: byName, portraits: [...portraits].sort() }),
    "utf8",
  );

  // 4. Item lookups used by hero/match pages: id -> slug plus the list of
  //    locally bundled numeric textures (static/items/<id>.png).
  const items = await readJson(path.join(root, "data", "items_cache.json"));
  const itemIcons = [];
  for (const file of await fs.readdir(path.join(root, "static", "items"))) {
    if (/^\d+\.png$/.test(file)) itemIcons.push(file.replace(".png", ""));
  }
  await fs.writeFile(
    path.join(out, "data", "items.json"),
    JSON.stringify({ names: items, icons: itemIcons.sort() }),
    "utf8",
  );

  await fs.copyFile(
    path.join(root, "data", "hero_counters.json"),
    path.join(out, "data", "hero_counters.json"),
  );

  // 5. Dark Carnival reference snapshot (served by /api/dark-carnival/data).
  //    The Python loader merges the community statistics and resolves icons;
  //    reuse it when Python is available, otherwise ship the raw dataset.
  const pythonMerged = path.join(out, "data", "dark_carnival.json");
  const python = spawnSync(
    "python3",
    [
      "-c",
      [
        "import json,sys",
        "sys.path.insert(0, sys.argv[1])",
        "from analysis.dark_carnival_database import load_database",
        "json.dump(load_database(), open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)",
      ].join("; "),
      root,
      pythonMerged,
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (python.status !== 0) {
    console.warn("Python merge unavailable, copying raw Dark Carnival dataset");
    await fs.copyFile(path.join(root, "data", "dark_carnival_database.json"), pythonMerged);
  }

  const stats = {
    heroes: heroes.length,
    portraits: portraits.size,
    items: Object.keys(items).length,
  };
  console.log(`public/ built: ${stats.heroes} heroes, ${stats.portraits} local portraits, ${stats.items} items`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
