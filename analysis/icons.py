# -*- coding: utf-8 -*-
"""DOTA_MASTER — утилиты для иконок предметов и скиллов."""

import os
import re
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


def _load_dark_carnival_items() -> dict[int, dict]:
    """Event IDs are distinct from similarly named standard/neutral items."""
    path = os.path.join(PROJECT_ROOT, "data", "dark_carnival_items.json")
    try:
        with open(path, encoding="utf-8") as f:
            return {int(k): v for k, v in _json.load(f).items() if isinstance(v, dict)}
    except (OSError, ValueError, TypeError):
        return {}


_DARK_CARNIVAL_ITEMS = _load_dark_carnival_items()


def _load_souvenir_descriptions():
    try:
        with open(os.path.join(PROJECT_ROOT, "data", "dark_carnival_souvenir_descriptions.json"), encoding="utf-8") as f:
            return {int(k): v for k, v in _json.load(f).items() if isinstance(v, str)}
    except (OSError, ValueError, TypeError):
        return {}


_SOUVENIR_DESCRIPTIONS = _load_souvenir_descriptions()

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


# ── Загрузка русской локализации героев ──────────────────────────────────────

_HERO_RU_CACHE: dict[str, dict] = {}


def _load_hero_ru_cache() -> dict[str, dict]:
    """Загрузить русские переводы героев из data/hero_localization_ru.json."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "hero_localization_ru.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        return raw
    except Exception:
        return {}


_HERO_RU_CACHE = _load_hero_ru_cache()


# ── Метаданные героев: роли, атрибут, тип атаки, количество ног ──────────────

_HERO_META: dict[str, dict] = {}
_HERO_SLUG_BY_NAME: dict[str, str] = {}
_RU_KEY_BY_SLUG: dict[str, str] = {}

# Ключи в hero_localization_ru.json отличаются от внутренних имён героев.
_HERO_RU_ALIASES: dict[str, str] = {
    "shadow_fiend": "nevermore",
    "vengeful_spirit": "vengefulspirit",
    "windranger": "windrunner",
    "zeus": "zuus",
}


def _load_hero_meta() -> None:
    """Загрузить базовые данные героев (roles/attr/legs) из data/heroes_cache.json."""
    global _HERO_META, _HERO_SLUG_BY_NAME, _RU_KEY_BY_SLUG
    path = os.path.join(PROJECT_ROOT, "data", "heroes_cache.json")
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
    except Exception:
        return
    if isinstance(raw, dict):
        raw = list(raw.values())
    if not isinstance(raw, list):
        return
    for hero in raw:
        if not isinstance(hero, dict):
            continue
        slug = str(hero.get("name") or "").replace("npc_dota_hero_", "").strip().lower()
        if not slug:
            continue
        _HERO_META[slug] = hero
        localized = str(hero.get("localized_name") or "").strip().lower()
        if localized:
            _HERO_SLUG_BY_NAME.setdefault(localized, slug)

    for ru_key, slug in _HERO_RU_ALIASES.items():
        if slug in _HERO_META:
            _RU_KEY_BY_SLUG[slug] = ru_key
    for slug in _HERO_META:
        if slug in _HERO_RU_CACHE:
            _RU_KEY_BY_SLUG.setdefault(slug, slug)


_load_hero_meta()


# ── Загрузка русской локализации предметов ───────────────────────────────────

_ITEM_RU_CACHE: dict[str, dict] = {}


def _load_item_ru_cache() -> dict[str, dict]:
    """Загрузить русские переводы предметов из data/item_localization_ru.json."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "item_localization_ru.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        return raw
    except Exception:
        return {}


_ITEM_RU_CACHE = _load_item_ru_cache()

# Шаблон описаний (английский) — фолбэк, если русского перевода нет.
_ITEM_TEMPLATE_CACHE: dict[str, dict] = {}


def _load_item_template_cache() -> dict[str, dict]:
    """Загрузить data/item_localization_ru_template.json (англ. описания/стоимость)."""
    cache_path = os.path.join(PROJECT_ROOT, "data", "item_localization_ru_template.json")
    if not os.path.exists(cache_path):
        return {}
    try:
        with open(cache_path, "r", encoding="utf-8") as f:
            raw = _json.load(f)
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


_ITEM_TEMPLATE_CACHE = _load_item_template_cache()


def _load_dark_carnival_abilities():
    try:
        with open(os.path.join(PROJECT_ROOT, "data", "dark_carnival_abilities.json"), encoding="utf-8") as f:
            return {int(k): v for k, v in _json.load(f).items() if isinstance(v, dict)}
    except (OSError, ValueError, TypeError):
        return {}


_DARK_CARNIVAL_ABILITIES = _load_dark_carnival_abilities()


def get_ability_description(ability_id: int) -> dict:
    """Получить полное описание способности по ID.

    Returns dict with keys: dname, desc, behavior, dmg_type, bkbpierce, attrib, cd, img, etc.
    Returns empty dict if not found.
    Название — английское, описание и подписи параметров — русские, если доступны.
    """
    event = _DARK_CARNIVAL_ABILITIES.get(ability_id)
    if event:
        result = {}
        if event.get("name"):
            result["dname"] = event["name"]
        if event.get("desc"):
            result["desc"] = event["desc"]
        return result
    slug = ABILITY_SLUG_CACHE.get(ability_id)
    if not slug:
        return {}

    # Сначала пробуем русский перевод
    ru_data = _ABILITY_RU_CACHE.get(slug)
    en_data = _ABILITY_DESC_CACHE.get(slug, {})

    if ru_data:
        # Мержим: русский текст + английские атрибуты/метаданные
        merged = dict(en_data)
        merged["dname"] = en_data.get("dname") or f"Ability_{ability_id}"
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


def _hero_slug(hero_name: str) -> str:
    """Slug героя по отображаемому имени (Anti-Mage -> antimage)."""
    name = (hero_name or "").strip()
    low = name.lower()
    if low in _HERO_META:
        return low
    slug = _HERO_SLUG_BY_NAME.get(low)
    if slug:
        return slug
    slug = re.sub(r"[^\w]+", "_", low).strip("_")
    if slug in _HERO_META:
        return slug
    return slug


def _ru_int(value, default: int = 0) -> int:
    """Безопасно превратить значение в int."""
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return default


def _clean_text(value) -> str:
    """Свёрнуть переносы и лишние пробелы в однострочный текст."""
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _truncate(text: str, limit: int) -> str:
    """Обрезать текст по границе слова с многоточием."""
    text = _clean_text(text)
    if len(text) <= limit:
        return text
    cut = text[:limit]
    if " " in cut:
        cut = cut[:cut.rfind(" ")]
    return cut.rstrip(" ,;:-—") + "…"


def get_hero_description(hero_name: str) -> dict:
    """Получить описание героя: русское, если есть, иначе метаданные с переводом.

    Всегда возвращает словарь (никогда {}), иначе шаблон падал на героях
    без перевода (например Huskar).
    """
    slug = _hero_slug(hero_name)
    ru = _HERO_RU_CACHE.get(_RU_KEY_BY_SLUG.get(slug, slug)) or {}
    meta = _HERO_META.get(slug) or {}

    dname = _clean_text(ru.get("dname") or meta.get("localized_name") or hero_name)
    desc = _clean_text(ru.get("desc"))
    if ru:
        roles = [str(r) for r in (ru.get("roles") or []) if str(r).strip()]
        primary = _clean_text(ru.get("primary_attr"))
        attack = _clean_text(ru.get("attack_type"))
        legs = _ru_int(ru.get("legs"), 2)
    else:
        roles = [translate_hero_role(r) for r in (meta.get("roles") or []) if r]
        primary = translate_primary_attr(meta.get("primary_attr") or "")
        attack = translate_attack_type(meta.get("attack_type") or "")
        legs = _ru_int(meta.get("legs"), 2)

    return {
        "dname": dname or "Герой",
        "desc": desc,
        "roles": roles,
        "primary_attr": primary,
        "attack_type": attack,
        "legs": legs,
    }


def hero_tooltip(hero_name: str) -> str:
    """Текст тултипа героя: имя, роли/атрибут/тип/ноги и описание."""
    info = get_hero_description(hero_name)
    dname = info.get("dname") or hero_name or "Герой"
    meta = []
    roles = info.get("roles") or []
    if roles:
        meta.append(", ".join(str(r) for r in roles))
    if info.get("primary_attr"):
        meta.append(str(info["primary_attr"]))
    if info.get("attack_type"):
        meta.append(str(info["attack_type"]))
    if info.get("legs"):
        meta.append(f"{info['legs']} ног")

    text = f"{dname} — " + " · ".join(meta) if meta else dname
    desc = _clean_text(info.get("desc"))
    if desc:
        text += (" — " if meta else " ") + _truncate(desc, 220)
    return text


def _item_slug(item_title: str) -> str:
    """Slug предмета по отображаемому имени (Blink Dagger -> blink_dagger)."""
    return re.sub(r"[^\w]+", "_", (item_title or "").strip().lower()).strip("_")


def get_item_description(item_slug: str) -> dict:
    """Получить описание предмета: русское, иначе английский шаблон.

    Никогда не возвращает {} — иначе шаблон падал на предметах
    без перевода (например Sabatons of Mordiggian).
    """
    key = (item_slug or "").strip().lower()
    ru = _ITEM_RU_CACHE.get(key) or {}
    meta = _ITEM_TEMPLATE_CACHE.get(key) or {}

    dname = _clean_text(meta.get("dname") or key.replace("_", " ").title())
    desc = _clean_text(ru.get("desc") or meta.get("desc"))
    return {
        "dname": dname or "Предмет",
        "desc": desc,
        "behavior": _clean_text(ru.get("behavior") or meta.get("behavior")),
        "qual": _clean_text(ru.get("qual") or meta.get("qual")),
        "cost": _ru_int(ru.get("cost")) or _ru_int(meta.get("cost")),
    }


def item_tooltip(item_title: str, item_id=None) -> str:
    """Текст тултипа предмета: название, цена и описание (если есть)."""
    # Event versions can share a name with a standard item but have different
    # prices and effects. Do not display the standard item's tooltip for them.
    event_id = _item_id(item_id)
    if event_id in _DARK_CARNIVAL_ITEMS:
        title = _clean_text(item_title) or "Предмет"
        desc = _SOUVENIR_DESCRIPTIONS.get(event_id)
        if not desc:
            return title
        # The localization uses game variables and markup. Do not guess values.
        import html
        desc = re.sub(r"%[a-zA-Z0-9_]+%(?:%%)?", "[…]", desc)
        desc = html.unescape(re.sub(r"<[^>]*>", " ", desc)).replace("\\n", " ")
        return f"{title} — {_truncate(desc, 450)} (значения […] недоступны)"
    slug = _item_slug(item_title)
    # Отображаемые названия не всегда совпадают со slug (Blink Dagger → blink).
    # Сопоставляем по английскому имени, не используя русское название как заголовок.
    title_key = _clean_text(item_title).casefold()
    for item_id, name in _ITEM_DISPLAY_CACHE.items():
        if name.casefold() == title_key and item_id in _ITEM_CACHE:
            slug = _ITEM_CACHE[item_id]
            break
    if not _ITEM_RU_CACHE.get(slug) and not _ITEM_TEMPLATE_CACHE.get(slug):
        # Нет ни перевода, ни шаблона — не выдумываем название, берём как есть.
        return _clean_text(item_title) or "Предмет"

    info = get_item_description(slug)
    dname = info.get("dname") or item_title or "Предмет"
    cost = int(info.get("cost") or 0)
    desc = _clean_text(info.get("desc"))

    text = dname
    if cost:
        text += f" — {cost} зм"
    if desc:
        text += (" — " if cost else " ") + _truncate(desc, 240)
    return text


def get_hero_common_ru() -> dict:
    """Получить общие переводы для героев (роли, типы атак, атрибуты)."""
    common = _HERO_RU_CACHE.get("common", {})
    return {
        "attributes": common.get("attributes", {}),
        "attack_types": common.get("attack_types", {}),
        "roles": common.get("roles", {}),
        "primary_attrs": common.get("primary_attrs", {}),
        "hero_attrs": common.get("hero_attrs", {}),
    }


def translate_hero_role(role: str) -> str:
    """Перевести роль героя на русский."""
    common = get_hero_common_ru()
    roles = common.get("roles", {})
    return roles.get(role, role)


def translate_attack_type(atk_type: str) -> str:
    """Перевести тип атаки на русский."""
    common = get_hero_common_ru()
    attack_types = common.get("attack_types", {})
    return attack_types.get(atk_type, atk_type)


def translate_primary_attr(attr: str) -> str:
    """Перевести основной атрибут на русский."""
    common = get_hero_common_ru()
    primary_attrs = common.get("primary_attrs", {})
    return primary_attrs.get(attr, attr)


def get_item_common_ru() -> dict:
    """Получить общие переводы для предметов (качества, поведения)."""
    common = _ITEM_RU_CACHE.get("common", {})
    return {
        "item_qualities": common.get("item_qualities", {}),
        "item_behaviors": common.get("item_behaviors", {}),
        "damage_types": common.get("damage_types", {}),
        "bkb_pierce": common.get("bkb_pierce", {}),
        "common_attrs": common.get("common_attrs", {}),
    }


def translate_item_quality(qual: str) -> str:
    """Перевести качество предмета на русский."""
    common = get_item_common_ru()
    qualities = common.get("item_qualities", {})
    return qualities.get(qual, qual)


def translate_item_behavior(behavior: str) -> str:
    """Перевести поведение предмета на русский."""
    common = get_item_common_ru()
    behaviors = common.get("item_behaviors", {})
    return behaviors.get(behavior, behavior)


def translate_common_attr(attr_key: str) -> str:
    """Перевести общий атрибут на русский."""
    common = get_item_common_ru()
    attrs = common.get("common_attrs", {})
    return attrs.get(attr_key, attr_key)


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
    event_item = _DARK_CARNIVAL_ITEMS.get(item_id)
    if event_item is not None:
        return event_item.get("name") or f"Item_{item_id}"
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
    if neutral_id in _DARK_CARNIVAL_ITEMS:
        return item_name(neutral_id)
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
        item_id = _item_id(item.get("id"))
        if (item_id in _ITEM_DISPLAY_CACHE or item_id in _ITEM_CACHE or item_id in NEUTRAL_ITEMS
                or _DARK_CARNIVAL_ITEMS.get(item_id, {}).get("name")):
            return item_name(item_id)
        name = str(item.get("name") or "").strip()
        if name and not re.search(r"[А-Яа-яЁё]", name):
            return name
        return f"Item_{item_id}" if item_id else "Unknown item"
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

    event_item = _DARK_CARNIVAL_ITEMS.get(item_id)
    if event_item is not None:
        if event_item.get("icon") == "recipe":
            return "/static/items/recipe.png"

        # The metadata's ``icon`` flag is not authoritative: it can be absent
        # even when an extracted/local texture exists. Prefer the actual file.
        icon_path = os.path.join(PROJECT_ROOT, "static", "items", "dark_carnival", f"{item_id}.png")
        if os.path.isfile(icon_path):
            return f"/static/items/dark_carnival/{item_id}.png"

        # Some event relics are only represented by a slug in the database.
        # Reuse their local slug texture when no numeric texture is present.
        slug = str(event_item.get("slug") or "")
        prefix = "item_dark_carnival_relic_"
        if slug.startswith(prefix):
            local_slug = slug[len(prefix):].replace("_", "-")
            slug_path = os.path.join(PROJECT_ROOT, "static", "items", "dark_carnival", f"{local_slug}.png")
            if os.path.isfile(slug_path):
                return f"/static/items/dark_carnival/{local_slug}.png"

        return "/static/items/item_placeholder.svg"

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

    event = _DARK_CARNIVAL_ABILITIES.get(ability_id)
    if event:
        if event.get("icon"):
            return f"/static/abilities/dark_carnival/{ability_id}.png"
        if event.get("slug", "").startswith("special_bonus_"):
            return "/static/abilities/talent_generic.svg"
        return "/static/items/item_placeholder.svg"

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
