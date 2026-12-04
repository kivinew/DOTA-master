# -*- coding: utf-8 -*-
"""Item icon helpers must work with OpenDota string IDs and any cwd."""

from analysis.icons import (
    get_hero_description,
    get_item_description,
    hero_item_name,
    hero_tooltip,
    item_img_url,
    item_name,
    item_tooltip,
)


def test_item_icon_uses_local_asset_for_string_id(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    assert item_img_url("1") == "/static/items/blink.png"
    assert item_name("1") == "Blink Dagger"


def test_hero_item_name_handles_string_ids_and_neutrals():
    assert hero_item_name({"id": "1"}) == "Blink Dagger"
    assert hero_item_name(("neutral", "1592")) == "Trusty Shovel"


def test_empty_item_has_no_icon_url():
    assert item_img_url(0) == ""


def test_item_description_never_returns_empty_dict():
    info = get_item_description("sabatons_of_mordiggian")
    assert info["dname"] == "Sabatons of Mordiggian"
    assert info["cost"] > 0


def test_item_tooltip_has_name_and_cost_without_description():
    assert item_tooltip("Sabatons of Mordiggian") == "Sabatons of Mordiggian — 5950 зм"


def test_item_tooltip_unknown_item_keeps_its_name():
    assert item_tooltip("Tango (Shared)") == "Tango (Shared)"


def test_hero_tooltip_has_metadata_without_russian_description():
    text = hero_tooltip("Huskar")
    assert "Huskar" in text
    assert "Сила" in text
    assert "2 ног" in text


def test_hero_description_falls_back_to_meta_for_unknown_ru_key():
    info = get_hero_description("Huskar")
    assert info["dname"] == "Huskar"
    assert info["roles"]
    assert info["legs"] == 2
