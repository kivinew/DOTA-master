# -*- coding: utf-8 -*-
"""Read-only, versioned Dark Carnival / Midway of Madness reference data."""
import json
import os
from functools import lru_cache

from .dark_carnival_icons import attach_icons

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATABASE_PATH = os.path.join(ROOT, "data", "dark_carnival_database.json")
COMMUNITY_STATS_PATH = os.path.join(ROOT, "data", "dark_carnival_community_stats.json")


@lru_cache(maxsize=1)
def load_database():
    """Load the checked-in game-data and separately sourced stats snapshots."""
    with open(DATABASE_PATH, encoding="utf-8") as stream:
        data = json.load(stream)
    with open(COMMUNITY_STATS_PATH, encoding="utf-8") as stream:
        community = json.load(stream)
    if (not isinstance(data, dict) or not isinstance(data.get("heroes"), list)
            or not isinstance(community, dict) or not isinstance(community.get("heroes"), list)):
        raise ValueError("Некорректная база данных «Балагана безумия»")
    attach_icons(data)
    data["communityStats"] = community
    return data
