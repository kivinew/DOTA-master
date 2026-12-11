import pytest

from analysis.game_modes import game_mode_key, game_mode_label, record_game_mode


@pytest.mark.parametrize('raw,expected', [
    (23, '23'), ('023', '23'), ('TURBO', '23'), ('Turbo', '23'),
    ('ALL_PICK', '1'), ('All Draft', '22'), ('DOTA_GAMEMODE_AP', '1'),
    ('ABILITY_DRAFT', '18'), (None, 'unknown'), ('', 'unknown'),
    (0, 'unknown'), ('UNKNOWN', 'unknown'), ('N/A', 'unknown'),
    ('Ranked', 'text:ranked'), ('Ranked Roles', 'text:ranked roles'),
    ('custom game', 'text:custom game'), (True, 'unknown'),
])
def test_game_mode_keys_handle_sources_and_unknowns(raw, expected):
    assert game_mode_key(raw) == expected


def test_legacy_opendota_live_labels_are_only_decoded_in_that_context():
    assert game_mode_key('Ranked Archon [4]', legacy_opendota_live=True) == '22'
    assert game_mode_key('Turbo Guardian [2]', legacy_opendota_live=True) == '23'
    assert game_mode_key('Normal', legacy_opendota_live=True) == '1'
    assert game_mode_key('Mode 18', legacy_opendota_live=True) == '18'
    assert game_mode_key('Ranked Archon [4]') == 'text:ranked archon [4]'
    assert record_game_mode({'game_mode_id': 23, 'game_mode': 'Ranked'}, legacy_opendota_live=True) == '23'
    assert record_game_mode({'game_mode_id': None, 'game_mode': 'Turbo'}, legacy_opendota_live=True) == 'unknown'
    assert game_mode_label('unknown') == 'Режим не указан'
    assert game_mode_label('23') == 'Turbo'
