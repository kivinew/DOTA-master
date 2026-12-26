# -*- coding: utf-8 -*-
"""Canonical game-mode identifiers for dashboard data from both sources."""
import re

from .template_utils import GAME_MODES


def _words(value):
    return re.sub(r"[\s_-]+", " ", value.strip()).casefold()


# STRATZ returns enum names, OpenDota returns numeric IDs; imported games can
# contain the English labels. Do not equate lobby types (ranked, bot, etc.)
# with a game mode unless decoding the legacy OpenDota live-view label below.
_LABEL_TO_ID = {_words(label): str(mode_id) for mode_id, label in GAME_MODES.items()}
_LABEL_TO_ID.update({
    "ap": "1", "cm": "2", "rd": "3", "sd": "4", "ar": "5",
    "all draft": "22", "ranked all pick": "22", "turbo": "23",
    # Старые английские подписи (до переименования в "режим"/"ивент").
    "captains mode": "2", "reverse captains mode": "8", "event": "19",
})
_UNKNOWN = {"", "0", "unknown", "unknown mode", "none", "null", "n/a", "неизвестно", "—", "-"}


def game_mode_key(value, *, legacy_opendota_live=False):
    """Return a stable identifier for a mode, including an explicit unknown.

    OpenDota's older live cache stored display labels like ``Ranked Archon [4]``
    instead of the original mode ID. Only decode those labels for that cache;
    an arbitrary stored "Ranked" might describe a lobby rather than a mode.
    """
    if value is None or isinstance(value, bool):
        return "unknown"
    text = str(value).strip()
    if len(text) > 200:
        return "unknown"
    normalized = _words(text)
    if normalized in _UNKNOWN:
        return "unknown"
    if text.isascii() and text.isdigit():
        return str(int(text))
    if legacy_opendota_live:
        match = re.fullmatch(r"(turbo|ranked|normal|coop|mode \d+|режим \d+)(?: (?:herald|guardian|crusader|archon|legend) \[\d+\])?", normalized)
        if match:
            label = match.group(1)
            if label.startswith("mode ") or label.startswith("режим "):
                number = int(label.split()[-1])
                return str(number) if number else "unknown"
            return {"turbo": "23", "ranked": "22", "normal": "1", "coop": "4"}[label]
    normalized = re.sub(r"^dota gamemode ", "", normalized)
    if normalized in _LABEL_TO_ID:
        return _LABEL_TO_ID[normalized]
    return "text:" + normalized


def game_mode_label(key):
    if key == "unknown":
        return "Режим не указан"
    if key.isascii() and key.isdigit():
        return GAME_MODES.get(int(key), f"Режим {key}")
    if key.startswith("text:"):
        return key[5:]
    return "Неизвестный фильтр"


def record_game_mode(record, *, legacy_opendota_live=False):
    """Use the raw mode ID where supplied; otherwise decode older cache rows."""
    if "game_mode_id" in record:
        return game_mode_key(record.get("game_mode_id"))
    return game_mode_key(record.get("game_mode"), legacy_opendota_live=legacy_opendota_live)
