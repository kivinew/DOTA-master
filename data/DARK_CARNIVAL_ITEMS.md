# Dark Carnival: предметы режима Midway of Madness

Снимок данных на 6 декабря 2026 года. Числовые ID взяты из раздела
`ItemAbilities/Locked` файла [npc_ability_ids_custom.txt][ids] и ограничены
предметами, объявленными в [npc_items_custom.txt][items] и
[npc_items_relics.txt][relics]. Это игровые ID, а не ID косметических наград.
В набор включены и определения, которые могут не встречаться в обычной игре.

Английские названия взяты из локализации клиента (приоритет у локализации
режима): [dark_carnival_game_mode_english.txt][locale] и
[abilities_english.txt][abilities]. Изображения извлечены из клиента и взяты из
[снимка community-архива][assets], где сохранены отдельно значки предметов и
сувениров. Названия и изображения принадлежат Valve. Записи без названия
показывают ID; записи без изображения используют заглушку. Наличие определения
не означает, что предмет выдаётся игрокам или передаётся API.

Ивентовые предметы с тем же названием, что у обычных, имеют отдельные ID и
могут иметь другие свойства. Поэтому для них не используется описание или
цена обычной версии. Данные API о слотах, отсутствующие в ответе, восстановить
из этого справочника невозможно.

[ids]: https://github.com/SteamDatabase/GameTracking-Dota2/blob/339707f3ca903ad033caa4aa2775e3180686802e/game/dota_addons/dark_carnival/scripts/npc/npc_ability_ids_custom.txt
[items]: https://github.com/SteamDatabase/GameTracking-Dota2/blob/339707f3ca903ad033caa4aa2775e3180686802e/game/dota_addons/dark_carnival/scripts/npc/npc_items_custom.txt
[relics]: https://github.com/SteamDatabase/GameTracking-Dota2/blob/339707f3ca903ad033caa4aa2775e3180686802e/game/dota_addons/dark_carnival/scripts/npc/npc_items_relics.txt
[locale]: https://github.com/feng-yifan/cosmicchaos/blob/5ca71230186df133a2c04de74b39b610935d7b0c/raw/localization/dark_carnival_game_mode_english.txt
[abilities]: https://github.com/feng-yifan/cosmicchaos/blob/5ca71230186df133a2c04de74b39b610935d7b0c/raw/localization/abilities_english.txt
[assets]: https://github.com/feng-yifan/cosmicchaos/tree/5ca71230186df133a2c04de74b39b610935d7b0c/site/assets

## Дополнительная статистика из локального повтора

Обычные данные матча OpenDota/Stratz могут не содержать список сувениров,
жизни, звёзды и этапы. Найден открытый [dc-build-brain][parser]: `dc_replay`
извлекает эти поля из `.dem`. Это сторонний разбор, не официальный API;
последнее состояние и списки могут быть неполными, а некоторые поля не
реплицируются. Основная карточка остаётся из выбранного API; данные повтора
показаны отдельно, а не смешиваются со статистикой другого источника.

1. Скачайте повтор в клиенте Dota 2. Убедитесь, что файл действительно
   соответствует нужному матчу. Повтор может быть уже недоступен.
2. Соберите `dc_replay` из исходников [dc-build-brain][parser], следуя README
   проекта. Парсер запускается локально. Установка Rust и сборка зависимостей
   требуются отдельно. Данные Steam для разбора уже скачанного файла не нужны.
3. Запустите из каталога DOTA_MASTER (в Windows путь к программе может
   оканчиваться на `.exe`):

   ```
   python scripts/import_dark_carnival.py --replay "путь/к/повтору.dem" --parser "путь/к/dc_replay" --match-id 1234567890
   ```

   Либо импортируйте заранее подготовленный одной JSON-строкой вывод
   `dc_replay extract <replay> <match_id>`:

   ```
   python scripts/import_dark_carnival.py --json "путь/к/extract.json" --match-id 1234567890
   ```

4. Откройте `/match/1234567890`. Данные сохраняются только локально в
   `games/dark_carnival_<ID>.json` (исключён из Git); сервер не получает
   Steam-логин и не загружает повтор. Парсер принимает ID как аргумент, а не
   проверяет его по файлу: ошибочный ID приведёт к привязке к неверному матчу.

Архив [dc-build-brain][parser] содержит лишь выборку публичных матчей, а не
полную базу; автоматическое получение чужих/частных повторов и Steam-сессий не
подключено. Поля без надёжных данных отображаются как недоступные. Описания
178 сувениров взяты из [локализации][locale]; непереведённые переменные заменены
`[…]`, чтобы не выдумывать их значения. Текст относится к снимку на 6 декабря.

[parser]: https://github.com/madonchik123/dc-build-brain/tree/a87d07838b2b525eac11ba2a996b5525b272abae
