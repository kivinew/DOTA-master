# -*- coding: utf-8 -*-
"""Coverage for the Dark Carnival reference page and checked-in data snapshot."""
import json
from pathlib import Path

from analysis.dark_carnival_database import load_database
import app as webapp


def test_database_snapshot_has_complete_pools_and_builds():
    data = load_database()
    assert data["meta"]["build"] == "7031"
    assert len(data["heroes"]) == 31
    assert len(data["souvenirs"]) == 186
    assert len(data["antiques"]) == 35
    assert len(data["abilityAugments"]) == 31
    assert all(hero.get("main") and hero.get("flex") for hero in data["heroes"])
    assert all("alternatives" in antique for antique in data["antiques"])
    assert data["provenance"]["source_commit"]


def test_dark_carnival_page_renders_snapshot_metadata():
    response = webapp.app.test_client().get("/dark-carnival")
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert "Балаган безумия" in html
    assert "7031" in html
    assert "dark-carnival.js" in html


def test_dark_carnival_data_endpoint_returns_reference_dataset():
    response = webapp.app.test_client().get("/api/dark-carnival/data")
    assert response.status_code == 200
    assert response.headers["Content-Type"].startswith("application/json")
    assert response.headers["Cache-Control"] == "public, max-age=300"
    payload = response.get_json()
    assert payload["meta"]["patch"] == "7.42b"
    assert payload["heroes"][0]["main"]
    assert payload["mode"]["shopWeights"]["rareAffixChance"] == 0.08
    assert len(payload["communityStats"]["heroes"]) == 31
    assert payload["communityStats"]["meta"]["source"] == "SweetDotaHub — Балаган безумия"
    winner_items = payload["communityStats"]["winnerItemUse"]
    assert len(winner_items) == 31
    assert set(winner_items) == {hero["id"] for hero in payload["heroes"]}
    assert winner_items["axe"]["items"]
    assert all(0 < item["winInventoryPct"] <= 100 for row in winner_items.values() for item in row["items"])
    assert "not drop odds" in payload["communityStats"]["meta"]["method"]
    assert payload["communityStats"]["meta"]["profileDataCoverage"].startswith("31/31")


def test_database_is_valid_json_and_documented():
    path = Path(__file__).resolve().parents[1] / "data" / "dark_carnival_database.json"
    parsed = json.loads(path.read_text(encoding="utf-8"))
    assert parsed["provenance"]["retrieved"] == "2026-12-14"
    docs = path.with_name("DARK_CARNIVAL_DATABASE.md").read_text(encoding="utf-8")
    assert "вероятность конкретного сувенира" in docs
