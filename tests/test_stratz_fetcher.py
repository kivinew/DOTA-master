# -*- coding: utf-8 -*-
"""Тесты analysis/stratz_fetcher.py без сети: нормализация матчей Stratz."""

import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analysis.stratz_fetcher import normalize_stratz_match, _hero_display_name


def _match(**kw):
    players = kw.pop("players", None)
    if players is None:
        players = [{
            "playerSlot": 0,
            "heroId": 45,
            "isRadiant": True,
            "isVictory": True,
            "steamAccountId": 41099157,
            "kills": 7,
            "deaths": 2,
            "assists": 14,
            "numLastHits": 220,
            "numDenies": 8,
            "goldPerMinute": 650,
            "experiencePerMinute": 720,
            "level": 25,
            "networth": 18000,
        }]
    base = {
        "id": 7000000001,
        "startDateTime": "2026-09-12T05:30:00Z",
        "durationSeconds": 2400,
        "gameMode": 22,
        "lobbyType": 7,
        "radiantWin": True,
        "players": players,
    }
    base.update(kw)
    return base


def test_normalize_basic_win():
    g = normalize_stratz_match(_match(), 41099157)
    assert g is not None
    assert g["match_id"] == 7000000001
    assert g["source"] == "stratz"
    assert g["result"] == "win"
    assert g["hero"] == "Pugna"
    assert g["kills"] == 7
    assert g["deaths"] == 2
    assert g["assists"] == 14
    assert g["gpm"] == 650
    assert g["xpm"] == 720
    assert g["last_hits"] == 220
    assert g["denies"] == 8
    assert g["level"] == 25
    assert g["net_worth"] == 18000
    # Дата в локальном времени (UTC+7): 05:30 UTC -> 12:30 +07
    assert g["date"] == "2026-09-12"
    assert "+07" in g["date_full"]


def test_normalize_loss():
    g = normalize_stratz_match(_match(players=[{
        "playerSlot": 128,
        "heroId": 45,
        "isRadiant": False,
        "isVictory": False,
        "steamAccountId": 41099157,
        "kills": 1, "deaths": 9, "assists": 2,
        "numLastHits": 100, "numDenies": 1,
        "goldPerMinute": 300, "experiencePerMinute": 350,
        "level": 18, "networth": 8000,
    }]), 41099157)
    assert g["result"] == "loss"
    assert g["kills"] == 1
    assert g["deaths"] == 9


def test_normalize_finds_player_by_account_id():
    # В матче двое игроков; должен выбраться тот, чей steamAccountId == account_id
    players = [
        {"playerSlot": 1, "heroId": 1, "isRadiant": True, "isVictory": True,
         "steamAccountId": 999, "kills": 0, "deaths": 0, "assists": 0,
         "numLastHits": 0, "numDenies": 0, "goldPerMinute": 0,
         "experiencePerMinute": 0, "level": 1, "networth": 0},
        {"playerSlot": 0, "heroId": 45, "isRadiant": True, "isVictory": True,
         "steamAccountId": 41099157, "kills": 11, "deaths": 1, "assists": 5,
         "numLastHits": 300, "numDenies": 4, "goldPerMinute": 800,
         "experiencePerMinute": 900, "level": 30, "networth": 25000},
    ]
    g = normalize_stratz_match(_match(players=players), 41099157)
    assert g["kills"] == 11
    assert g["hero"] == "Pugna"


def test_normalize_missing_match_id():
    assert normalize_stratz_match({}, 41099157) is None


def test_hero_display_name_fallback():
    # hero_id=45 -> Pugna из embedded-таблицы fetcher.get_hero_name
    assert _hero_display_name(45) == "Pugna"
    assert _hero_display_name(999999).startswith("Hero_")
