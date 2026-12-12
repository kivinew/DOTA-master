"""Mode-aware recommendations; event and replay information must not leak PvP advice."""
import pytest
from analysis.match_guidance import recommendation_kind, midway_tips
from analysis.match_view import prepare_match_view


def _player(**changes):
    return {'player_slot': 0, 'hero_id': 2, 'kills': 1, 'deaths': 8, 'assists': 1,
            'gold_per_min': 20, 'xp_per_min': 30, **changes}


def _hero(hero_id):
    return {2: 'Axe', 45: 'Pugna'}.get(hero_id, str(hero_id))


@pytest.mark.parametrize('mode', [1, '22', 'ALL_PICK', 'TURBO'])
def test_competitive_guidance_only_for_supported_modes(mode):
    p = _player()
    view = prepare_match_view({'players': [p], 'game_mode': mode}, p, _hero)
    assert view['recommendation_kind'] == 'competitive'
    assert any('волнами крипов' in t for t in view['tips'])


@pytest.mark.parametrize('mode', [None, 18, 7, 9, 'UNKNOWN', 'other'])
def test_unknown_or_other_modes_do_not_receive_pvp_advice(mode):
    p = _player()
    view = prepare_match_view({'players': [p], 'game_mode': mode}, p, _hero)
    assert view['recommendation_kind'] == 'unknown' and view['tips'] == []


@pytest.mark.parametrize('mode', [19, 'EVENT', 15, 'CUSTOM'])
def test_generic_event_id_alone_does_not_confirm_midway(mode):
    p = _player()
    view = prepare_match_view({'players': [p], 'game_mode': mode}, p, _hero)
    assert view['recommendation_kind'] == 'event_unknown'
    assert all('Если это «Балаган безумия»' in tip for tip in view['tips'])
    assert not any('ориентира' in t or 'волнами крипов' in t for t in view['tips'])


def test_event_item_and_replay_identify_midway_but_not_other_explicit_mode():
    p = _player(item_0='12354')
    assert recommendation_kind({'game_mode': 19, 'players': [p]}) == 'midway'
    assert recommendation_kind({'game_mode': 15, 'players': [p]}) == 'midway'
    assert recommendation_kind({'players': [p]}) == 'midway'
    assert recommendation_kind({'game_mode': 7, 'players': [p]}) == 'unknown'
    assert recommendation_kind({'game_mode': 19, 'players': []}, {'players': []}) == 'midway'


def test_replay_observations_require_same_slot_and_hero():
    p = _player()
    event = {'players': [{'slot': 0, 'hero': 'Axe', 'stats': [('Жизни остались', 0)],
                          'souvenirs': [{'name': 'Slyrak'}]}]}
    tips = midway_tips(event, p, _hero)
    assert any('жизней: 0' in tip for tip in tips)
    assert any('Slyrak' in tip for tip in tips)
    event['players'][0]['hero'] = 'Pugna'
    tips = midway_tips(event, p, _hero)
    assert not any('жизней: 0' in tip or 'Slyrak' in tip for tip in tips)
    event['players'][0]['hero'] = 'Axe'
    assert not any('Slyrak' in tip for tip in midway_tips(event, _player(player_slot=128), _hero))


@pytest.mark.parametrize('source', ['opendota', 'stratz'])
def test_match_route_hides_pvp_recommendations_for_event(monkeypatch, source):
    import app as webapp
    from analysis import macro_analyzer, stratz_fetcher, stats_engine
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    p = _player(account_id=webapp.ACCOUNT_ID, item_0=12354, ability_upgrades_arr=[5186])
    details = {'match_id': 123456, 'duration': 1200, 'radiant_win': True,
               'players': [p], 'game_mode': 19}
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: details)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: details)
    with webapp.app.test_client() as client:
        response = client.get(f'/match/123456?source={source}')
    text = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'общие советы по механикам режима' in text
    assert 'У Помятыша' in text and 'Примочки' in text
    assert 'Контрпик' not in text and 'Сравнение с MVP' not in text
    assert 'волнами крипов и лагерями' not in text and 'на линии и в командных боях' not in text
    assert 'Билд отличается от стандартного' not in text
    assert '/static/items/dark_carnival/12354.png' in text


@pytest.mark.parametrize('source', ['opendota', 'stratz'])
def test_match_route_personalizes_from_local_replay_when_slot_and_hero_match(tmp_path, monkeypatch, source):
    import app as webapp
    from analysis import dark_carnival as dc, macro_analyzer, stratz_fetcher, stats_engine
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    dc.save_extract({'match_id': '123456', 'max_round': 2, 'difficulty': 1,
                     'players': [{'slot': 0, 'hero': 'npc_dota_hero_axe',
                                  'final': {'lives_left': 1, 'relics': [
                                      {'relic': 'item_dark_carnival_relic_eldwurms_heart', 'level': 1}],
                                      'items': [{'item': 'item_dc_ballista'}]}}]})
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    p = _player(account_id=webapp.ACCOUNT_ID, item_0=1)
    details = {'match_id': 123456, 'duration': 1200, 'radiant_win': True,
               'players': [p], 'game_mode': 19}
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: details)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: details)
    with webapp.app.test_client() as client:
        response = client.get(f'/match/123456?source={source}')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'На последнем снимке повтора осталось жизней: 1' in html
    assert 'На последнем снимке есть сувениры: Slyrak&#39;s Heart' in html
    assert '/static/items/dark_carnival/12354.png' in html
