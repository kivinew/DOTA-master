# -*- coding: utf-8 -*-
"""Local, explicitly imported Midway replay extracts; never contacts a service."""
import json
import os
import re
import tempfile

from .icons import _DARK_CARNIVAL_ITEMS, _ITEM_CACHE, item_name

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAMES_DIR = os.path.join(ROOT, 'games')
MAX_EXTRACT_BYTES = 2 * 1024 * 1024
_ITEM_BY_SLUG = {'item_' + slug: key for key, slug in _ITEM_CACHE.items()}
_ITEM_BY_SLUG.update({value.get('slug'): key for key, value in _DARK_CARNIVAL_ITEMS.items()})


def _safe_name(value):
    return value if isinstance(value, str) and re.fullmatch(r'[a-zA-Z0-9_]{1,120}', value) else None


def _named_item(slug):
    item_id = _ITEM_BY_SLUG.get(slug)
    return {'id': item_id, 'slug': slug,
            'name': item_name(item_id) if item_id else slug}


def _match_id(value):
    text = str(value)
    if not re.fullmatch(r'[1-9][0-9]{0,19}', text):
        raise ValueError('Некорректный ID матча')
    return text


def validate_extract(data):
    """Reject unrelated or empty parser output; keep only bounded JSON records."""
    if not isinstance(data, dict):
        raise ValueError('Ожидался JSON-объект с результатом разбора')
    match_id = _match_id(data.get('match_id'))
    players = data.get('players')
    if not isinstance(players, list) or not 1 <= len(players) <= 4:
        raise ValueError('В разборе должно быть от 1 до 4 игроков')
    slots = set()
    for player in players:
        if not isinstance(player, dict) or type(player.get('slot')) is not int or player['slot'] not in range(4):
            raise ValueError('Некорректный слот игрока')
        if player['slot'] in slots:
            raise ValueError('Повторяющийся слот игрока')
        slots.add(player['slot'])
        if not isinstance(player.get('final'), dict):
            raise ValueError('Не найдено состояние игрока в повторе')
    if type(data.get('max_round')) is not int or data['max_round'] < 1:
        raise ValueError('Не обнаружен раунд Midway of Madness')
    encoded = json.dumps(data, ensure_ascii=False, allow_nan=False).encode('utf-8')
    if len(encoded) > MAX_EXTRACT_BYTES:
        raise ValueError('Слишком большой результат разбора')
    return match_id, encoded


def save_extract(data):
    match_id, encoded = validate_extract(data)
    os.makedirs(GAMES_DIR, exist_ok=True)
    target = os.path.join(GAMES_DIR, f'dark_carnival_{match_id}.json')
    fd, tmp = tempfile.mkstemp(prefix='.dark_carnival_', dir=GAMES_DIR)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(encoded)
        os.replace(tmp, target)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return target


def _number(value):
    return value if type(value) is int and value >= 0 else None


def _hero_names():
    try:
        with open(os.path.join(ROOT, 'data', 'heroes_cache.json'), encoding='utf-8') as f:
            return {row['name'].lower(): row['localized_name'] for row in json.load(f)}
    except (OSError, ValueError, TypeError, KeyError):
        return {}


def load_event_view(match_id):
    try:
        match_id = _match_id(match_id)
        path = os.path.join(GAMES_DIR, f'dark_carnival_{match_id}.json')
        if os.path.getsize(path) > MAX_EXTRACT_BYTES:
            return None
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
        if validate_extract(data)[0] != match_id:
            return None
    except (OSError, ValueError, TypeError, OverflowError):
        return None
    heroes = _hero_names()
    players = []
    for player in data['players']:
        final = player['final']
        slug = player.get('hero')
        slug = slug if isinstance(slug, str) and len(slug) < 100 else ''
        key = slug.lower()
        if key and not key.startswith('npc_dota_hero_'):
            key = 'npc_dota_hero_' + key
        souvenirs = []
        relics = final.get('relics')
        if isinstance(relics, list):
            for relic in relics[:200]:
                if not isinstance(relic, dict):
                    continue
                name = relic.get('relic')
                if not isinstance(name, str) or not re.fullmatch(r'item_[a-z0-9_]{1,100}', name):
                    continue
                souvenirs.append({**_named_item(name), 'level': _number(relic.get('level'))})
        items = []
        if isinstance(final.get('items'), list):
            for entry in final['items'][:30]:
                if not isinstance(entry, dict) or not _safe_name(entry.get('item')):
                    continue
                sockets = []
                if isinstance(entry.get('sockets'), list):
                    for socket in entry['sockets'][:20]:
                        if isinstance(socket, dict) and _safe_name(socket.get('augment')):
                            sockets.append({'name': socket['augment'], 'level': _number(socket.get('level'))})
                items.append({**_named_item(entry['item']), 'sockets': sockets})
        rounds = []
        if isinstance(player.get('rounds'), dict):
            for round_id, snapshot in player['rounds'].items():
                if not re.fullmatch(r'[0-9]{1,3}', str(round_id)) or not isinstance(snapshot, dict):
                    continue
                rounds.append({'round': int(round_id), 'level': _number(snapshot.get('level')),
                               'gold': _number(snapshot.get('gold')), 'deaths': _number(snapshot.get('deaths')),
                               'lives': _number(snapshot.get('lives_left'))})
        skills = player.get('skill_order')
        skills = [s for s in skills[:100] if _safe_name(s)] if isinstance(skills, list) else []
        players.append({'slot': player['slot'], 'hero': heroes.get(key, slug or 'Герой неизвестен'),
                        'souvenirs': souvenirs, 'items': items, 'skills': skills,
                        'rounds': sorted(rounds, key=lambda r: r['round']),
                        'stats': [(label, _number(final.get(field))) for label, field in (
                            ('Уровень', 'level'), ('Смерти', 'deaths'), ('Жизни остались', 'lives_left'),
                            ('Жизни куплены', 'lives_bought'), ('Тома куплены', 'tomes_bought'),
                            ('Рероллы куплены', 'rerolls_bought'), ('Прокрутки магазина', 'shop_rolls'),
                            ('Золото', 'gold'), ('Ценность', 'net_worth'), ('Билеты', 'tickets'))]})
    stars = data.get('stars')
    return {'difficulty': _number(data.get('difficulty')), 'max_round': data['max_round'],
            'parser': data.get('parser') if data.get('parser') == 'gem-dota' else 'dc_replay',
            'match_id_verified': data.get('parser') == 'gem-dota' and data.get('match_id_verified') is True,
            'stars': [_number(s) for s in stars[:100]] if isinstance(stars, list) else [],
            'players': sorted(players, key=lambda p: p['slot'])}
