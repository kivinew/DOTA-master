# -*- coding: utf-8 -*-
"""Icon resolution for Dark Carnival items, antiques, souvenirs and augments.

The checked-in Dark Carnival snapshot does not contain every icon.  A local
file is always preferred — looked up by numeric id and, for souvenirs and
antiques, by site slug; when a definition has no local artwork, the icon URL
from dotaantiques.com is used as a fallback.  The web UI catches a failed
request and falls back to the generic placeholder, so the page still works
offline.
"""
import json
import os
import re
from functools import lru_cache

from .icons import ability_img_url, item_img_url

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
SITE_ICON_BASE = "https://dotaantiques.com/images"
PLACEHOLDER = "/static/items/item_placeholder.svg"
AUGMENT_PLACEHOLDER = "/static/items/augment_placeholder.svg"


def _load_json(path):
    try:
        with open(path, encoding="utf-8") as stream:
            return json.load(stream)
    except (OSError, ValueError, TypeError):
        return {}


@lru_cache(maxsize=1)
def _event_items():
    """Map event item slugs (item_dc_*, item_dark_carnival_*) to numeric IDs."""
    raw = _load_json(os.path.join(DATA_DIR, "dark_carnival_items.json"))
    return {
        value["slug"]: int(key)
        for key, value in raw.items()
        if isinstance(value, dict) and value.get("slug")
    }


@lru_cache(maxsize=1)
def _standard_items():
    """Map ordinary item slugs (without the item_ prefix) to numeric IDs."""
    raw = _load_json(os.path.join(DATA_DIR, "items_cache.json"))
    return {
        value: int(key)
        for key, value in raw.items()
        if isinstance(value, str)
    }


@lru_cache(maxsize=1)
def _abilities():
    """Map ability slugs to numeric ability IDs (event and standard abilities)."""
    raw = _load_json(os.path.join(DATA_DIR, "dark_carnival_abilities.json"))
    mapping = {
        value["slug"]: int(key)
        for key, value in raw.items()
        if isinstance(value, dict) and value.get("slug")
    }
    standard = _load_json(os.path.join(DATA_DIR, "ability_id_to_slug.json"))
    for key, value in standard.items():
        if isinstance(value, str):
            mapping.setdefault(value, int(key))
    return mapping


def _local_event_icon(item_id):
    if not item_id:
        return ""
    path = os.path.join(ROOT, "static", "items", "dark_carnival", f"{item_id}.png")
    if os.path.isfile(path):
        return f"/static/items/dark_carnival/{item_id}.png"
    return ""


def _site_slug(name):
    text = str(name or "").lower().replace("\u2019", "'")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def antique_icon(antique):
    """Local icon for an Antique, or its dotaantiques.com fallback URL."""
    item_id = _event_items().get(str(antique.get("id") or ""))
    local = _local_event_icon(item_id)
    if local:
        return local
    local = shop_item_icon(antique)
    if local and local != PLACEHOLDER:
        return local
    slug = _site_slug(antique.get("name"))
    local = _local_slug_icon(slug)
    if local:
        return local
    if slug:
        return f"{SITE_ICON_BASE}/items/{slug}.png"
    return PLACEHOLDER


def _local_slug_icon(slug):
    """Local icon stored under a site slug (for example curse-whistle.png)."""
    if not slug:
        return ""
    path = os.path.join(ROOT, "static", "items", "dark_carnival", f"{slug}.png")
    if os.path.isfile(path):
        return f"/static/items/dark_carnival/{slug}.png"
    return ""


def _souvenir_slug(souvenir):
    """Site slug of a souvenir, taken from its id or from an explicit slug."""
    raw = str(souvenir.get("id") or souvenir.get("slug") or "").strip()
    if "relic_" in raw:
        raw = raw.split("relic_", 1)[-1]
    return raw.replace("_", "-")


def souvenir_icon(souvenir):
    """Local icon for a Souvenir, or its dotaantiques.com fallback URL.

    Accepts both database records (slug ids such as
    ``item_dark_carnival_relic_curse_whistle``) and match snapshots
    (numeric ids, or a slug when no numeric mapping exists).
    """
    raw = str(souvenir.get("id") or "").strip()
    local = _local_event_icon(_event_items().get(raw))
    if local:
        return local
    if raw.isdigit():
        url = item_img_url(int(raw))
        if url and url != PLACEHOLDER:
            return url
        return PLACEHOLDER
    slug = _souvenir_slug(souvenir)
    local = _local_slug_icon(slug)
    if local:
        return local
    if slug:
        return f"{SITE_ICON_BASE}/souvenirs/{slug}.png"
    return PLACEHOLDER


def match_item_icon(item):
    """Resolve an item record from a match/replay, including slug-only souvenirs."""
    if not isinstance(item, dict):
        return item_img_url(item)

    raw = str(item.get("id") or item.get("slug") or "").strip()
    if raw.isdigit():
        return item_img_url(int(raw))
    if "relic_" in raw:
        return souvenir_icon({"id": raw})
    if raw.startswith("item_dc_"):
        return antique_icon(item)
    return shop_item_icon({"id": raw}) if raw else PLACEHOLDER


def shop_item_icon(item):
    """Icon for a regular shop item; event items use their own event icon."""
    item_id = str(item.get("id") or "")
    numeric = _event_items().get(item_id)
    if numeric is not None:
        url = item_img_url(numeric)
        if url and url != PLACEHOLDER:
            return url
    slug = item_id[5:] if item_id.startswith("item_") else item_id
    numeric = _standard_items().get(slug)
    if numeric is not None:
        url = item_img_url(numeric)
        if url and url != PLACEHOLDER:
            return url
    return PLACEHOLDER


def ability_augment_icon(augment):
    """Use the ability icon for an ability augment; generic icon otherwise."""
    slug = str(augment.get("abilityId") or "")
    numeric = _abilities().get(slug)
    if numeric is None and slug.endswith("_dc"):
        # В некоторых записях к событийной способности приписан суффикс _dc;
        # основной иконки способности достаточна для плашки примочки.
        numeric = _abilities().get(slug[:-3])
    if numeric is not None:
        url = ability_img_url(numeric)
        if url and url != PLACEHOLDER:
            return url
    return AUGMENT_PLACEHOLDER


def attach_icons(data):
    """Attach ``icon_url`` (and ``icon_id`` where known) to database records."""
    for antique in data.get("antiques", []):
        antique["icon_url"] = antique_icon(antique)
        item_id = _event_items().get(str(antique.get("id") or ""))
        if item_id:
            antique["icon_id"] = item_id

    for souvenir in data.get("souvenirs", []):
        url = souvenir_icon(souvenir)
        souvenir["icon_url"] = url
        item_id = _event_items().get(str(souvenir.get("id") or ""))
        if item_id:
            souvenir["icon_id"] = item_id
        for augment in souvenir.get("augments", []):
            augment["icon_url"] = url

    for hero in data.get("heroes", []):
        for item in hero.get("items", []):
            item["icon_url"] = shop_item_icon(item)
            item_id = str(item.get("id") or "")
            numeric = _event_items().get(item_id)
            if numeric is None:
                slug = item_id[5:] if item_id.startswith("item_") else item_id
                numeric = _standard_items().get(slug)
            if numeric is not None:
                item["icon_id"] = numeric

    for augments in data.get("abilityAugments", {}).values():
        for augment in augments:
            augment["icon_url"] = ability_augment_icon(augment)

    for group in data.get("generalAugments", {}).values():
        for augment in group:
            augment["icon_url"] = AUGMENT_PLACEHOLDER
