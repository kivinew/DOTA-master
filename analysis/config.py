# -*- coding: utf-8 -*-
"""DOTA_MASTER — централизованная конфигурация через переменные окружения.

Все дефолты (account_id, порт, интервалы, secret) живут здесь, а не разбросаны
по `app.py` / `main.py` / `macro_analyzer.py` / `auto_update_daemon.py`.
"""

import os
import secrets
from pathlib import Path


def _load_dotenv() -> None:
    """Простая загрузка .env файла без внешних зависимостей."""
    env_path = Path(__file__).resolve().parents[1] / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


# Загрузить .env при импорте config
_load_dotenv()


def _int_env(name: str, default: int) -> int:
    """Прочитать int из env, при мусоре — дефолт."""
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


# OpenDota account_id игрока (SteamID32). SteamID64 — через DOTA_STEAM_ID64.
ACCOUNT_ID: int = int(os.environ.get("DOTA_ACCOUNT_ID", "41099157"))
STEAM_ID64: str = os.environ.get("DOTA_STEAM_ID64", "76561198001364885")

# Веб-сервер и фоновое обновление
PORT: int = _int_env("PORT", 9999)
UPDATE_INTERVAL: int = _int_env("DOTA_UPDATE_INTERVAL", 300)  # секунды
MAX_MATCHES: int = _int_env("DOTA_MAX_MATCHES", 100)

# Flask secret: только из env; без него — одноразовый (сессии сгорят при рестарте).
# Приложение не использует сессии, поэтому эфемерный ключ безопасен для dev.
SECRET_KEY: str = os.environ.get("DOTA_MASTER_SECRET") or secrets.token_hex(32)

# Stratz GraphQL API — Bearer-токен (бесплатно после входа через Steam:
# https://stratz.com/api). Без него источник `stratz` недоступен.
# Stratz принимает 32-битный account_id (SteamID32) — тот же, что для OpenDota.
STRATZ_API_KEY: str = os.environ.get("STRATZ_API_KEY", "")
