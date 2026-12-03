# -*- coding: utf-8 -*-
"""Тесты analysis/stratz.py: GraphQL без сети (подмена fetch_json) и ссылки."""

import analysis.stratz as stratz
from analysis import config


def _reset(monkeypatch, token=""):
    monkeypatch.setattr(config, "STRATZ_TOKEN", token)


def _raw_match(match_id=8990206260, victory=True):
    return {
        "player": {
            "steamAccountId": 41099157,
            "matches": [{
                "id": match_id, "startDateTime": 1763700000, "durationSeconds": 2400,
                "gameMode": 22, "lobbyType": 7, "rank": 55,
                "players": [{
                    "heroId": 74, "isVictory": victory, "isRadiant": True,
                    "kills": 11, "deaths": 4, "assists": 15,
                    "goldPerMinute": 640, "experiencePerMinute": 720,
                    "numLastHits": 240, "position": 2, "imp": 14.2,
                }],
            }],
        }
    }


def test_no_token_means_no_requests(monkeypatch):
    _reset(monkeypatch, "")
    calls = {"n": 0}

    def boom(*args, **kwargs):
        calls["n"] += 1
        raise AssertionError("без токена запросов быть не должно")

    monkeypatch.setattr(stratz, "fetch_json", boom)
    assert stratz.is_configured() is False
    assert stratz.get_recent_matches(41099157) == []
    assert stratz.get_profile(41099157) == {}
    assert calls["n"] == 0


def test_recent_matches_normalized(monkeypatch):
    _reset(monkeypatch, "token")
    captured = {}

    def fake_fetch(url, **kwargs):
        captured["url"] = url
        captured["headers"] = kwargs.get("headers") or {}
        captured["payload"] = kwargs.get("payload") or {}
        return {"data": _raw_match()}

    monkeypatch.setattr(stratz, "fetch_json", fake_fetch)
    matches = stratz.get_recent_matches(41099157, take=5)

    assert captured["url"] == "https://api.stratz.com/graphql"
    assert captured["headers"]["Authorization"] == "Bearer token"
    assert captured["payload"]["variables"] == {"steamId": 41099157, "take": 5}

    assert len(matches) == 1
    match = matches[0]
    assert match["match_id"] == 8990206260
    assert match["result"] == "win" and match["side"] == "Radiant"
    assert (match["kills"], match["deaths"], match["assists"]) == (11, 4, 15)
    assert match["gpm"] == 640 and match["xpm"] == 720
    assert match["position"] == 2 and match["imp"] == 14.2
    assert match["source"] == "stratz"


def test_graphql_errors_are_swallowed(monkeypatch):
    _reset(monkeypatch, "token")
    monkeypatch.setattr(stratz, "fetch_json",
                        lambda *a, **kw: {"errors": [{"message": "Unauthorized"}]})
    assert stratz.get_recent_matches(41099157) == []


def test_matches_without_player_row_are_skipped(monkeypatch):
    _reset(monkeypatch, "token")
    raw = {"player": {"matches": [
        {"id": 1, "players": []},
        {"id": 2, "players": [{"heroId": 5, "isVictory": None}]},
    ]}}
    monkeypatch.setattr(stratz, "fetch_json", lambda *a, **kw: {"data": raw})
    assert stratz.get_recent_matches(41099157) == []


def test_summarize_counts_wins_and_imp(monkeypatch):
    _reset(monkeypatch, "token")
    raw = _raw_match()
    second = _raw_match(match_id=111, victory=False)
    second["player"]["matches"][0]["players"][0]["imp"] = 5.0
    raw["player"]["matches"].append(second["player"]["matches"][0])

    monkeypatch.setattr(stratz, "fetch_json", lambda *a, **kw: {"data": raw})
    summary = stratz.summarize(stratz.get_recent_matches(41099157))
    assert summary["games"] == 2
    assert (summary["wins"], summary["losses"]) == (1, 1)
    assert summary["win_rate"] == 50.0
    assert summary["avg_imp"] == 9.6


def test_service_links_cover_all_three_services():
    player = {l["name"]: l["url"] for l in stratz.player_links(41099157)}
    assert player["OpenDota"] == "https://www.opendota.com/players/41099157"
    assert player["Stratz"] == "https://stratz.com/players/41099157"
    assert player["Dotabuff"] == "https://www.dotabuff.com/players/41099157"

    match = {l["name"]: l["url"] for l in stratz.match_links(8990206260)}
    assert match["OpenDota"] == "https://www.opendota.com/matches/8990206260"
    assert match["Stratz"] == "https://stratz.com/matches/8990206260"
    assert match["Dotabuff"] == "https://www.dotabuff.com/matches/8990206260"
