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


def test_scoreboard_compares_each_player_to_their_own_team():
    from analysis.match_view import SCOREBOARD_METRICS
    common = {'level': 20, 'kills': 4, 'deaths': 2, 'assists': 6, 'gold_per_min': 400,
              'xp_per_min': 500, 'last_hits': 100, 'denies': 10, 'net_worth': 10000,
              'hero_damage': 10000, 'tower_damage': 1000, 'hero_healing': 0, 'imp': -10}
    def pl(slot, factor):
        return {'player_slot': slot, 'hero_id': 1, **{k: v * factor for k, v in common.items()}}
    players = [pl(0, 1), pl(1, 2), pl(128, 10), pl(129, 20)]
    view = prepare_match_view({'players': players}, players[0], str)
    radiant, dire = view['scoreboard_averages'][0], view['scoreboard_averages'][1]
    one, teammate = view['teams'][0]
    enemy, enemy_teammate = view['teams'][1]
    assert set(one['metrics']) == {key for key, _ in SCOREBOARD_METRICS}
    assert radiant['kills']['value'] == 6 and radiant['kills']['count'] == 2
    assert dire['kills']['value'] == 60 and dire['kills']['count'] == 2
    assert one['metrics']['kills']['direction'] == 'below'
    # 8 is above its own team average, even though it is below the match-wide mean.
    assert teammate['metrics']['kills']['direction'] == 'above'
    assert enemy['metrics']['kills']['direction'] == 'below'
    assert enemy_teammate['metrics']['kills']['direction'] == 'above'
    assert one['metrics']['kda']['direction'] == 'equal'
    assert one['metrics']['hero_healing']['position'] == 100
    assert one['metrics']['imp']['direction'] == 'above'
    assert 'среднее по команде: 6 (игроков: 2)' in one['metrics']['kills']['description']
    assert 'разница: -2.00' in one['metrics']['kills']['description']


def test_scoreboard_excludes_missing_invalid_and_duplicate_values():
    players = [{'player_slot': 0, 'hero_id': 1, 'kills': 1, 'imp': 1},
               {'player_slot': 1, 'hero_id': 1, 'kills': None, 'imp': -1},
               {'player_slot': 2, 'hero_id': 1, 'kills': -1, 'imp': float('inf')},
               {'player_slot': 128, 'hero_id': 1, 'kills': True},
               {'player_slot': 129, 'hero_id': 1, 'kills': 100},
               {'player_slot': 129, 'hero_id': 1, 'kills': 200}]
    view = prepare_match_view({'players': players}, players[0], str)
    avg = view['scoreboard_averages'][0]
    assert view['scoreboard_averages'][1]['kills']['count'] == 0
    assert avg['kills']['count'] == 1 and avg['kills']['value'] is None
    assert view['teams'][0][0]['metrics']['kills']['position'] is None
    assert view['teams'][0][1]['metrics']['kills']['value'] is None
    assert view['teams'][0][2]['metrics']['kills']['value'] is None
    assert view['teams'][1][0]['metrics']['kills']['value'] is None
    assert avg['imp']['value'] == 0 and avg['imp']['count'] == 2
    assert view['teams'][0][0]['metrics']['imp']['position'] == 200
    assert view['teams'][0][1]['metrics']['imp']['position'] == 0


def test_scoreboard_does_not_compare_one_player_per_team_or_borrow_enemy_data():
    players = [{'player_slot': 0, 'hero_id': 1, 'kills': 5},
               {'player_slot': 128, 'hero_id': 2, 'kills': 15}]
    view = prepare_match_view({'players': players}, players[0], str)
    for side in (0, 1):
        avg = view['scoreboard_averages'][side]['kills']
        metric = view['teams'][side][0]['metrics']['kills']
        assert avg['count'] == 1 and avg['value'] is None
        assert metric['position'] is None and metric['direction'] is None
        assert 'недостаточно данных' in metric['description']
    assert view['scoreboard_averages'][0]['hero_damage']['count'] == 0
