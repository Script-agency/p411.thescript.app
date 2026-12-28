# E2E-тесты MVP (QA-01)

Актуально на **28.12.2026**. Документ описывает сквозные E2E-сценарии MVP, фикстуры, запуск локально и в CI, отчёты и ограничения офлайн-окружения.

## 1. Что покрывается

Набор `scripts/e2e/run.mjs` (`pnpm test:e2e`) запускает 7 сценариев в headless-браузере:

| ID | Сценарий | Что проверяет |
| --- | --- | --- |
| `main-flow` | Регистрация → email → вход → профиль → статья → публикация → поиск → код → комментарий | UI-регистрация, письмо в Mailpit и подтверждение email, вход, сохранение должности/стека, создание статьи с категорией Backend, тегами и блоком кода, публикация, копирование кода в буфер обмена, комментарий, поиск через глобальную шапку |
| `auth-negatives` | Негативные сценарии входа и восстановления пароля | Неверный пароль, истёкший токен сброса (через seed), восстановление по валидной ссылке, отказ старого пароля, вход с новым паролем |
| `permissions-guest` | Гость | Читает опубликованную запись и копирует код, но не видит форму комментария и получает «Нужен вход» на `/entries/new` |
| `permissions-user` | Права пользователя | Второй пользователь не может редактировать чужую запись (нет кнопки и `ForbiddenState` на `/entries/:id/edit`) |
| `search-empty` | Пустая выдача | `/search?q=...` показывает «Ничего не найдено», пояснение и действие «Очистить поиск» |
| `admin-block` | Админка и блокировка | Администратор находит пользователя в `/admin/users`, отменяет/подтверждает диалог блокировки, сессии отзываются (старый access-токен и refresh перестают работать, вход заблокированного — `403 ACCOUNT_BLOCKED`), браузерная сессия завершается, событие «Блокировка пользователя» есть в `/admin/audit`, разделы админки открываются |
| `refresh-multitab` | Несколько вкладок | Одновременный старт двух вкладок с общим cookie не запускает reuse-detection; обе остаются авторизованными после перезагрузки |

Сценарии выполняются последовательно в одном запуске: `auth-negatives`, `permissions-*` используют данные `main-flow`. Для запуска подмножества используется `E2E_ONLY=main-flow,auth-negatives` (зависимые сценарии нужно указывать вместе с `main-flow`).

## 2. Как запустить локально

1. Поднимите инфраструктуру и примените миграции:

   ```bash
   pnpm infra:up
   pnpm --filter @authority/api db:migrate
   pnpm search:ensure
   ```

2. Запустите API, worker и SPA (в отдельных терминалах или через существующий `pnpm dev`):

   ```bash
   pnpm dev
   pnpm worker:dev
   ```

   Worker обязателен: письма подтверждения и сброса пароля идут через очередь `authority-mail` и Mailpit. SPA должна быть на `http://localhost:5173`, API — на `http://localhost:3000/api/v1`, Mailpit — на `http://localhost:8025`.

3. Запустите E2E:

   ```bash
   pnpm test:e2e
   ```

   Без установленного `playwright-core` используется встроенный CDP-драйвер и установленный Chromium/Chrome (в этом окружении он проверен на Chromium 153 из кэша Playwright). При наличии `playwright-core`/`playwright` (через `PLAYWRIGHT_CORE_PATH` или зависимость) используется Playwright API.

Повторные локальные запуски расходуют лимит регистрации (`AUTH_RATE_LIMIT_REGISTER_PER_HOUR`, по умолчанию 20/час на IP). Для серии прогонов увеличьте лимиты в окружении API (как в CI) или перезапустите API с `AUTH_RATE_LIMIT_REGISTER_PER_HOUR=1000`; также можно удалить локальные ключи `rate-limit:*` в Redis. В CI лимиты подняты в job `E2E`.

## 3. Переменные окружения

| Переменная | Назначение | Значение по умолчанию |
| --- | --- | --- |
| `E2E_BASE_URL` | Origin SPA | `http://localhost:5173` |
| `E2E_API_URL` | Базовый URL API | `http://localhost:3000/api/v1` |
| `E2E_MAILPIT_URL` | Origin API Mailpit | `http://localhost:8025` |
| `E2E_DRIVER` | `auto` / `playwright` / `cdp` | `auto` |
| `PLAYWRIGHT_CORE_PATH` | Путь к пакету `playwright-core` для Playwright-драйвера | — |
| `E2E_BROWSER`, `E2E_BROWSER_CHANNEL` | Браузер Playwright (`chromium`, `chrome`, `msedge`, `firefox`, `webkit`) и канал установленного браузера | `chromium` |
| `E2E_BROWSER_EXE` | Путь к Chromium/Chrome для CDP-драйвера | автоопределение |
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` | Готовый администратор для stage (без доступа к БД) | — |
| `E2E_SKIP_DB_SEED=1` | Не выполнять seed-действия в БД (обязательно для внешнего stage) | — |
| `E2E_ONLY` | CSV префиксов ID сценариев | все |
| `E2E_REPORT_DIR` | Каталог отчёта | `.tools/e2e-report` |

## 4. Фикстуры и изоляция

- Каждый сценарий получает отдельный browser context (cookie/localStorage не смешиваются), кроме сценария нескольких вкладок, где вкладки намеренно делят контекст.
- Основной пользователь, второй пользователь, цель блокировки и пользователь для вкладок создаются через API регистрации с уникальными email (`e2e-*@example.com`), подтверждение — реальным письмом из Mailpit (`GET /api/v1/messages`, `GET /api/v1/message/{id}`).
- Администратор локально/в CI создаётся через API, подтверждается и повышается скриптом `apps/api/scripts/e2e-seed.mjs make-admin <email>` (действие `UPDATE users ... global_role='admin'`). На stage передаются `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD`.
- Истёкший токен сброса: письмо запрашивается обычным путём, затем `e2e-seed.mjs expire-reset <email>` переводит `expires_at` неиспользованных токенов пользователя в прошлое. На stage без БД используется невалидный токен (тот же ответ API).
- Одноразовая очистка по префиксу email: `node apps/api/scripts/e2e-seed.mjs cleanup e2e-main-` (удаляет записи и пользователей с этим префиксом). Автоматически очистка не запускается, чтобы не затрагивать stage-данные.
- Перед поиском сценарий ждёт появления записи в поисковом API через outbox-синхронизацию (не более 30 с, требование `KB-13`), затем проверяет UI-поиск.

## 5. Драйверы: Playwright и CDP fallback

В офлайн-окружении пакеты `playwright-core`/`@playwright/test` недоступны для установки (npm registry возвращает `ECONNREFUSED`), поэтому `scripts/e2e/run.mjs` работает с единым минимальным API страницы:

- если `playwright-core`/`playwright` найден (через `PLAYWRIGHT_CORE_PATH` или `node_modules`), используется настоящий Playwright: `browserType.launch({ headless: true, channel })`, `browser.newContext({ baseURL, viewport, permissions: ['clipboard-read', 'clipboard-write'] })`;
- иначе используется `scripts/e2e/lib/cdp.mjs` — встроенный Chromium DevTools Protocol драйвер на `node:child_process` + `fetch` + `WebSocket` (Node 20+), который поддерживает навигацию, ввод, клики, ожидания, evaluate, скриншоты и выдачу прав буфера обмена.

Тесты и хелперы (`scripts/e2e/lib/ui.mjs`, `api.mjs`) не зависят от конкретного драйвера. В CI job `E2E (Playwright)` устанавливает `playwright-core` во временный каталог и запускает сценарии через Playwright с установленным на runner Chrome (`E2E_BROWSER_CHANNEL=chrome`), поэтому в CI проверяется именно Playwright-ветка.

## 6. Отчёты и скриншоты

После каждого прогона создаются:

- `.tools/e2e-report/report.json` — полные результаты, длительности, шаги, ошибки;
- `.tools/e2e-report/report.md` — человекочитаемая сводка;
- `.tools/e2e-report/screenshots/<id>-<n>.png` и `.html` — скриншот и DOM при падении сценария (в git не коммитятся, `.tools` в `.gitignore`).

Арендованный в CI артефакт `e2e-report` содержит эти файлы. Сводка локального прогона 27.12.2026 и повторного прогона 28.12.2026 (7/7 passed) приложена в [отчёте QA-01](../reports/QA-01-e2e-report.md).

## 7. CI

В `.github/workflows/ci.yml` добавлен job `E2E (Playwright)` (`needs: quality`):

- сервисы `postgres:16-alpine`, `redis:7-alpine`, `elasticsearch:8.15.3` (digest-пины) и `axllent/mailpit:v1.35.1` (digest-пин);
- повышенные rate limits для тестовых аккаунтов;
- сборка приложений (`pnpm build` с `VITE_API_URL=http://localhost:3000/api/v1`), миграции, `pnpm search:ensure`;
- запуск API (`pnpm --filter @authority/api start`), worker (`worker:start`) и `vite preview` на `:5173`;
- установка закреплённого `playwright-core@1.66.1` в `$RUNNER_TEMP/pw`, запуск `pnpm test:e2e` с `PLAYWRIGHT_CORE_PATH` и `E2E_BROWSER_CHANNEL=chrome`;
- артефакты `e2e-report` (всегда) и `e2e-service-logs` (при падении).

## 8. Межвкладочная координация refresh

Проверка `refresh-multitab` выявила риск: каждая вкладка при монтировании вызывает `POST /auth/refresh`; при одновременном старте двух вкладок вторая предъявляла уже ротированный refresh-токен, сервер фиксировал reuse-detection и отзывал сессии. В `apps/web/src/api.ts` добавлена координация:

- `navigator.locks` (`authority.auth.refresh.lock`) сериализует обновление между вкладками одного origin;
- результат refresh (новый access-токен и пользователь либо `null`) передаётся через `BroadcastChannel('authority.auth.refresh')`; access-токен остаётся только в памяти вкладок;
- в `localStorage` пишется только временная метка последнего refresh (`authority.refresh.broadcast-at`), чтобы ожидающая вкладка поняла, что обновление уже произошло;
- при отсутствии Web Locks/BroadcastChannel сохраняется прежний single-flight внутри вкладки.

Сценарий `refresh-multitab` проверяет две одновременно открытые вкладки и перезагрузку; unit-тест в `apps/web/src/api.test.ts` проверяет публикацию результата refresh.

## 9. Регрессионные тесты находок код-ревью

Сквозные сценарии E2E дополнены unit-, integration- и API/e2e-регрессиями по находкам P0/P1 (подробная матрица — в [vulnerability-management.md](../security/vulnerability-management.md)):

- XSS поисковой выдачи — `apps/web/src/search/SearchResultCard.test.tsx`;
- CSRF после рестарта браузера и malformed refresh-cookie — `apps/api/test/sessions.e2e-spec.ts`, `apps/web/src/api.test.ts`;
- временный сбой Redis и восстановление — unit-тесты `rate-limit`, `login-attempt` и `settings`;
- восстановление зависших outbox-событий и чистый поисковый индекс — `apps/api/test/search-sync.integration-spec.ts` (`pnpm test:search`) и `search-outbox.processor.spec.ts` / `search-index.service.spec.ts`;
- потоковая загрузка и сканирование без буферизации файла целиком — `temp-upload.storage.spec.ts`, `attachments.service.spec.ts`, `clamav.service.spec.ts`, `system-jobs.processor.spec.ts`;
- публичные лимиты настроек для UI — `apps/api/test/settings.e2e-spec.ts`.

Новый сквозной браузерный сценарий для этих находок не добавлялся: они проверяются более быстрыми и детерминированными unit/API/e2e-тестами, а `pnpm test:e2e` по-прежнему покрывает пользовательские пути MVP (`P3-1`).

## 10. Ограничения

- CDP fallback работает только с Chromium-подобным браузером; Firefox/WebKit проверяются Playwright-веткой в CI.
- Сценарии не покрывают загрузку вложений, восстановление пароля через UI после входа и мобильные viewport (это покрывается `pnpm ux:audit`/`a11y:audit` и API-тестами).
- На внешнем stage без доступа к БД seed-действия (`make-admin`, `expire-reset`) отключаются через `E2E_SKIP_DB_SEED=1`; нужны `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD`, а сценарий истёкшего токена проверяет невалидный токен.
- Тестовые пользователи остаются в БД после прогона; для локальной очистки есть `cleanup` в `e2e-seed.mjs`.
