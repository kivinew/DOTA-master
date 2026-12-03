# -*- coding: utf-8 -*-
"""DOTA_MASTER — выбор активного источника данных (OpenDota / Stratz).

Хранит предпочтение пользователя в games/.fetch_source.json, чтобы переключатель
на сайте и автообновление использовали один и тот же источник между перезапусками.
Файл попадает под .gitignore (games/*.json), коммитить его не нужно.
"""

import json
import os
from typing import Optional

VALID_SOURCES = ("opendota", "stratz")
DEFAULT_SOURCE = "opendota"

_STATE_DIR = os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "games")
)
_STATE_FILE = os.path.join(_STATE_DIR, ".fetch_source.json")


def get_fetch_source() -> str:
    """Вернуть выбранный источник (всегда валидное значение)."""
    try:
        with open(_STATE_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        src = data.get("source")
        if src in VALID_SOURCES:
            return src
    except (OSError, ValueError, AttributeError):
        pass
    return DEFAULT_SOURCE


def set_fetch_source(source: str) -> str:
    """Записать выбранный источник. Невалидное значение -> DEFAULT_SOURCE.

    Возвращает нормализованный источник (для ответа API/UI).
    """
    norm = (source or "").strip().lower()
    if norm not in VALID_SOURCES:
        norm = DEFAULT_SOURCE
    os.makedirs(_STATE_DIR, exist_ok=True)
    try:
        with open(_STATE_FILE, "w", encoding="utf-8") as f:
            json.dump({"source": norm}, f, ensure_ascii=False, indent=2)
    except OSError:
        pass
    return norm
