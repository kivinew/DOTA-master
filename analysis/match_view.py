# -*- coding: utf-8 -*-
"""Подготовка отображения подробного матча без вымышленных значений."""
import math
from collections import Counter

from .icons import get_ability_description
from .talents import is_talent
from .hero_strategies import get_counter_heroes
from .macro_analyzer import BENCHMARKS
from .match_guidance import recommendation_kind, midway_tips


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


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


# Метрики в таблице: для IMP допустимы отрицательные значения.
SCOREBOARD_METRICS = (
    ("level", "Уровень"), ("kills", "Убийства"), ("deaths", "Смерти"),
    ("assists", "Помощи"), ("kda", "KDA"), ("gold_per_min", "GPM"),
    ("xp_per_min", "XPM"), ("last_hits", "Ластхиты"), ("denies", "Денаи"),
    ("net_worth", "Ценность"), ("hero_damage", "Урон героям"),
    ("tower_damage", "Урон башням"), ("hero_healing", "Лечение"), ("imp", "IMP"),
)


def _metric_number(value, key):
    return _number(value) and (key == "imp" or value >= 0)


def _metric_display(value):
    # Достаточно точности, чтобы небольшое ненулевое среднее не стало нулём.
    if isinstance(value, int):
        return str(value)
    digits = 6 if 0 < abs(value) < 0.01 else 2
    return f"{value:.{digits}f}".rstrip("0").rstrip(".")


def _prepare_scoreboard_metrics(teams):
    """Средние отдельно для каждой команды, включая сравниваемого игрока.

    Дублирующиеся слоты исключаются из выборки. Нет сравнения по одному игроку;
    отсутствующие, нечисловые и недопустимые значения не становятся нулями.
    """
    return {team_id: _prepare_team_metrics(rows) for team_id, rows in teams.items()}


def _prepare_team_metrics(rows):
    slot_counts = Counter(row["player_slot"] for row in rows)
    unique_rows = [row for row in rows if slot_counts[row["player_slot"]] == 1]
    averages = {}
    for key, label in SCOREBOARD_METRICS:
        values = [row[key] for row in unique_rows if _metric_number(row.get(key), key)]
        mean = sum(values) / len(values) if len(values) >= 2 else None
        # При среднем 0 (возможно для IMP) берём диапазон из доступных значений.
        scale = abs(mean) if mean is not None and mean != 0 else max((abs(v) for v in values), default=0)
        averages[key] = {"label": label, "value": mean, "display": _metric_display(mean) if mean is not None else "—",
                         "count": len(values), "scale": scale}
    for row in rows:
        row["metrics"] = {}
        for key, label in SCOREBOARD_METRICS:
            avg = averages[key]
            value = row.get(key)
            valid = _metric_number(value, key)
            comparable = valid and avg["value"] is not None and slot_counts[row["player_slot"]] == 1
            metric = {"label": label, "value": value if valid else None, "direction": None, "position": None}
            if comparable:
                diff = value - avg["value"]
                metric["direction"] = "equal" if math.isclose(diff, 0, abs_tol=1e-9) else ("above" if diff > 0 else "below")
                metric["position"] = round(max(0, min(200, 100 + (diff / avg["scale"] * 100 if avg["scale"] else 0))), 2)
                metric["description"] = (f"{label}: {_metric_display(value)}; среднее по команде: {avg['display']} "
                                         f"(игроков: {avg['count']}); разница: {diff:+.2f}")
            elif valid:
                metric["description"] = f"{label}: {_metric_display(value)}; недостаточно данных для сравнения"
            else:
                metric["description"] = f"{label}: данные недоступны"
            row["metrics"][key] = metric
    return averages


def prepare_match_view(details, player, hero_name, event_data=None):
    teams = {0: [], 1: []}
    for raw in details.get("players") or []:
        if not isinstance(raw, dict) or not isinstance(raw.get("player_slot"), int):
            continue
        if raw["player_slot"] not in tuple(range(5)) + tuple(range(128, 133)):
            continue
        row = dict(raw)
        row["name"] = hero_name(row.get("hero_id") or 0)
        row["is_ours"] = raw is player
        row["items"] = [row.get(f"item_{i}") for i in range(6)]
        # Older callers might provide normalized items without the marker.
        row["items_available"] = row.get("items_available", any(row.get(f"item_{i}") is not None for i in range(6)))
        k, d, a = (row.get(key) for key in ("kills", "deaths", "assists"))
        row["kda"] = round((k + a) / max(d, 1), 1) if all(_number(v) and v >= 0 for v in (k, d, a)) else None
        # A replay entry is associated only when both hero and slot agree.
        row["souvenirs"] = []
        if isinstance(event_data, dict) and row["player_slot"] in range(4):
            matched = [entry for entry in event_data.get("players", [])
                       if isinstance(entry, dict) and entry.get("slot") == row["player_slot"]
                       and row["name"] and str(entry.get("hero") or "").casefold() == str(row["name"]).casefold()]
            if len(matched) == 1 and isinstance(matched[0].get("souvenirs"), list):
                row["souvenirs"] = matched[0]["souvenirs"]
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

    scoreboard_averages = _prepare_scoreboard_metrics(teams)
    slot = player.get("player_slot")
    our_team = 0 if slot in range(5) else 1 if slot in range(128, 133) else None
    teammates = [p for p in teams[our_team] if not p["is_ours"]] if our_team is not None else []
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
    enemy_names = {p["name"].casefold(): p["name"] for p in teams[1 - our_team]} if our_team is not None else {}
    own_name = hero_name(player.get("hero_id") or 0)
    counters = [enemy_names[n.casefold()] for n in get_counter_heroes(own_name)
                if n.casefold() in enemy_names]
    kind = recommendation_kind(details, event_data)
    tips = []
    if kind == 'midway':
        tips = midway_tips(event_data, player, hero_name)
    elif kind == 'event_unknown':
        tips = ['Если это «Балаган безумия»: выбирайте сувениры под способности героя, проверяйте примочки и берегите жизни в комнатах.',
                'Если это «Балаган безумия»: сравнивайте компоненты и реликвии в лавке, учитывая случайный ассортимент и стоимость перебросов.']
    elif kind == 'competitive':
        if _number(player.get("gold_per_min")) and player["gold_per_min"] < BENCHMARKS["gpm"]["low"]:
            tips.append("GPM ниже ориентира: старайтесь не терять время между волнами крипов и лагерями.")
        if _number(player.get("xp_per_min")) and player["xp_per_min"] < BENCHMARKS["xpm"]["low"]:
            tips.append("XPM ниже ориентира: следите за получением опыта на линии и в командных боях.")
        if _number(player.get("deaths")) and player["deaths"] >= BENCHMARKS["deaths"]["warn"]:
            tips.append("Много смертей: перед дракой проверяйте обзор карты и позицию соперников.")
    duration = details.get("duration")
    rates = []
    if _number(duration) and duration > 0:
        for label, key in (("DPM · урон по героям в минуту", "hero_damage"),
                           ("Ластхиты в минуту", "last_hits")):
            if _number(player.get(key)) and player[key] >= 0:
                rates.append({"label": label, "value": round(player[key] * 60 / duration, 2)})

    # Эвристика MVP применима только при достоверных данных всех десяти игроков.
    participants = teams[0] + teams[1]
    required = ("kills", "deaths", "assists", "gold_per_min", "xp_per_min", "hero_damage")
    mvp = None
    if (len(participants) == 10 and {p["player_slot"] for p in participants} == set(range(5)) | set(range(128, 133))
            and details.get("radiant_win") is not None
            and all(all(_number(p.get(k)) and p[k] >= 0 for k in required) for p in participants)):
        def score(p):
            win = (p["player_slot"] < 128) == bool(details["radiant_win"])
            return (p["kills"] + p["assists"]) / max(p["deaths"], 1) * 3 + p["gold_per_min"] / 100 + p["hero_damage"] / 1000 + (10 if win else 0)
        best = max(participants, key=score)
        own = next((p for p in participants if p["is_ours"]), None)
        if own:
            rows = []
            for label, key in (("KDA", "kda"), ("Убийства", "kills"), ("Смерти", "deaths"),
                               ("Помощи", "assists"), ("GPM", "gold_per_min"), ("XPM", "xp_per_min")):
                rows.append({"label": label, "you": own[key], "best": best[key],
                             "difference": round((best[key] - own[key]) if key == "deaths" else (own[key] - best[key]), 1)})
            mvp = {"name": best.get("personaname") or best["name"], "hero": best["name"], "rows": rows}
    draft = []
    for pick in details.get("picks_bans") or []:
        if not isinstance(pick, dict) or pick.get("is_pick") not in (True, False, 0, 1):
            continue
        hero_id = pick.get("hero_id")
        if not hero_id:
            continue
        entry = dict(pick)
        entry["hero_name"] = hero_name(hero_id)
        if entry.get("is_radiant") is None and entry.get("team") in (0, 1):
            entry["is_radiant"] = entry["team"] == 0
        entry.setdefault("is_radiant", None)
        entry.setdefault("order", None)
        draft.append(entry)
    draft.sort(key=lambda p: (not isinstance(p.get("order"), int), p.get("order") if isinstance(p.get("order"), int) else 0))
    return {"teams": teams, "comparison": comparison, "contribution": contribution,
            "recommendation_kind": kind,
            "counters": counters, "tips": tips, "our_team": our_team, "draft": draft,
            "rates": rates, "mvp": mvp, "scoreboard_averages": scoreboard_averages}
