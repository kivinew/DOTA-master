# -*- coding: utf-8 -*-
"""Тесты analysis/fetcher.py без сети: нормализация и конвертация SteamID."""

from analysis.fetcher import (
    _steam_id64_to_account_id,
    _account_id_to_steam_id64,
    get_hero_name,
    normalize_open_dota_match,
)


def test_steam_id_roundtrip():
    sid64 = "76561198001364885"
    assert _account_id_to_steam_id64(_steam_id64_to_account_id(sid64)) == int(sid64)


def _raw(**kw):
    base = {"match_id": 123, "match_time": 1700000000, "hero_id": 45,
            "hero_name": "Pugna", "player_slot": 0, "radiant_win": True,
            "kills": 5, "deaths": 3, "assists": 10, "gold_per_min": 600,
            "xp_per_min": 700, "last_hits": 150, "game_mode": 22,
            "lobby_type": 7, "duration": 2400}
    base.update(kw)
    return base


def test_normalize_win_loss_by_side():
    assert normalize_open_dota_match(_raw(), None)["result"] == "win"
    # Dire-слот (128) при победе Radiant — поражение
    assert normalize_open_dota_match(
        _raw(player_slot=128, radiant_win=True), None)["result"] == "loss"


def test_normalize_fields():
    g = normalize_open_dota_match(_raw(), None)
    assert (g["hero"], g["kills"], g["deaths"], g["assists"]) == ("Pugna", 5, 3, 10)
    assert (g["gpm"], g["xpm"], g["last_hits"]) == (600, 700, 150)
    assert g["source"] == "opendota"
    assert (g["hero_id"], g["player_slot"]) == (45, 0)


def test_normalize_prefers_enriched_player():
    enriched = {"player_data": {0: {"kills": 9, "deaths": 1, "assists": 20,
                                    "gold_per_min": 700, "xp_per_min": 800,
                                    "last_hits": 200, "is_our_player": True,
                                    "is_radiant": True}},
                "radiant_win": True, "duration": 2400,
                "game_mode": 22, "lobby_type": 7}
    g = normalize_open_dota_match(_raw(kills=0), enriched)
    assert (g["kills"], g["deaths"], g["assists"]) == (9, 1, 20)


def test_hero_name_fallback_table():
    assert get_hero_name(45) == "Pugna"
    assert get_hero_name(150) == "Bex"
    assert get_hero_name(999999) == "Hero_999999"


def test_macro_hero_name_uses_shared_fallback_for_bex():
    from analysis.macro_analyzer import _hero_name
    assert _hero_name(150) == "Bex"


def test_open_dota_match_with_hero_150_is_named_bex():
    match = normalize_open_dota_match(_raw(hero_id=150, hero_name=""), None)
    assert match["hero"] == "Bex"


def test_opendota_fresh_view_retains_mode_id_for_filter(monkeypatch):
    from analysis import web_fetcher
    monkeypatch.setattr(web_fetcher, 'fetch_matches_from_web', lambda *a, **k: [{
        'match_id': 42, 'hero_id': 45, 'player_slot': 0, 'radiant_win': True,
        'game_mode': 22, 'average_rank': 44, 'duration': 1800, 'start_time': 1}])
    result = web_fetcher.get_fresh_view('123', limit=1)[0]
    assert result['game_mode'] == 'Ranked Archon [4]'
    assert result['game_mode_id'] == 22
