/**
 * Read-only reference data (heroes, items, counters, Dark Carnival snapshot).
 *
 * The Flask app read these from data/*.json on disk. On Workers there is no
 * writable disk, so scripts/build-assets.mjs publishes them as static assets
 * and this module fetches and caches them per isolate.
 */
import type { Env } from "./types";

export interface HeroInfo {
  id: number;
  name: string;
  localized_name: string;
  slug: string;
  primary_attr: string;
  attack_type: string;
  roles: string[];
}

interface HeroBundle {
  heroes: HeroInfo[];
  by_id: Record<string, HeroInfo>;
  by_name: Record<string, HeroInfo>;
  portraits: string[];
}

const cache = new Map<string, unknown>();

async function assetJson<T>(env: Env, path: string, origin: string): Promise<T | null> {
  if (cache.has(path)) return cache.get(path) as T;
  try {
    const response = await env.ASSETS.fetch(new Request(new URL(path, origin).toString()));
    if (!response.ok) {
      cache.set(path, null);
      return null;
    }
    const value = (await response.json()) as T;
    cache.set(path, value);
    return value;
  } catch {
    cache.set(path, null);
    return null;
  }
}

export async function heroBundle(env: Env, origin: string): Promise<HeroBundle | null> {
  return assetJson<HeroBundle>(env, "/data/heroes.json", origin);
}

/** Slug for a portrait URL (template_utils.hero_slug). */
export function slugFromName(name: string, bundle: HeroBundle | null): string {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return "unknown";
  const info = bundle?.by_name?.[trimmed.toLowerCase()];
  if (info?.slug) return info.slug;
  return trimmed
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^\w_]/g, "");
}

/** Local portrait when bundled, otherwise the OpenDota CDN (hero_img_url). */
export function heroImgUrl(name: string, bundle: HeroBundle | null): string {
  const slug = slugFromName(name, bundle);
  const portraits = bundle?.portraits ?? [];
  if (portraits.includes(slug)) return `/static/heroes/${slug}.png`;
  return `https://cdn.opendota.com/heroes/${slug}.png`;
}

export function heroNameById(heroId: unknown, bundle: HeroBundle | null): string {
  const info = bundle?.by_id?.[String(heroId)];
  if (info) return info.localized_name;
  return heroId == null || heroId === "" ? "" : `Hero ${heroId}`;
}

export function heroMeta(hero: string, bundle: HeroBundle | null): { attr: string; roles: string[] } {
  const info = bundle?.by_name?.[String(hero).trim().toLowerCase()];
  return { attr: info?.primary_attr ?? "all", roles: info?.roles ?? [] };
}

/** Validate a hero against the OpenDota catalog (app.py:validate_hero_name). */
export function isKnownHero(hero: string, bundle: HeroBundle | null): boolean {
  const trimmed = String(hero ?? "").trim();
  if (!trimmed) return false;
  return Boolean(bundle?.by_name?.[trimmed.toLowerCase()]);
}

export interface ItemsBundle {
  names: Record<string, string>;
  icons: string[];
}

export async function itemsBundle(env: Env, origin: string): Promise<ItemsBundle> {
  const bundle = await assetJson<ItemsBundle>(env, "/data/items.json", origin);
  return { names: bundle?.names ?? {}, icons: bundle?.icons ?? [] };
}

/**
 * Item icon URL: local numeric texture when bundled, otherwise the Steam CDN
 * slug (analysis/icons.item_img_url).
 */
export function itemIconUrl(itemId: unknown, items: ItemsBundle): string {
  const id = Math.trunc(Number(itemId));
  if (!Number.isFinite(id) || id <= 0) return "/static/items/item_placeholder.svg";
  if (items.icons.includes(String(id))) return `/static/items/${id}.png`;
  const slug = items.names[String(id)];
  if (slug) {
    return `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items/${slug}.png`;
  }
  return "/static/items/item_placeholder.svg";
}

export interface CounterEntry {
  counters?: string[];
  note?: string;
}

export async function countersBundle(env: Env, origin: string): Promise<Record<string, CounterEntry | string[]>> {
  return (await assetJson<Record<string, CounterEntry | string[]>>(env, "/data/hero_counters.json", origin)) ?? {};
}

export function counterHeroes(
  hero: string,
  counters: Record<string, CounterEntry | string[]>,
): string[] {
  const entry = counters[hero];
  if (!entry) return [];
  if (Array.isArray(entry)) return entry;
  return entry.counters ?? [];
}

export function counterNote(hero: string, counters: Record<string, CounterEntry | string[]>): string {
  const entry = counters[hero];
  if (!entry || Array.isArray(entry)) return "";
  return entry.note ?? "";
}

export async function darkCarnivalData(env: Env, origin: string): Promise<unknown> {
  return assetJson<unknown>(env, "/data/dark_carnival.json", origin);
}

/** Test hook: clears the per-isolate asset cache. */
export function clearRefDataCache(): void {
  cache.clear();
}
