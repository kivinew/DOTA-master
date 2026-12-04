#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Собрать data/item_localization_ru_template.json (английские dname/cost/qual/behavior).

Формат совместим с get_item_description()/item_tooltip() из analysis/icons.py:
ключи — slug отображаемого имени предмета (как его строит _item_slug:
пробелы/знаки -> "_", нижний регистр), значения — {"dname", "cost", "qual", "behavior"}.

Источники (скачиваются заранее, например через api.github.com из odota/dotaconstants):
  --items   build/items.json     — внутреннее имя -> {dname, cost, qual, behavior, ...}
  --ids     build/item_ids.json  — id предмета -> внутреннее имя
  data/items_display_names.json  — id -> отображаемое имя (уже в репозитории)

Пример:
  python scripts/build_item_localization.py \\
      --items /tmp/items.json --ids /tmp/item_ids.json
"""

import argparse
import json
import os
import re
import sys


def item_slug(title: str) -> str:
    """Тот же slug, что analysis/icons.py._item_slug."""
    return re.sub(r"[^\w]+", "_", (title or "").strip().lower()).strip("_")


# Внутренние саб-итемы, которые не являются отдельными товарами магазина:
# у них нет смысла показывать цену в тултипе (тест: "Tango (Shared)"
# должен оставаться просто названием).
EXCLUDE_INTERNAL = {
    "tango_single",  # "Tango (Shared)" — половина стака танго, не покупается
}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--items", required=True, help="Путь к items.json из odota/dotaconstants")
    parser.add_argument("--ids", required=True, help="Путь к item_ids.json из odota/dotaconstants")
    parser.add_argument("--display", default=os.path.join("data", "items_display_names.json"))
    parser.add_argument("--out", default=os.path.join("data", "item_localization_ru_template.json"))
    args = parser.parse_args()

    with open(args.items, encoding="utf-8") as f:
        items = json.load(f)
    with open(args.ids, encoding="utf-8") as f:
        id_to_internal = json.load(f)
    with open(args.display, encoding="utf-8") as f:
        id_to_display = json.load(f)
    id_to_display = {str(k): v for k, v in id_to_display.items()}
    internal_to_id = {v: str(k) for k, v in id_to_internal.items()}

    out = {}
    for internal, entry in items.items():
        if not isinstance(entry, dict):
            continue
        if internal in EXCLUDE_INTERNAL:
            continue
        item_id = internal_to_id.get(internal, "")
        dname = " ".join(str(entry.get("dname") or id_to_display.get(item_id) or internal).split())
        try:
            cost = int(entry.get("cost") or 0)
        except (TypeError, ValueError):
            cost = 0
        qual = entry.get("qual") or ""
        behavior = entry.get("behavior")
        if isinstance(behavior, list):
            behavior = ", ".join(str(b) for b in behavior)
        elif behavior in (False, None):
            behavior = ""
        else:
            behavior = str(behavior)

        value = {"dname": dname, "cost": cost, "qual": str(qual), "behavior": behavior}
        # Ключи: slug отображаемого имени (основной путь поиска в тултипах)
        # + внутреннее имя и само dname — на случай других входных строк.
        titles = [dname]
        display = id_to_display.get(item_id)
        if display:
            display = " ".join(str(display).split())
            if display != dname:
                titles.append(display)
        titles.append(internal)
        for title in titles:
            key = item_slug(title)
            if key and key not in out:
                out[key] = value

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print(f"{len(out)} entries -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
