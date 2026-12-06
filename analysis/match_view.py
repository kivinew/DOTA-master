# -*- coding: utf-8 -*-
"""Подготовка отображения подробного матча без вымышленных значений."""
from .icons import get_ability_description
from .talents import is_talent
from .hero_strategies import get_counter_heroes
from .macro_analyzer import BENCHMARKS


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


# Доля при равном распределении показателя между пятью игроками.
# Это не целевой норматив для отдельных ролей и не оценка качества игры.
CONTRIBUTION_BASELINE = 20
CONTRIBUTION_METRICS = (
    ("Убийства", "kills"), ("Урон по героям", "hero_damage"),
    ("Урон по башням", "tower_damage"), ("Ластхиты", "last_hits"),
    ("GPM", "gold_per_min"), ("XPM", "xp_per_min"),
)


def calculate_contribution(players, player):
    """Доли и ориентир для полного состава; неизвестные значения не подменяем нулём."""
    if not player or not isinstance(player.get("player_slot"), int):
        return []
    slot = player["player_slot"]
    slots = range(0, 5) if slot in range(0, 5) else range(128, 133)
    if slot not in slots:
        return []
    roster = [p for p in players if p.get("player_slot") in slots]
    if len(roster) != 5 or {p.get("player_slot") for p in roster} != set(slots):
        return []
    player = next(p for p in roster if p.get("player_slot") == slot)
    result = []
    for label, key in CONTRIBUTION_METRICS:
        values = [p.get(key) for p in roster]
        if all(_number(v) and v >= 0 for v in values) and sum(values) > 0:
            result.append({"label": label, "percent": round(player[key] / sum(values) * 100, 1),
                           "baseline": CONTRIBUTION_BASELINE})
    return result


def prepare_stratz_view(details, player, hero_name):
    teams = {0: [], 1: []}
    for raw in details.get("players") or []:
        row = dict(raw)
        row["name"] = hero_name(row.get("hero_id") or 0)
        row["is_ours"] = raw is player
        row["items"] = [row.get(f"item_{i}") for i in range(6)]
        # Older callers might provide normalized items without the marker.
        row["items_available"] = row.get("items_available", any(f"item_{i}" in row for i in range(6)))
        k, d, a = (row.get(key) for key in ("kills", "deaths", "assists"))
        row["kda"] = round((k + a) / max(d, 1), 1) if all(_number(v) for v in (k, d, a)) else None
        row["abilities"] = []
        for aid in row.get("ability_upgrades_arr") or []:
            if not isinstance(aid, int) or is_talent(aid):
                continue
            desc = get_ability_description(aid)
            row["abilities"].append({"id": aid, "name": desc.get("dname") or f"Ability {aid}"})
        team = 0 if row["player_slot"] < 128 else 1
        teams[team].append(row)
    for team in teams.values():
        team.sort(key=lambda p: p["player_slot"])

    our_team = 0 if player.get("player_slot", 0) < 128 else 1
    teammates = [p for p in teams[our_team] if not p["is_ours"]]
    comparison = []
    for label, key in (("GPM", "gold_per_min"), ("XPM", "xp_per_min"),
                       ("Убийства", "kills"), ("Смерти", "deaths"),
                       ("Ластхиты", "last_hits")):
        value = player.get(key)
        values = [p[key] for p in teammates if _number(p.get(key))]
        if _number(value) and values:
            avg = round(sum(values) / len(values), 1)
            comparison.append({"label": label, "value": value, "average": avg,
                               "difference": round(value - avg, 1), "count": len(values)})
    contribution = calculate_contribution(details.get("players") or [], player)
    enemy_names = {p["name"].casefold(): p["name"] for p in teams[1 - our_team]}
    own_name = hero_name(player.get("hero_id") or 0)
    counters = [enemy_names[n.casefold()] for n in get_counter_heroes(own_name)
                if n.casefold() in enemy_names]
    tips = []
    if _number(player.get("gold_per_min")) and player["gold_per_min"] < BENCHMARKS["gpm"]["low"]:
        tips.append("GPM ниже ориентира: старайтесь не терять время между волнами крипов и лагерями.")
    if _number(player.get("xp_per_min")) and player["xp_per_min"] < BENCHMARKS["xpm"]["low"]:
        tips.append("XPM ниже ориентира: следите за получением опыта на линии и в командных боях.")
    if _number(player.get("deaths")) and player["deaths"] >= BENCHMARKS["deaths"]["warn"]:
        tips.append("Много смертей: перед дракой проверяйте обзор карты и позицию соперников.")
    for pick in details.get("picks_bans") or []:
        pick["hero_name"] = hero_name(pick.get("hero_id") or 0)
    return {"teams": teams, "comparison": comparison, "contribution": contribution,
            "counters": counters, "tips": tips, "our_team": our_team}
