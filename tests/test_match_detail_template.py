# -*- coding: utf-8 -*-
"""Regression coverage for compact match summary UI."""

from flask import render_template

from app import app


def test_match_detail_score_lives_in_team_header():
    match = {
        "match_id": 9098079575, "hero_name": "Invoker", "hero_id": 74,
        "result": "win", "radiant_win": True, "radiant_score": 24, "dire_score": 18,
        "tips": [], "skill_build": {"build": [], "notes": []},
        # 1953 — Sabatons of Mordiggian: нет ru-описания, шаблон не должен падать
        "item_build": {"items": [{"id": "1", "name": "Blink"},
                                {"id": 1953, "name": "Sabatons of Mordiggian"}], "notes": []},
        "kills": 4, "deaths": 2, "assists": 10, "kda": 7,
        "gpm": 500, "xpm": 600, "dpm": 300, "lhpm": 4,
        "tower_damage": 1000, "tower_part": 20, "kill_part": 30,
        "damage_part": 25, "gpm_part": 20, "xpm_part": 20, "lh_part": 20,
        "team_avg": {"gpm": 450, "xpm": 550, "deaths": 5},
        "mvp_radiant": None, "mvp_dire": None,
    }
    picks = [
        {"team": 0, "is_pick": True, "hero_id": 74, "hero_name": "Invoker",
         "kills": 4, "deaths": 2, "assists": 10, "position": 2, "hero_items": [1953]},
        {"team": 1, "is_pick": True, "hero_id": 2, "hero_name": "Axe",
         "kills": 8, "deaths": 4, "assists": 4, "position": 3, "hero_items": []},
    ]
    with app.test_request_context("/match/9098079575"):
        html = render_template(
            "match_detail.html", match=match, picks_bans=picks,
            counter_list=["Axe"], primary="Axe",
        )

    # Отдельного блока «Счет» больше нет — счёт живёт в шапке Radiant/Dire.
    assert "final-score" not in html
    assert 'class="dota-section-title">Счет' not in html
    assert html.count('draft-label-score">24') == 1
    assert html.count('draft-label-score">18') == 1
    assert html.index("RADIANT") < html.index('draft-label-score">24')
    assert "МОЙ KDA" in html and "KDA 7.0" in html
    assert "KDA 3.0" in html
    assert "counter-matchup" in html
    assert "item-tooltip" in html
    assert "item_placeholder.svg" in html
    assert "/static/items/blink.png" in html
    # Тултип предмета без ru-описания рендерится и в драфте, и в билде.
    assert html.count('data-tooltip="Sabatons of Mordiggian') >= 2
    assert "5950" in html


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
    match = {
        'match_id': 10, 'hero_name': 'Clinkz', 'hero_id': 56,
        'result': 'win', 'radiant_win': True, 'duration': 1000,
        'kills': 4, 'deaths': 2, 'assists': 3, 'kda': 3.5, 'gpm': 500, 'xpm': 500,
        'dpm': 100, 'lhpm': 5, 'tower_damage': 1000, 'tower_part': 10,
        'kill_part': 20, 'damage_part': 20, 'gpm_part': 20, 'xpm_part': 20, 'lh_part': 20,
        'team_avg': {'gpm': 500, 'xpm': 500, 'deaths': 3},
        'mvp_radiant': None, 'mvp_dire': None, 'tips': [],
        'skill_build': {'build': [{'id': 5260, 'name': 'Searing Arrows'}], 'notes': []},
        'item_build': {'items': [{'id': 1, 'name': 'Кинжал скачка'}], 'notes': []},
    }
    with app.test_request_context('/match/10'):
        html = render_template('match_detail.html', match=match, picks_bans=[], counter_list=[], primary=None)
    assert 'ability-tooltip-name">Searing Arrows' in html
    assert 'Клинкза' in html
    assert 'Blink Dagger' in html and 'Перемещает героя.' in html
    assert 'Кинжал скачка' not in html and 'ability-tooltip-name">Опаляющие стрелы' not in html


def test_item_inventory_is_not_duplicated_but_notes_and_partial_data_survive():
    match = {
        'match_id': 10, 'hero_name': 'Clinkz', 'hero_id': 56,
        'result': 'win', 'radiant_win': True, 'kills': 4, 'deaths': 2, 'assists': 3,
        'kda': 3.5, 'gpm': 500, 'xpm': 500, 'dpm': 100, 'lhpm': 5,
        'tower_damage': 1000, 'tower_part': 10, 'kill_part': 20, 'damage_part': 20,
        'gpm_part': 20, 'xpm_part': 20, 'lh_part': 20,
        'team_avg': {'gpm': 500, 'xpm': 500, 'deaths': 3},
        'mvp_radiant': None, 'mvp_dire': None, 'tips': [],
        'skill_build': {'build': [], 'notes': []},
        'item_build': {'items': [{'id': 1, 'name': 'Blink'}], 'notes': ['Уникальная рекомендация']},
    }
    pick = {'team': 0, 'is_pick': True, 'hero_id': 56, 'hero_name': 'Clinkz',
            'hero_items': {'items': [1], 'neutrals': []}, 'kills': 4, 'deaths': 2, 'assists': 3}
    with app.test_request_context('/match/10'):
        def render(picks):
            return render_template('match_detail.html', match=match, picks_bans=picks,
                                   counter_list=[], primary=None)
        complete = render([pick])
        partial = render([])
        different = render([{**pick, 'hero_items': {'items': [], 'neutrals': []}}])
    assert complete.count('/static/items/blink.png') == 1
    assert 'Уникальная рекомендация' in complete
    assert '/static/items/blink.png' in partial and 'Уникальная рекомендация' in partial
    assert '/static/items/blink.png' in different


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
