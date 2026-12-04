# -*- coding: utf-8 -*-
"""DOTA_MASTER — утилиты для иконок предметов и скиллов."""

import os
import json as _json

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _item_id(value) -> int:
    """Normalize OpenDota IDs, which may arrive as either ints or strings."""
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


# ── Загрузка кэша айтемов ─────────────────────────────────────────────────────

_ITEM_CACHE: dict[int, str] = {}


def _load_item_cache() -> dict[int, str]:
    """Загрузить маппинг id → slug из data/items_cache.json (если есть)."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "items_cache.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        # Поддержка обоих форматов: {id: slug} и {"id": "slug"}
        result = {}
        for k, v in raw.items():
            try:
                result[int(k)] = str(v).strip()
            except (ValueError, TypeError):
                pass
        return result
    except Exception:
        return {}


_ITEM_CACHE = _load_item_cache()

# ── Загрузка кэша отображаемых имён предметов ────────────────────────────────

_ITEM_DISPLAY_CACHE: dict[int, str] = {}


def _load_item_display_cache() -> dict[int, str]:
    """Загрузить отображаемые имена предметов из data/items_display_names.json."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "items_display_names.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        result = {}
        for k, v in raw.items():
            try:
                result[int(k)] = str(v).strip()
            except (ValueError, TypeError):
                pass
        return result
    except Exception:
        return {}


_ITEM_DISPLAY_CACHE = _load_item_display_cache()

# ── Загрузка кэша описаний способностей ──────────────────────────────────────

_ABILITY_DESC_CACHE: dict[int, dict] = {}


def _load_ability_desc_cache() -> dict[str, dict]:
    """Загрузить описания способностей из data/ability_descriptions.json."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "ability_descriptions.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        result = {}
        for k, v in raw.items():
            # Ключи в ability_descriptions.json — это slug'ы (строки), оставляем как есть
            result[str(k)] = v
        return result
    except Exception:
        return {}


_ABILITY_DESC_CACHE = _load_ability_desc_cache()

# ── Загрузка русской локализации способностей ───────────────────────────────

_ABILITY_RU_CACHE: dict[str, dict] = {}


def _load_ability_ru_cache() -> dict[str, dict]:
    """Загрузить русские переводы способностей из data/ability_localization_ru.json."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "ability_localization_ru.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        return raw
    except Exception:
        return {}


_ABILITY_RU_CACHE = _load_ability_ru_cache()


def get_ability_description(ability_id: int) -> dict:
    """Получить полное описание способности по ID.

    Returns dict with keys: dname, desc, behavior, dmg_type, bkbpierce, attrib, cd, img, etc.
    Returns empty dict if not found.
    Сначала пытается взять русский перевод, затем английский.
    """
    slug = ABILITY_SLUG_CACHE.get(ability_id)
    if not slug:
        return {}

    # Сначала пробуем русский перевод
    ru_data = _ABILITY_RU_CACHE.get(slug)
    en_data = _ABILITY_DESC_CACHE.get(slug, {})

    if ru_data:
        # Мержим: русский текст + английские атрибуты/метаданные
        merged = dict(en_data)
        merged["dname"] = ru_data.get("dname", en_data.get("dname", f"Ability_{ability_id}"))
        if "desc" in ru_data:
            merged["desc"] = ru_data["desc"]
        if "attrib" in ru_data:
            # Русский attrib — это dict {key: header}, английский — list[{key, header, value}]
            ru_attribs_dict = ru_data.get("attrib", {})
            en_attribs_list = en_data.get("attrib", [])
            en_attribs_by_key = {a.get("key"): a for a in en_attribs_list}

            merged_attrib = []
            # Сначала добавляем атрибуты из русского (переведенные заголовки)
            for key, ru_header in ru_attribs_dict.items():
                en_attr = en_attribs_by_key.get(key, {})
                merged_attr = dict(en_attr)
                merged_attr["header"] = ru_header
                merged_attrib.append(merged_attr)
            # Добавляем атрибуты, которых нет в русском, но есть в английском
            for key, en_attr in en_attribs_by_key.items():
                if key not in ru_attribs_dict:
                    merged_attrib.append(en_attr)
            merged["attrib"] = merged_attrib
        return merged

    return en_data


def get_ability_common_ru() -> dict:
    """Получить общие переводы для способностей (поведение, типы урона, BKB)."""
    common = _ABILITY_RU_CACHE.get("common", {})
    return {
        "behaviors": common.get("behaviors", {}),
        "damage_types": common.get("damage_types", {}),
        "bkb_pierce": common.get("bkb_pierce", {}),
        "common_attrs": common.get("common_attrs", {}),
    }


def translate_behavior(behavior: str | list) -> str:
    """Перевести поведение способности на русский."""
    common = get_ability_common_ru()
    behaviors = common.get("behaviors", {})
    if isinstance(behavior, list):
        return ", ".join(behaviors.get(b, b) for b in behavior)
    return behaviors.get(behavior, behavior)


def translate_damage_type(dmg_type: str) -> str:
    """Перевести тип урона на русский."""
    common = get_ability_common_ru()
    dmg_types = common.get("damage_types", {})
    return dmg_types.get(dmg_type, dmg_type)


def translate_bkb_pierce(bkb: str) -> str:
    """Перевести пробивание BKB на русский."""
    common = get_ability_common_ru()
    bkb_dict = common.get("bkb_pierce", {})
    return bkb_dict.get(bkb, bkb)


# ── Загрузка кэша скиллов героев ──────────────────────────────────────────────

def _load_ability_cache() -> dict:
    """Загрузить маппинг ability_id -> slug из data/ability_id_to_slug.json."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "ability_id_to_slug.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        # JSON keys are strings, convert to int
        result = {}
        for k, v in raw.items():
            try:
                result[int(k)] = v
            except (ValueError, TypeError):
                pass
        return result
    except Exception:
        return {}


ABILITY_SLUG_CACHE = _load_ability_cache()

# ── Функции получения URL ──────────────────────────────────────────────────────

# Нейтральные предметы (найденные в играх)
NEUTRAL_ITEMS: dict[int, str] = {
    1864: "Pupil's Gift",
    1592: "Trusty Shovel",
    389: "Nemesis Cloak",
    1583: "Mind Breaker",
    1640: "Rattler Charm",
    1637: "Doubloon",
    1638: "Galactic Finch",
    1158: "Whisper of the Dread",
    1593: "Pig Pole",
    1595: "Wand of the Brine",
}


def item_name(item_id: int) -> str:
    """Человекочитаемое название предмета: из кэша отображаемых имён, нейтральный либо Item_{id}."""
    item_id = _item_id(item_id)
    # Сначала проверяем кэш отображаемых имён
    name = _ITEM_DISPLAY_CACHE.get(item_id)
    if name:
        return name
    name = _ITEM_CACHE.get(item_id)
    if name:
        return str(name).replace("_", " ").title()
    if item_id in NEUTRAL_ITEMS:
        return NEUTRAL_ITEMS[item_id]
    return f"Item_{item_id}"


def neutral_item_name(neutral_id: int) -> str:
    """Человекочитаемое название нейтрального предмета либо Neutral_{id}."""
    neutral_id = _item_id(neutral_id)
    name = NEUTRAL_ITEMS.get(neutral_id) or _ITEM_CACHE.get(neutral_id)
    if name:
        name = str(name)
        return name.replace("_", " ").title() if name.islower() else name
    return f"Neutral_{neutral_id}"


def hero_item_name(item) -> str:
    """Человекочитаемое название айтема игрока.

    Форматы: int (item_id), ("neutral", id) / ["neutral", id], {"id": .., "name": ..}
    """
    if isinstance(item, dict):
        name = item.get("name")
        if name:
            return str(name)
        return item_name(item.get("id") or 0)
    if isinstance(item, (list, tuple)):
        if item and str(item[0]).lower() == "neutral":
            return neutral_item_name(item[1] or 0)
        return item_name(item[1] or 0)
    return item_name(item or 0)


def item_img_url(item_id: int) -> str:
    """Return a local item icon when available, otherwise a Steam CDN URL.

    IDs are normalized because match payloads may serialize them as strings.
    Paths are resolved from the repository root, independent of the caller's cwd.
    Templates provide a local placeholder if a CDN asset is missing or retired.
    """
    item_id = _item_id(item_id)
    if item_id <= 0:
        return ""

    slug = _ITEM_CACHE.get(item_id)
    if slug:
        local_slug_path = os.path.join(PROJECT_ROOT, "static", "items", f"{slug}.png")
        if os.path.isfile(local_slug_path):
            return f"/static/items/{slug}.png"

    local_id_path = os.path.join(PROJECT_ROOT, "static", "items", f"{item_id}.png")
    if os.path.isfile(local_id_path):
        return f"/static/items/{item_id}.png"

    if slug:
        return f"https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/{slug}_lg.png"

    # Неизвестный предмет (нет в кэше/локальных ассетах) — локальная заглушка,
    # чтобы иконка гарантированно отрисовывалась, а не давала битую ссылку.
    placeholder_path = os.path.join(PROJECT_ROOT, "static", "items", "item_placeholder.svg")
    if os.path.isfile(placeholder_path):
        return "/static/items/item_placeholder.svg"
    return f"https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/{item_id}_lg.png"


def ability_img_url(ability_id: int) -> str:
    """Получить URL иконки скилла для любого героя."""
    if not ability_id:
        return ""

    # Специальные способности — используем иконки предметов
    if ability_id == 6448:  # Aghanim's Scepter
        return "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/ultimate_scepter_lg.png"
    if ability_id == 5903:  # Aghanim's Shard
        return "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/aghanims_shard_lg.png"
    if ability_id == 6541:  # Moon Shard
        return "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/items/moon_shard_lg.png"

    slug = ABILITY_SLUG_CACHE.get(ability_id)
    if slug:
        # Таланты (slug начинается на special_bonus_) — используем общую иконку таланта
        if slug.startswith("special_bonus_"):
            return "/static/abilities/talent_generic.svg"
        # Проверяем локальный файл
        local_path = os.path.join("static", "abilities", f"{slug}.png")
        if os.path.exists(local_path):
            return f"/static/abilities/{slug}.png"
        # Fallback: Steam CDN (dota_react format)
        return f"https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/abilities/{slug}.png"

    # Нет в кэше — пробуем локальный файл по ID
    local_id_path = os.path.join("static", "abilities", f"{ability_id}.png")
    if os.path.exists(local_id_path):
        return f"/static/abilities/{ability_id}.png"

    # Fallback: Steam CDN по ID (old format, may 404)
    return f"https://cdn.cloudflare.steamstatic.com/apps/dota2/images/abilities/{ability_id}_md.png"
