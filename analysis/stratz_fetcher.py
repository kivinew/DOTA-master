# -*- coding: utf-8 -*-
"""DOTA_MASTER — загрузка матчей из Stratz GraphQL API.

Stratz (https://stratz.com) — альтернативный источник статистики Dota 2 с
богатым GraphQL API (поминутные таймлайны, IMP, детальные тайминги). В отличие
от OpenDota, эндпоинт требует Bearer-токен (`STRATZ_API_KEY`): бесплатно по
https://stratz.com/api после входа через Steam.

Stratz оперирует 32-битным `steamAccountId` (SteamID32) — тем же, что и
OpenDota `account_id`. Поэтому резолв SteamID64 -> account_id переиспользуется
из `analysis.fetcher`.

Все матчи нормализуются в тот же внутренний формат, что у OpenDota
(`source="stratz"`), поэтому они сразу попадают во все существующие анализы
(stats_engine, hero_strategies, macro_analyzer, отчёты) без доп. правок.
"""

import time
from datetime import datetime, timezone, timedelta
from typing import Optional

from .http import post_json
from .config import STRATZ_API_KEY

STRATZ_ENDPOINT = "https://api.stratz.com/graphql"

# Часовой пояс игрока (UTC+7 без DST) — совпадает с web_fetcher/local логикой,
# чтобы даты матчей не "скакали" на день при утренних играх.
LOCAL_TZ = timezone(timedelta(hours=7))


def _has_token() -> bool:
    """Есть ли токен Stratz для запросов."""
    return bool(STRATZ_API_KEY and STRATZ_API_KEY.strip())


# ── GraphQL-запрос ───────────────────────────────────────────────────────────

# gameMode/lobbyType запрашиваем как строки и приводим к int в normalize,
# чтобы совпадали с числовыми константами OpenDota и корректно отображались через
# template_utils.game_mode_name().
_PLAYER_MATCHES_QUERY = """
query PlayerMatches($accountId: Long!, $take: Int!) {
  player(steamAccountId: $accountId) {
    matches(request: { take: $take }) {
      id
      startDateTime
      durationSeconds
      gameMode
      lobbyType
      didRadiantWin
      players {
        playerSlot
        heroId
        isRadiant
        isVictory
        steamAccountId
        kills
        deaths
        assists
        numLastHits
        numDenies
        goldPerMinute
        experiencePerMinute
        level
        networth
      }
    }
  }
}
"""


# ── Низкоуровневая загрузка ───────────────────────────────────────────────────

def _graphql(query: str, variables: dict) -> Optional[dict]:
    """Выполнить GraphQL-запрос к Stratz с Bearer-токеном.

    Возвращает содержимое поля `data` или None при ошибке/отсутствии токена.
    Ошибки GraphQL (в теле ответа, HTTP 200) логируются и возвращают None.
    """
    if not _has_token():
        print("  STRATZ_API_KEY не задан — не могу обратиться к Stratz GraphQL. "
              "Получите токен на https://stratz.com/api и укажите в .env.")
        return None
    headers = {"Authorization": f"Bearer {STRATZ_API_KEY.strip()}", "User-Agent": "STRATZ_API"}
    resp = post_json(
        STRATZ_ENDPOINT,
        {"query": query, "variables": variables},
        headers=headers,
        timeout=30,
        retries=3,
    )
    if resp is None:
        return None
    if isinstance(resp, dict) and resp.get("errors"):
        msgs = "; ".join(str(e.get("message", e)) for e in resp["errors"])
        print(f"  Stratz GraphQL error: {msgs}")
        return None
    return resp.get("data") if isinstance(resp, dict) else None


# ── Имя героя ─────────────────────────────────────────────────────────────────

def _hero_display_name(hero_id: int) -> str:
    """Имя героя по hero_id (ID совпадают с OpenDota/Valve)."""
    if not hero_id:
        return "Unknown"
    from .fetcher import load_heroes_cache, get_hero_name
    cache = load_heroes_cache()
    cached = cache.get(str(hero_id)) if cache else None
    if cached:
        return cached
    if hero_id:
        return get_hero_name(hero_id)
    return f"Hero_{hero_id}"


# ── Нормализация одного матча ─────────────────────────────────────────────────

def normalize_stratz_match(match: dict, account_id: int) -> Optional[dict]:
    """Преобразовать один матч Stratz в наш внутренний формат.

    Args:
        match: объект из `matches` в ответе Stratz.
        account_id: 32-битный Steam account_id игрока (для поиска своих данных
            среди 10 игроков матча и определения стороны/результата).

    Возвращает нормализованный dict (source="stratz") или None.
    """
    try:
        match_id = match.get("id")
        if not match_id:
            return None

        # Дата: Stratz отдаёт startDateTime в UTC (ISO 8601 или unix timestamp).
        # Переводим в локальное время игрока (UTC+7), как остальные фетчеры.
        date_iso = ""
        date_full = ""
        start_raw = match.get("startDateTime")
        if start_raw:
            # Поддержка обоих форматов: ISO строка или unix timestamp
            if isinstance(start_raw, (int, float)):
                dt_utc = datetime.fromtimestamp(float(start_raw), tz=timezone.utc)
            else:
                # 'Z' -> '+00:00' для совместимости с fromisoformat (Python < 3.11)
                iso = str(start_raw).replace("Z", "+00:00")
                try:
                    dt_utc = datetime.fromisoformat(iso)
                except ValueError:
                    dt_utc = None
            if dt_utc is not None:
                dt_local = dt_utc.astimezone(LOCAL_TZ)
                date_iso = dt_local.date().isoformat()
                date_full = dt_local.strftime("%Y-%m-%d %H:%M:%S +07")

        # Найти игрока в матче (по steamAccountId; OpenDota account_id == Stratz steamAccountId)
        me = None
        for p in match.get("players", []) or []:
            pid = p.get("steamAccountId")
            if pid is not None and int(pid) == int(account_id):
                me = p
                break
        # Fallback: если аккаунт не найден (очень редко), берём первого radiant
        if me is None:
            for p in match.get("players", []) or []:
                if p.get("isRadiant"):
                    me = p
                    break
        if me is None and match.get("players"):
            me = match["players"][0]

        hero_id = (me or {}).get("heroId") or 0
        hero_display = _hero_display_name(hero_id)

        # Результат/сторона берём напрямую из isVictory / isRadiant матча игрока
        is_radiant = bool((me or {}).get("isRadiant", True))
        is_victory = bool((me or {}).get("isVictory", False))
        result = "win" if is_victory else "loss"

        kills = int((me or {}).get("kills", 0) or 0)
        deaths = int((me or {}).get("deaths", 0) or 0)
        assists = int((me or {}).get("assists", 0) or 0)
        last_hits = int((me or {}).get("numLastHits", 0) or 0)
        denies = int((me or {}).get("numDenies", 0) or 0)
        gpm = int((me or {}).get("goldPerMinute", 0) or 0)
        xpm = int((me or {}).get("experiencePerMinute", 0) or 0)
        level = int((me or {}).get("level", 0) or 0)
        net_worth = int((me or {}).get("networth", 0) or 0)
        player_slot = int((me or {}).get("playerSlot", 0) or 0)

        duration = int(match.get("durationSeconds", 0) or 0)
        game_mode = str(match.get("gameMode", "") or "")
        lobby_type = str(match.get("lobbyType", "") or "")

        # RoTL Stratz не предоставляет — ставим 0 (как OpenDota-фетчер).
        rotl = 0.0

        return {
            "date": date_iso,
            "date_full": date_full,
            "hero": hero_display,
            "hero_id": hero_id,
            "role": "",                       # Stratz не даёт роль явно
            "result": result,
            "kills": kills,
            "deaths": deaths,
            "assists": assists,
            "rotl": rotl,
            "last_hits": last_hits,
            "gpm": gpm,
            "xpm": xpm,
            "denies": denies,
            "level": level,
            "net_worth": net_worth,
            "game_mode": game_mode,
            "lobby_type": lobby_type,
            "duration": duration,
            "player_slot": player_slot,
            "draft_allies": "",               # Stratz не возвращает драфт в этом запросе
            "draft_enemies": "",
            "notes": "",
            "match_id": match_id,
            "source": "stratz",
        }
    except Exception as e:  # noqa: BLE001 — логируем и пропускаем битый матч
        print(f"  Не удалось нормализовать матч {match.get('id')}: {e}")
        return None


# ── Высокоуровневая загрузка ──────────────────────────────────────────────────

def get_player_matches(
    account_id: int,
    max_matches: int = 100,
    skip_duplicates: Optional[set] = None,
    enrich_missing: bool = True,
) -> list[dict]:
    """Загрузить недавние матчи игрока из Stratz.

    Args:
        account_id: 32-битный Steam account_id (SteamID32).
        max_matches: максимум матчей (Stratz отдаёт до 100 за запрос).
        skip_duplicates: set match_id, которые уже есть (инкрементальная загрузка).
        enrich_missing: зарезервировано для совместимости с сигнатурой
            fetcher.get_player_matches; Stratz уже возвращает полные данные.

    Returns:
        Список нормализованных записей (source="stratz").
    """
    take = min(int(max_matches) or 100, 100)
    print(f"  Fetching matches for account_id={account_id} from Stratz (take={take})...")
    data = _graphql(_PLAYER_MATCHES_QUERY, {"accountId": account_id, "take": take})
    if not data:
        return []
    player = data.get("player")
    if not player:
        print("  Stratz: player не найден (профиль приватный или нет игр).")
        return []
    raw_matches = player.get("matches") or []
    if not raw_matches:
        print("  Stratz: матчей не найдено.")
        return []

    # Сортируем по дате (новые сначала) — Stratz не гарантирует порядок.
    def _sort_key(m):
        ts = m.get("startDateTime") or ""
        return ts
    raw_matches = sorted(raw_matches, key=_sort_key, reverse=True)

    matches = []
    seen_ids = skip_duplicates or set()
    for m in raw_matches:
        match_id = m.get("id")
        if match_id in seen_ids:
            continue
        parsed = normalize_stratz_match(m, account_id)
        if parsed:
            matches.append(parsed)
            seen_ids.add(match_id)
        if len(matches) >= max_matches:
            break

    print(f"  Got {len(matches)} matches from Stratz")
    return matches


def save_matches(games: list[dict]) -> int:
    """Сохранить загруженные из Stratz матчи в games.json (дедуп по match_id)."""
    from .fetcher import save_matches as _save
    return _save(games)


# ── Свежие (live) матчи для секции «Свежие матчи» на сайте ────────────────────

def _parse_start_ts(start_raw) -> Optional[float]:
    """ISO-строку startDateTime (UTC) или unix timestamp -> unix timestamp."""
    if not start_raw:
        return None
    # Если уже число (unix timestamp)
    if isinstance(start_raw, (int, float)):
        return float(start_raw)
    # Иначе строка ISO 8601
    iso = str(start_raw).replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(iso).timestamp()
    except ValueError:
        return None


def _time_ago(mins: int) -> str:
    """Относительное время по-русски: '5 мин назад', '2 ч назад'."""
    if mins < 1:
        return "только что"
    if mins < 60:
        return f"{mins} мин назад"
    hours = mins // 60
    if hours < 24:
        return f"{hours} ч назад"
    return f"{hours // 24} дн назад"


def get_fresh_view(account_id: int, limit: int = 20) -> list[dict]:
    """Свежие матчи игрока из Stratz в формате шаблона /games (live-секция).

    Возвращает список словарей с ключами, совместимыми с OpenDota-фетчером:
    hero, match_id (str), time_ago, result, K, D, A, duration "MM:SS",
    side, game_mode (число — форматируется через game_mode_name в шаблоне), date.
    При отсутствии токена/сети — [] (вызывающий покажет ошибку).
    """
    data = _graphql(_PLAYER_MATCHES_QUERY, {
        "accountId": int(account_id), "take": min(int(limit), 100)
    })
    if not data:
        return []
    player = data.get("player")
    if not player:
        return []
    raw = player.get("matches") or []
    if not raw:
        return []

    out = []
    now_ts = time.time()
    for m in sorted(raw, key=lambda x: (x.get("startDateTime") or ""), reverse=True)[:limit]:
        # Найти себя среди 10 игроков матча
        me = None
        for p in m.get("players", []) or []:
            if int(p.get("steamAccountId") or -1) == int(account_id):
                me = p
                break
        if me is None and m.get("players"):
            me = m["players"][0]

        hero_id = (me or {}).get("heroId") or 0
        hero_display = _hero_display_name(hero_id) if hero_id else "Unknown"
        is_radiant = bool((me or {}).get("isRadiant", True))
        result = "win" if (me or {}).get("isVictory", False) else "loss"
        dur = int(m.get("durationSeconds") or 0)
        ts = _parse_start_ts(m.get("startDateTime"))
        mins = max(0, int((now_ts - ts) / 60)) if ts else 0
        out.append({
            "hero": hero_display,
            "match_id": str(m.get("id", "")),
            "time_ago": _time_ago(mins),
            "result": result,
            "K": int((me or {}).get("kills", 0) or 0),
            "D": int((me or {}).get("deaths", 0) or 0),
            "A": int((me or {}).get("assists", 0) or 0),
            "duration": f"{dur // 60}:{dur % 60:02d}",
            "side": "Radiant" if is_radiant else "Dire",
            "game_mode": m.get("gameMode", ""),
            "date": datetime.fromtimestamp(ts, tz=LOCAL_TZ).strftime("%Y-%m-%d %H:%M") if ts else "",
        })
    return out


_MATCH_DETAILS_QUERY = """
query MatchDetails($matchId: Long!) {
  match(id: $matchId) {
    id startDateTime durationSeconds gameMode lobbyType didRadiantWin
    players {
      playerSlot heroId isRadiant isVictory steamAccountId
      kills deaths assists numLastHits numDenies goldPerMinute
      experiencePerMinute level networth
      heroDamage towerDamage item0Id item1Id item2Id item3Id item4Id item5Id neutral0Id
      abilities { abilityId }
    }
  }
}
"""
# Draft and public player names are optional: older schemas may reject them.
_MATCH_DETAILS_WITH_DRAFT_QUERY = _MATCH_DETAILS_QUERY.replace(
    "    players {\n", "    pickBans { isPick heroId bannedHeroId order isRadiant wasBannedSuccessfully }\n    players {\n", 1
).replace("      abilities { abilityId }\n", "      abilities { abilityId }\n      steamAccount { name }\n      heroHealing imp\n", 1)

# Драфт запрашивается отдельно, если расширенный запрос не прошёл: ошибка в
# необязательных данных игрока не должна скрывать доступные пики и баны.
_MATCH_DRAFT_QUERY = """
query MatchDraft($matchId: Long!) {
  match(id: $matchId) {
    id
    pickBans { isPick heroId bannedHeroId order isRadiant wasBannedSuccessfully }
  }
}
"""
# Схемы Stratz могут отличаться по набору дополнительных полей.
_MATCH_DRAFT_BASIC_QUERY = """
query MatchDraft($matchId: Long!) {
  match(id: $matchId) {
    id
    pickBans { isPick heroId order isRadiant }
  }
}
"""

# If ability history is unavailable in the schema, retain the other details.
_MATCH_DETAILS_WITHOUT_ABILITIES_QUERY = _MATCH_DETAILS_QUERY.replace(
    "      abilities { abilityId }\n", "")

# A smaller query remains useful if an older schema rejects extended fields.
_MATCH_DETAILS_BASIC_QUERY = """
query MatchDetails($matchId: Long!) {
  match(id: $matchId) {
    id startDateTime durationSeconds gameMode lobbyType didRadiantWin
    players {
      playerSlot heroId isRadiant isVictory steamAccountId
      kills deaths assists numLastHits numDenies goldPerMinute
      experiencePerMinute level networth
    }
  }
}
"""


def _open_dota_slot(player: dict) -> Optional[int]:
    """Convert Stratz's 0–9 slots (and already encoded slots) to Valve slots."""
    slot = player.get("playerSlot")
    if not isinstance(slot, int):
        return None
    if 5 <= slot <= 9 and player.get("isRadiant") is not True:
        return slot - 5 + 128
    if 0 <= slot <= 4 or 128 <= slot <= 132:
        return slot
    return None


def get_match_details(match_id: int) -> Optional[dict]:
    """Fetch a Stratz match and adapt it to the match analysis format."""
    if not _has_token():
        return None
    variables = {"matchId": int(match_id)}
    data = _graphql(_MATCH_DETAILS_WITH_DRAFT_QUERY, variables)
    needs_draft_query = data is None
    if data is None:
        data = _graphql(_MATCH_DETAILS_QUERY, variables)
    if data is None:
        data = _graphql(_MATCH_DETAILS_WITHOUT_ABILITIES_QUERY, variables)
    if data is None:
        data = _graphql(_MATCH_DETAILS_BASIC_QUERY, variables)
    raw = data.get("match") if isinstance(data, dict) else None
    if not isinstance(raw, dict) or str(raw.get("id")) != str(match_id):
        return None
    draft_status = "available"
    draft_data = raw.get("pickBans")
    if needs_draft_query:
        draft_result = _graphql(_MATCH_DRAFT_QUERY, variables)
        if draft_result is None:
            draft_result = _graphql(_MATCH_DRAFT_BASIC_QUERY, variables)
        draft_match = draft_result.get("match") if isinstance(draft_result, dict) else None
        if (isinstance(draft_match, dict) and str(draft_match.get("id")) == str(match_id)
                and "pickBans" in draft_match):
            draft_data = draft_match["pickBans"]
        else:
            draft_status = "unavailable"
    if draft_data is not None and not isinstance(draft_data, list):
        draft_data = None
        draft_status = "unavailable"
    players = []
    fields = {
        "heroId": "hero_id", "steamAccountId": "account_id", "kills": "kills",
        "deaths": "deaths", "assists": "assists", "numLastHits": "last_hits",
        "numDenies": "denies", "goldPerMinute": "gold_per_min",
        "experiencePerMinute": "xp_per_min", "level": "level", "networth": "net_worth",
        "heroDamage": "hero_damage", "towerDamage": "tower_damage", "heroHealing": "hero_healing",
        "imp": "imp", "neutral0Id": "item_neutral",
    }
    fields.update({f"item{i}Id": f"item_{i}" for i in range(6)})
    for p in raw.get("players") or []:
        if not isinstance(p, dict):
            continue
        slot = _open_dota_slot(p)
        if slot is None:
            continue
        player = {target: p[source] for source, target in fields.items() if p.get(source) is not None}
        player["items_available"] = any(p.get(f"item{i}Id") is not None for i in range(6))
        account = p.get("steamAccount")
        if isinstance(account, dict) and account.get("name"):
            player["personaname"] = str(account["name"])
        if isinstance(p.get("abilities"), list):
            player["ability_upgrades_arr"] = [a.get("abilityId") for a in p["abilities"]
                                              if isinstance(a, dict) and a.get("abilityId") is not None]
        player["player_slot"] = slot
        if p.get("isVictory") is not None:
            player["win"] = int(p["isVictory"])
        players.append(player)
    picks_bans = []
    for pick in draft_data or []:
        if not isinstance(pick, dict) or pick.get("isPick") not in (True, False):
            continue
        hero_id = (pick.get("heroId") if pick["isPick"] else
                   pick.get("bannedHeroId") or pick.get("heroId"))
        if not hero_id:
            continue
        picks_bans.append({"hero_id": hero_id, "is_pick": pick["isPick"],
                           "is_radiant": pick.get("isRadiant"),
                           "order": pick.get("order"),
                           "successful": pick.get("wasBannedSuccessfully")})
    picks_bans.sort(key=lambda p: (p["order"] is None, p["order"] if isinstance(p["order"], int) else 0))
    return {
        "match_id": int(match_id), "duration": raw.get("durationSeconds") or 0,
        "radiant_win": raw.get("didRadiantWin"), "game_mode": raw.get("gameMode"),
        "lobby_type": raw.get("lobbyType"), "players": players, "picks_bans": picks_bans,
        "source": "stratz", "start_time": _parse_start_ts(raw.get("startDateTime")),
        "draft_status": draft_status,
    }
