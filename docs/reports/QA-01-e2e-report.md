# Отчёт QA-01: E2E-тесты MVP

- **Дата прогона:** 27.12.2026
- **Команда:** `pnpm test:e2e`
- **Окружение:** локальный dev-стек `http://localhost:5173` + `http://localhost:3000/api/v1`, Docker-инфраструктура (PostgreSQL, Redis, Elasticsearch, Mailpit, S3/Silo, ClamAV), запущенные API, worker и Vite.
- **Драйвер локального прогона:** `cdp` (встроенный Chromium 153 CDP fallback, так как `playwright-core`/`axe-core` недоступны офлайн); в CI тот же набор выполняется через `playwright-core` и установленный Chrome.
- **Итог:** **7 passed, 0 failed** (7 сценариев, ~21 с).

## Результаты сценариев

| ID | Сценарий | Статус | Время | Ключевые проверки |
| --- | --- | --- | --- | --- |
| `main-flow` | Регистрация → email → вход → профиль → статья → публикация → поиск → код → комментарий | passed | 5558 ms | UI-регистрация, письмо и ссылка из Mailpit, подтверждение email, вход, сохранение профиля, статья с категорией Backend, тегами, блоком кода и публикацией, копирование кода в буфер (`navigator.clipboard`), комментарий, поиск через шапку с ожиданием индексации ≤30 с |
| `auth-negatives` | Негативные сценарии входа и восстановления пароля | passed | 2300 ms | Неверный пароль («Неверный email или пароль»), истёкший токен сброса через seed, восстановление по валидной ссылке, отказ старого пароля, вход с новым паролем |
| `permissions-guest` | Гость: чтение/копирование без создания и комментариев | passed | 1103 ms | Просмотр опубликованной записи, копирование кода, отсутствие формы комментария, «Нужен вход» на `/entries/new` |
| `permissions-user` | Пользователь не редактирует чужую запись | passed | 1455 ms | Второй пользователь не видит «Редактировать», на `/entries/:id/edit` — «Недостаточно прав» |
| `search-empty` | Пустая поисковая выдача | passed | 781 ms | «Ничего не найдено», пояснение и «Очистить поиск» |
| `admin-block` | Блокировка пользователя, отзыв сессий, аудит | passed | 4957 ms | Поиск в `/admin/users`, доступный `alertdialog` подтверждения, успех операции, отказ старого access/refresh (`401/403`), `403 ACCOUNT_BLOCKED` при новом входе, завершение браузерной сессии, событие «Блокировка пользователя» в `/admin/audit`, открытие `/admin/categories`, `/admin/tags`, `/admin/settings` |
| `refresh-multitab` | Две вкладки и single-flight refresh | passed | 4149 ms | Параллельный старт двух вкладок с общим cookie, обе авторизованы, перезагрузка сохраняет сессию (проверка исправления reuse-detection) |

## Артефакты

- Машиночитаемый отчёт и скриншоты/HTML при падениях: `.tools/e2e-report/report.json`, `.tools/e2e-report/report.md`, `.tools/e2e-report/screenshots/` (каталог `.tools` не коммитится).
- В CI артефакт `e2e-report` прикладывается к запуску workflow job `E2E (Playwright)`, там же при падении сохраняются `e2e-service-logs`.

## Что исправлено по итогам QA-01

- В `apps/web/src/api.ts` добавлена межвкладочная координация обновления refresh-сессии через `navigator.locks` + `BroadcastChannel` (с fallback на прежний single-flight); без неё одновременное открытие двух вкладок приводило к reuse-detection и отзыву сессии.
- Добавлены `scripts/e2e/*` (раннер, Playwright/CDP-драйверы, API/Mailpit/Ui-хелперы), seed-скрипт `apps/api/scripts/e2e-seed.mjs`, команда `pnpm test:e2e`, job `E2E (Playwright)` в CI и документация [E2E-тесты](../development/e2e.md).

## Ограничения

- Локальный прогон выполнен CDP-драйвером; Playwright-ветка и установка `playwright-core@latest` проверяются в CI (в офлайн-окружении реестр npm недоступен).
- Внешний stage-прогон требует `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` и `E2E_SKIP_DB_SEED=1` (см. [E2E-тесты](../development/e2e.md)).
