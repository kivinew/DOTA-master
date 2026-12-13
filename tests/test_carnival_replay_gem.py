"""Isolated entity snapshots; no real replay or runtime network required."""
import pytest
from analysis.dark_carnival_replay import extract_replay


class Entity:
    def __init__(self, fields): self.fields = fields
    def get(self, key): return self.fields.get(key)


class Tables:
    def get_by_name(self, name):
        return type('Table', (), {'items': {1: ('npc_dota_hero_axe', b''),
                                           2: ('item_dark_carnival_relic_eldwurms_heart', b'')}})()


class Manager:
    def __init__(self):
        self.mode = Entity({'m_nCurrentRoundNumber': 2, 'm_vecPlayerData.0000.m_vecRelics': 1,
                            'm_vecPlayerData.0000.m_vecRelics.0000.m_hRelic': 2})
        self.pr = Entity({'m_vecPlayerTeamData.0000.m_hSelectedHero': 1})
        self.entities = {1: Entity({'m_pEntity.m_nameStringTableIndex': 1, 'm_iCurrentLevel': 10}),
                         2: Entity({'m_pEntity.m_nameStringTableIndex': 2, 'm_iLevel': 1})}
    def find_by_class_name(self, name):
        return {'CDOTA_DarkCarnival_GameMode': self.mode, 'CDOTA_PlayerResource': self.pr}.get(name)
    def find_by_handle(self, handle): return self.entities.get(handle)


class Parser:
    def __init__(self, path):
        self.match_id = 123; self.parse_error = None
        self.entity_manager = Manager(); self.string_tables = Tables()
    def on_tick_start(self, callback): self.callback = callback
    def parse(self):
        self.callback(30)
        # A broken/unresolved second relic must not replace the last complete snapshot.
        self.entity_manager.mode.fields['m_vecPlayerData.0000.m_vecRelics'] = 2
        self.callback(60)


def test_extract_retains_last_complete_snapshot_and_verifies_match_id():
    data = extract_replay('unused.dem', '123', parser_class=Parser)
    assert data['match_id_verified'] and data['max_round'] == 2
    assert data['players'][0]['hero'] == 'npc_dota_hero_axe'
    assert data['players'][0]['final']['relics'] == [
        {'relic': 'item_dark_carnival_relic_eldwurms_heart', 'level': 1}]
    with pytest.raises(ValueError, match='ID внутри повтора'):
        extract_replay('unused.dem', '124', parser_class=Parser)


def test_extract_refuses_parse_error():
    class Broken(Parser):
        def parse(self):
            super().parse()
            self.parse_error = RuntimeError('incomplete')
    with pytest.raises(ValueError, match='полностью разобрать'):
        extract_replay('unused.dem', '123', parser_class=Broken)


def test_cli_extracts_replay_without_external_binary(tmp_path, monkeypatch, capsys):
    import sys
    from analysis import dark_carnival, dark_carnival_replay
    from scripts import import_dark_carnival
    monkeypatch.setattr(dark_carnival, 'GAMES_DIR', str(tmp_path))
    monkeypatch.setattr(dark_carnival_replay, 'extract_replay',
                        lambda path, match_id: extract_replay(path, match_id, parser_class=Parser))
    monkeypatch.setattr(sys, 'argv', ['import_dark_carnival.py', '--replay', 'sample.dem', '--match-id', '123'])
    assert import_dark_carnival.main() == 0
    assert 'ID проверен' in capsys.readouterr().out
    assert dark_carnival.load_event_view(123)['players'][0]['souvenirs'][0]['name'] == "Slyrak's Heart"
