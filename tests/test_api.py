# -*- coding: utf-8 -*-
"""Тесты Flask API через test_client (без запуска сервера и без сети).

Используются только read-only ручки (/api/games, /api/stats, /api/hero, /api/errors, /api/fresh_matches) — живые запросы
к OpenDota здесь не выполняются.
"""

import json

import pytest

import app as webapp
from analysis import stats_engine


@pytest.fixture(autouse=True)
def seeded_game_history(tmp_path, monkeypatch):
    """Keep API tests deterministic and independent of ignored local game data."""
    games_dir = tmp_path / "games"
    games_dir.mkdir()
    records = []
    for index in range(7):
        records.append({
            "match_id": 900000 + index,
            "date": f"2026-11-{20 - index:02d}T12:30:00",
            "hero": "Pugna" if index < 5 else "Axe",
            "result": "win" if index % 2 == 0 else "loss",
            "kills": 6 + index, "deaths": 2 + index % 3, "assists": 9,
            "role": "support", "game_mode": 1, "gpm": 420 + index,
            "xpm": 510 + index, "last_hits": 80 + index, "rotl": 0,
            "notes": "",
        })
    (games_dir / "games.json").write_text(json.dumps(records), encoding="utf-8")
    monkeypatch.setattr(stats_engine, "GAMES_DIR", str(games_dir))
    stats_engine._invalidate_cache()
    yield
    stats_engine._invalidate_cache()


def _client():

    return webapp.app.test_client()


def test_match_page_fetches_details_only_once(monkeypatch):
    from analysis import macro_analyzer

    calls = []
    monkeypatch.setattr(stats_engine, "get_games", lambda: [])
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda match_id: calls.append(match_id) or None)
    monkeypatch.setattr(webapp, "load_fresh_matches", lambda: {"fresh_matches": []})
    response = _client().get("/match/9098079575")
    assert response.status_code == 503
    assert calls == [9098079575]


def test_match_page_survives_null_players_and_picks_bans(monkeypatch):
    """OpenDota отдаёт players/picks_bans как null у обычных режимов — не 500."""
    from analysis import macro_analyzer

    monkeypatch.setattr(stats_engine, "get_games", lambda: [])
    monkeypatch.setattr(macro_analyzer, "analyze_match", lambda *a, **k: {"hero_name": "Pugna"})
    monkeypatch.setattr(webapp, "render_template", lambda template, **context: webapp.jsonify({
        "draft": context["view"]["draft"],
        "teams": context["view"]["teams"],
    }))

    # picks_bans=null: страница грузится, состав доступен без выдуманного драфта.
    details = {"players": [{"account_id": webapp.ACCOUNT_ID, "player_slot": 0, "hero_id": 45}],
               "picks_bans": None}
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda match_id: details)
    response = _client().get("/match/9098079575")
    assert response.status_code == 200
    assert response.json["draft"] == []
    assert [p["hero_id"] for p in response.json["teams"]["0"]] == [45]

    # players=null: роут нормализует в список, вместо TypeError — пустой драфт.
    details_null = {"players": None, "picks_bans": None}
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda match_id: details_null)
    response = _client().get("/match/9098079576")
    assert response.status_code == 200
    assert response.json["draft"] == []


@pytest.mark.parametrize(("enemy_hero_id", "expected_counter"), [(2, None), (1, "Anti-Mage")])
def test_match_counterpick_must_be_on_enemy_roster(monkeypatch, enemy_hero_id, expected_counter):
    from analysis import macro_analyzer

    details = {"players": [
        {"account_id": webapp.ACCOUNT_ID, "player_slot": 0, "hero_id": 45},
        {"account_id": 123, "player_slot": 128, "hero_id": enemy_hero_id},
    ], "picks_bans": []}
    monkeypatch.setattr(stats_engine, "get_games", lambda: [])
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda match_id: details)
    monkeypatch.setattr(macro_analyzer, "analyze_match", lambda *args, **kwargs: {"hero_name": "Pugna"})
    monkeypatch.setattr(webapp, "render_template", lambda template, **context: webapp.jsonify({
        "counter_list": context["view"]["counters"]
    }))

    response = _client().get("/match/9098079575")
    assert response.status_code == 200
    if expected_counter:
        assert response.json["counter_list"] == [expected_counter]
    else:
        assert response.json["counter_list"] == []


def test_games_and_errors_pages_are_reachable():
    client = _client()
    for path in ("/games", "/games/", "/errors", "/errors/"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.mimetype == "text/html"


def test_games_and_errors_accept_legacy_incomplete_records(monkeypatch):
    records = [{"match_id": "12345", "date": "2026-11-20", "hero": "Invoker",
                "result": "loss", "K": "1", "D": "9", "A": "2"}]
    monkeypatch.setattr(webapp, "get_games", lambda: records)
    monkeypatch.setattr(stats_engine, "get_games", lambda: records)
    client = _client()
    assert client.get("/games").status_code == 200
    errors = client.get("/errors")
    assert errors.status_code == 200
    assert "9 смертей" in errors.get_data(as_text=True)


def test_dashboard_nav_has_no_pugna_shortcut(monkeypatch):
    monkeypatch.setattr(webapp, "load_fresh_matches", lambda: {"fresh_matches": [], "account_id": None})
    html = _client().get("/").get_data(as_text=True)
    nav = html.split("<nav class=\"nav-bar\">", 1)[1].split("</nav>", 1)[0]
    assert 'href="/games' in nav
    assert 'href="/errors' in nav
    assert "/hero/Pugna" not in nav


def test_theme_switch_uses_one_layout_stylesheet(monkeypatch):
    monkeypatch.setattr(webapp, "load_fresh_matches", lambda: {"fresh_matches": [], "account_id": None})
    html = _client().get("/").get_data(as_text=True)
    assert "css/dota.css" in html
    assert "dota-light-theme.css" not in html


def test_api_games_pagination():
    d = _client().get("/api/games?page=1&per_page=5").get_json()
    assert d["status"] == "success"
    assert (d["page"], d["per_page"]) == (1, 5)
    assert d["total"] >= len(d["games"])
    assert len(d["games"]) <= 5
    assert d["total_pages"] >= 1


def test_api_games_second_page_differs():
    c = _client()
    p1 = c.get("/api/games?page=1&per_page=3").get_json()["games"]
    p2 = c.get("/api/games?page=2&per_page=3").get_json()["games"]
    assert p1 and p2
    assert [g.get("match_id") for g in p1] != [g.get("match_id") for g in p2]


def test_api_games_caps_per_page():
    d = _client().get("/api/games?per_page=9999").get_json()
    assert d["per_page"] == 200


def test_api_date_to_includes_matches_from_that_calendar_day():
    d = _client().get("/api/games?hero=Pugna&date_to=2026-11-20&per_page=200").get_json()
    assert d["total"] == 5
    assert any(game["date"].startswith("2026-11-20") for game in d["games"])


def test_api_404_is_json():
    r = _client().get("/api/nope")
    assert r.status_code == 404
    assert r.get_json() == {"status": "error", "message": "Not found"}


def test_api_stats_ok():
    r = _client().get("/api/stats")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert d["stats"]["total_games"] > 0


def test_api_hero_stats():
    r = _client().get("/api/hero/Pugna/stats")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert d["hero"] == "Pugna"
    assert "stats" in d
    assert d["stats"]["games"] > 0


def test_api_validates_against_catalog_not_player_history():
    r = _client().get("/api/hero/Invoker/stats")
    assert r.status_code == 200
    assert r.get_json()["stats"]["games"] == 0


def test_api_hero_analysis():
    r = _client().get("/api/hero/Pugna/analysis")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert d["hero"] == "Pugna"
    assert "analysis" in d
    assert isinstance(d["analysis"], str)


def test_api_hero_games():
    r = _client().get("/api/games/Pugna")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert d["hero"] == "Pugna"
    assert "games" in d
    assert d["total"] > 0


def test_api_errors():
    r = _client().get("/api/errors")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert "errors" in d
    assert "total" in d


def test_api_fresh_matches():
    r = _client().get("/api/fresh_matches")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert "fresh_matches" in d
    assert "account_id" in d


def test_api_auto_update_status():
    r = _client().get("/api/auto-update/status")
    assert r.status_code == 200
    d = r.get_json()
    assert d["status"] == "success"
    assert "data" in d
    assert "running" in d["data"]


def test_games_rows_are_clickable_with_literal_match_id():
    """Строка игры открывает /match/<id>: id подставляется Jinja, не JS-переменной."""
    html = _client().get("/games").get_data(as_text=True)
    assert "onclick=\"window.location.href='/match/900000'" in html
    assert "+ g.match_id" not in html
    assert "tabindex=\"0\"" in html


def test_macro_page_falls_back_to_local_games_when_opendota_is_down(monkeypatch):
    """Сеть/API недоступны — /macro считается по локальной базе с баннером."""
    from analysis import macro_analyzer

    monkeypatch.setattr(macro_analyzer, "get_recent_matches_batch", lambda *a, **kw: [])
    response = _client().get("/macro")
    assert response.status_code == 200
    body = response.get_data(as_text=True)
    assert "OpenDota сейчас недоступен" in body
    assert "Сводка (7 матчей)" in body


def test_macro_page_empty_state_when_no_data_at_all(monkeypatch, tmp_path):
    """Ни API, ни локальной базы — понятное пустое состояние, а не 500."""
    from analysis import macro_analyzer

    monkeypatch.setattr(stats_engine, "get_games", lambda: [])
    monkeypatch.setattr(macro_analyzer, "get_recent_matches_batch", lambda *a, **kw: [])
    response = _client().get("/macro")
    assert response.status_code == 200
    body = response.get_data(as_text=True)
    assert "Нет данных для анализа" in body
    assert "Обновить матчи" in body


def test_report_page_falls_back_to_local_games(monkeypatch):
    """/report = объединённая страница анализа; при недоступном API — по games.json."""
    from analysis import macro_analyzer

    monkeypatch.setattr(macro_analyzer, "get_recent_matches_batch", lambda *a, **kw: [])
    response = _client().get("/report")
    assert response.status_code == 302
    assert response.headers["Location"].endswith("/macro")
    body = _client().get("/macro").get_data(as_text=True)
    assert "OpenDota сейчас недоступен" in body
    assert "Сводка (7 матчей)" in body
    assert "Скачать текстовый отчёт" in body


def test_report_route_is_merged_into_analysis_page():
    """/report и /macro — одна страница: без отдельного меню и шаблона."""
    html = _client().get("/macro").get_data(as_text=True)
    nav = html.split('<nav class="nav-bar">', 1)[1].split("</nav>", 1)[0]
    assert 'href="/macro' in nav
    assert "/report" not in nav
    # старая ссылка с трейлинг-слэшем всё ещё работает
    legacy = _client().get("/report/")
    assert legacy.status_code == 302
    assert legacy.headers["Location"].endswith("/macro")


def test_analysis_page_has_unified_sections(monkeypatch):
    """На объединённой странице есть и макро-анализ, и содержимое отчёта."""
    from analysis import macro_analyzer

    fake = [
        {"match_id": 1, "hero_id": 74, "player_slot": 0, "radiant_win": True, "duration": 2400,
         "kills": 9, "deaths": 2, "assists": 14, "gold_per_min": 640, "xp_per_min": 760,
         "last_hits": 260, "denies": 10, "hero_damage": 30000, "tower_damage": 4200,
         "hero_healing": 0, "level": 24, "net_worth": 24000},
        {"match_id": 2, "hero_id": 45, "player_slot": 128, "radiant_win": True, "duration": 2100,
         "kills": 3, "deaths": 9, "assists": 7, "gold_per_min": 380, "xp_per_min": 430,
         "last_hits": 70, "denies": 2, "hero_damage": 9000, "tower_damage": 300,
         "hero_healing": 0, "level": 16, "net_worth": 11000},
    ]
    monkeypatch.setattr(macro_analyzer, "get_recent_matches_batch", lambda *a, **kw: fake)
    body = _client().get("/macro").get_data(as_text=True)
    for section in ("Сводка", "Тренд", "Рекомендации", "Последние матчи",
                    "Лучший и худший матч", "Скачать текстовый отчёт"):
        assert section in body, section


def test_hero_rows_are_clickable_with_literal_url():
    """На /heroes вся строка открывает страницу героя, не только имя."""
    body = _client().get("/heroes").get_data(as_text=True)
    assert "match-row-clickable" in body
    assert 'onclick="window.location.href=\'' in body
    assert "data-hero=" in body
    assert 'role="link"' in body


def test_macro_page_renders_summary_for_recent_matches(monkeypatch):
    """Нормальный ответ API: сводка строится по analyze_all_matches-структуре."""
    from analysis import macro_analyzer

    fake = [
        {"match_id": 1, "hero_id": 74, "player_slot": 0, "radiant_win": True, "duration": 2400,
         "kills": 8, "deaths": 3, "assists": 12, "gold_per_min": 620, "xp_per_min": 730,
         "last_hits": 240, "denies": 12, "hero_damage": 22000, "tower_damage": 3200,
         "hero_healing": 0, "level": 22, "net_worth": 21000},
        {"match_id": 2, "hero_id": 45, "player_slot": 128, "radiant_win": True, "duration": 2100,
         "kills": 3, "deaths": 9, "assists": 7, "gold_per_min": 380, "xp_per_min": 430,
         "last_hits": 70, "denies": 2, "hero_damage": 9000, "tower_damage": 300,
         "hero_healing": 0, "level": 16, "net_worth": 11000},
    ]
    monkeypatch.setattr(macro_analyzer, "get_recent_matches_batch", lambda *a, **kw: fake)
    response = _client().get("/macro")
    assert response.status_code == 200
    body = response.get_data(as_text=True)
    assert "Сводка (2 матчей)" in body
    assert "50.0%" in body


def test_games_today_shortcut_uses_local_player_time():
    """«Сегодня» фильтрует по дате в часовом поясе игрока (UTC+7), не UTC."""
    from datetime import datetime, timedelta, timezone

    tz = timezone(timedelta(hours=7))
    today = datetime.now(tz).date().isoformat()
    records = [
        {"match_id": 1, "date": f"{today}T09:15:00", "hero": "Pugna", "result": "win",
         "kills": 6, "deaths": 2, "assists": 9, "game_mode": 22},
        {"match_id": 2, "date": "2020-01-01T09:15:00", "hero": "Axe", "result": "loss",
         "kills": 2, "deaths": 8, "assists": 3, "game_mode": 22},
    ]
    stats_engine._save_games(records)

    page = _client().get("/games").get_data(as_text=True)
    assert "Сегодня (1)" in page

    filtered = _client().get(f"/games?date_from={today}&date_to={today}").get_data(as_text=True)
    assert filtered.count("match-row-clickable") == 1
    # Имена героев есть и в выпадающем списке фильтра — проверяем блок таблицы.
    table = filtered.split("<tbody>", 1)[1].split("</tbody>", 1)[0]
    assert "Pugna" in table and "Axe" not in table


def test_fresh_page_redirects_to_games_live_section():
    """/fresh объединён с /games: старый адрес ведёт на секцию живых матчей."""
    client = _client()
    plain = client.get("/fresh")
    assert plain.status_code == 302
    assert plain.headers["Location"].endswith("/games#live")

    refresh = client.get("/fresh?refresh=1")
    assert refresh.status_code == 302
    assert refresh.headers["Location"].endswith("/games?refresh=1#live")


def test_games_page_contains_live_matches_section(monkeypatch):
    """На /games есть секция живых матчей (бывшая /fresh) и история."""
    monkeypatch.setattr(webapp, "load_fresh_matches", lambda: {
        "fresh_matches": [{
            "hero": "Pugna", "match_id": "770000001", "time_ago": "5 мин назад",
            "result": "win", "K": 9, "D": 2, "A": 14, "duration": "40:00",
            "side": "Radiant", "game_mode": 22, "date": "2026-11-21 18:00",
        }],
        "account_id": 41099157, "live": True,
    })
    body = _client().get("/games").get_data(as_text=True)
    assert "Свежие матчи из OpenDota (1)" in body
    assert "Живой ответ OpenDota" in body
    assert "770000001" in body
    assert "/games?refresh=1#live" in body

    # вся строка живого матча кликабельна — как в таблице истории
    live_table = body.split('id="live"', 1)[1].split("</table>", 1)[0]
    assert "match-row-clickable" in live_table
    assert "onclick=\"window.location.href='/match/770000001'\"" in live_table
    assert 'role="link"' in live_table
    # история из базы тоже на месте
    assert "match-row-clickable" in body


def test_navigation_has_no_separate_fresh_entry():
    """В меню больше нет отдельного пункта «Свежие» — страница объединена."""
    html = _client().get("/games").get_data(as_text=True)
    nav = html.split('<nav class="nav-bar">', 1)[1].split("</nav>", 1)[0]
    assert "/fresh" not in nav
    assert 'href="/games' in nav


def test_match_page_uses_local_record_when_details_unavailable(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(webapp, "get_fetch_source", lambda: "stratz")

    saved = {"match_id": "123456", "hero": "Pugna", "result": "win",
             "kills": 4, "deaths": 2, "assists": 9, "gpm": 400, "source": "stratz"}
    monkeypatch.setattr(stats_engine, "get_game_by_match_id", lambda mid: saved if mid == 123456 else None)
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda mid: None)
    response = _client().get("/match/123456")
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert "Показаны только имеющиеся сведения" in html
    assert "Pugna" in html and "4 / 2 / 9" in html and "Победа" in html
    assert "stratz.com/matches/123456" in html
    assert "Сравнение с командой" not in html


def test_match_page_uses_fresh_stratz_record_when_not_imported(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(webapp, "get_fetch_source", lambda: "stratz")
    monkeypatch.setattr(stats_engine, "get_game_by_match_id", lambda mid: None)
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda mid: None)
    monkeypatch.setattr(webapp, "load_fresh_matches", lambda: {
        "fresh_source": "stratz", "fresh_matches": [{"match_id": "123456", "hero": "Axe",
            "K": 1, "D": 3, "A": 8, "result": "loss"}]})
    response = _client().get("/match/123456")
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert "Axe" in html and "1 / 3 / 8" in html and "Поражение" in html
    assert "stratz.com/matches/123456" in html


def test_match_page_identifies_anonymous_player_from_legacy_hero_name(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(stats_engine, "get_game_by_match_id", lambda mid: {
        "match_id": str(mid), "hero": "Pugna", "result": "win"})
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda mid: {
        "duration": 1200, "radiant_win": True, "players": [
            {"account_id": None, "player_slot": 0, "hero_id": 45, "kills": 4, "deaths": 2, "assists": 8},
            {"account_id": None, "player_slot": 1, "hero_id": 2, "kills": 2},
        ]})
    monkeypatch.setattr(macro_analyzer, "get_player_slots", lambda **kw: pytest.fail("unnecessary lookup"))
    response = _client().get("/match/123456")
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert "20:00" in html and "Pugna" in html and "4 / 2 / 8" in html


def test_match_page_unknown_player_is_not_reported_as_missing(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(stats_engine, "get_game_by_match_id", lambda mid: None)
    monkeypatch.setattr(macro_analyzer, "get_match_details", lambda mid: {"players": []})
    monkeypatch.setattr(macro_analyzer, "get_player_slots", lambda **kw: {})
    monkeypatch.setattr(webapp, "load_fresh_matches", lambda: {"fresh_matches": []})
    response = _client().get("/match/123456")
    assert response.status_code == 422
    assert "данные игрока не найдены" in response.get_data(as_text=True)


def test_stratz_selected_match_uses_stratz_details_without_opendota(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher as sf
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'stratz')
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: pytest.fail('OpenDota called first'))
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(sf, '_graphql', lambda query, variables: {'match': {
        'id': variables['matchId'], 'durationSeconds': 1200, 'didRadiantWin': False,
        'players': [
            {'steamAccountId': webapp.ACCOUNT_ID, 'playerSlot': 5, 'isRadiant': False,
             'heroId': 45, 'isVictory': True, 'kills': 7, 'deaths': 2, 'assists': 14,
             'goldPerMinute': 600, 'heroDamage': 12000, 'item0Id': 119},
            {'steamAccountId': None, 'playerSlot': 0, 'isRadiant': True, 'heroId': 2,
             'kills': 1, 'deaths': 4, 'assists': 2},
        ]}})
    response = _client().get('/match/123456')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'Данные Stratz' in html and 'Победа' in html and '20:00' in html
    assert 'Pugna' in html and 'Axe' in html and 'Dire' in html
    assert '12000' in html and '7 / 2 / 14' in html
    assert '<div class="stat-label">Урон по башням</div>' not in html
    assert 'Полные детали матча' not in html


def test_stratz_selected_falls_back_to_opendota(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher as sf
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'stratz')
    monkeypatch.setattr(sf, 'get_match_details', lambda mid: None)
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: {
        'duration': 1200, 'radiant_win': True, 'players': [
            {'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 45,
             'kills': 4, 'deaths': 2, 'assists': 8}]})
    response = _client().get('/match/123456')
    assert response.status_code == 200
    assert 'МОЙ KDA' in response.get_data(as_text=True)


def test_opendota_failure_can_fallback_to_stratz(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher as sf
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: {'hero': 'Pugna'})
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: None)
    monkeypatch.setattr(sf, 'get_match_details', lambda mid: {'match_id': mid, 'duration': 100,
        'players': [{'account_id': None, 'hero_id': 45, 'player_slot': 128, 'kills': 4}]})
    response = _client().get('/match/123456')
    assert response.status_code == 200 and 'Данные Stratz' in response.get_data(as_text=True)


def test_stratz_match_renders_selected_talents(monkeypatch):
    from analysis import stratz_fetcher as sf
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'stratz')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(sf, '_graphql', lambda query, variables: {'match': {
        'id': variables['matchId'], 'durationSeconds': 1200, 'players': [{
            'steamAccountId': webapp.ACCOUNT_ID, 'playerSlot': 0, 'isRadiant': True,
            'heroId': 56, 'abilities': [{'abilityId': 523}, {'abilityId': 5992}]}]}})
    response = _client().get('/match/123456')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'Данные Stratz' in html and 'Дерево талантов героя' in html
    assert html.count('is-selected') == 2
    assert 'Данные о выборе талантов в этом матче недоступны' not in html


def test_opendota_match_separates_talents_from_skills(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: {
        'duration': 1200, 'radiant_win': True, 'players': [{
            'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 56,
            'kills': 4, 'deaths': 2, 'assists': 8,
            'ability_upgrades_arr': [5260, 523, 5992]}]})
    response = _client().get('/match/123456')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert html.count('is-selected') == 2
    assert 'data-ability-id="5260"' in html
    assert 'data-ability-id="523"' not in html
    assert 'data-ability-id="5992"' not in html


def test_stratz_full_lineups_items_draft_builds_and_comparison(monkeypatch):
    from analysis import stratz_fetcher as sf
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'stratz')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    ids = [1, 2, 3, 4, 5, 45, 7, 8, 9, 10]
    players = []
    for i, hero_id in enumerate(ids):
        players.append({'steamAccountId': webapp.ACCOUNT_ID if i == 5 else i + 200,
            'steamAccount': {'name': f'Player {i}'}, 'playerSlot': i,
            'isRadiant': i < 5, 'heroId': hero_id, 'isVictory': i >= 5,
            'kills': i, 'deaths': 2, 'assists': 3, 'goldPerMinute': 400 + i,
            'experiencePerMinute': 500 + i, 'item0Id': 119, 'item1Id': None,
            'neutral0Id': 389, 'abilities': [{'abilityId': 5186}], 'level': 20})
    payload = {'match': {'id': 123456, 'durationSeconds': 1200, 'didRadiantWin': False,
        'gameMode': 'TURBO', 'players': players, 'pickBans': [
            {'isPick': False, 'bannedHeroId': 1, 'isRadiant': False, 'order': 1},
            {'isPick': True, 'heroId': 45, 'isRadiant': False, 'order': 2}]}}
    monkeypatch.setattr(sf, '_graphql', lambda *args: payload)
    response = _client().get('/match/123456')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert '<main class="container container--match-wide">' in html
    assert 'role="region" aria-label="Прокрутка таблицы составов и статистики" tabindex="0"' in html
    lineup = html.split('aria-label="Составы и статистика игроков"', 1)[1].split('</section>', 1)[0]
    assert lineup.count('class="hero-cell"') == 10
    assert lineup.count('class="stratz-inventory"') == 10
    assert 'Таблица игроков' not in html and 'Ваша статистика' not in html
    assert all(label in lineup for label in ('Лечение', 'IMP', 'Ур.', 'Ценность'))
    assert 'Player 0' in lineup and 'Player 9' in lineup and 'Pugna' in lineup
    assert lineup.count('Нейтральный предмет:') == 10
    assert 'Пик · Dire' in html and 'Бан · Dire' in html
    assert html.index('Бан · Dire') < html.index('Пик · Dire')
    assert 'Составы и статистика игроков' in html and 'Прокачка способностей' in html
    assert 'Сравнение с командой' in html and 'Дерево талантов героя' in html
    assert 'Твой вклад в команду' in html
    contribution = html.split('aria-label="Твой вклад в команду"', 1)[1].split('</section>', 1)[0]
    assert 'Ориентир' in contribution and '20%' in contribution and 'не обязательная цель' in contribution
    assert 'Убийства' in contribution and 'GPM' in contribution
    assert 'TURBO' in html


def test_stratz_incomplete_fields_are_not_zero_or_reported_as_empty_items(monkeypatch):
    from analysis import stratz_fetcher as sf
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'stratz')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(sf, '_graphql', lambda *args: {'match': {'id': 123456,
        'players': [{'steamAccountId': webapp.ACCOUNT_ID, 'playerSlot': 0,
                     'isRadiant': True, 'heroId': 45, 'item0Id': None}]}})
    response = _client().get('/match/123456')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'Предметы недоступны' in html and 'Пустой слот' not in html
    assert 'Порядок пиков и баны недоступны' in html
    assert 'Данные о выборе талантов' in html and 'KDA 0' not in html
    assert 'Недостаточно данных для сравнения с союзниками' in html
    assert 'score-team-tag' not in html


def test_macro_report_is_downloadable_without_repeating_it_in_page(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(macro_analyzer, 'get_recent_matches_batch', lambda *a, **kw: [])
    client = _client()
    page = client.get('/macro').get_data(as_text=True)
    assert '/macro/report.md' in page
    assert '# 📊 Отчёт по последним матчам' not in page
    report = client.get('/macro/report.md')
    assert report.status_code == 200
    assert 'attachment' in report.headers['Content-Disposition']
    assert 'Отчёт по последним матчам' in report.get_data(as_text=True)
    assert 'Лучший и худший матч' in report.get_data(as_text=True)


def test_live_section_is_folded_without_removing_records_or_history(monkeypatch):
    stats_engine._save_games([{'match_id': 123, 'date': '2024-01-01', 'hero': 'Axe',
                              'result': 'win', 'kills': 1, 'deaths': 2, 'assists': 3}])
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_matches': [
        {'match_id': '123', 'date': '2024-01-01', 'hero': 'Axe', 'result': 'win',
         'K': 1, 'D': 2, 'A': 3, 'duration': '30:00', 'side': 'Radiant', 'game_mode': 22,
         'time_ago': 'вчера'}], 'live': True})
    html = _client().get('/games?hero=Axe').get_data(as_text=True)
    live = html.split('id="live"', 1)[1].split('</details>', 1)[0]
    assert '<details>' in live and '123' in live and '30:00' in live
    assert 'не зависит от фильтров' in live
    assert 'Игры (страница' in html and 'Axe' in html.split('</details>', 1)[1]


def test_heroes_table_preserves_groups_and_win_loss_without_duplicate_cards():
    html = _client().get('/heroes').get_data(as_text=True)
    assert 'hero-card-body' not in html
    assert 'Победы / поражения' in html
    table = html.split('Детальная таблица', 1)[1].split('</table>', 1)[0]
    assert 'scope="rowgroup"' in table
    assert table.count('data-hero="Pugna"') == 1


def test_hero_header_does_not_repeat_stat_cards():
    html = _client().get('/hero/Pugna').get_data(as_text=True)
    header = html.split('class="hero-large"', 1)[1].split('<!-- Статистика -->', 1)[0]
    assert 'WR ' not in header and ' игр · ' not in header
    assert 'Win Rate' in html and 'Побед' in html


def test_opendota_contribution_shows_reference_and_respects_missing_data(monkeypatch):
    from analysis import macro_analyzer
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    players = [
        {'account_id': webapp.ACCOUNT_ID if i == 0 else 1000 + i, 'player_slot': i,
         'hero_id': 45 if i == 0 else i + 1, 'kills': i, 'deaths': 2, 'assists': 3,
         'hero_damage': 100, 'tower_damage': 0, 'last_hits': 30,
         'gold_per_min': 500, 'xp_per_min': 600}
        for i in range(5)
    ]
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: {
        'duration': 1200, 'radiant_win': True, 'players': players})
    client = _client()
    page = client.get('/match/123456')
    assert page.status_code == 200
    section = page.get_data(as_text=True).split('aria-label="Твой вклад в команду"', 1)[1].split('</section>', 1)[0]
    assert 'равная доля' in section and 'не обязательная цель' in section
    assert 'Твой вклад' in section and 'Ориентир' in section and section.count('20%') >= 5
    assert '0.0%' in section
    assert 'Урон по башням' not in section  # нулевая сумма — доля не определена
    del players[1]['hero_damage']
    section = client.get('/match/123456').get_data(as_text=True).split('aria-label="Твой вклад в команду"', 1)[1].split('</section>', 1)[0]
    assert 'Урон по героям' not in section
    players.pop()
    section = client.get('/match/123456').get_data(as_text=True).split('aria-label="Твой вклад в команду"', 1)[1].split('</section>', 1)[0]
    assert 'Вклад недоступен' in section and '<progress' not in section


def test_wide_match_container_does_not_change_other_pages():
    html = _client().get('/heroes').get_data(as_text=True)
    assert '<main class="container">' in html
    assert 'container--match-wide' not in html


@pytest.mark.parametrize('source', ['opendota', 'stratz'])
def test_manual_fetch_saves_history_and_invalidates_live_cache(monkeypatch, source):
    from analysis import web_fetcher, stratz_fetcher

    monkeypatch.setattr(webapp._cfg, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(webapp, 'set_fetch_source', lambda src: src)
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_matches': []})
    invalidations = []
    monkeypatch.setattr(webapp.fresh_cache, 'invalidate', lambda: invalidations.append(True))
    record = {'match_id': 999999, 'date': '2026-12-01', 'hero': 'Invoker', 'result': 'win',
              'kills': 5, 'deaths': 1, 'assists': 7, 'game_mode': 1}
    monkeypatch.setattr(web_fetcher, 'fetch_and_save', lambda *a, **kw: stats_engine.merge_games([record]))
    monkeypatch.setattr(stratz_fetcher, 'get_player_matches', lambda *a, **kw: [record])
    monkeypatch.setattr(stratz_fetcher, 'save_matches', lambda matches: stats_engine.merge_games(matches))
    client = _client()
    assert 'Invoker' not in client.get('/games?hero=Invoker').get_data(as_text=True)
    result = client.post('/api/fetch', data={'source': source, 'max': '50'})
    assert result.status_code == 200 and result.json['status'] == 'success'
    assert result.json['added'] == 1 and invalidations == [True]
    history = client.get('/games?hero=Invoker').get_data(as_text=True)
    assert 'Invoker' in history and '999999' in history
    assert client.get('/').headers['Cache-Control'] == 'no-store'
    assert client.get('/games?hero=Invoker&page=1').headers['Cache-Control'] == 'no-store'


def test_manual_fetch_error_does_not_invalidate_or_report_success(monkeypatch):
    from analysis import web_fetcher

    def fail(*args, **kwargs):
        raise RuntimeError('ошибка источника')
    invalidations = []
    monkeypatch.setattr(webapp.fresh_cache, 'invalidate', lambda: invalidations.append(True))
    monkeypatch.setattr(web_fetcher, 'fetch_and_save', fail)
    result = _client().post('/api/fetch', data={'source': 'opendota'})
    assert result.json['status'] == 'error' and 'ошибка источника' in result.json['message']
    assert invalidations == []


def test_both_pages_use_the_same_manual_fetch_script(monkeypatch):
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_matches': []})
    for path in ('/', '/games?hero=Axe&page=1'):
        html = _client().get(path).get_data(as_text=True)
        assert '/static/js/fetch-source.js?v=1' in html
        assert 'id="fetch-status" class="muted fs-sm" role="status"' in html
        assert "force: true" not in html


def test_changing_source_clears_cached_fresh_matches(monkeypatch):
    invalidations = []
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(webapp, 'set_fetch_source', lambda source: source)
    monkeypatch.setattr(webapp.fresh_cache, 'invalidate', lambda: invalidations.append(True))
    client = _client()
    assert client.post('/api/fetch-source', data={'source': 'stratz'}).json['source'] == 'stratz'
    assert invalidations == [True]
    assert client.post('/api/fetch-source', data={'source': 'opendota'}).json['source'] == 'opendota'
    assert invalidations == [True]


def test_stratz_without_token_returns_error_without_cache_invalidation(monkeypatch):
    invalidations = []
    monkeypatch.setattr(webapp._cfg, 'STRATZ_API_KEY', '')
    monkeypatch.setattr(webapp.fresh_cache, 'invalidate', lambda: invalidations.append(True))
    result = _client().post('/api/fetch', data={'source': 'stratz'})
    assert result.json['status'] == 'error' and 'STRATZ_API_KEY' in result.json['message']
    assert not invalidations


def test_errors_page_uses_readable_match_cards_and_preserves_findings(monkeypatch):
    records = [
        {'match_id': 12345, 'date': '2026-11-20', 'hero': 'Invoker', 'result': 'loss',
         'kills': 1, 'deaths': 9, 'assists': 2, 'gpm': 200, 'xpm': 500},
        {'date': '2026-11-19', 'hero': 'Axe', 'result': 'win',
         'kills': 4, 'deaths': 8, 'assists': 7},
    ]
    monkeypatch.setattr(webapp, 'get_games', lambda: records)
    html = _client().get('/errors').get_data(as_text=True)
    assert 'css/errors.css?v=1' in html
    assert html.count('class="errors-match"') == 2
    assert html.count('class="errors-findings"') == 2
    assert 'Invoker' in html and '2026-11-20' in html and 'Поражение' in html
    assert '1 / 9 / 2' in html and 'Низкий KDA' in html and '9 смертей' in html
    assert 'GPM (200) значительно ниже XPM (500)' in html
    assert 'Победа' in html and '8 смертей' in html
    assert html.count('Открыть матч') == 1 and '/match/12345' in html
    assert 'class="error-pill"' not in html and 'Типов ошибок' not in html


def test_errors_page_empty_states_and_display_limit(monkeypatch):
    monkeypatch.setattr(webapp, 'get_games', lambda: [])
    html = _client().get('/errors').get_data(as_text=True)
    assert 'Пока нет сохранённых матчей' in html
    record = {'date': '2026-11-20', 'hero': 'Axe', 'result': 'win', 'kills': 2, 'deaths': 1, 'assists': 4}
    monkeypatch.setattr(webapp, 'get_games', lambda: [record])
    html = _client().get('/errors').get_data(as_text=True)
    assert 'Ошибок по доступным данным не найдено' in html and 'могут отсутствовать' in html
    monkeypatch.setattr(webapp, 'get_games', lambda: [{**record, 'match_id': i + 1, 'deaths': 9} for i in range(51)])
    html = _client().get('/errors').get_data(as_text=True)
    assert 'Показано последних матчей: 50 из 51.' in html
    assert html.count('class="errors-match"') == 50
    assert '/match/51' in html and '/match/1"' not in html


def test_errors_page_escapes_user_supplied_names(monkeypatch):
    monkeypatch.setattr(webapp, 'get_games', lambda: [
        {'hero': '<script>alert(1)</script>', 'date': '2026-01-01', 'result': 'loss',
         'kills': 1, 'deaths': 8, 'assists': 2},
    ])
    html = _client().get('/errors').get_data(as_text=True)
    assert '&lt;script&gt;alert(1)&lt;/script&gt;' in html
    assert '<script>alert(1)</script>' not in html


def test_match_source_switcher_selects_data_and_external_link_without_changing_global_preference(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher
    calls = []
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(webapp, 'set_fetch_source', lambda *a: pytest.fail('global source must not change'))
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: calls.append('opendota') or {
        'duration': 1200, 'radiant_win': True, 'players': [
            {'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 45,
             'kills': 4, 'deaths': 2, 'assists': 8}]})
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: calls.append('stratz') or {
        'match_id': mid, 'duration': 1200, 'radiant_win': True,
        'players': [{'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 45,
                     'kills': 4, 'deaths': 2, 'assists': 8}]})
    client = _client()
    response = client.get('/match/123456?source=stratz')
    html = response.get_data(as_text=True)
    assert response.status_code == 200 and calls == ['stratz']
    assert 'href="/match/123456?source=stratz" aria-current="page"' in html
    assert 'href="/match/123456?source=opendota"' in html
    assert 'href="https://stratz.com/matches/123456"' in html
    assert 'https://www.opendota.com/matches/123456' not in html
    assert response.headers['Cache-Control'] == 'no-store'
    calls.clear()
    response = client.get('/match/123456?source=opendota')
    html = response.get_data(as_text=True)
    assert response.status_code == 200 and calls == ['opendota']
    assert 'href="/match/123456?source=opendota" aria-current="page"' in html
    assert 'href="https://www.opendota.com/matches/123456"' in html
    assert 'https://stratz.com/matches/123456' not in html
    assert client.get('/match/123456?source=untrusted').status_code == 400


@pytest.mark.parametrize('requested,actual', [('stratz', 'opendota'), ('opendota', 'stratz')])
def test_match_source_fallback_explains_actual_data_and_links_to_it(monkeypatch, requested, actual):
    from analysis import macro_analyzer, stratz_fetcher
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(webapp._cfg, 'STRATZ_API_KEY', 'test-token')
    open_data = {'duration': 1200, 'radiant_win': True, 'players': [
        {'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 45, 'kills': 4, 'deaths': 2, 'assists': 8}]}
    stratz_data = {'match_id': 123456, 'duration': 1200, 'radiant_win': True, 'players': [
        {'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 45, 'kills': 4, 'deaths': 2, 'assists': 8}]}
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: open_data if actual == 'opendota' else None)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: stratz_data if actual == 'stratz' else None)
    html = _client().get(f'/match/123456?source={requested}').get_data(as_text=True)
    assert 'Не удалось получить данные' in html and 'Показаны данные' in html
    assert f'href="/match/123456?source={actual}" aria-current="page"' in html
    external = 'https://stratz.com/matches/123456' if actual == 'stratz' else 'https://www.opendota.com/matches/123456'
    assert f'href="{external}"' in html


def test_match_source_switcher_works_for_partial_and_unavailable_matches(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: None)
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: None)
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_matches': []})
    monkeypatch.setattr(webapp._cfg, 'STRATZ_API_KEY', '')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: {'hero': 'Pugna', 'source': 'opendota'})
    client = _client()
    html = client.get('/match/123456?source=stratz').get_data(as_text=True)
    assert 'сохранённой записи' in html and 'href="https://stratz.com/matches/123456"' in html
    assert 'href="/match/123456?source=opendota"' in html
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    response = client.get('/match/123456?source=stratz')
    html = response.get_data(as_text=True)
    assert response.status_code == 503 and 'STRATZ_API_KEY' in html
    assert 'href="/match/123456?source=opendota"' in html
    assert 'href="https://stratz.com/matches/123456"' in html


def test_match_switch_keeps_common_layout_and_player_content(monkeypatch):
    from html.parser import HTMLParser
    from analysis import macro_analyzer, stratz_fetcher

    hero_ids = [56, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    players = []
    for i, hero_id in enumerate(hero_ids):
        players.append({'account_id': webapp.ACCOUNT_ID if i == 0 else 1000 + i,
                        'player_slot': i if i < 5 else 128 + i - 5, 'hero_id': hero_id,
                        'personaname': f'Player {i}', 'kills': 4 + i, 'deaths': 2, 'assists': 3,
                        'gold_per_min': 500, 'xp_per_min': 600, 'last_hits': 100, 'denies': 5,
                        'hero_damage': 8000, 'tower_damage': 1000, 'hero_healing': 0,
                        'ability_upgrades_arr': [5260, 523] if i == 0 else [],
                        **{f'item_{j}': (1 if j == 0 else 0) for j in range(6)}})
    draft = [{'hero_id': 56, 'is_pick': True, 'team': 0, 'order': 0}]
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: {
        'match_id': mid, 'duration': 1200, 'game_mode': 22, 'radiant_win': True, 'radiant_score': 20,
        'dire_score': 10, 'players': [dict(p) for p in players], 'picks_bans': [dict(p) for p in draft]})
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', lambda mid: {
        'match_id': mid, 'duration': 1200, 'game_mode': 22, 'radiant_win': True, 'players': [dict(p) for p in players],
        'picks_bans': [dict(p) for p in draft]})

    class SectionTitles(HTMLParser):
        def __init__(self):
            super().__init__(); self.active = False; self.titles = []
        def handle_starttag(self, tag, attrs):
            self.active = 'dota-section-title' in dict(attrs).get('class', '').split()
        def handle_data(self, data):
            if self.active: self.titles.append(data.strip())
        def handle_endtag(self, tag):
            if tag == 'div': self.active = False

    client = _client()
    pages = [client.get('/match/123456?source=' + source).get_data(as_text=True)
             for source in ('opendota', 'stratz')]
    sections = []
    for html in pages:
        parser = SectionTitles(); parser.feed(html); sections.append(parser.titles)
        assert '<main class="container container--match-wide">' in html
        assert 'aria-label="Составы и статистика игроков"' in html
        assert html.count('class="hero-cell"') == 10 and html.count('class="stratz-inventory"') == 10
        assert html.count('data-ability-id="5260"') == 1 and 'data-ability-id="523"' not in html
        assert 'Дерево талантов героя' in html and 'is-selected' in html
        assert 'Player 0' in html and 'Player 9' in html and 'Пик · Radiant' in html
        assert 'Сравнение с MVP' in html and 'Показатели в минуту' in html
        assert '20.0%' in html and 'Твой вклад в команду' in html
        assert html.count('class="score-metric-track"') >= 100
        assert 'Убийства: 4; среднее по команде: 6 (игроков: 5)' in html
        assert 'Убийства: 9; среднее по команде: 11 (игроков: 5)' in html
    assert sections[0] == sections[1]
    assert 'title="Счёт недоступен">—' in pages[1]
    assert '>20</span>' in pages[0] and '>10</span>' in pages[0]


def test_shared_match_layout_handles_missing_details_without_inventing_values(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher

    def make_match(mid):
        return {'match_id': mid, 'players': [{'account_id': webapp.ACCOUNT_ID,
                'player_slot': 0, 'hero_id': 56}], 'picks_bans': []}
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(webapp, 'get_fetch_source', lambda: 'opendota')
    monkeypatch.setattr(macro_analyzer, 'get_match_details', make_match)
    monkeypatch.setattr(macro_analyzer, 'analyze_match', lambda *a, **kw: {'hero_id': 56})
    monkeypatch.setattr(stratz_fetcher, 'get_match_details', make_match)
    for source in ('opendota', 'stratz'):
        response = _client().get('/match/123456?source=' + source)
        assert response.status_code == 200
        html = response.get_data(as_text=True)
        assert 'Составы и статистика игроков' in html
        assert 'Порядок пиков и баны недоступны' in html
        assert 'Предметы недоступны' in html
        assert 'нет проверенных рекомендаций' in html
        assert 'Сравнение с MVP' not in html and 'Контрпик' not in html
        assert 'score-team-tag' not in html and 'title="Счёт недоступен">—' in html


def test_stratz_draft_is_rendered_after_optional_fields_are_rejected(monkeypatch):
    from analysis import stratz_fetcher as sf
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    def graphql(query, variables):
        if 'steamAccount { name }' in query:
            return None
        if 'query MatchDraft' in query:
            return {'match': {'id': 123456, 'pickBans': [
                {'order': 1, 'isPick': False, 'bannedHeroId': 1, 'isRadiant': False},
                {'order': 2, 'isPick': True, 'heroId': 45, 'isRadiant': True}]}}
        return {'match': {'id': 123456, 'players': [{'steamAccountId': webapp.ACCOUNT_ID,
            'playerSlot': 0, 'isRadiant': True, 'heroId': 45, 'item0Id': 119,
            'abilities': [{'abilityId': 5186}]}]}}
    monkeypatch.setattr(sf, '_graphql', graphql)
    html = _client().get('/match/123456?source=stratz').get_data(as_text=True)
    assert 'Бан · Dire' in html and 'Пик · Radiant' in html
    assert html.index('Бан · Dire') < html.index('Пик · Radiant')
    assert 'Порядок пиков и баны недоступны' not in html
    assert 'data-ability-id="5186"' in html and 'class="stratz-inventory"' in html


def test_stratz_draft_error_and_missing_order_are_explicit(monkeypatch):
    from analysis import stratz_fetcher as sf
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(sf, 'STRATZ_API_KEY', 'test-token')
    def graphql(query, variables):
        if 'steamAccount { name }' in query or 'query MatchDraft' in query:
            return None
        return {'match': {'id': 123456, 'players': [{'steamAccountId': webapp.ACCOUNT_ID,
            'playerSlot': 0, 'isRadiant': True, 'heroId': 45}]}}
    monkeypatch.setattr(sf, '_graphql', graphql)
    html = _client().get('/match/123456?source=stratz').get_data(as_text=True)
    assert 'Не удалось загрузить драфт из Stratz' in html
    def success(query, variables):
        return {'match': {'id': 123456, 'players': [{'steamAccountId': webapp.ACCOUNT_ID,
            'playerSlot': 0, 'isRadiant': True, 'heroId': 45}],
            'pickBans': [{'heroId': 45, 'isPick': True}]}}
    monkeypatch.setattr(sf, '_graphql', success)
    html = _client().get('/match/123456?source=stratz').get_data(as_text=True)
    assert 'Для некоторых событий порядок недоступен' in html
    assert 'Пик · Dire' not in html and 'Пик · Radiant' not in html


def test_dashboard_mode_filter_updates_all_dashboard_sections(monkeypatch):
    from copy import deepcopy
    records = [
        {'hero': 'Pugna', 'result': 'win', 'kills': 6, 'deaths': 2, 'assists': 9, 'gpm': 600, 'xpm': 700, 'game_mode': 23},
        {'hero': 'Pugna', 'result': 'loss', 'kills': 2, 'deaths': 3, 'assists': 4, 'gpm': 400, 'xpm': 500, 'game_mode': 'TURBO'},
        {'hero': 'Axe', 'result': 'win', 'kills': 2, 'deaths': 3, 'assists': 5, 'gpm': 2000, 'game_mode': '22'},
        {'hero': 'Bane', 'result': 'loss', 'kills': 1, 'deaths': 5, 'assists': 3, 'game_mode': None},
    ]
    live = [
        {'hero': 'Pugna', 'match_id': '111', 'date': '2024-01-02', 'game_mode': 'Turbo Archon [4]',
         'result': 'win', 'K': 1, 'D': 2, 'A': 3, 'duration': '10:00', 'side': 'Radiant'},
        {'hero': 'Axe', 'match_id': '222', 'date': '2024-01-03', 'game_mode': 'Ranked',
         'result': 'loss', 'K': 2, 'D': 3, 'A': 4, 'duration': '20:00', 'side': 'Dire'},
        {'hero': 'Bane', 'match_id': '333', 'date': '2024-01-04', 'game_mode': 'Mode 0',
         'result': 'loss', 'K': 2, 'D': 3, 'A': 4, 'duration': '20:00', 'side': 'Dire'},
    ]
    original = deepcopy(records)
    monkeypatch.setattr(webapp, 'get_games', lambda: records)
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_source': 'opendota', 'fresh_matches': live})
    monkeypatch.setattr(webapp, 'set_fetch_source', lambda *_: (_ for _ in ()).throw(AssertionError('filter changed source')))
    client = _client()
    full = client.get('/').get_data(as_text=True)
    assert '<option value="23">Turbo</option>' in full
    assert '<option value="22">All Draft</option>' in full
    assert '<option value="unknown">Режим не указан</option>' in full
    assert 'match/111' in full and 'match/222' in full and 'match/333' in full
    html = client.get('/?game_mode=23').get_data(as_text=True)
    assert '<option value="23" selected>Turbo</option>' in html
    assert '<div class="stat-label">Всего игр</div>\n        <div class="stat-value">2</div>' in html
    assert '<div class="stat-label">Побед</div>\n        <div class="stat-value">1</div>' in html
    assert '<div class="stat-label">Поражений</div>\n        <div class="stat-value">1</div>' in html
    assert '4.8</div>\n        <div class="stat-sub">K+A / D</div>' in html
    assert 'Pugna — 2 игр' not in html  # insight requires at least three games
    assert '>500.0</span> | <strong>XPM:</strong>' in html and '>600.0</span><br>' in html
    assert '/hero/Pugna' in html and '/hero/Axe' not in html and '/hero/Bane' not in html
    assert 'match/111' in html and 'match/222' not in html and 'match/333' not in html
    assert 'без фильтра' in html and '>Сбросить</a>' in html
    draft = client.get('/?game_mode=22').get_data(as_text=True)
    assert '/hero/Axe' in draft and '/hero/Pugna' not in draft
    assert 'match/222' in draft and 'match/111' not in draft
    unknown = client.get('/?game_mode=unknown').get_data(as_text=True)
    assert '/hero/Bane' in unknown and '/hero/Pugna' not in unknown
    assert 'match/333' in unknown and 'match/111' not in unknown
    empty = client.get('/?game_mode=18').get_data(as_text=True)
    assert 'В сохранённой истории нет игр выбранного режима' in empty
    assert 'Среди последних 20 матчей нет матчей выбранного режима' in empty
    assert 'В локальной базе пока нет игр' not in empty
    assert records == original


def test_dashboard_mode_filter_supports_stratz_fresh_and_separate_empty_state(monkeypatch):
    monkeypatch.setattr(webapp, 'get_games', lambda: [])
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_source': 'stratz', 'fresh_matches': [
        {'hero': 'Pugna', 'match_id': '111', 'date': '2024-01-01', 'game_mode': 'TURBO',
         'result': 'win', 'K': 1, 'D': 2, 'A': 3, 'duration': '10:00', 'side': 'Radiant'},
        {'hero': 'Axe', 'match_id': '222', 'date': '2024-01-01', 'game_mode': 22,
         'result': 'loss', 'K': 2, 'D': 3, 'A': 4, 'duration': '20:00', 'side': 'Dire'}]})
    html = _client().get('/?game_mode=23').get_data(as_text=True)
    assert 'match/111' in html and 'match/222' not in html
    assert 'В локальной базе пока нет игр' in html
    assert 'Свежие матчи из Stratz' in html
    assert '<option value="23" selected>Turbo</option>' in html


def test_dashboard_unknown_mode_is_safe_and_does_not_disable_filter(monkeypatch):
    monkeypatch.setattr(webapp, 'get_games', lambda: [
        {'hero': 'Pugna', 'result': 'win', 'kills': 1, 'deaths': 0, 'assists': 2, 'game_mode': 23}])
    monkeypatch.setattr(webapp, 'load_fresh_matches', lambda: {'fresh_source': 'opendota', 'fresh_matches': []})
    client = _client()
    response = client.get('/', query_string={'game_mode': 'text:<script>alert(1)</script>'})
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert '<script>alert(1)</script>' not in html and '&lt;script&gt;' in html
    assert 'В сохранённой истории нет игр выбранного режима' in html and '/hero/Pugna' not in html
    assert client.get('/', query_string={'game_mode': 'x' * 206}).status_code == 400


def test_dark_carnival_item_ids_reach_match_page_from_both_sources(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(stratz_fetcher, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(stratz_fetcher, '_graphql', lambda q, variables: {'match': {
        'id': 123456, 'durationSeconds': 1200, 'didRadiantWin': True,
        'players': [{'steamAccountId': webapp.ACCOUNT_ID, 'playerSlot': 0,
                     'isRadiant': True, 'heroId': 45, 'item0Id': 12354,
                     'neutral0Id': 12358}]}})
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: {
        'duration': 1200, 'radiant_win': True, 'players': [{
            'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 45,
            'item_0': 12354, 'item_neutral': 12358}]})
    for source in ('stratz', 'opendota'):
        response = _client().get(f'/match/123456?source={source}')
        html = response.get_data(as_text=True)
        assert response.status_code == 200
        assert '/static/items/dark_carnival/12354.png' in html
        assert '/static/items/dark_carnival/12358.png' in html
        assert 'Ballista' in html and 'Slyrak&#39;s Heart' in html


def test_midway_event_abilities_and_souvenir_activator_on_both_sources(monkeypatch):
    from analysis import macro_analyzer, stratz_fetcher, dark_carnival
    monkeypatch.setattr(dark_carnival, 'load_event_view', lambda mid: None)
    monkeypatch.setattr(stats_engine, 'get_game_by_match_id', lambda mid: None)
    monkeypatch.setattr(stratz_fetcher, 'STRATZ_API_KEY', 'test-token')
    monkeypatch.setattr(stratz_fetcher, '_graphql', lambda q, variables: {'match': {
        'id': 123456, 'durationSeconds': 1200, 'didRadiantWin': True, 'gameMode': 19,
        'players': [{'steamAccountId': webapp.ACCOUNT_ID, 'playerSlot': 0, 'isRadiant': True,
                     'heroId': 35, 'neutral0Id': 12422,
                     'abilities': [{'abilityId': 13073}, {'abilityId': 12019}, {'abilityId': 13000}]}]}})
    monkeypatch.setattr(macro_analyzer, 'get_match_details', lambda mid: {
        'duration': 1200, 'radiant_win': True, 'game_mode': 19, 'players': [{
            'account_id': webapp.ACCOUNT_ID, 'player_slot': 0, 'hero_id': 35,
            'item_neutral': 12422, 'ability_upgrades_arr': [13073, 12019, 13000]}]})
    for source in ('stratz', 'opendota'):
        response = _client().get(f'/match/123456?source={source}')
        html = response.get_data(as_text=True)
        assert response.status_code == 200
        assert 'Headshot' in html and 'Take Aim' in html
        assert '/static/abilities/dark_carnival/13073.png' in html
        assert 'data-ability-id="13000"' not in html
        assert 'Активатор сувениров (не список сувениров)' in html
        assert 'активирует сувениры; их список здесь недоступен' in html
        assert 'список сувениров, этапы и жизни можно получить из локального повтора' in html
