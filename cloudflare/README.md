# DOTA_MASTER на Cloudflare Workers

Полный serverless-перенос Flask-приложения (`app.py`, порт 9999) на Cloudflare:
**Workers** для HTML/JSON, **D1** вместо `games/games.json`, **Workers Assets** вместо
папки `static/`, **Cron Triggers** вместо фонового потока автообновления.

Домен не нужен: сайт живёт на `https://<имя>.workers.dev`.

```
Flask / Python                             Cloudflare
─────────────────────────────────────────  ────────────────────────────────────────────
app.py (Flask, 30+ маршрутов)          →   src/index.ts (роутер, security headers,
                                           rate limit, /api/*)
games/games.json                       →   D1 (таблица games, UNIQUE(match_id))
static/ + data/*.json                  →   Workers Assets (public/ после сборки)
auto_update.py (поток, каждые 5 мин)   →   Cron Trigger → src/lib/sync.ts
fresh_cache.py (TTL 60 c)              →   settings.fresh_cache_{opendota,stratz} в D1
stats_engine.py / hero_strategies.py   →   src/lib/stats.ts (портировано 1:1 + parity-тест)
web_fetcher.py / fetcher.py            →   src/lib/opendota.ts
stratz_fetcher.py (GraphQL, Stratz)    →   src/lib/stratz.ts (основной источник)
templates/*.html (Jinja)               →   src/pages/*.ts (тот же HTML и CSS-классы)
config.py (env)                        →   vars в wrangler.jsonc + secrets
auto-update state (games/.auto_update_state.json) → таблица sync_runs
```

## Что уже работает

| Страница / API | Статус |
|---|---|
| `/` дашборд, фильтр по режиму, свежие матчи | ✅ |
| `/games` — фильтры, пагинация, живые матчи, `?refresh=1` | ✅ |
| `/errors` — маркеры ошибок | ✅ |
| `/macro`, `/macro/report.md` — сводка, тренд, рекомендации, `.md` | ✅ (по данным D1) |
| `/heroes`, `/hero/<name>` — статистика, факторы, контрпики | ✅ |
| `/dark-carnival` + `/api/dark-carnival/data` | ✅ (снимок из репозитория) |
| `/match/<id>` — обзор матча, составы, предметы, драфт | ✅ (упрощённый вид) |
| `/api`, `/healthz` | ✅ |
| `GET /api/games`, `/api/games/<hero>`, `/api/stats`, `/api/hero/<hero>/stats`, `/api/hero/<hero>/analysis`, `/api/errors`, `/api/fresh_matches`, `/api/macro`, `/api/fetch-source`, `/api/auto-update/*` | ✅ тот же формат JSON |
| `POST /api/fetch` — загрузка матчей в D1 | ✅ (Stratz или OpenDota, `?source=`) |
| Автообновление каждые 5 минут | ✅ Cron Trigger (`*/5 * * * *`) |
| Security headers (CSP, X-Frame-Options, …), rate limit `/api/*` | ✅ |

## Чем отличается от Flask-версии

Это важно знать, чтобы не искать «пропавшие» функции:

1. **Источник матчей — Stratz (основной) или OpenDota.** GraphQL-клиент
   (`analysis/stratz_fetcher.py`) портирован в `src/lib/stratz.ts`: тот же запрос
   `player(steamAccountId).matches`, та же нормализация, те же каскады деталей матча
   и драфта. Одно отличие: enum-режимы (`ALL_PICK`, `TURBO`, …) превращаются в числовые
   id (`1`, `23`, …), чтобы работали подписи и фильтр по режиму в UI; в Python-версии
   остаётся строка enum (сверяется тестом `scripts/stratz-parity.mjs`).
   Если задан `STRATZ_API_KEY`, источник по умолчанию — Stratz; без токена — OpenDota.
2. **GitHub updater не нужен.** На Workers код обновляется через `wrangler deploy`
   (или CI). `/api/github-updater/*` отвечает `501` с объяснением — эндпоинты
   оставлены, чтобы не ломать старых клиентов.
3. **`/macro` считается по матчам из D1**, а не живым запросом в OpenDota: макро-анализ
   (`macro_analyzer.py`, 943 строки) портирован в бенчмарк-часть (`BENCHMARKS`,
   тренд, рекомендации, markdown). Живые детали матчей OpenDota используются на
   `/match/<id>`.
4. **`/match/<id>` проще оригинала.** Есть счёт, KDA, GPM/XPM/LH, предметы, драфт,
   разбор, ссылка на OpenDota. Нет деревьев талантов, тултипов способностей и
   разбора повтора Dark Carnival (`talents.py`, `match_view.py`, `dark_carnival_replay.py`).
5. **RoTL остаётся `0`** — OpenDota его не отдаёт, как и в Python-версии.
6. **`/heroes`**: колонки DPM и «Башни» показываются с `—`, потому что в web-записях
   OpenDota этих полей нет (в Flask они тоже были пустыми).

Всё остальное — та же вёрстка (`static/css/*`, те же классы), тот же текст, тот же
формат JSON-ответов (`{"status": "success" | "error", ...}`).

## Локальный запуск

```bash
cd cloudflare
npm install                       # wrangler, typescript, workers-types, esbuild
npm run build:assets              # ../static + ../data → public/, генерация справочников
npm run db:migrate:local          # схема D1 в .wrangler/state
npm run db:seed:local             # перенос ../games/games.json (если файла нет — пропуск)
npm run dev                       # http://localhost:8787
```

Демо-данные без своих матчей:

```bash
node scripts/seed.mjs --local --json fixtures/demo-games.json
```

Проверки (работают офлайн):

```bash
npm run typecheck                       # tsc --noEmit
node scripts/parity-test.mjs            # сверка TS-агрегации с analysis/stats_engine.py
npm run parity:stratz                   # нормализация Stratz vs analysis/stratz_fetcher.py + обработка 401/403/429
node scripts/smoke.mjs                  # 21 проверка по запущенному серверу
```

`parity-test.mjs` запускает Python-функции из `analysis/` и сравнивает числа
(`global_stats`, `detect_errors`, `analyze_hero_factors`) с реализацией на TypeScript —
удобно, чтобы при правках не разъехалась логика двух версий.

## Деплой на Cloudflare

**Где выполнять:** в обычном терминале на своём компьютере (PowerShell / bash), в папке
`cloudflare` вашего клона репозитория. В браузере, в чате или в CI-песочнице Arena
деплой не запускается: `wrangler deploy` требует вашей авторизации в Cloudflare и
доступа к `api.cloudflare.com`.

Нужен аккаунт Cloudflare (бесплатного плана достаточно) и Node.js 18+.

```bash
git clone https://github.com/kivinew/DOTA-master.git
cd DOTA-master && git checkout arena/1cd38ceb-dota-master
cd cloudflare
npm install
npx wrangler login          # откроет браузер, привяжет этот компьютер к аккаунту

# 1. Создать D1 и вставить выданный database_id в wrangler.jsonc
#    (поле d1_databases[0].database_id, сейчас там нули-заглушка)
npx wrangler d1 create dota-master

# 1b. Проверить конфиг (binding DB, реальный database_id, один блок D1)
npm run doctor
npm run verify:remote https://dota-master.kivinew.workers.dev   # из папки cloudflare
# из корня репозитория (там нет package.json):
#   node cloudflare/scripts/verify-remote.mjs https://dota-master.kivinew.workers.dev

# 2. Схема
npm run db:migrate:remote

# 3. Перенести локальную историю матчей (games/games.json), если она есть
npm run db:seed:remote

# 4. Секрет источника матчей (обязателен для данных: OpenDota без ключа режет
#    запросы с общих адресов Workers)
npx wrangler secret put STRATZ_API_KEY     # бесплатный токен: stratz.com/api
npx wrangler secret put SYNC_TOKEN         # опционально: защита POST /api/fetch и /api/auto-update/*

# 5. Сборка ассетов и деплой
npm run deploy
```

> **Существующая история матчей.** `npm run db:seed:remote` читает `../games/games.json`,
> а этот файл в git не хранится (правило из `AGENTS.md`). Поэтому для переноса своей базы
> запускайте команды из того клона, где `games/games.json` уже есть, или скопируйте файл
> в `games/` перед сидом. Без него база останется пустой — её наполнит крон из OpenDota.

### Проверки в GitHub Actions

`.github/workflows/cloudflare.yml` — это **только проверки**: на пуш в `master` и на
каждый PR он запускает typecheck, сборку ассетов, parity-тест с Python-движком,
Stratz-тесты и `check-config`. Ничего не деплоит — ни секретов, ни переменных для этого
не требуется.

Деплой на прод делает Cloudflare Workers Builds (настройки ниже) или `npm run deploy`
руками — см. раздел «Деплой: кто его делает».

После деплоя:

* сайт — `https://dota-master.<ваш-subdomain>.workers.dev`;
* `/healthz` — проверка живости;
* Cron Trigger `*/5 * * * *` уже включён и добирает матчи (Stratz) в D1 —
  первый запуск на пустой базе наполнит её сам;
* при покупке домена: `Workers → Settings → Domains & Routes → Add custom domain`.
  DNS/NS менять не обязательно — Cloudflare выдаст CNAME, если домен у другого
  регистратора.

### Если `wrangler d1 create` не нужен (локальный просмотр)

Для `wrangler dev` достаточно placeholder `database_id` из `wrangler.jsonc` —
локальная D1 создаётся в `.wrangler/state/v3/d1`.

## Конфигурация

`wrangler.jsonc`:

| Переменная | Смысл | По умолчанию |
|---|---|---|
| `DOTA_ACCOUNT_ID` | SteamID32 игрока | `41099157` |
| `DOTA_STEAM_ID64` | SteamID64 для футера/ссылок | `76561198001364885` |
| `DOTA_MAX_MATCHES` | матчей за один синк | `50` |
| `DOTA_UPDATE_INTERVAL` | интервал из `/api/auto-update/status` | `300` |

Секреты (`wrangler secret put`): `SYNC_TOKEN`, `OPENDOTA_API_KEY`, `STRATZ_API_KEY`,
`DOTA_MASTER_SECRET`.

**Про `STRATZ_API_KEY` (основной источник).** Stratz отдаёт те же матчи, что OpenDota,
через GraphQL, и токен там бесплатный — без карты:

1. `https://stratz.com/api` → войти через Steam → скопировать токен.
2. `npx wrangler secret put STRATZ_API_KEY` (в папке `cloudflare`).
3. `npm run deploy` (секрет подхватывается новым деплоем).

Секрет можно задать и в панели, без терминала: Worker `dota-master` → **Settings** →
**Variables and Secrets** → **Add** → тип **Secret** → имя `STRATZ_API_KEY` → значение →
Save/Deploy. Имя чувствительно к регистру: ровно `STRATZ_API_KEY`.

Проверить, что секрет есть (значения Cloudflare не показывает никогда):

```bash
npx wrangler secret list          # → [ { "name": "STRATZ_API_KEY", "type": "secret_text" } ]
```

Для локального `npm run dev` секрет кладут в файл `cloudflare/.dev.vars`
(`STRATZ_API_KEY=...`, в git не попадает — файл в `.gitignore`).

```bash
# проверить, что Worker реально видит Stratz
curl https://<сайт>/api/diagnose
curl -X POST "https://<сайт>/api/fetch?max=20"     # → {"status":"success","added":N,"source":"stratz"}
```

Пока токена нет, сайт честно сообщает об этом: `/api/diagnose` → `stratz.token_present: false`,
`/api/fetch` → сообщение «STRATZ_API_KEY не задан…», `/api/fresh_matches` → `source_note: "error"`
(а не молчаливые нули).

**Про `OPENDOTA_API_KEY` (необязательно).** OpenDota ограничивает бесплатные запросы по
IP (60/мин), а Workers выходят в интернет с общих адресов — без ключа возможен
`429 Too Many Requests`. Ключ выдаётся только после подписки с данными карты, поэтому
опорный источник — Stratz. Если ключ всё-таки появится:

```bash
npx wrangler secret put OPENDOTA_API_KEY
```

Код добавит `?api_key=…` ко всем запросам в OpenDota автоматически.

Автообновление можно выключить/включить без деплоя:

```bash
curl -X POST https://<сайт>/api/auto-update/stop      # + &token=..., если задан SYNC_TOKEN
curl      https://<сайт>/api/auto-update/status
```

## Перенос данных: что происходит с `games/games.json`

`scripts/seed.mjs` читает JSON-массив (родной формат `stats_engine`), нормализует
записи как `app.py:_normalize_game_record` и вставляет их в D1 с дедупликацией:

* по `match_id`, если он есть;
* иначе по `(date, hero, kills, deaths)` — как CSV-импорт в Python-версии.

Повторный запуск безопасен: `INSERT OR IGNORE` + уникальный индекс.

Дальше база живёт в D1, а `games/games.json` остаётся только для Python-версии.
Если хочется продолжать вести обе: раз в N дней
`python scripts/import_matches.py --fresh` локально и `npm run db:seed:remote`.

## Эксплуатация

```bash
npm run dry-run                       # сборка + проверка бандла без деплоя (офлайн)
npx wrangler tail                     # логи в реальном времени
npx wrangler deployments list         # история версий
npx wrangler rollback                 # откат на предыдущий деплой
npx wrangler d1 execute dota-master --remote --command "SELECT COUNT(*) FROM games"
npx wrangler d1 execute dota-master --remote --command "SELECT * FROM sync_runs ORDER BY id DESC LIMIT 5"
```

Лимиты бесплатного плана, которые стоит держать в голове: Workers 100k запросов/сутки,
D1 5M чтений и 100k записей в сутки, 5 ГБ хранилища. Крон каждые 5 минут — это
288 запусков в сутки и несколько записей в D1 на запуск, то есть далеко от лимитов.
Ассеты (52 МБ, 1525 файлов) отдаются CDN'ом и не расходуют запросы Worker'а.

## Структура

```
cloudflare/
├── wrangler.jsonc          # Worker + D1 + Assets + cron
├── migrations/0001_init.sql# схема: games, settings, match_cache, sync_runs
├── src/
│   ├── index.ts            # роутер, страницы, JSON API, security, cron
│   ├── lib/
│   │   ├── db.ts           # D1 вместо _load_games/_save_games
│   │   ├── stats.ts        # порт stats_engine + hero_strategies + macro
│   │   ├── opendota.ts     # порт web_fetcher + нормализация fetcher
│   │   ├── sync.ts         # крон-синк вместо auto_update.py
│   │   ├── layout.ts       # порт base.html
│   │   ├── format.ts       # Jinja-фильтры, metric_class, game_modes
│   │   └── refdata.ts      # справочники из data/*.json через Assets
│   └── pages/*.ts          # порты templates/*.html
├── scripts/
│   ├── build-assets.mjs    # ../static + ../data → public/
│   ├── seed.mjs            # games.json → D1
│   ├── parity-test.mjs     # сверка с Python-логикой
│   └── smoke.mjs           # проверка задеплоенного сайта
├── fixtures/demo-games.json# 15 матчей для тестов/демо
└── public/                  # генерируется, в git не попадает
```

## Деплой: кто его делает

В проекте деплой может запускаться из трёх мест. Одновременно должны быть включены
**только одно автоматическое** — иначе они перезаписывают одну и ту же версию Worker'а,
и «success» одного маскирует поломку другого.

| Способ | Что делает | Состояние в репозитории |
|---|---|---|
| `npm run deploy` (руками) | `wrangler deploy` из `cloudflare/` | всегда доступен |
| `npm run deploy:ci` | миграции D1 + деплой + проверка живого сайта | для CI и «деплой одной командой» |
| Cloudflare Workers Builds (панель) | сборка + деплой на каждый пуш | настраивается в панели |
| GitHub Actions `.github/workflows/cloudflare.yml` | **только проверки**: typecheck, сборка ассетов, parity с Python, Stratz-тесты, `check-config` | деплой-job **убран** |

То есть сейчас GitHub Actions ничего не деплоит: он ловит регрессии в PR и на `master`,
а на прод версия попадает либо из Cloudflare Workers Builds, либо вручную. Секреты
`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` и переменная `WORKER_URL` больше не нужны.

### Защита `master` (обязательные проверки)

Чтобы в `master` не мог попасть код, не прошедший проверки, включите защиту ветки:
GitHub → репозиторий → **Settings → Branches → Add branch ruleset** (или «Add rule»):

* Target branches: `master`;
* **Require status checks to pass before merging** → выбрать чек
  **`Typecheck + parity + assets`** (второй чек, `Workers Builds: dota-master`,
  для PR-сборок может быть красным из-за preview-команды — его в требования не добавляйте);
* **Require a pull request before merging** (по желанию) и запрет force-push/удаления.

Через API это сделать не получается: у интеграции нет права `administration`
(`403 Resource not accessible by integration`), поэтому — только в интерфейсе GitHub.

### Вернуть деплой в GitHub Actions

Если Cloudflare-сборки не нужны, а деплой хочется с гита: отключите Workers Builds
(Worker → Settings → Build → Disable builds) и добавьте в workflow job заново:

```yaml
  deploy:
    name: Deploy Worker
    needs: verify
    if: github.event_name == 'push' && github.ref == 'refs/heads/master'
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: cloudflare
    env:
      CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
      CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
      WRANGLER_HIDE_BANNER: "true"
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: npm
          cache-dependency-path: cloudflare/package-lock.json
      - run: npm ci
      - name: Apply D1 migrations
        run: npx wrangler d1 migrations apply dota-master --remote
      - run: npm run deploy
      - name: Smoke test the deployment
        run: node scripts/smoke.mjs "${{ vars.WORKER_URL || 'https://dota-master.workers.dev' }}"
```

И добавьте в GitHub: secrets `CLOUDFLARE_API_TOKEN` (шаблон «Edit Cloudflare Workers»),
`CLOUDFLARE_ACCOUNT_ID`; variable `WORKER_URL` — иначе smoke пойдёт на
`https://dota-master.workers.dev` без вашего subdomain и упадёт уже после успешного деплоя.

### Настройки Cloudflare Workers Builds (если используете их)

В диалоге **Connect to a repository** полей всего четыре, и «Root directory» среди них
**нет** — команды выполняются в корне репозитория. Поэтому путь в `cloudflare/`
прописывается прямо в командах.

| Поле | Значение |
|---|---|
| Git account | `kivinew` |
| Repository | `kivinew/DOTA-master` ← именно этот репозиторий |
| Production branch | `master` (не `main` — в этом репозитории такой ветки нет) |
| Build command | `cd cloudflare && npm ci && npm run build:assets` |
| Deploy command | `cd cloudflare && npm run deploy:ci` |

`deploy:ci` делает три шага и падает, если хоть один не прошёл:

1. `wrangler d1 migrations apply dota-master --remote --force` — схема всегда актуальна
   (wrangler помнит применённые файлы, повтор безопасен);
2. `wrangler deploy`;
3. `node scripts/verify-remote.mjs $WORKER_URL` — проверка живого сайта: `/`, `/healthz`,
   `/api/stats`, `/api/diagnose`. Если после деплоя сайт отдаёт сырой Jinja или 404 на API,
   сборка станет красной.

Переменные окружения (панель → Build → Variables, либо локально):

| Переменная | Смысл |
|---|---|
| `WORKER_URL` | адрес для проверки, по умолчанию `https://dota-master.kivinew.workers.dev` |
| `SKIP_MIGRATIONS=1` | не применять миграции |
| `SKIP_DEPLOY=1` | только проверить сайт, ничего не деплоить |
| `SKIP_VERIFY=1` | деплой без проверки |
| `DEPLOY_CI_DRY=1` | распечатать шаги, ничего не выполнять |

Почему так:

* без `npm ci` в сборке не будет `wrangler` и `esbuild` (`node_modules` в git не лежат);
* `npm run build:assets` собирает `cloudflare/public/` из `../static` и `../data` — без
  этого шага деплой упадёт на «assets directory not found»;
* `cd cloudflare` обязателен: `wrangler.jsonc`, `src/` и `package.json` живут там.

Поле **Preview command** оставьте пустым (или `npx wrangler versions upload`). Значение
по умолчанию `npx wrangler preview` в wrangler 4 не работает — из-за него чек
`Workers Builds` на каждом PR красный, хотя production-сборка зелёная.
Помните, что preview-деплой использует **ту же D1**: записи (POST `/api/fetch`) с превью
попадут в боевую базу.

Если подключить другой репозиторий (например, случайный `cloudflare_workers`) или ветку
`main`, Cloudflare выложит на домен чужое содержимое: типичный симптом — `/` отдаёт
сырой `{% extends "base.html" %}`, а `/healthz` и `/api/*` — 404. Проверка:
`npm run verify:remote https://<сайт>`.

Откат такого деплоя — в панели: Worker → Deployments → выбрать предыдущую версию → Rollback.
Секреты (`STRATZ_API_KEY` и другие) живут на Worker'е и переживают и деплой, и откат.

## Траблшутинг

* **`/` показывает «В базе пока нет игр»** — база пустая: подождите крон (5 минут),
  либо нажмите «Загрузить», либо прогоните `npm run db:seed:remote`.
* **`Stratz не отвечает` / синк «added: 0»** — откройте `GET /api/diagnose`: там видно
  HTTP-статус, время ответа, начало тела и причину (`error`) для обоих источников, а также
  последнюю попытку синка (`last_sync_debug`, поле `provider`). Частые варианты:
  * `stratz.token_present: false` — не задан `STRATZ_API_KEY` (см. выше), сайт работает
    только на истории из D1;
  * `status: 401`/`403` — Stratz не принял токен. `/api/diagnose` → `stratz.token`
    показывает длину токена и подсказку (`hint`), а `probe.error`/`body_prefix` — что
    именно ответил Stratz. Частые причины:
    * в секрет попали кавычки, `Bearer ` или перенос строки — код такие артефакты
      вычищает сам (`token.sanitized: true`), но лучше переписать секрет начисто:
      `npx wrangler secret put STRATZ_API_KEY` и вставить токен одной строкой;
    * скопирован не тот ключ (`token.looks_like_jwt: false` — токен Stratz начинается
      с `eyJ` и состоит из трёх частей через точку);
    * `probe.error` содержит «WAF/бот-защиту» — это ответ Cloudflare перед Stratz,
      а не отказ токена; клиент повторяет запрос с другим `User-Agent`
      (`DOTA_MASTER/1.0 …`) и обычно проходит;
    * токен отозван/перевыпущен — создайте новый на `stratz.com/api`;
  * `status: 429` — лимит запросов, подождите пару минут (клиент делает retry с паузой);
  * `ok: true`, но `added: 0` — данные пришли, матчи уже есть в D1: смотрите `sync_runs`
    (`wrangler d1 execute dota-master --remote --command "SELECT * FROM sync_runs"`).
  История ошибок синка: `/api/auto-update/status` → `recent_runs[].error`.
* **Источник в UI/API** — `GET /api/fetch-source` (`source`, `stratz_enabled`, `opendota_key`);
  переключить: `POST /api/fetch-source?source=stratz` (или `opendota`), нужен `SYNC_TOKEN`,
  если он задан. Источник запоминается в D1 (`settings.fetch_source`).
* **В статистике нули по убийствам/ассистам** — это не баг: у аккаунта в последних
  матчах `game_mode: 19` (ивент/Dark Carnival), где OpenDota отдаёт `kills: 0`,
  `assists: 0` и большие `last_hits`. Как и Flask-версия, страница ошибок не помечает
  такие игры низким KDA (`_is_event_game` → `isEventGame`).
* **`/api/diagnose` отвечает `{"status":"error","message":"Not found"}`** — Worker живой, но
  на нём старая сборка (маршрут появился вместе с Stratz-портом). Проверка версии:
  `curl.exe -s https://<сайт>/healthz` → в `features` должны быть `stratz` и `diagnose`.
  Лечение: `git pull` → `cd cloudflare` → `npm run deploy` (или передеплой из CI).
* **`npm error ENOENT … package.json` при `npm run …`** — команда запущена из корня
  репозитория, где `package.json` нет (всё живёт в `cloudflare/`). Либо `cd cloudflare`,
  либо зовите скрипт напрямую: `node cloudflare\scripts\verify-remote.mjs <url>`.
* **PowerShell: `curl` — это алиас `Invoke-WebRequest`** и он падает с «WebException» на
  любом HTTP-коде ≥ 400, пряча тело ответа. Используйте `curl.exe -s <url>` (родной curl
  из Windows 10+) или `Invoke-RestMethod <url>`.
* **Сайт показывает `{% extends "base.html" %}` или «сырой» текст шаблона** — задеплоены
  ассеты из Flask-каталога `templates/`, а не Worker. Обычно это ошибка `Root directory`
  в Cloudflare Workers Builds: подключён чужой репозиторий/ветка или неверные команды
  сборки (см. раздел «Две автоматизации деплоя»). Быстрый диагноз:
  `npm run verify:remote https://<сайт>` — он проверяет `/`, `/healthz`, `/api/stats`,
  `/api/diagnose` и прямо пишет «в ответе сырой Jinja». Лечение: исправить настройки
  сборки, откатить версию в панели → Deployments → Rollback, затем передеплоить.
* **После `git pull` `database_id` снова заглушка `00000000-…`** — в репозитории лежит
  именно заглушка, а ваш настоящий id жил только локально. Заглушка ломает и `npm run deploy`,
  и CI-шаг с миграциями. Возьмите id один раз (панель: D1 → `dota-master` → Database ID,
  либо `npx wrangler d1 list`), вставьте в `wrangler.jsonc` и **закоммитьте** — id базы не
  секрет (без вашего аккаунта он бесполезен) и больше не будет теряться при обновлениях:
  ```bash
  # после правки wrangler.jsonc
  npm run doctor          # должно быть «ошибок нет»
  git add wrangler.jsonc && git commit -m "cloudflare: реальный database_id D1"
  ```
* **`database_id` ошибка при деплое** — выполните `npx wrangler d1 create dota-master`
  и вставьте выданный id в `wrangler.jsonc`. Проверка: `npm run doctor`.
* **Два блока в `d1_databases`** (например, после `wrangler d1 create` или настройки из
  панели) — нужен **ровно один**, с `"binding": "DB"`: код обращается к базе как
  `env.DB`, поэтому биндинг с другим именем (`dota_master`, `DB_2`, …) он не увидит.
  Дублирование id во второй блок ничего не исправляет — блок надо удалить:

  ```jsonc
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "dota-master",
      "database_id": "<ваш-id>",      // из `npx wrangler d1 create` или панели Cloudflare
      "migrations_dir": "migrations"
    }
  ],
  ```

  `npm run doctor` проверяет это автоматически (и заодно заглушку `0000…`,
  `migrations_dir`, наличие `public/`, `triggers.crons`).
* **`npm error Missing script: "dry-run"` / `"doctor"`** — локальный клон отстаёт от ветки:
  скрипты появились в коммитах `9920401` (`doctor`) и `231f235` (`dry-run`).
  `git pull origin arena/1cd38ceb-dota-master`, затем `npm run` покажет актуальный список.
  Проверка версии: `git log --oneline -1`.
* **Каждая команда печатает баннер `` `cf` 1.0 is now Cloudflare's recommended default CLI ``** —
  это информационный нотис самого Wrangler (`init_wrangler_banner`), на деплой не влияет.
  Печатается только в интерактивном терминале (stderr TTY) либо когда Wrangler считает
  сессию агентской, поэтому в CI его нет. Отключается переменной окружения:

  ```powershell
  $env:WRANGLER_HIDE_BANNER = "true"   # только эта сессия
  setx WRANGLER_HIDE_BANNER "true"     # навсегда (новый терминал)
  ```

  ```bash
  export WRANGLER_HIDE_BANNER=true     # macOS/Linux, можно в ~/.zshrc
  ```

  Ставить `cf` и запускать `cf migrate` не требуется: проект, скрипты и CI настроены на
  Wrangler. `cf migrate` переписывает конфиг в новый формат, после чего разойдутся
  `wrangler.jsonc`, `npm run doctor`, README и workflow — если экспериментировать, то
  `npx cf migrate --dry-run` на отдельной ветке.
* **404 на `/static/...`** — забыли `npm run build:assets` (папка `public/` генерируется).
* **Хочу другой домен** — `wrangler.jsonc → routes`, либо добавьте Custom Domain в
  панели Cloudflare; код от домена не зависит.
