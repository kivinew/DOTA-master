from analysis.match_view import prepare_stratz_view


def test_contribution_only_uses_complete_roster_and_available_metrics():
    players = [{"player_slot": slot, "hero_id": 45 if slot == 0 else 2,
                "kills": slot + 1, "gold_per_min": 500, "xp_per_min": 700}
               for slot in range(5)]
    player = players[0]
    view = prepare_stratz_view({"players": players}, player, lambda hero_id: str(hero_id))
    contribution = {row["label"]: row["percent"] for row in view["contribution"]}
    assert contribution["Убийства"] == 6.7
    assert contribution["GPM"] == 20.0
    assert "Урон по героям" not in contribution
    assert next(r for r in view["comparison"] if r["label"] == "Убийства")["count"] == 4
    assert prepare_stratz_view({"players": players[:4]}, player, str)["contribution"] == []


def test_no_fabricated_zeroes_for_missing_stats_and_item_fields():
    player = {"player_slot": 128, "hero_id": 45, "kills": 4}
    view = prepare_stratz_view({"players": [player]}, player, str)
    row = view["teams"][1][0]
    assert row["is_ours"] and row["kda"] is None
    assert not row["items_available"]
    assert view["comparison"] == [] and view["contribution"] == [] and view["tips"] == []


def test_stratz_ability_name_in_build_is_english():
    player = {'player_slot': 0, 'hero_id': 56, 'ability_upgrades_arr': [5260]}
    view = prepare_stratz_view({'players': [player]}, player, str)
    assert view['teams'][0][0]['abilities'][0]['name'] == 'Searing Arrows'
