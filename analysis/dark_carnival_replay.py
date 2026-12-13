# -*- coding: utf-8 -*-
"""Offline Midway souvenir extraction from an explicitly supplied .dem file.

The optional gem-dota parser rebuilds replay entities. Field interpretation follows
 dc-build-brain's pinned dc_replay extractor; absence is never treated as zero.
"""
from .dark_carnival import validate_extract


def extract_replay(path, expected_match_id, parser_class=None):
    if parser_class is None:
        try:
            from gem.parser import ReplayParser
        except ImportError as exc:
            raise ValueError('Для разбора повтора установите gem-dota: python -m pip install gem-dota==0.18.2') from exc
        parser_class = ReplayParser
    parser = parser_class(path)
    players = {}
    max_round = 0
    last_tick = -30
    difficulty = None
    stars = []

    def entity_name(entity):
        if entity is None:
            return None
        index = entity.get('m_pEntity.m_nameStringTableIndex')
        table = parser.string_tables.get_by_name('EntityNames')
        row = table.items.get(index) if table is not None and index is not None else None
        return row[0] if row else None

    def sample(tick):
        nonlocal max_round, last_tick, difficulty, stars
        if tick < last_tick + 30:
            return
        last_tick = tick
        manager = parser.entity_manager
        if manager is None:
            return
        mode = manager.find_by_class_name('CDOTA_DarkCarnival_GameMode')
        resource = manager.find_by_class_name('CDOTA_PlayerResource')
        if mode is None or resource is None:
            return
        current_round = mode.get('m_nCurrentRoundNumber')
        if type(current_round) is int and current_round > max_round:
            max_round = current_round
        rules = manager.find_by_class_name('CDOTAGamerulesProxy')
        if rules is not None:
            value = rules.get('m_pGameRules.m_nCustomGameDifficulty')
            if type(value) is int:
                difficulty = value
        count = mode.get('m_vecRoundProgress')
        if type(count) is int and 0 <= count <= 100:
            stars = [mode.get(f'm_vecRoundProgress.{i:04}.m_nStarsEarned') for i in range(count)]
        for slot in range(4):
            base = f'm_vecPlayerData.{slot:04}.'
            hero_handle = resource.get(f'm_vecPlayerTeamData.{slot:04}.m_hSelectedHero')
            hero = manager.find_by_handle(hero_handle) if type(hero_handle) is int else None
            count = mode.get(base + 'm_vecRelics')
            if hero is None or type(count) is not int or not 0 <= count <= 200:
                continue
            hero_name = entity_name(hero)
            if not hero_name or not hero_name.startswith('npc_dota_hero_'):
                continue
            relics = []
            for i in range(count):
                handle = mode.get(base + f'm_vecRelics.{i:04}.m_hRelic')
                relic = manager.find_by_handle(handle) if type(handle) is int else None
                name = entity_name(relic)
                if not name or not name.startswith('item_'):
                    break  # Keep the previous complete snapshot, not a partial list.
                relics.append({'relic': name, 'level': relic.get('m_iLevel')})
            else:
                players[slot] = {'slot': slot, 'hero': hero_name, 'final': {
                    'relics': relics, 'level': hero.get('m_iCurrentLevel'),
                    'deaths': resource.get(f'm_vecPlayerTeamData.{slot:04}.m_iDeaths'),
                    'lives_left': mode.get(base + 'm_nRespawnsLeft'),
                    'lives_bought': mode.get(base + 'm_nLivesPuchased'),
                    'tomes_bought': mode.get(base + 'm_nTomesPuchased'),
                    'rerolls_bought': mode.get(base + 'm_nRerollsPurchased'),
                    'shop_rolls': mode.get(base + 'm_nShopRollCount'),
                    'tickets': mode.get(base + 'm_nCarnivalTickets')}}

    parser.on_tick_start(sample)
    parser.parse()
    if parser.parse_error:
        raise ValueError(f'Не удалось полностью разобрать повтор: {parser.parse_error}')
    if not parser.match_id or str(parser.match_id) != str(expected_match_id):
        raise ValueError('ID внутри повтора не совпадает с указанным ID матча или отсутствует')
    data = {'match_id': str(parser.match_id), 'max_round': max_round, 'players': list(players.values()),
            'difficulty': difficulty, 'stars': stars, 'parser': 'gem-dota', 'match_id_verified': True}
    validate_extract(data)
    return data
