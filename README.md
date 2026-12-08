# MBS Quality

Internal web portal with quality dashboards and reports (DRR by checkpoint, defects,
SGP, warranty, brigades, VRT, voltage SPC, line defect capture, and more).

## Parts

| Folder    | What it is                                                     | Port  |
|-----------|----------------------------------------------------------------|-------|
| `client/` | React app (Vite). Pages are listed in `client/src/App.jsx`.    | 30000 |
| `server/` | Node.js + Express API, all routes under `/api`.                | 40000 |

The Vite dev server forwards `/api` and `/ncode-api` requests to `http://localhost:40000`.
Ncode is embedded at `/ncode`; its Python ASGI app runs as an IPC child process of MBS and opens no additional TCP listener. Ncode HTTP and WebSocket traffic shares the MBS backend listener.

Server layout:

```
server/
  server.js        entry point: loads .env, then every module below in a fixed order
  mailer.js        e-mail sending
  src/app.js       Express app and middleware
  src/db.js        database pools and connection checks
  src/config/      page passwords
  src/services/    OPC UA polling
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

For everyday use on the Windows server (built pages, automatic restart, log files,
auto-start) see **[docs/DEPLOY.md](docs/DEPLOY.md)** — in short: `start-mbs.bat`.
The development way below keeps working.

Server:

```bash
cd server
npm install
npm run dev
```

Settings are read from `server/.env`. See `server/.env.example` for the full list.
Page passwords (`BRIGADE_PASSWORD`, `IMPORT_PASSWORD`) exist only in `server/.env`;
the pages check them through `POST /api/check-password`.
The server stops at start if the main or LES database is unreachable; the notes and
BMS databases and HunterWA are optional at start. Workshop uses the production
`ws_parts`, `ws_incidents`, `ws_positions`, `ws_part_incidents` and `ws_part_positions` tables in the notes database.

Client:

```bash
cd client
npm install
npm run dev
```

Ncode is prepared automatically by the same two commands. The client command builds its frontend under `/ncode/` and serves it from port `30000`; the server command prepares the Python environment and serves Ncode API plus search/Kanban WebSockets through port `40000`. No listener is opened on ports `5174` or `4082`. For a clean clone, initialize submodules with `git clone --recurse-submodules` (the startup scripts also initialize them when missing).

On the first Ncode setup, create its initial administrator once (Windows CMD, from the repository root):

```bat
set NCODE_APP_DB=%CD%\\server\\data\\ncode\\ncode.sqlite
cd services\\ncode\\backend
..\\.venv\\Scripts\\python.exe -m app.manage create-user yourname --admin
```

The command prompts for the password. Ncode keeps its own users and session tokens in `server/data/ncode/ncode.sqlite`; it does not reuse MBS page passwords.

## Monitoring and backup

* `GET /api/health` — state of every database, the PLC (OPC UA) link, when each DRR
  snapshot was last saved, and the last backup. HTTP 200 when the main and LES
  databases work, 503 otherwise.
* `/admin` page (special password): system state, backups, page usage statistics,
  slow requests, recent server errors, password lockouts. See `docs/DEPLOY.md`.
* Nightly backup of the notes database and `server/uploads` — set `BACKUP_DIR` in
  `server/.env` (see `server/.env.example`). Files: `mbs_YYYY-MM-DD_HHMM.sql`
  (restore with any MySQL client, e.g. HeidiSQL "Load SQL file") and `uploads/`.

## Changing server code safely

`server/test/harness` records what the server does for 823 requests covering
every route, without connecting to any database. Run `npm run harness:baseline`
in `server/` before a change and `npm run harness:verify` after it. See
`server/test/harness/README.md`.

## Как открыть аналитику IDMS

На главной `/` остаётся каталог MBS QUALITY. Кнопка **Сервисы MBS** в шапке открывает `/services`. Карточка MBS IDMS ведёт на существующий адрес `/idms`, MBS CPA, MBS KANBAN и MBS SEARCH ENGINE открывают страницы со статусом «В разработке». Вход в хаб свободный.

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
