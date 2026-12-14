# Ncode frontend внутри MBS

Этот frontend является исходным кодом встроенного интерфейса MBS. Скрипт
`client/build-ncode.js` автоматически собирает его при запуске клиента
командой `npm run dev`. Сборка записывается в `services/ncode/frontend/dist`.
Канбан открывается по адресу `/kanban`, поиск — по адресу `/search-engine`.

Не запускайте отдельный frontend-сервер. Используйте общий запуск MBS в двух
терминалах: `cd server && npm install && npm run dev` и
`cd client && npm install && npm run dev`. Используются только порты MBS
`30000` (клиент) и `40000` (API).
