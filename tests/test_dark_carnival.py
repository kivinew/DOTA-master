"""Offline replay import and display, based on dc_replay's documented output."""
import json
import subprocess
import sys

import pytest
from analysis import dark_carnival as dc
from analysis.icons import item_tooltip


def _extract():
    return {'match_id': '123456', 'difficulty': 2, 'max_round': 4, 'stars': [3, -1, 0],
            'players': [{'slot': 0, 'hero': 'npc_dota_hero_axe',
                         'final': {'level': 8, 'deaths': 0, 'lives_left': 2,
                                   'lives_bought': 0, 'relics': [
                                       {'relic': 'item_dark_carnival_relic_eldwurms_heart', 'level': 1},
                                       {'relic': 'item_dark_carnival_relic_unrecognized', 'level': None}],
                                   'items': [{'item': 'item_dc_ballista', 'sockets': [
                                       {'augment': 'item_dark_carnival_affix_example', 'level': 2}]}]},
                         'skill_order': ['axe_berserkers_call'],
                         'rounds': {'1': {'gold': 50}}}]}


def test_import_and_load_preserves_missing_and_zero_values(tmp_path, monkeypatch):
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    path = dc.save_extract(_extract())
    assert json.loads(open(path, encoding='utf8').read())['players'][0]['rounds']['1']['gold'] == 50
    view = dc.load_event_view(123456)
    assert view['difficulty'] == 2 and view['stars'] == [3, None, 0]
    player = view['players'][0]
    assert player['hero'] == 'Axe'
    assert player['souvenirs'][0]['name'] == "Slyrak's Heart"
    assert player['souvenirs'][1]['id'] is None
    assert dict(player['stats'])['Смерти'] == 0
    assert dict(player['stats'])['Тома куплены'] is None
    assert player['items'][0]['name'] == 'Ballista'
    assert player['items'][0]['sockets'][0]['level'] == 2
    assert player['skills'] == ['axe_berserkers_call']


def test_no_untrusted_paths_or_non_event_extracts(tmp_path, monkeypatch):
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    for data in [{**_extract(), 'match_id': '../1'}, {**_extract(), 'max_round': 0},
                 {**_extract(), 'players': _extract()['players'] * 2},
                 {**_extract(), 'players': [{'slot': 0, 'final': None}]}]:
        with pytest.raises(ValueError):
            dc.save_extract(data)
    assert dc.load_event_view('../1') is None
    (tmp_path / 'dark_carnival_123456.json').write_text('{broken', encoding='utf8')
    assert dc.load_event_view(123456) is None


def test_souvenir_description_does_not_invent_values():
    text = item_tooltip("Slyrak's Heart", 12358)
    assert 'dragon' in text.lower() and '[…]' in text and '%kill_count%' not in text
    assert '<br>' not in text and 'значения' in text
    assert item_tooltip('Ballista', 12354) == 'Ballista'


def test_replay_stats_render_when_api_is_unavailable(tmp_path, monkeypatch):
    import app as webapp
    from analysis import macro_analyzer, stratz_fetcher, stats_engine
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    dc.save_extract(_extract())
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_matches': []})
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: None)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: None)
    with webapp.app.test_client() as client:
        response = client.get('/match/123456?source=opendota')
    html = response.get_data(as_text=True)
    assert response.status_code == 503  # API remains unavailable; replay is separate
    assert 'данные повтора' in html and 'Сувениры' in html
    assert 'Slyrak&#39;s Heart' in html and '/static/items/dark_carnival/12358.png' in html
    assert 'Смерти: 0' in html and 'Тома куплены: —' in html
    assert 'Звёзды по раундам: 3, —, 0' in html
    assert 'Ballista' in html and 'item_dark_carnival_affix_example' in html
    assert 'axe_berserkers_call' in html and 'золото 50' in html


def test_cli_imports_json_and_checks_match_id(tmp_path):
    # Validation is exercised without modifying the real games directory by using a mismatch.
    p = tmp_path / 'extract.json'
    p.write_text(json.dumps(_extract()), encoding='utf8')
    result = subprocess.run([sys.executable, 'scripts/import_dark_carnival.py', '--json', str(p),
                             '--match-id', '123457'], capture_output=True, text=True)
    assert result.returncode == 1 and 'не совпадает' in result.stderr


@pytest.mark.parametrize('source', ['opendota', 'stratz'])
def test_replay_shown_alongside_both_match_sources(tmp_path, monkeypatch, source):
    import app as webapp
    from analysis import macro_analyzer, stratz_fetcher, stats_engine
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    dc.save_extract(_extract())
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    player = {'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 2,
              'kills': 3, 'deaths': 1, 'assists': 2, 'item_0': 1}
    details = {'match_id': 123456, 'duration': 1200, 'radiant_win': True,
               'players': [player], 'game_mode': 19}
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: details)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: details)
    with webapp.app.test_client() as client:
        response = client.get(f'/match/123456?source={source}')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'Балаган безумия · данные повтора' in html
    assert 'Slyrak&#39;s Heart' in html and 'Смерти: 0' in html
    assert '/static/items/blink.png' in html  # API inventory remains independent


def test_cli_success_with_mock_parser(tmp_path, monkeypatch, capsys):
    from scripts import import_dark_carnival as importer
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    monkeypatch.setattr(importer.subprocess, 'run', lambda args, **kw:
                        subprocess.CompletedProcess(args, 0, stdout=json.dumps(_extract()).encode(), stderr=b''))
    monkeypatch.setattr(sys, 'argv', ['import_dark_carnival.py', '--replay', 'a.dem', '--parser', 'dc_replay',
                                     '--match-id', '123456'])
    assert importer.main() == 0
    assert dc.load_event_view('123456')['players'][0]['hero'] == 'Axe'
    assert 'Проверьте' in capsys.readouterr().out


@pytest.mark.parametrize('source', ['opendota', 'stratz'])
def test_souvenirs_appear_next_to_matching_hero_only(tmp_path, monkeypatch, source):
    import app as webapp
    from analysis import macro_analyzer, stratz_fetcher, stats_engine
    monkeypatch.setattr(dc, 'GAMES_DIR', str(tmp_path))
    data = _extract()
    data['parser'] = 'gem-dota'; data['match_id_verified'] = True
    dc.save_extract(data)
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    details = {'match_id': 123456, 'duration': 1200, 'radiant_win': True, 'game_mode': 19,
               'players': [{'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 2},
                           {'player_slot': 1, 'hero_id': 2}]}
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: details)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: details)
    with webapp.app.test_client() as client:
        html = client.get(f'/match/123456?source={source}').get_data(as_text=True)
    scoreboard = html.split('aria-label="Составы и статистика игроков"', 1)[1].split('</section>', 1)[0]
    assert scoreboard.count('Сувениры Axe из повтора') == 1
    assert '/static/items/dark_carnival/12358.png' in scoreboard
    assert 'ID прочитан из повтора' in html
    details['players'][0]['hero_id'] = 1  # same slot but another hero
    with webapp.app.test_client() as client:
        html = client.get(f'/match/123456?source={source}').get_data(as_text=True)
    scoreboard = html.split('aria-label="Составы и статистика игроков"', 1)[1].split('</section>', 1)[0]
    assert 'Сувениры Axe из повтора' not in scoreboard
    assert 'Балаган безумия · данные повтора' in html
