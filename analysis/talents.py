# -*- coding: utf-8 -*-
"""Дерево талантов из локального снимка констант Dota и выбора игрока.

Порядок восьми талантов в hero_ability_names.json: пары 10/15/20/25,
внутри пары сначала правая, затем левая ветка. Это текущий снимок, а не
исторические константы конкретного патча.
"""
import json
import re
from pathlib import Path

from .icons import ABILITY_SLUG_CACHE, _ABILITY_DESC_CACHE, get_ability_description

_DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "hero_ability_names.json"
try:
    with _DATA_PATH.open(encoding="utf-8") as f:
        _HERO_ABILITIES = json.load(f)
except (OSError, ValueError):
    _HERO_ABILITIES = {}


def is_talent(ability_id) -> bool:
    try:
        slug = ABILITY_SLUG_CACHE.get(int(ability_id), "")
    except (TypeError, ValueError):
        return False
    return slug.startswith("special_bonus_")


def _name(ability_id: int, fallback: str) -> str:
    slug = ABILITY_SLUG_CACHE.get(ability_id, "")
    localized = get_ability_description(ability_id).get("dname") or ""
    english = _ABILITY_DESC_CACHE.get(slug, {}).get("dname") or fallback
    # В части старых переводов остались шаблонные параметры; не показываем
    # ложные значения и предпочитаем готовый английский текст.
    name = localized if localized and "{" not in localized else english
    return re.sub(r"\{[^}]+\}", "…", name) or f"Талант {ability_id}"


def build_talent_tree(hero_id, ability_upgrades) -> dict:
    """Текущие варианты и только подтверждённые выбранные ID, без догадок."""
    raw = _HERO_ABILITIES.get(str(hero_id), {})
    entries = [(int(aid), name) for aid, name in raw.items() if is_talent(aid)]
    if len(entries) != 8:
        return {"rows": [], "available": False, "other": [], "attributes": 0}
    selected = set()
    attributes = 0
    for entry in ability_upgrades or []:
        value = entry.get("abilityId") if isinstance(entry, dict) else entry
        try:
            aid = int(value)
        except (ValueError, TypeError):
            continue
        if ABILITY_SLUG_CACHE.get(aid) == "special_bonus_attributes":
            attributes += 1
        elif is_talent(aid):
            selected.add(aid)
    known = {aid for aid, _ in entries}
    def option(entry):
        aid, name = entry
        return {"id": aid, "name": _name(aid, name), "selected": aid in selected}
    rows = []
    for i in reversed(range(4)):
        rows.append({"level": 10 + i * 5, "left": option(entries[i * 2 + 1]),
                     "right": option(entries[i * 2])})
    other = [{"id": aid, "name": _name(aid, f"Талант {aid}")} for aid in sorted(selected - known)]
    return {"rows": rows, "available": bool(ability_upgrades), "other": other,
            "attributes": attributes}
