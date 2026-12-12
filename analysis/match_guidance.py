# -*- coding: utf-8 -*-
"""Choose advice by confirmed game type, never infer performance from missing data."""
from .game_modes import game_mode_key
from .icons import _DARK_CARNIVAL_ITEMS, _item_id

# These generic economy/laning recommendations were written for standard Dota,
# not arbitrary custom modes, Ability Draft, bot tutorials, or older events.
_COMPETITIVE_MODES = {'1', '22', '23'}


def _has_carnival_item(details):
    for player in details.get('players') or []:
        if not isinstance(player, dict):
            continue
        for field in [*(f'item_{i}' for i in range(6)), 'item_neutral']:
            if _item_id(player.get(field)) in _DARK_CARNIVAL_ITEMS:
                return True
    return False


def recommendation_kind(details, event=None):
    mode = game_mode_key(details.get('game_mode_id') if details.get('game_mode_id') is not None
                         else details.get('game_mode'))
    # 19 means generic Event and 15 means Custom, not specifically Midway.
    # Require an event-only item or an explicitly imported replay to identify it.
    if mode in {'15', '19', 'unknown'} and (event or _has_carnival_item(details)):
        return 'midway'
    if mode in {'15', '19'}:
        return 'event_unknown'
    if mode in _COMPETITIVE_MODES:
        return 'competitive'
    return 'unknown'


def midway_tips(event, player, hero_name):
    """General mode advice plus observations only for a verified replay slot/hero."""
    tips = [
        'В комнатах следите за задачами и дополнительными целями: они могут принести награды между раундами. Не рискуйте жизнью ради необязательной цели.',
        'У Помятыша и при выборе награды за дверь сравнивайте доступные сувениры и примочки с возможностями героя; сувениры действуют весь забег и не ограничены обычными слотами инвентаря.',
        'В лавке сверяйте доступные герою компоненты и реликвии. Предметы могут продаваться с примочками; сравнивайте эффект, гнёзда и цену, а не только название.',
        'Примочки усиливают способности, предметы или сувениры. Проверяйте совместимость и отрицательные эффекты, прежде чем вставлять или заменять усиление.',
        'Между раундами оценивайте запас жизней и цену перебросов. Подходящий товар можно закрепить, если планируете покупать его позже.',
    ]
    if not isinstance(event, dict):
        return tips
    slot = player.get('player_slot')
    if type(slot) is not int or slot not in range(4):
        return tips
    expected_hero = hero_name(player.get('hero_id') or 0)
    matches = [p for p in event.get('players', []) if isinstance(p, dict)
               and p.get('slot') == slot and expected_hero
               and str(p.get('hero') or '').casefold() == str(expected_hero).casefold()]
    if len(matches) != 1:
        return tips
    replay_player = matches[0]
    stats = dict(replay_player.get('stats') or [])
    lives = stats.get('Жизни остались')
    if type(lives) is int and 0 <= lives <= 1:
        tips.insert(0, f'На последнем снимке повтора осталось жизней: {lives}. В следующем забеге учитывайте запас в лавке и перед опасными заданиями.')
    souvenirs = replay_player.get('souvenirs') or []
    names = [str(s['name']) for s in souvenirs if isinstance(s, dict) and s.get('name')]
    if names:
        tips.insert(0, 'На последнем снимке есть сувениры: ' + ', '.join(names[:5]) +
                    (f' и ещё {len(names) - 5}' if len(names) > 5 else '') +
                    '. Сверяйте примочки с их эффектами; снимок может быть неполным.')
    return tips
