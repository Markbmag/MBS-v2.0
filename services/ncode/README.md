# Ncode внутри MBS 2.0

Ncode — встроенная часть MBS 2.0: интерфейс собирается в общий клиент MBS,
а Python API работает через внутренний stdin/stdout IPC, запущенный сервером
MBS. Отдельный Ncode-сервер, отдельная база аккаунтов и отдельные сетевые
порты не используются.

## Запуск MBS

Заполните `server/.env` настройками БД MBS, включая `NOTES_HOST`,
`NOTES_NAME`, `NOTES_USER`, `NOTES_PASSWORD`. Для доступа к Kanban и
Search Engine задайте `MBS_WORKSPACE_PASSWORD` либо используйте существующий
`IMPORT_PASSWORD`. Требуется Node.js 20.19+ или 22.12+ и Python 3.11+ в PATH.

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

Клиент MBS работает на порту `30000`, API — на `40000`. Ncode открывается
внутри MBS по адресу `/ncode/`; Kanban доступен через `/kanban`, поиск —
через `/search-engine`. Дополнительные HTTP-порты не используются.

## Сборка

При запуске клиента командой `npm run dev` скрипт `client/build-ncode.js`
автоматически собирает встроенный интерфейс Ncode. Отдельно запускать frontend
или backend Ncode не нужно.

## Хранение Kanban

Карточки, доски, комментарии, метки, история и связи хранятся в 13 таблицах
`mbs_kanban_*` базы `NOTES`. В БД используется `repeat_rule`; API оставляет
совместимое поле `repeat`. Все изменения записываются от общей системной
записи `MBS`, персональные аккаунты отключены.
