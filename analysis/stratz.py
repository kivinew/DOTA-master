# -*- coding: utf-8 -*-
"""DOTA_MASTER — клиент Stratz GraphQL API (и ссылки на внешние сервисы).

Stratz — https://stratz.com, GraphQL на https://api.stratz.com/graphql.
Требует Bearer-токен (STRATZ_API_TOKEN, брать на https://stratz.com/api).
Без токена модуль не делает запросов: страница показывает только ссылки.

Dotabuff публичного API не имеет — для него доступны только ссылки.
"""

from datetime import datetime, timezone, timedelta
from typing import Optional

from .http import fetch_json
from . import config as _cfg

STRATZ_URL = "https://api.stratz.com/graphql"
USER_AGENT = "DOTA_MASTER/1.0 (Stratz integration)"
LOCAL_TZ = timezone(timedelta(hours=7))

# Минимальный запрос: последние матчи игрока + его строка в каждом матче.
_MATCHES_QUERY = """
query PlayerMatches($steamId: Long!, $take: Int!) {
  player(steamAccountId: $steamId) {
    steamAccountId
    matches(request: {take: $take}) {
      id
      startDateTime
      durationSeconds
      gameMode
      lobbyType
      rank
      players(steamAccountId: $steamId) {
        heroId
        isVictory
        isRadiant
        kills
        deaths
        assists
        goldPerMinute
        experiencePerMinute
        numLastHits
        position
        imp
      }
    }
  }
}
"""

# Профиль игрока: имя и аватар (для блока «Инструменты»).
_PROFILE_QUERY = """
query PlayerProfile($steamId: Long!) {
  player(steamAccountId: $steamId) {
    steamAccountId
    steamAccount { name avatar }
  }
}
"""


def is_configured() -> bool:
    """Есть ли токен Stratz (env STRATZ_API_TOKEN)."""
    return bool(_cfg.STRATZ_TOKEN)


def _post(query: str, variables: dict) -> Optional[dict]:
    """Выполнить GraphQL-запрос. None при любой ошибке (в т.ч. без токена)."""
    token = _cfg.STRATZ_TOKEN
    if not token:
        return None
    data = fetch_json(
        STRATZ_URL,
        timeout=20,
        retries=2,
        user_agent=USER_AGENT,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        payload={"query": query, "variables": variables},
    )
    if not isinstance(data, dict):
        return None
    if data.get("errors"):
        print(f"  Stratz GraphQL: {data['errors'][0].get('message', 'error')}")
        return None
    payload = data.get("data")
    return payload if isinstance(payload, dict) else None


def _local_time(ts: Optional[int]) -> tuple[str, str]:
    """(дата ISO, 'YYYY-MM-DD HH:MM') по местному времени игрока."""
    if not ts:
        return "", ""
    dt = datetime.fromtimestamp(int(ts), tz=LOCAL_TZ)
    return dt.strftime("%Y-%m-%d"), dt.strftime("%Y-%m-%d %H:%M")


def normalize_matches(raw: dict) -> list[dict]:
    """Ответ GraphQL → плоский список матчей (для таблицы и анализа)."""
    player = (raw or {}).get("player") or {}
    out = []
    for match in player.get("matches") or []:
        rows = match.get("players") or []
        if not rows:
            continue
        row = rows[0]
        if row.get("isVictory") is None:
            continue
        date_iso, date_full = _local_time(match.get("startDateTime"))
        out.append({
            "match_id": match.get("id"),
            "date": date_iso,
            "date_full": date_full,
            "duration": match.get("durationSeconds") or 0,
            "game_mode": match.get("gameMode") or "",
            "lobby_type": match.get("lobbyType") or "",
            "rank": match.get("rank") or 0,
            "hero_id": row.get("heroId") or 0,
            "result": "win" if row.get("isVictory") else "loss",
            "side": "Radiant" if row.get("isRadiant") else "Dire",
            "kills": row.get("kills") or 0,
            "deaths": row.get("deaths") or 0,
            "assists": row.get("assists") or 0,
            "gpm": row.get("goldPerMinute") or 0,
            "xpm": row.get("experiencePerMinute") or 0,
            "last_hits": row.get("numLastHits") or 0,
            "position": row.get("position"),
            "imp": row.get("imp"),
            "source": "stratz",
        })
    return out


def get_recent_matches(steam_account_id: int, take: int = 20) -> list[dict]:
    """Последние матчи игрока из Stratz. [] — нет токена/данных/ошибка."""
    data = _post(_MATCHES_QUERY, {"steamId": int(steam_account_id),
                                  "take": max(1, min(take, 100))})
    if not data:
        return []
    return normalize_matches(data)


def get_profile(steam_account_id: int) -> dict:
    """{name, avatar} или {} — для блока «Инструменты»."""
    data = _post(_PROFILE_QUERY, {"steamId": int(steam_account_id)})
    if not data:
        return {}
    account = ((data.get("player") or {}).get("steamAccount") or {})
    name = (account.get("name") or "").strip()
    avatar = (account.get("avatar") or "").strip()
    return {"name": name, "avatar": avatar}


def summarize(matches: list[dict]) -> dict:
    """Короткая сводка по матчам Stratz для карточки сервиса."""
    if not matches:
        return {"games": 0}
    wins = sum(1 for m in matches if m["result"] == "win")
    with_imp = [m["imp"] for m in matches if isinstance(m.get("imp"), (int, float))]
    return {
        "games": len(matches),
        "wins": wins,
        "losses": len(matches) - wins,
        "win_rate": round(wins / len(matches) * 100, 1),
        "last_match": matches[0].get("date_full") or "",
        "avg_imp": round(sum(with_imp) / len(with_imp), 1) if with_imp else None,
    }


# ── Ссылки на внешние сервисы (работают без токенов) ─────────────────────────

def player_links(steam_account_id: int) -> list[dict]:
    """Ссылки на профили игрока в Dota-сервисах."""
    sid = int(steam_account_id)
    return [
        {"name": "OpenDota", "url": f"https://www.opendota.com/players/{sid}",
         "note": "API — основа базы DOTA_MASTER"},
        {"name": "Stratz", "url": f"https://stratz.com/players/{sid}",
         "note": "IMP, позиции, продвинутая аналитика"},
        {"name": "Dotabuff", "url": f"https://www.dotabuff.com/players/{sid}",
         "note": "винрейты, билды и матчапы"},
    ]


def match_links(match_id) -> list[dict]:
    """Ссылки на конкретный матч в сервисах."""
    mid = str(match_id)
    return [
        {"name": "OpenDota", "url": f"https://www.opendota.com/matches/{mid}"},
        {"name": "Stratz", "url": f"https://stratz.com/matches/{mid}"},
        {"name": "Dotabuff", "url": f"https://www.dotabuff.com/matches/{mid}"},
    ]
