# Ncode / Kanban внутри MBS

Ncode не запускается как отдельный сайт или отдельный backend. Его интерфейс
собирается вместе с MBS и открывается через `/ncode/*`. Python-обработчики
запускаются сервером MBS через внутренний stdin/stdout IPC; отдельного
HTTP-сервера и дополнительных TCP-портов нет.

## Запуск

В `server/.env` настройте подключения к БД, включая `NOTES_HOST`,
`NOTES_NAME`, `NOTES_USER`, `NOTES_PASSWORD`, и общий пароль
`MBS_WORKSPACE_PASSWORD` (либо существующий `IMPORT_PASSWORD`).
Требуются Node.js 20.19+ или 22.12+ и Python 3.11+ в PATH.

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

Клиент работает на порту `30000`, API — на `40000`. Другие HTTP-порты
для Ncode, Kanban или Search Engine не используются.

## Kanban

Kanban использует существующие таблицы `mbs_kanban_*` в базе `NOTES`.
Все действия выполняются от общей системной записи `MBS`; персональные
аккаунты Ncode в MBS отключены. Для карточек поле повторения хранится в
`mbs_kanban_cards.repeat_rule`, а API сохраняет совместимое имя `repeat`.

Таблицы Kanban должны быть созданы заранее. При запуске MBS проверяет наличие
всех 13 таблиц и колонки `repeat_rule`, затем подключает остальные служебные
таблицы Ncode к `NOTES`.

Файлы карточек хранятся в `server/data/workspaces/kanban`.
