# -*- coding: utf-8 -*-
"""Пользовательские подписи режимов: без «Mode»/«Мода» и без голых номеров для известных ID."""
from analysis.web_fetcher import _mode_label
from analysis.template_utils import game_mode_name


def test_event_fresh_match_label_uses_name_not_number():
    assert _mode_label(19, 53) == 'Ивент Legend [3]'


def test_unknown_mode_fallback_is_russian():
    assert _mode_label(99, None) == 'Режим 99'
    assert game_mode_name(99) == 'Режим 99'


def test_known_mode_names_have_no_english_mode_word():
    assert 'Mode' not in game_mode_name(2)
    assert game_mode_name(19) == 'Ивент'
