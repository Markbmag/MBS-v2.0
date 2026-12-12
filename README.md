# MBS Quality

Internal web portal with quality dashboards and reports (DRR by checkpoint, defects,
SGP, warranty, brigades, VRT, voltage SPC, line defect capture, and more).

## Parts

| Folder    | What it is                                                     | Port  |
|-----------|----------------------------------------------------------------|-------|
| `client/` | React/Vite MBS pages plus embedded Ncode UI under `/ncode/`.       | 30000 |
| `server/` | Node.js + Express API (`/api`, `/ncode-api`) and internal Ncode runtime. | 40000 |

The MBS client forwards `/api` and `/ncode-api` requests to the existing API on
`http://localhost:40000`. Ncode does not bind a separate HTTP port.

Server layout:

```
server/
  server.js        entry point: loads .env, then every module below in a fixed order
  mailer.js        e-mail sending
  src/app.js       Express app and middleware
  src/db.js        database pools and connection checks
  src/config/      page passwords
  src/services/    OPC UA polling, Kanban and search services
  src/routes/      API routes by page/topic (DRR checkpoints under routes/drr/)
  src/lib/         helpers shared by several modules
  uploads/         stored photos (created at start)
```

The order of `require` lines in `server/server.js` matters: it fixes the order of
Express routes and of background jobs.

The server uses MySQL databases for IoT, LES, MES, notes and BMS, plus HunterWA
for wheel alignment reports. It reads one value
from a PLC over OPC UA, and sends e-mail through Exchange/SMTP.

## Running

Запуск MBS и встроенного Ncode выполняется только в двух терминалах.

Терминал 1 — сервер:
```bash
cd server
npm install
npm run dev
```

Терминал 2 — клиент:
```bash
cd client
npm install
npm run dev
```

Используются только порты **30000** (клиент) и **40000** (API).
Kanban (`/kanban`) и поиск по слову (`/search`, вход через `/search-engine`) работают в основном процессе Node.js. Для них достаточно установить зависимости в `server` и `client` и запустить MBS прежними командами. Пароль сервисов задаётся через `MBS_WORKSPACE_PASSWORD` или `IMPORT_PASSWORD`.

Kanban хранит общие доски и карточки в таблицах `mbs_kanban_*` базы `NOTES`. Для новой установки структура рабочих сервисов находится в `server/sql/notes-workspaces.sql`. Поиск читает источники MySQL, настроенные в `server/.env`, и записывает историю в `NOTES.mbs_audit_log`.

Через TypeScript также работают чтение сохранённых вопросов и макетов дашбордов, избранное, загрузка CSV, Excel и Parquet. Загрузка использует пакет `@duckdb/node-api` в отдельном рабочем потоке Node.js. Доступность импорта зависит от нативного модуля DuckDB для платформы сервера.


## Monitoring and backup

* `GET /api/health` — state of every database, the PLC (OPC UA) link, when each DRR
  snapshot was last saved, and the last backup. HTTP 200 when the main and LES
  databases work, 503 otherwise.
* `/admin` page (special password): system state, backups, page usage statistics,
  slow requests, recent server errors, password lockouts. See `docs/DEPLOY.md`.
* Nightly backup of the NOTES database, `server/uploads` and Kanban attachments — set
  `BACKUP_DIR` in `server/.env`. Files: `mbs_YYYY-MM-DD_HHMM.sql`, `uploads/` and
  `workspaces/kanban/` (restore the SQL dump with a MySQL client and copy the file folders back).

## Changing server code safely

`server/test/harness` records what the server does for 823 requests covering
every route, without connecting to any database. Run `npm run harness:baseline`
in `server/` before a change and `npm run harness:verify` after it. See
`server/test/harness/README.md`.

## Как открыть аналитику IDMS

На главной `/` остаётся каталог MBS QUALITY. Кнопка **Сервисы MBS** в шапке открывает `/services`. MBS IDMS ведёт на `/idms`; MBS KANBAN открывает встроенный Kanban по `/kanban`, а MBS SEARCH ENGINE — встроенный поиск по `/search-engine`. Оба сервиса работают внутри MBS, используют общий пароль и не требуют отдельных аккаунтов Ncode.

На странице IDMS доступны периоды и произвольные даты, показатели по сотрудникам, диаграмма результатов, поиск и фильтры заявок, сортировка, страницы реестра, текстовый отчёт, расписание и журнал запусков, синхронизация и скачивание оригинальных вложений. Период отбирается по полю `claim_date` в базе.

Один раз выполните [idms-workspace.sql](server/sql/idms-workspace.sql) в базе `NOTES_NAME`. Скрипт дополняет таблицы архива и сохраняет имеющиеся данные. Состав сотрудников для карточек и сбора вложений задают включённые записи `people` (`idms_name` должен совпадать с Applicant). При новой установке перенесите исходные строки сотрудников из `db/schema.sql` вашего архива. Пока справочник пуст, сводка показывает всех заявителей. Для уже скачанных оригиналов задайте `IDMS_ATTACHMENTS_DIR` на существующий каталог, относительно которого записаны пути в `claim_attachments`. По умолчанию файлы сохраняются в `server/data/idms/attachments`.

## Сбор заявок IDMS в MySQL

Робот входит в IDMS от имени настроенной учётной записи, читает все доступные ей заявки KD Claim и записывает их в базу из `NOTES_*`. Для схемы из IDMS.zip нужны таблицы `claims` и `collect_runs` в `mbs` и права SELECT, INSERT, UPDATE. Робот сохраняет поля заявки и исходный JSON. Вложения загружаются отдельной кнопкой на странице аналитики.

1. В `server/.env` задайте параметры подключения `NOTES_*` и `NOTES_NAME=mbs`.
2. В `server/data/idms/account/` скопируйте только три файла из каталога `account/` архива `idms_belik_cherchil.zip`: `business number.txt`, `user name.txt`, `password.txt`. Дайте доступ к каталогу учётной записи службы MBS. Для существующей папки укажите её путь в `IDMS_ACCOUNT_DIR`.
3. Из каталога `server` выполните команды от имени пользователя, который запускает MBS:

   ```sh
   npm install
   npx playwright install chromium
   npm run idms:collect
   ```

   Для установленного Microsoft Edge можно указать `IDMS_BROWSER_CHANNEL=msedge` и пропустить установку Chromium.
4. Проверьте результат последнего запуска:

   ```sql
   SELECT id, status, started_at, finished_at, total_fetched, new_claims, updated_claims, message
   FROM mbs.collect_runs ORDER BY id DESC LIMIT 1;
   ```

Для автоматического сбора задайте `IDMS_ENABLED=1` и перезапустите сервер MBS. По умолчанию сбор идёт ежедневно в 02:00 по времени сервера. До сохранения интервала через страницу действует `IDMS_CRON`. После сохранения интервала расписание берётся из таблицы `settings`. Для первого сбора сразу после установки используйте ручную команду из шага 3. Она работает самостоятельно и требует доступа только к IDMS и MySQL с базой `mbs`.

Полная выгрузка записывается одной транзакцией. Повторный запуск обновляет строки по `claims.claim_id`, сохраняя `first_seen`. Счётчик `updated_claims` показывает, сколько заявок уже было в базе. При неполном ответе IDMS или ошибке записи предыдущие данные сохраняются. Результат и время каждого запуска находятся в `collect_runs` (UTC).

## Где искать код

| Каталог | Содержимое |
| --- | --- |
| `client/src/App.jsx` | Маршруты основного клиента |
| `client/src/features/navigation/` | Главная страница, каталог карточек, хаб сервисов и общий макет |
| `client/src/features/quality/` | Отчёты качества. Отчёты DRR находятся в `drr/`, Butterfly — в `butterfly/` |
| `client/src/features/access/`, `admin/`, `balance/`, `idms/` | Доступ к сервисам и страницы соответствующих разделов в `client/src/features/` |
| `client/src/components/`, `client/src/assets/` | Общие компоненты и изображения |
| `services/ncode/frontend/src/` | Интерфейс Kanban и поиска, который собирает клиент MBS |
| `server/src/routes/` | HTTP-маршруты, подключаемые основным сервером |
| `server/src/services/kanban/`, `server/src/services/search/`, `server/src/services/idms/` | Серверная логика сервисов |
| `server/src/balance/`, `server/sql/` | Модуль балансировки с его схемой и SQL-скрипты других сервисов |
| `server/test/` | Серверные проверки, включая проверку экспорта балансировки и сравнение поведения API |

Тесты Butterfly находятся в `client/src/features/quality/butterfly/__tests__/`. Тесты встроенного клиента находятся рядом с ним в `services/ncode/frontend/tests/` и `e2e/`. Данные установки и вложения продолжают храниться в каталогах, описанных в [инструкции по запуску](docs/DEPLOY.md).
