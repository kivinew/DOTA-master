# -*- coding: utf-8 -*-
"""Coverage for the Dark Carnival reference page and checked-in data snapshot."""
import json
from pathlib import Path

from analysis.dark_carnival_database import load_database
import app as webapp


def test_database_snapshot_has_complete_pools_and_builds():
    data = load_database()
    assert data["meta"]["build"] == "7031"
    assert len(data["heroes"]) == 31
    assert len(data["souvenirs"]) == 186
    assert len(data["antiques"]) == 35
    assert len(data["abilityAugments"]) == 31
    assert all(hero.get("main") and hero.get("flex") for hero in data["heroes"])
    assert all("alternatives" in antique for antique in data["antiques"])
    assert data["provenance"]["source_commit"]


def test_dark_carnival_page_renders_snapshot_metadata():
    response = webapp.app.test_client().get("/dark-carnival")
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert "Балаган безумия" in html
    assert "7031" in html
    assert "dark-carnival.js" in html


def test_dark_carnival_data_endpoint_returns_reference_dataset():
    response = webapp.app.test_client().get("/api/dark-carnival/data")
    assert response.status_code == 200
    assert response.headers["Content-Type"].startswith("application/json")
    assert response.headers["Cache-Control"] == "public, max-age=300"
    payload = response.get_json()
    assert payload["meta"]["patch"] == "7.42b"
    assert payload["heroes"][0]["main"]
    assert payload["mode"]["shopWeights"]["rareAffixChance"] == 0.08
    assert len(payload["communityStats"]["heroes"]) == 31
    assert payload["communityStats"]["meta"]["source"] == "SweetDotaHub — Балаган безумия"
    winner_items = payload["communityStats"]["winnerItemUse"]
    assert len(winner_items) == 31
    assert set(winner_items) == {hero["id"] for hero in payload["heroes"]}
    assert winner_items["axe"]["items"]
    assert all(0 < item["winInventoryPct"] <= 100 for row in winner_items.values() for item in row["items"])
    assert "not drop odds" in payload["communityStats"]["meta"]["method"]
    assert payload["communityStats"]["meta"]["profileDataCoverage"].startswith("31/31")


def test_every_souvenir_icon_is_served_from_local_static_storage():
    data = load_database()
    client = webapp.app.test_client()
    for souvenir in data["souvenirs"]:
        path = souvenir["icon_url"]
        response = client.get(path)
        assert response.status_code == 200, (souvenir["name"], path)
        assert response.mimetype == "image/png", (souvenir["name"], path)


def test_antique_sockets_and_icon_urls_are_exposed():
    data = load_database()
    sockets = {antique["id"]: antique.get("sockets") for antique in data["antiques"]}
    assert sockets["item_dc_apex"] == 5
    assert sockets["item_dc_vindicators_axe"] == 5
    payload = webapp.app.test_client().get("/api/dark-carnival/data").get_json()
    assert all(antique.get("icon_url") for antique in payload["antiques"])
    assert all(souvenir.get("icon_url") for souvenir in payload["souvenirs"])


def test_database_is_valid_json_and_documented():
    path = Path(__file__).resolve().parents[1] / "data" / "dark_carnival_database.json"
    parsed = json.loads(path.read_text(encoding="utf-8"))
    assert parsed["provenance"]["retrieved"] == "2026-12-14"
    docs = path.with_name("DARK_CARNIVAL_DATABASE.md").read_text(encoding="utf-8")
    assert "вероятность конкретного сувенира" in docs


def test_troll_warlord_shop_pool_matches_site_list():
    data = load_database()
    hero = next(hero for hero in data["heroes"] if hero["id"] == "troll_warlord")
    falcon = next(item for item in hero["items"] if item["id"] == "item_falcon_blade")
    assert falcon["name"] == "Falcon Blade"
    assert falcon["cost"] == 1125
    assert len(hero["items"]) == 18


def test_match_overview_renders_local_souvenir_icons():
    from flask import render_template
    from analysis.match_view import prepare_match_view
    from analysis.macro_analyzer import _hero_name
    from analysis.talents import build_talent_tree
    player = {'player_slot': 0, 'hero_id': 74, 'kills': 4, 'deaths': 2, 'assists': 10, 'item_0': 1953}
    enemy = {'player_slot': 128, 'hero_id': 2, 'kills': 8, 'deaths': 4, 'assists': 4}
    match = {'match_id': 9098079575, 'duration': 1200, 'radiant_win': True, 'game_mode': 15,
             'radiant_score': 24, 'dire_score': 18, 'players': [player, enemy], 'picks_bans': []}
    event = {'players': [{'slot': 0, 'hero': 'Invoker', 'souvenirs': [
        {'id': 12438, 'slug': 'item_dark_carnival_relic_adepts_talon', 'name': "Adept's Talon", 'level': 2},
        {'id': None, 'slug': 'item_dark_carnival_relic_curse_whistle', 'name': 'Curse Whistle', 'level': 1}]}]}
    with webapp.app.test_request_context('/match/9098079575'):
        html = render_template('match_overview.html', match=match, player=player,
            hero_name=_hero_name, match_date='', actual_source='opendota', requested_source='opendota',
            view=prepare_match_view(match, player, _hero_name, event_data=event),
            talent_tree=build_talent_tree(player['hero_id'], player.get('ability_upgrades_arr')))
    assert '/static/items/dark_carnival/12438.png' in html
    assert '/static/items/dark_carnival/curse-whistle.png' in html
    assert 'https://dotaantiques.com' not in html
