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


def test_ability_title_is_english_but_description_stays_russian():
    from analysis.icons import get_ability_description
    info = get_ability_description(5260)
    assert info['dname'] == 'Searing Arrows'
    assert 'Клинкза' in info['desc']
    assert any('УРОН' in attr['header'] for attr in info['attrib'])


def test_ability_without_english_title_never_uses_translated_name(monkeypatch):
    from analysis import icons
    monkeypatch.setitem(icons.ABILITY_SLUG_CACHE, 999999, 'fake_ability')
    monkeypatch.setitem(icons._ABILITY_RU_CACHE, 'fake_ability', {'dname': 'Русское имя', 'desc': 'Описание'})
    info = icons.get_ability_description(999999)
    assert info['dname'] == 'Ability_999999'
    assert info['desc'] == 'Описание'


def test_item_title_is_english_and_translated_description_preserved(monkeypatch):
    from analysis import icons
    monkeypatch.setitem(icons._ITEM_RU_CACHE, 'blink', {'dname': 'Кинжал скачка', 'desc': 'Перемещает героя.'})
    info = icons.get_item_description('blink')
    assert info['dname'] == 'Blink Dagger'
    assert info['desc'] == 'Перемещает героя.'
    tooltip = icons.item_tooltip('Blink Dagger')
    assert tooltip.startswith('Blink Dagger — 2250 зм')
    assert 'Перемещает героя.' in tooltip and 'Кинжал скачка' not in tooltip


def test_hero_item_prefers_english_id_to_translated_external_name():
    assert hero_item_name({'id': 1, 'name': 'Кинжал скачка'}) == 'Blink Dagger'
    assert hero_item_name({'id': 999999, 'name': 'Неизвестный предмет'}) == 'Item_999999'
    assert hero_item_name({'id': 999999, 'name': 'Unlisted Relic'}) == 'Unlisted Relic'


def test_dark_carnival_ids_use_event_names_and_icons_not_neutral_versions():
    assert item_name('12354') == 'Ballista'
    assert item_img_url('12354') == '/static/items/dark_carnival/12354.png'
    assert hero_item_name(('neutral', 12358)) == "Slyrak's Heart"
    assert item_img_url(12358) == '/static/items/dark_carnival/12358.png'
    assert item_name(12322) == "Watcher's Gaze"
    assert item_tooltip('Ballista', 12354) == 'Ballista'


def test_event_and_unknown_items_use_safe_fallbacks():
    assert item_name(12247) == 'Item_12247'  # recipe without localized name
    assert item_img_url(12247) == '/static/items/recipe.png'
    assert item_img_url(12228) == '/static/items/item_placeholder.svg'
    assert item_name(999999) == 'Item_999999'
    assert item_img_url(999999) == '/static/items/item_placeholder.svg'
    assert hero_item_name({'id': 12247, 'name': 'Recipe'}) == 'Recipe'


def test_dark_carnival_ability_identity_and_event_specific_description():
    from analysis.icons import ability_img_url, get_ability_description
    from analysis.talents import is_talent
    expected = {13073: 'Headshot', 12019: 'Take Aim', 12020: 'Assassinate',
                12014: 'Dragon Slave', 12132: 'X Marks the Spot',
                12145: 'Rocket Barrage', 13162: 'Homing Missile'}
    for ability_id, name in expected.items():
        assert get_ability_description(ability_id)['dname'] == name
        assert ability_img_url(ability_id) == f'/static/abilities/dark_carnival/{ability_id}.png'
    assert 'returns to it' in get_ability_description(12132)['desc']
    assert '[…]' in get_ability_description(13073)['desc']
    assert is_talent(13000) and ability_img_url(13000).endswith('talent_generic.svg')
    assert ability_img_url(12010).endswith('item_placeholder.svg')
    assert get_ability_description(999999999) == {}
