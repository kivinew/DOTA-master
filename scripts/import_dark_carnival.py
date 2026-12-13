#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Import a local dc_replay JSON extract or run the parser on a local replay."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from analysis.console_utf8 import enable_utf8_console
enable_utf8_console()

import argparse
import json
import subprocess
from analysis.dark_carnival import MAX_EXTRACT_BYTES, save_extract


def main():
    parser = argparse.ArgumentParser(description='Импорт локального разбора повтора Midway of Madness')
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--json', help='JSON-файл, выведенный dc_replay extract')
    source.add_argument('--replay', help='Локальный файл повтора Dota 2')
    parser.add_argument('--parser', help='Путь к исполняемому файлу dc_replay (для --replay)')
    parser.add_argument('--match-id', help='ID матча для проверки JSON или разбора повтора')
    args = parser.parse_args()
    if args.replay and not args.match_id:
        parser.error('--replay требует --match-id')
    try:
        if args.json:
            with open(args.json, 'rb') as f:
                raw = f.read(MAX_EXTRACT_BYTES + 1)
        elif args.parser:
            result = subprocess.run([args.parser, 'extract', args.replay, args.match_id],
                                    capture_output=True, check=True, timeout=600)
            raw = result.stdout
        else:
            from analysis.dark_carnival_replay import extract_replay
            data = extract_replay(args.replay, args.match_id)
            raw = None
        if raw is not None:
            if len(raw) > MAX_EXTRACT_BYTES:
                raise ValueError('Слишком большой результат разбора')
            data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError('Ожидался JSON-объект с результатом разбора')
        if args.match_id and str(data.get('match_id')) != args.match_id:
            raise ValueError('ID в JSON не совпадает с указанным ID матча')
        path = save_extract(data)
        print(f'Сохранено: {path}')
        if data.get('parser') == 'gem-dota' and data.get('match_id_verified') is True:
            print('ID проверен по данным повтора.')
        else:
            print('Проверьте, что ID соответствует файлу повтора: парсер принимает ID как параметр.')
    except (OSError, ValueError, TypeError, subprocess.SubprocessError) as exc:
        print(f'Не удалось импортировать разбор: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
