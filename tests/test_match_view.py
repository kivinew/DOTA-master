from analysis.match_view import prepare_match_view


def test_contribution_only_uses_complete_roster_and_available_metrics():
    players = [{"player_slot": slot, "hero_id": 45 if slot == 0 else 2,
                "kills": slot + 1, "gold_per_min": 500, "xp_per_min": 700}
               for slot in range(5)]
    player = players[0]
    view = prepare_match_view({"players": players}, player, lambda hero_id: str(hero_id))
    contribution = {row["label"]: row["percent"] for row in view["contribution"]}
    assert contribution["Убийства"] == 6.7
    assert contribution["GPM"] == 20.0
    assert "Урон по героям" not in contribution
    assert next(r for r in view["comparison"] if r["label"] == "Убийства")["count"] == 4
    assert prepare_match_view({"players": players[:4]}, player, str)["contribution"] == []


def test_no_fabricated_zeroes_for_missing_stats_and_item_fields():
    player = {"player_slot": 128, "hero_id": 45, "kills": 4}
    view = prepare_match_view({"players": [player]}, player, str)
    row = view["teams"][1][0]
    assert row["is_ours"] and row["kda"] is None
    assert not row["items_available"]
    assert view["comparison"] == [] and view["contribution"] == [] and view["tips"] == []


def test_stratz_ability_name_in_build_is_english():
    player = {'player_slot': 0, 'hero_id': 56, 'ability_upgrades_arr': [5260]}
    view = prepare_match_view({'players': [player]}, player, str)
    assert view['teams'][0][0]['abilities'][0]['name'] == 'Searing Arrows'


def test_contribution_reference_and_missing_values_for_complete_team():
    from analysis.match_view import calculate_contribution

    players = [{'player_slot': i, 'kills': 0 if i == 0 else 2, 'hero_damage': 100,
                'last_hits': 10, 'gold_per_min': 400, 'xp_per_min': 500,
                'tower_damage': 0} for i in range(5)]
    rows = calculate_contribution(players, players[0])
    by_label = {r['label']: r for r in rows}
    assert by_label['Убийства']['percent'] == 0
    assert by_label['Убийства']['baseline'] == 20
    assert by_label['GPM']['percent'] == 20
    assert 'Урон по башням' not in by_label  # сумма команды равна нулю
    del players[2]['hero_damage']
    assert 'Урон по героям' not in {r['label'] for r in calculate_contribution(players, players[0])}
    assert calculate_contribution(players[:4], players[0]) == []
    players[4]['player_slot'] = 3
    assert calculate_contribution(players, players[0]) == []


def test_shared_view_rates_and_mvp_require_complete_numeric_data():
    slots = list(range(5)) + list(range(128, 133))
    players = [{'player_slot': slot, 'hero_id': 1, 'kills': i, 'deaths': 2, 'assists': 3,
                'gold_per_min': 500, 'xp_per_min': 600, 'hero_damage': 1200, 'last_hits': 100}
               for i, slot in enumerate(slots)]
    details = {'players': players, 'duration': 1200, 'radiant_win': True}
    view = prepare_match_view(details, players[0], str)
    assert view['rates'] == [{'label': 'DPM · урон по героям в минуту', 'value': 60.0},
                             {'label': 'Ластхиты в минуту', 'value': 5.0}]
    assert len(view['mvp']['rows']) == 6
    del players[3]['xp_per_min']
    assert prepare_match_view(details, players[0], str)['mvp'] is None
    del players[0]['hero_damage']
    assert len(prepare_match_view(details, players[0], str)['rates']) == 1
    details['duration'] = None
    assert prepare_match_view(details, players[0], str)['rates'] == []


def test_draft_without_order_or_team_is_not_invented():
    player = {'player_slot': 0, 'hero_id': 45}
    view = prepare_match_view({'players': [player], 'picks_bans': [
        {'is_pick': True, 'hero_id': 45}]}, player, str)
    assert view['draft'][0]['order'] is None
    assert view['draft'][0]['is_radiant'] is None
