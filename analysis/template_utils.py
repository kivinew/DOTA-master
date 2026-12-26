# -*- coding: utf-8 -*-
"""Jinja2 globals and filters for DOTA_MASTER templates."""

import os
import re
from typing import Dict

from .icons import item_img_url, ability_img_url, item_name, neutral_item_name, hero_item_name, get_ability_description, ABILITY_SLUG_CACHE, get_hero_description, get_item_description, hero_tooltip, item_tooltip, translate_hero_role, translate_attack_type, translate_primary_attr, translate_item_quality, translate_item_behavior, translate_common_attr, translate_behavior, translate_damage_type, translate_bkb_pierce

from analysis.hero_strategies import (get_counter_heroes, get_primary_counter,
                                       counter_note)


# Hero slug mapping for portrait URLs
HERO_SLUG_MAP: Dict[str, str] = {
    'Abaddon': 'abaddon',
    'Alchemist': 'alchemist',
    'Ancient Apparition': 'ancient_apparition',
    'Anti-Mage': 'antimage',
    'Arc Warden': 'arc_warden',
    'Axe': 'axe',
    'Bane': 'bane',
    'Batrider': 'batrider',
    'Beastmaster': 'beastmaster',
    'Bloodseeker': 'bloodseeker',
    'Bounty Hunter': 'bounty_hunter',
    'Brewmaster': 'brewmaster',
    'Bristleback': 'bristleback',
    'Broodmother': 'broodmother',
    'Centaur Warrunner': 'centaur',
    'Chaos Knight': 'chaos_knight',
    'Chen': 'chen',
    'Clinkz': 'clinkz',
    'Clockwerk': 'rattletrap',
    'Crystal Maiden': 'crystal_maiden',
    'Dark Seer': 'dark_seer',
    'Dark Willow': 'dark_willow',
    'Dawnbreaker': 'dawnbreaker',
    'Dazzle': 'dazzle',
    'Death Prophet': 'death_prophet',
    'Disruptor': 'disruptor',
    'Doom': 'doom_bringer',
    'Dragon Knight': 'dragon_knight',
    'Drow Ranger': 'drow_ranger',
    'Earth Spirit': 'earth_spirit',
    'Earthshaker': 'earthshaker',
    'Elder Titan': 'elder_titan',
    'Ember Spirit': 'ember_spirit',
    'Enchantress': 'enchantress',
    'Enigma': 'enigma',
    'Faceless Void': 'faceless_void',
    'Grimstroke': 'grimstroke',
    'Gyrocopter': 'gyrocopter',
    'Hoodwink': 'hoodwink',
    'Huskar': 'huskar',
    'Invoker': 'invoker',
    'Io': 'wisp',
    'Jakiro': 'jakiro',
    'Juggernaut': 'juggernaut',
    'Keeper of the Light': 'keeper_of_the_light',
    'Keeper Of The Light': 'keeper_of_the_light',
    'Kez': 'kez',
    'Kunkka': 'kunkka',
    'Largo': 'largo',
    'Legion Commander': 'legion_commander',
    'Leshrac': 'leshrac',
    'Lich': 'lich',
    'Lifestealer': 'life_stealer',
    'Lina': 'lina',
    'Lion': 'lion',
    'Lone Druid': 'lone_druid',
    'Luna': 'luna',
    'Lycan': 'lycan',
    'Magnus': 'magnataur',
    'Marci': 'marci',
    'Mars': 'mars',
    'Medusa': 'medusa',
    'Meepo': 'meepo',
    'Mirana': 'mirana',
    'Monkey King': 'monkey_king',
    'Morphling': 'morphling',
    'Muerta': 'muerta',
    'Naga Siren': 'naga_siren',
    "Nature's Prophet": 'furion',
    'Necrophos': 'necrolyte',
    'Night Stalker': 'night_stalker',
    'Nyx Assassin': 'nyx_assassin',
    'Ogre Magi': 'ogre_magi',
    'Omniknight': 'omniknight',
    'Oracle': 'oracle',
    'Outworld Destroyer': 'obsidian_destroyer',
    'Outworld Devourer': 'obsidian_destroyer',
    'Pangolier': 'pangolier',
    'Phantom Assassin': 'phantom_assassin',
    'Phantom Lancer': 'phantom_lancer',
    'Phoenix': 'phoenix',
    'Primal Beast': 'primal_beast',
    'Puck': 'puck',
    'Pudge': 'pudge',
    'Pugna': 'pugna',
    'Queen of Pain': 'queenofpain',
    'Razor': 'razor',
    'Riki': 'riki',
    'Ringmaster': 'ringmaster',
    'Rubick': 'rubick',
    'Sand King': 'sand_king',
    'Shadow Demon': 'shadow_demon',
    'Shadow Fiend': 'nevermore',
    'Shadow Shaman': 'shadow_shaman',
    'Silencer': 'silencer',
    'Skywrath Mage': 'skywrath_mage',
    'Slardar': 'slardar',
    'Slark': 'slark',
    'Snapfire': 'snapfire',
    'Sniper': 'sniper',
    'Spectre': 'spectre',
    'Spirit Breaker': 'spirit_breaker',
    'Storm Spirit': 'storm_spirit',
    'Sven': 'sven',
    'Techies': 'techies',
    'Templar Assassin': 'templar_assassin',
    'Terrorblade': 'terrorblade',
    'Tidehunter': 'tidehunter',
    'Timbersaw': 'shredder',
    'Tinker': 'tinker',
    'Tiny': 'tiny',
    'Treant Protector': 'treant',
    'Troll Warlord': 'troll_warlord',
    'Tusk': 'tusk',
    'Underlord': 'abyssal_underlord',
    'Undying': 'undying',
    'Ursa': 'ursa',
    'Vengeful Spirit': 'vengefulspirit',
    'Venomancer': 'venomancer',
    'Viper': 'viper',
    'Visage': 'visage',
    'Void Spirit': 'void_spirit',
    'Warlock': 'warlock',
    'Weaver': 'weaver',
    'Windranger': 'windrunner',
    'Winter Wyvern': 'winter_wyvern',
    'Witch Doctor': 'witch_doctor',
    'Wraith King': 'skeleton_king',
    'Zeus': 'zuus',
}


GAME_MODES = {
    1: "All Pick",
    2: "Режим капитанов",
    3: "Random Draft",
    4: "Single Draft",
    5: "All Random",
    6: "Intro",
    7: "Diretide",
    8: "Обратный режим капитанов",
    9: "Greeviling",
    10: "Tutorial",
    11: "Mid Only",
    12: "Least Played",
    13: "Limited Heroes",
    14: "Compendium",
    15: "Custom",
    16: "Captains Draft",
    17: "Balanced Draft",
    18: "Ability Draft",
    19: "Ивент",
    20: "All Random Deathmatch",
    21: "1v1 Mid",
    22: "All Draft",
    23: "Turbo",
    24: "Mutation",
}


def hero_slug(hero_name: str) -> str:
    """Convert hero name to slug for portrait URL."""
    if not hero_name:
        return 'unknown'
    name = hero_name.strip()
    if name in HERO_SLUG_MAP:
        return HERO_SLUG_MAP[name]
    title_name = name.title()
    if title_name in HERO_SLUG_MAP:
        return HERO_SLUG_MAP[title_name]
    slug = name.lower()
    slug = re.sub(r'[\s]+', '_', slug)
    slug = re.sub(r'[^\w_]', '', slug)
    return slug


def hero_img_url(hero_name: str, size: int = 256) -> str:
    """Return hero portrait URL — local static/heroes/ or CDN fallback."""
    slug = hero_slug(hero_name)
    local_path = os.path.join("static", "heroes", f"{slug}.png")
    if os.path.exists(local_path):
        return f"/static/heroes/{slug}.png"
    return f"https://cdn.opendota.com/heroes/{slug}.png"


def game_mode_name(gm) -> str:
    """Convert numeric game_mode to readable name."""
    if isinstance(gm, str) and not gm.isdigit():
        return gm
    try:
        return GAME_MODES.get(int(gm), f"Режим {gm}")
    except (ValueError, TypeError):
        return str(gm)


_METRIC_GOOD = {
    'win_rate': 55.0, 'kda': 3.5, 'gpm': 600.0, 'xpm': 700.0,
    'lhpm': 70.0, 'dpm': 500.0, 'tower_damage': 3000.0, 'level': 25.0,
    'kill_part': 30.0, 'damage_part': 30.0, 'last_hits_total': 250.0,
}
_METRIC_NEUTRAL = {
    'win_rate': 45.0, 'kda': 2.0, 'gpm': 450.0, 'xpm': 550.0,
    'lhpm': 50.0, 'dpm': 350.0, 'tower_damage': 1500.0, 'level': 20.0,
    'kill_part': 20.0, 'damage_part': 20.0, 'last_hits_total': 150.0,
}
_METRIC_INVERSE = {'deaths', 'deaths_per_min'}
_METRIC_COUNTS = {
    'games', 'wins', 'losses', 'total_games', 'kills', 'assists',
    'g', 'k', 'a', 'd',
}


def _normalise_metric(metric):
    if metric is None:
        return ''
    key = str(metric).strip().lower()
    aliases = {
        'wr': 'win_rate',
        'winrate': 'win_rate',
        'win_rate_pct': 'win_rate',
        'avg_kd': 'kda',
        'kda_avg': 'kda',
        'kd': 'kda',
        'avg_gpm': 'gpm',
        'avg_xpm': 'xpm',
        'avg_lh': 'lhpm',
        'avg_last_hits': 'last_hits_total',
        'last_hits': 'last_hits_total',
        'avg_dpm': 'dpm',
        'avg_tower_damage': 'tower_damage',
        'towers': 'tower_damage',
        'avg_deaths': 'deaths',
    }
    return aliases.get(key, key)


def metric_class(metric, value):
    """Return a CSS status class for a metric value.

    Returns ``stat-good`` / ``stat-neutral`` / ``stat-bad`` for known metrics,
    and an empty string for missing/unknown values or counts. The thresholds
    are stored in one place so all pages use the same scale.
    """
    if value is None:
        return ''
    try:
        value = float(value)
    except (TypeError, ValueError):
        return ''
    except Exception:
        # Jinja Undefined for missing fields must not break the page.
        return ''
    key = _normalise_metric(metric)
    if key in _METRIC_INVERSE:
        if value <= 3:
            return 'stat-good'
        if value <= 6:
            return 'stat-neutral'
        return 'stat-bad'
    if key in _METRIC_COUNTS:
        return ''
    good = _METRIC_GOOD.get(key)
    if good is None:
        return ''
    neutral = _METRIC_NEUTRAL.get(key)
    if value >= good:
        return 'stat-good'
    if value >= neutral:
        return 'stat-neutral'
    return 'stat-bad'


def register_jinja_globals(app) -> None:
    """Register all Jinja2 globals and filters with Flask app."""
    app.jinja_env.globals['metric_class'] = metric_class
    app.jinja_env.globals['hero_slug'] = hero_slug
    app.jinja_env.globals['hero_img_url'] = hero_img_url
    app.jinja_env.globals['item_img_url'] = item_img_url
    app.jinja_env.globals['ability_img_url'] = ability_img_url
    app.jinja_env.globals['item_name'] = item_name
    app.jinja_env.globals['neutral_item_name'] = neutral_item_name
    app.jinja_env.globals['hero_item_name'] = hero_item_name
    app.jinja_env.globals['game_mode_name'] = game_mode_name
    app.jinja_env.globals['get_counter_heroes'] = get_counter_heroes
    app.jinja_env.globals['get_primary_counter'] = get_primary_counter
    app.jinja_env.globals['counter_note'] = counter_note
    app.jinja_env.globals['get_ability_description'] = get_ability_description
    app.jinja_env.globals['ABILITY_SLUG_CACHE'] = ABILITY_SLUG_CACHE
    app.jinja_env.globals['translate_behavior'] = translate_behavior
    app.jinja_env.globals['translate_damage_type'] = translate_damage_type
    app.jinja_env.globals['translate_bkb_pierce'] = translate_bkb_pierce
    app.jinja_env.globals['get_hero_description'] = get_hero_description
    app.jinja_env.globals['get_item_description'] = get_item_description
    app.jinja_env.globals['translate_hero_role'] = translate_hero_role
    app.jinja_env.globals['translate_attack_type'] = translate_attack_type
    app.jinja_env.globals['translate_primary_attr'] = translate_primary_attr
    app.jinja_env.globals['get_item_description'] = get_item_description
    app.jinja_env.globals['translate_item_quality'] = translate_item_quality
    app.jinja_env.globals['translate_item_behavior'] = translate_item_behavior
    app.jinja_env.globals['translate_common_attr'] = translate_common_attr
    app.jinja_env.globals['hero_tooltip'] = hero_tooltip
    app.jinja_env.globals['item_tooltip'] = item_tooltip
    from .dark_carnival import load_event_view
    app.jinja_env.globals['load_dark_carnival_view'] = load_event_view
    from .dark_carnival_icons import match_item_icon, souvenir_icon
    app.jinja_env.globals['souvenir_icon'] = souvenir_icon
    app.jinja_env.globals['match_item_icon'] = match_item_icon

    # Config for templates
    from analysis import config as _cfg
    app.jinja_env.globals['config'] = _cfg

    # Utility functions
    app.jinja_env.globals['max'] = lambda *args: max(*args) if args else 0
    app.jinja_env.globals['min'] = lambda *args: min(*args) if args else 0
    app.jinja_env.globals['round'] = lambda value, precision=0: round(value, precision)