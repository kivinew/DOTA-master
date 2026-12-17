# -*- coding: utf-8 -*-
"""Icon resolution for Dark Carnival items, antiques and souvenirs."""
import json
import os

from analysis.dark_carnival_database import load_database
from analysis.dark_carnival_icons import (
    antique_icon,
    attach_icons,
    match_item_icon,
    souvenir_icon,
)
from analysis.icons import _DARK_CARNIVAL_ITEMS, item_img_url


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_local_icons_are_used_for_known_items():
    data = load_database()
    assert antique_icon({"id": "item_dc_ballista", "name": "Ballista"}) == "/static/items/dark_carnival/12354.png"
    assert souvenir_icon({"id": "item_dark_carnival_relic_adepts_talon"}) == "/static/items/dark_carnival/12438.png"


def test_missing_local_icons_fall_back_to_site_url():
    assert antique_icon({"id": "item_dc_not_in_the_snapshot", "name": "Unknown Antique"}) == (
        "https://dotaantiques.com/images/items/unknown-antique.png")
    assert souvenir_icon({"id": "item_dark_carnival_relic_not_in_the_snapshot"}) == (
        "https://dotaantiques.com/images/souvenirs/not-in-the-snapshot.png")


def test_antique_icon_falls_back_to_the_ordinary_item_texture():
    assert antique_icon({"id": "item_broom_handle", "name": "Broom Handle"}) == "/static/items/broom_handle.png"
    assert antique_icon({"id": "item_vampire_fangs", "name": "Vampire Fangs"}) == "/static/items/vampire_fangs.png"


def test_souvenir_icons_resolve_from_every_record_shape():
    assert souvenir_icon({"id": "item_dark_carnival_relic_curse_whistle"}) == (
        "/static/items/dark_carnival/curse-whistle.png")
    assert souvenir_icon({"id": 12438}) == "/static/items/dark_carnival/12438.png"
    assert souvenir_icon({"id": None, "slug": "item_dark_carnival_relic_curse_whistle"}) == (
        "/static/items/dark_carnival/curse-whistle.png")
    assert souvenir_icon({"id": None}) == "/static/items/item_placeholder.svg"
    assert match_item_icon({"id": None, "slug": "item_dark_carnival_relic_curse_whistle"}) == (
        "/static/items/dark_carnival/curse-whistle.png")
    assert match_item_icon({"id": 12438}) == "/static/items/dark_carnival/12438.png"


def test_every_antique_has_a_local_icon():
    data = load_database()
    remote = [item.get("name") for item in data["antiques"]
              if str(item.get("icon_url", "")).startswith("http")]
    assert remote == []
    assert all(str(item.get("icon_url", "")).startswith("/static/items/")
               for item in data["antiques"])


def test_every_souvenir_has_a_local_icon():
    data = load_database()
    remote = [item.get("name") for item in data["souvenirs"]
              if str(item.get("icon_url", "")).startswith("http")]
    assert remote == []
    assert all(str(item.get("icon_url", "")).startswith("/static/items/dark_carnival/")
               for item in data["souvenirs"])


def test_match_item_resolver_uses_local_icons_for_every_numeric_souvenir():
    data = load_database()
    event_ids = {record.get("slug"): int(item_id)
                 for item_id, record in _DARK_CARNIVAL_ITEMS.items()}
    mapped = 0
    for souvenir in data["souvenirs"]:
        item_id = event_ids.get(souvenir["id"])
        if item_id is None:
            continue  # The remaining souvenirs only have slug identities.
        path = item_img_url(item_id)
        assert path == f"/static/items/dark_carnival/{item_id}.png", souvenir["name"]
        assert os.path.isfile(os.path.join(ROOT, path.lstrip("/"))), souvenir["name"]
        mapped += 1
    assert mapped == 178


def test_event_item_icon_flag_does_not_hide_an_existing_local_texture(monkeypatch):
    item_id = 12354  # Ballista has an on-disk texture regardless of metadata flags.
    original = _DARK_CARNIVAL_ITEMS[item_id]
    monkeypatch.setitem(_DARK_CARNIVAL_ITEMS, item_id, {**original, "icon": False})
    assert item_img_url(item_id) == f"/static/items/dark_carnival/{item_id}.png"


def test_every_record_has_an_icon_url():
    data = load_database()
    assert all(item.get("icon_url") for item in data["antiques"])
    assert all(item.get("icon_url") for item in data["souvenirs"])
    for hero in data["heroes"]:
        assert all(item.get("icon_url") for item in hero.get("items", []))
    for augments in data["abilityAugments"].values():
        assert all(augment.get("icon_url") for augment in augments)


def test_attach_icons_is_idempotent():
    data = load_database()
    original = json.loads(json.dumps(data))
    attach_icons(data)
    assert data["antiques"][0]["icon_url"] == original["antiques"][0]["icon_url"]
    assert data["souvenirs"][0]["icon_url"] == original["souvenirs"][0]["icon_url"]


def test_unresolved_ability_augments_use_augment_placeholder():
    data = load_database()
    unresolved = {
        "bex_cosmic_horrors",
        "bex_eldritch_grasp",
        "bex_engorge",
        "bex_howling_mass",
        "bex_madness",
        "bex_shriek",
        "bex_tendril",
    }
    placeholders = {
        augment.get("abilityId")
        for augments in data["abilityAugments"].values()
        for augment in augments
        if augment.get("abilityId") and augment["icon_url"] == "/static/items/augment_placeholder.svg"
    }
    # Две способности без иконки в клиентских данных тоже получают placeholder примочки.
    assert placeholders == unresolved | {"legion_commander_gladiators_unite", "mars_dauntless_dc"}
    augments = {
        augment.get("abilityId"): augment["icon_url"]
        for group in data["abilityAugments"].values()
        for augment in group
    }
    assert augments["dawnbreaker_break_of_dawn_dc"].endswith("dawnbreaker_break_of_dawn.png")
    assert augments["dawnbreaker_luminosity_dc"].endswith("dawnbreaker_luminosity.png")


def test_local_icon_paths_exist():
    data = load_database()
    for record in data["antiques"] + data["souvenirs"]:
        url = record.get("icon_url", "")
        if url.startswith("/static/"):
            assert os.path.isfile(os.path.join(ROOT, url.lstrip("/"))), url
    for hero in data["heroes"]:
        for item in hero.get("items", []):
            url = item.get("icon_url", "")
            if url.startswith("/static/"):
                assert os.path.isfile(os.path.join(ROOT, url.lstrip("/"))), url
