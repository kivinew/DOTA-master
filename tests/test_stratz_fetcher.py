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


# ── get_fresh_view (секция «Свежие матчи») ────────────────────────────────────

import analysis.stratz_fetcher as sf


def _fresh_players(**me_kw):
    me = {
        "playerSlot": 0, "heroId": 45, "isRadiant": True, "isVictory": True,
        "steamAccountId": 41099157, "kills": 7, "deaths": 2, "assists": 14,
    }
    me.update(me_kw)
    return [me]


def test_get_fresh_view_normalizes(monkeypatch):
    payload = {"player": {"matches": [
        {"id": 9001, "startDateTime": "2026-12-03T10:00:00.000Z",
         "durationSeconds": 2530, "gameMode": 0,
         "players": _fresh_players()},
    ]}}
    monkeypatch.setattr(sf, "_graphql", lambda *a, **k: payload)
    out = sf.get_fresh_view(41099157, limit=20)
    assert len(out) == 1
    m = out[0]
    assert m["hero"] == "Pugna"
    assert m["match_id"] == "9001"
    assert m["result"] == "win"
    assert m["K"] == 7 and m["D"] == 2 and m["A"] == 14
    assert m["duration"] == "42:10"
    assert m["side"] == "Radiant"
    assert "2026-12-03" in m["date"]
    assert "min назад" in m["time_ago"] or "ч" in m["time_ago"] or "дн" in m["time_ago"]


def test_get_fresh_view_empty(monkeypatch):
    monkeypatch.setattr(sf, "_graphql", lambda *a, **k: {"player": None})
    assert sf.get_fresh_view(41099157) == []
    monkeypatch.setattr(sf, "_graphql", lambda *a, **k: {})
    assert sf.get_fresh_view(41099157) == []


def test_match_details_normalizes_stratz_players_and_dire_slots(monkeypatch):
    calls = []
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    def query(q, variables):
        calls.append((q, variables))
        return {'match': _match(didRadiantWin=False, players=[
            {'steamAccountId': 41099157, 'heroId': 45, 'playerSlot': 5,
             'isRadiant': False, 'isVictory': True, 'kills': 7, 'deaths': 2,
             'assists': 14, 'heroDamage': 20000, 'towerDamage': None,
             'item0Id': 119},
            {'steamAccountId': None, 'heroId': 2, 'playerSlot': 1, 'isRadiant': True},
        ])}
    monkeypatch.setattr(sf, '_graphql', query)
    match = sf.get_match_details(7000000001)
    assert calls[0][1] == {'matchId': 7000000001}
    assert 'match(id: $matchId)' in calls[0][0]
    me = match['players'][0]
    assert me['player_slot'] == 128 and me['win'] == 1
    assert me['hero_damage'] == 20000 and me['item_0'] == 119
    assert 'tower_damage' not in me
    assert match['radiant_win'] is False and match['duration'] == 2400
    assert match['players'][1]['player_slot'] == 1


def test_match_details_retries_basic_query_on_graphql_failure(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    calls = []
    def query(q, variables):
        calls.append(q)
        return None if len(calls) < 4 else {'match': _match()}
    monkeypatch.setattr(sf, '_graphql', query)
    assert sf.get_match_details(7000000001)['players'][0]['hero_id'] == 45
    assert len(calls) == 5 and 'pickBans' not in calls[1]
    assert 'query MatchDraft' in calls[4]
    assert 'abilities { abilityId }' not in calls[2]
    assert 'heroDamage' in calls[2] and 'heroDamage' not in calls[3]


def test_match_details_no_token_or_wrong_match(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', '')
    monkeypatch.setattr(sf, '_graphql', lambda *a: (_ for _ in ()).throw(AssertionError('unexpected request')))
    assert sf.get_match_details(1) is None
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(sf, '_graphql', lambda *a: {'match': _match()})
    assert sf.get_match_details(1) is None


def test_graphql_uses_stratz_user_agent(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    captured = {}
    def post(url, payload, **kw):
        captured.update(kw['headers'])
        return {'data': {}}
    monkeypatch.setattr(sf, 'post_json', post)
    sf._graphql('query { x }', {})
    assert captured['User-Agent'] == 'STRATZ_API'
    assert captured['Authorization'] == 'Bearer test-token'


def test_match_details_preserves_ability_history(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(sf, '_graphql', lambda q, variables: {'match': _match(players=[{
        'playerSlot': 0, 'heroId': 56, 'isRadiant': True,
        'abilities': [{'abilityId': 523}, {'abilityId': 5992}, None]}])})
    player = sf.get_match_details(7000000001)['players'][0]
    assert player['ability_upgrades_arr'] == [523, 5992]


def test_match_details_preserves_draft_player_names_and_inventories(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    queries = []
    def graphql(query, variables):
        queries.append(query)
        return {'match': _match(players=[
            {'playerSlot': 0, 'heroId': 45, 'isRadiant': True,
             'steamAccount': {'name': 'Player'}, 'item0Id': 119, 'item1Id': None,
             'neutral0Id': 389, 'abilities': [{'abilityId': 5186}]},
            {'playerSlot': 5, 'heroId': 2, 'isRadiant': False, 'item0Id': None},
        ], pickBans=[
            {'order': 3, 'isPick': True, 'heroId': 45, 'isRadiant': True},
            {'order': 1, 'isPick': False, 'bannedHeroId': 1, 'isRadiant': False,
             'wasBannedSuccessfully': True},
        ])}
    monkeypatch.setattr(sf, '_graphql', graphql)
    result = sf.get_match_details(7000000001)
    assert 'pickBans' in queries[0] and 'steamAccount { name }' in queries[0]
    assert result['players'][0]['personaname'] == 'Player'
    assert result['players'][0]['item_0'] == 119 and result['players'][0]['item_neutral'] == 389
    assert result['players'][0]['items_available'] is True
    assert result['players'][1]['items_available'] is False
    assert [(p['hero_id'], p['is_pick']) for p in result['picks_bans']] == [(1, False), (45, True)]


def test_match_details_falls_back_without_draft_but_keeps_abilities(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    queries = []
    def graphql(query, variables):
        queries.append(query)
        if 'pickBans' in query:
            return None
        return {'match': _match(players=[{'playerSlot': 0, 'heroId': 45,
            'isRadiant': True, 'abilities': [{'abilityId': 5186}], 'item0Id': 119}])}
    monkeypatch.setattr(sf, '_graphql', graphql)
    result = sf.get_match_details(7000000001)
    assert len(queries) == 4
    assert result['draft_status'] == 'unavailable'
    assert result['picks_bans'] == []
    assert result['players'][0]['ability_upgrades_arr'] == [5186]
    assert result['players'][0]['item_0'] == 119


def test_draft_is_retrieved_independently_when_optional_player_fields_fail(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    calls = []
    def graphql(query, variables):
        calls.append(query)
        if 'steamAccount { name }' in query:
            return None  # one unsupported player field rejected the original combined query
        if 'query MatchDraft' in query:
            return {'match': {'id': 7000000001, 'pickBans': [
                {'order': 3, 'isPick': True, 'heroId': 45, 'isRadiant': True},
                {'order': 1, 'isPick': False, 'bannedHeroId': 1, 'isRadiant': False}]}}
        return {'match': _match(players=[{'playerSlot': 0, 'heroId': 45,
            'isRadiant': True, 'abilities': [{'abilityId': 5186}], 'item0Id': 119}])}
    monkeypatch.setattr(sf, '_graphql', graphql)
    result = sf.get_match_details(7000000001)
    assert len(calls) == 3 and result['draft_status'] == 'available'
    assert [(p['hero_id'], p['is_pick']) for p in result['picks_bans']] == [(1, False), (45, True)]
    assert result['players'][0]['ability_upgrades_arr'] == [5186]
    assert result['players'][0]['item_0'] == 119


def test_draft_uses_smaller_schema_when_optional_draft_fields_fail(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    def graphql(query, variables):
        if 'steamAccount { name }' in query or 'wasBannedSuccessfully' in query:
            return None
        if 'query MatchDraft' in query:
            return {'match': {'id': 7000000001, 'pickBans': [
                {'order': 2, 'isPick': False, 'heroId': 1, 'isRadiant': True}]}}
        return {'match': _match()}
    monkeypatch.setattr(sf, '_graphql', graphql)
    result = sf.get_match_details(7000000001)
    assert result['draft_status'] == 'available'
    assert result['picks_bans'][0]['hero_id'] == 1
    assert result['picks_bans'][0]['successful'] is None


def test_draft_query_does_not_mix_different_match(monkeypatch):
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    def graphql(query, variables):
        if 'steamAccount { name }' in query:
            return None
        if 'query MatchDraft' in query:
            return {'match': {'id': 42, 'pickBans': [{'isPick': True, 'heroId': 1}]}}
        return {'match': _match()}
    monkeypatch.setattr(sf, '_graphql', graphql)
    result = sf.get_match_details(7000000001)
    assert result['picks_bans'] == [] and result['draft_status'] == 'unavailable'
