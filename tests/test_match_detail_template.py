# -*- coding: utf-8 -*-
"""Regression coverage for compact match summary UI."""

from flask import render_template

from app import app


def _render_overview(players, analysis=None, game_mode=22):
    from analysis.match_view import prepare_match_view
    from analysis.macro_analyzer import _hero_name
    from analysis.talents import build_talent_tree
    player = players[0]
    match = {'match_id': 9098079575, 'duration': 1200, 'radiant_win': True, 'game_mode': game_mode,
             'radiant_score': 24, 'dire_score': 18, 'players': players, 'picks_bans': []}
    with app.test_request_context('/match/9098079575'):
        return render_template('match_overview.html', match=match, player=player,
            hero_name=_hero_name, match_date='', actual_source='opendota', requested_source='opendota',
            view=prepare_match_view(match, player, _hero_name),
            talent_tree=build_talent_tree(player['hero_id'], player.get('ability_upgrades_arr')),
            opendota_analysis=analysis)


def test_hero_150_renders_as_bex_with_the_correct_portrait_slug():
    html = _render_overview([{'player_slot': 0, 'hero_id': 150, 'kills': 1,
                              'deaths': 2, 'assists': 3}])
    assert 'hero_bex.png' in html or '/heroes/bex.png' in html
    assert 'alt="Bex"' in html and '>Bex</span>' in html
    assert 'Hero_150' not in html


def test_bex_portrait_uses_a_local_asset_and_renders_resolved_name():
    html = _render_overview([{'player_slot': 0, 'hero_id': 150, 'kills': 1,
                              'deaths': 2, 'assists': 3}])
    assert 'src="/static/heroes/bex.png"' in html
    assert 'alt="Bex"' in html and 'Hero_150' not in html


def test_match_detail_score_lives_in_team_header():
    player = {'player_slot': 0, 'hero_id': 74, 'kills': 4, 'deaths': 2, 'assists': 10,
              'item_0': 1953, 'item_1': 1}
    enemy = {'player_slot': 128, 'hero_id': 2, 'kills': 8, 'deaths': 4, 'assists': 4}
    html = _render_overview([player, enemy])
    header = html.split('class="score-teams"', 1)[1].split('class="score-sub"', 1)[0]
    assert header.count('>24</span>') == 1 and header.count('>18</span>') == 1
    assert 'МОЙ KDA' in html and '7.0' in html and '3.0' in html
    assert 'Контрпик' in html and 'item-tooltip' in html
    assert html.count('data-tooltip="Sabatons of Mordiggian') == 1
    assert '/static/items/blink.png' in html and '5950' in html


def test_talent_panel_renders_separately_with_selected_and_missing_states():
    from analysis.talents import build_talent_tree
    tree = build_talent_tree(56, [523, 5992])
    with app.test_request_context('/'):
        html = render_template('_talent_tree.html', talent_tree=tree)
        missing = render_template('_talent_tree.html', talent_tree=build_talent_tree(56, None))
    assert 'Таланты' in html and html.count('talent-row') == 4
    assert html.count('is-selected') == 2 and ' — выбран' in html
    assert 'Данные о выборе талантов' not in html
    assert 'Данные о выборе талантов' in missing and 'is-selected' not in missing


def test_ability_tooltip_and_items_keep_english_names_with_russian_descriptions(monkeypatch):
    from analysis import icons
    monkeypatch.setitem(icons._ITEM_RU_CACHE, 'blink', {'dname': 'Кинжал скачка', 'desc': 'Перемещает героя.'})
    player = {'player_slot': 0, 'hero_id': 56, 'kills': 4, 'deaths': 2, 'assists': 3,
              'ability_upgrades_arr': [5260], 'item_0': 1}
    html = _render_overview([player])
    assert 'Searing Arrows' in html and 'Клинкза' in html
    assert 'Blink Dagger' in html and 'Перемещает героя.' in html
    assert 'Кинжал скачка' not in html and 'Опаляющие стрелы' not in html


def test_item_inventory_is_not_duplicated_and_notes_survive():
    player = {'player_slot': 0, 'hero_id': 56, 'kills': 4, 'deaths': 2, 'assists': 3,
              'item_0': 1, 'items_available_for_notes': True}
    analysis = {'skill_build': {'notes': []}, 'item_build': {'notes': ['Уникальная рекомендация']}}
    html = _render_overview([player], analysis)
    assert html.count('/static/items/blink.png') == 1
    assert 'Уникальная рекомендация' in html
    partial = _render_overview([{**player, 'item_0': None}], analysis)
    assert 'Предметы недоступны' in partial and '/static/items/blink.png' not in partial


def test_contribution_cards_use_actual_and_reference_on_the_same_scale():
    rows = [
        {'label': 'Убийства', 'percent': 0, 'baseline': 20},
        {'label': 'GPM', 'percent': 47.5, 'baseline': 20},
        {'label': 'XPM', 'percent': 20, 'baseline': 20},
    ]
    with app.test_request_context('/'):
        html = render_template('_contribution.html', contribution_rows=rows)
        unavailable = render_template('_contribution.html', contribution_rows=[])
    assert html.count('class="contrib-card"') == 3
    assert html.count('class="contrib-progress"') == 3
    assert html.count('class="contrib-reference-marker" value="20" max="100"') == 3
    assert 'value="0" max="100"' in html and 'value="47.5" max="100"' in html
    assert html.count('Ориентир <strong>20%</strong>') == 3
    assert 'не обязательная цель' in html and 'не включают помощи' in html
    assert 'Вклад недоступен' in unavailable and '<progress' not in unavailable


def test_compact_lineup_keeps_full_names_accessible_and_escapes_them():
    player = {'player_slot': 0, 'hero_id': 56, 'personaname': 'A very long "player" <name>',
              'item_0': 1, 'item_neutral': 389}
    html = _render_overview([player])
    lineup = html.split('aria-label="Составы и статистика игроков"', 1)[1].split('</section>', 1)[0]
    assert '<th scope="col">Герой / игрок</th>' in lineup
    assert '<th>Игрок</th>' not in lineup
    assert 'class="stratz-scoreboard-identity"' in lineup
    assert 'class="stratz-scoreboard-hero" title="Clinkz"' in lineup
    escaped = 'A very long &#34;player&#34; &lt;name&gt;'
    assert f'title="{escaped}" data-tooltip="{escaped}"' in lineup
    assert f'aria-label="Игрок: {escaped}"' in lineup
    assert 'tabindex="0"' in lineup and 'Нейтральный предмет:' in lineup
    assert 'colspan="13"' in lineup and 'colspan="14"' not in lineup


def test_scoreboard_displays_separate_team_averages():
    player = {'player_slot': 0, 'hero_id': 56, 'kills': 4, 'deaths': 2, 'assists': 6,
              'last_hits': 100, 'denies': 10, 'imp': -10}
    ally = {'player_slot': 1, 'hero_id': 3, 'kills': 8, 'deaths': 4, 'assists': 12,
            'last_hits': 200, 'denies': 20, 'imp': 10}
    enemy = {'player_slot': 128, 'hero_id': 2, 'kills': 20, 'deaths': 5, 'imp': 10}
    enemy_ally = {'player_slot': 129, 'hero_id': 4, 'kills': 40, 'deaths': 7, 'imp': 30}
    html = _render_overview([player, ally, enemy, enemy_ally])
    lineup = html.split('aria-label="Составы и статистика игроков"', 1)[1].split('</section>', 1)[0]
    assert 'Среднее отдельно по доступным игрокам каждой команды' in lineup
    assert 'роли и контекст различаются' in lineup
    assert '<th scope="row">Среднее Radiant</th>' in lineup
    assert '<th scope="row">Среднее Dire</th>' in lineup
    assert 'Убийства: 4; среднее по команде: 6 (игроков: 2); разница: -2.00' in lineup
    assert 'Убийства: 20; среднее по команде: 30 (игроков: 2); разница: -10.00' in lineup
    assert 'Смерти: 2; среднее по команде: 3' in lineup
    assert 'IMP: -10; среднее по команде: 0' in lineup
    assert 'Уровень: данные недоступны' in lineup
    assert 'class="score-metric-track"' in lineup and 'max="200"' in lineup
    assert 'Урон героям: среднее команды Radiant по доступным игрокам; n=0' in lineup


def test_event_items_and_unknown_ids_render_in_the_inventory():
    player = {'player_slot': 0, 'hero_id': 56, 'item_0': '12354',
              'item_1': 999999, 'item_neutral': 12358}
    html = _render_overview([player])
    assert 'data-tooltip="Ballista"' in html
    assert '/static/items/dark_carnival/12354.png' in html
    assert 'Нейтральный предмет: Slyrak&#39;s Heart' in html
    assert '/static/items/dark_carnival/12358.png' in html
    assert 'Item_999999' in html and '/static/items/item_placeholder.svg' in html


def test_neutral_item_renders_when_other_slots_are_unavailable():
    html = _render_overview([{'player_slot': 0, 'hero_id': 56, 'items_available': False,
                              'item_neutral': 12358}])
    assert '/static/items/dark_carnival/12358.png' in html
    assert 'Данные о слоте недоступны' in html


def test_event_hides_regular_skill_and_item_notes_even_when_data_is_complete():
    p = {'player_slot': 0, 'hero_id': 45, 'item_0': 12354, 'items_available_for_notes': True,
         'ability_upgrades_arr': [5186]}
    analysis = {'skill_build': {'notes': ['PvP прокачка']}, 'item_build': {'notes': ['PvP сборка']}}
    html = _render_overview([p], analysis, game_mode=19)
    assert 'PvP прокачка' not in html and 'PvP сборка' not in html
    assert 'Балаган безумия: общие советы' in html
    assert 'Контрпик' not in html


def test_unknown_mode_does_not_receive_pvp_build_recommendations():
    p = {'player_slot': 0, 'hero_id': 45, 'item_0': 1, 'items_available_for_notes': True,
         'ability_upgrades_arr': [5186]}
    html = _render_overview([p], {'skill_build': {'notes': ['PvP прокачка']},
                                  'item_build': {'notes': ['PvP сборка']}}, game_mode=None)
    assert 'PvP прокачка' not in html and 'PvP сборка' not in html
    assert 'нет проверенных рекомендаций' in html
