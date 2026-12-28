# План исправлений по итогам код-ревью `p411.thescript.app`

- **Дата:** 28.12.2026
- **Базовая точка:** ветка `dev`, HEAD `6e519b8` (`ci: фильтровать SARIF Trivy по high/critical и сократить runtime-образы`)
- **Статус:** выполнено (28.12.2026), все пункты P0–P3 закрыты локальными коммитами; push в `origin/dev` не выполнялся
- **Режим работы:** локальные коммиты в `dev`; push в `origin/dev` — только по отдельной явной команде

---

## 1. Обязательные правила выполнения

1. **Один фикс — один отдельный коммит** с понятным названием, что именно исправлено. Не смешивать в одном коммите разные находки.
2. **Каждый коммит с исправлением обязан включать обновление документации** (или отдельный парный `docs:`-коммит сразу после него). Без обновлённых доков задача не считается закрытой.
3. **Формат коммитов:** Conventional Commits (commitlint), русский заголовок:
   - `fix(search): устранить HTML-инъекцию в карточке результатов поиска`
   - `fix(auth): сохранять сессию после перезапуска браузера`
   - `ci: ...`, `test: ...`, `docs: ...`
   - В теле коммита указывать ID находки (`Refs: C-01`) и перечень обновлённых документов.
4. **Куда пишем документацию:**
   - безопасность: `docs/security/vulnerability-management.md`, `security-baseline.md`, `file-uploads.md`, `markdown-and-xss.md`;
   - разработка: соответствующий файл в `docs/development/*.md`;
   - эксплуатация: `docs/operations/docker.md`, `docs/operations/email-deliverability.md`;
   - архитектурные решения: новый/обновлённый ADR в `docs/adr/`;
   - статус/приёмка/история: `docs/project/status.md`, `docs/reports/MVP-acceptance-report.md`, `docs/CHANGELOG.md`;
   - пользовательские изменения: `docs/user-guide.md`, `docs/admin-guide.md`, `readme.md`;
   - новые env-переменные: `.env.example` + `docker-compose.yml`.
5. **План-трекер:** завести `docs/reports/code-review-remediation-plan.md` с чек-листом всех пунктов; после каждого исправления отмечать статус в том же коммите.
6. **Проверка перед каждым коммитом:**
   - `pnpm format:check`
   - `pnpm lint`
   - `pnpm typecheck`
   - `pnpm test`
   - профильные: `pnpm test:db`, `pnpm test:queues`, `pnpm test:search`, `pnpm openapi:validate`, `pnpm build`
   - для web: unit-тесты + при необходимости `pnpm test:e2e`
   - для Docker/CI: локальная сборка / `docker compose config` / smoke-проверка
   - рабочее дерево после коммита чистое (`git status --short`).
7. **Никаких правок «заодно»:** только заявленная находка + тесты + документация.

---

## 2. Контекст находок

| ID | Severity | Краткая суть |
|---|---|---|
| C-01 | Critical | Stored HTML/XSS в результатах поиска из-за `dangerouslySetInnerHTML` с сырым fallback `title`/`snippet` |
| H-01 | High | Потеря сессии после перезапуска браузера: CSRF-cookie session-only, refresh-cookie — 30 дней |
| H-02 | High | Redis-клиент навсегда отключается при любой временной ошибке (`retryStrategy: null`) |
| H-03 | High | Глобальная блокировка аккаунта по email без привязки к IP (account lockout DoS) |
| H-04 | High | OOM/DoS при загрузке и сканировании вложений: буферизация 100 МБ в памяти API и worker |
| H-05 | High | Поисковый индекс не создаётся автоматически; автосоздание concrete-индекса `entries` ломает алиас |
| H-06 | High | Outbox-события навсегда зависают в `processing` при падении worker |
| H-07 | High (deploy) | Небезопасные дефолты в `docker-compose.yml`: dev-секрет JWT и `COOKIE_SECURE=false` |
| M-01 | Medium | HMAC подписанных ссылок вложений использует raw `JWT_ACCESS_SECRET` |
| M-02 | Medium | Аватары: проверяется только MIME клиента, произвольный `avatarUrl` |
| M-03 | Medium | CORS не разрешает `X-Captcha-Token` |
| M-04 | Medium | Некорректный refresh-cookie приводит к 500 вместо 401 |
| M-05 | Medium | Logout не очищает refresh-cookie, если access-токен истёк/сессия отозвана |
| M-06 | Medium | `viewsCount` не обновляется в поисковом индексе; `restoreUntil` захардкожен на 30 дней |
| M-07 | Medium | Пагинация поиска через offset игнорирует `nextCursor` → лимит Elasticsearch 10 000 |
| M-08 | Medium | `ILIKE`-поиск без экранирования `%`/`_` |
| M-09 | Medium | `slugifyTag` обрезает до 40 символов, а `tags.slug` допускает 50 |
| M-10 | Medium | Противоречивый параметр `roomId` в публичном списке и поиске |
| M-11 | Medium | Idempotency hash создания записи не учитывает `bodyMd` |
| M-12 | Medium | Конкурентные переходы статусов записей без блокировки строки |
| M-13 | Medium | Nginx искажает `X-Forwarded-Proto` и `X-Request-Id` за Caddy/TLS |
| M-14 | Medium | Жёсткие лимиты PostgreSQL-пула (`max: 5`) и `query_timeout: 2000ms` |
| M-15 | Medium | Очереди и DLQ бесконечно хранят упавшие задачи в Redis |
| M-16 | Medium | Парольная политика и лимиты тегов на фронте захардкожены и расходятся с настройками |
| M-17 | Medium | `EntryEditPage` показывает ложную ошибку при загрузке; форма не сбрасывается при смене записи |
| M-18 | Medium | XHR-загрузка вложений не обрабатывает истёкший access-токен и теряет идемпотентность при повторе |
| Low | Low/UX | 404-роут, устаревшая главная, ремоунт `Topbar`, относительные URL аватаров, футер, фильтр аудита, тексты сроков и лимитов и др. |
| CI/tests | — | Mutable-теги, дублирующая сборка API/worker, отсутствие timeout docker job, Node 20 vs 22, пробелы в тестах |

---

## 3. Этап 0. Фиксация плана

| # | Действие | Документы | Коммит | Статус |
|---|---|---|---|---|
| 0.1 | Создать трекер `docs/reports/code-review-remediation-plan.md` со всеми пунктами P0/P1/P2 и критериями готовности | сам трекер | `docs: зафиксировать план исправлений по итогам код-ревью` | выполнено |

---

## 4. Этап P0 — блокеры до stage/production

| ID | Что исправляем | Основные файлы | Документация | Коммит | Статус |
|---|---|---|---|---|---|
| **C-01** | Убрать `dangerouslySetInnerHTML` для сырых `title`/`snippet`; безопасный React-рендер `<mark>`-подсветки; тест с `<img onerror>`/`<script>` и пустым `q` | `apps/web/src/search/SearchResultCard.tsx`, `SearchResultCard.test.tsx`, при необходимости `apps/api/src/search/search.service.ts` | `docs/security/markdown-and-xss.md`, `docs/security/security-baseline.md`, `docs/development/search-ui.md`, `docs/security/vulnerability-management.md` | `fix(search): устранить HTML-инъекцию в карточке результатов поиска` | выполнено |
| **H-01** | Согласовать TTL CSRF-cookie с refresh-cookie или выдавать CSRF-токен отдельно; повтор refresh при `CSRF_TOKEN_INVALID`; очистка refresh при невалидности; тест «рестарт браузера» | `common/security/csrf.ts`, `auth-cookies.ts`, `apps/web/src/api.ts`, `AuthContext.tsx`, тесты API/web | `docs/development/auth.md`, `docs/development/sessions.md`, `docs/security/security-baseline.md`, `docs/adr/0010-security-headers-csrf-https.md`, `docs/security/vulnerability-management.md` | `fix(auth): сохранять сессию после перезапуска браузера при CSRF-проверке` | выполнено |
| **H-02** | Включить переподключение Redis (backoff), reconnect в rate-limit/login-attempt/settings, не ронять все запросы 500 при кратком сбое; тест сценария рестарта Redis | `infrastructure.module.ts`, `rate-limit.service.ts`, `api-rate-limit.guard.ts`, `login-attempt.service.ts`, `settings.service.ts` | `docs/development/rate-limiting.md`, `docs/development/infrastructure.md`, `docs/security/security-baseline.md`, `docs/project/status.md` | `fix(infra): переподключать Redis и не ронять API при временном сбое` | выполнено |
| **H-07** | Запретить дефолтный `JWT_ACCESS_SECRET` в production; требовать `COOKIE_SECURE=true` для HTTPS-origin; ужесточить compose (`:?` вместо дефолтов) | `config/env.schema.ts`, `env.schema.spec.ts`, `docker-compose.yml`, `.env.example` | `docs/operations/docker.md`, `docs/security/security-baseline.md`, `docs/security/vulnerability-management.md`, `docs/development/settings.md`, `readme.md` | `fix(config): запретить небезопасные значения по умолчанию в production` | выполнено |
| **H-03** | Переработать антибрутфорс: не блокировать аккаунт глобально по одному email; раздельные лимиты email/IP; не продлевать блок бесконечно; тесты распределённого перебора | `auth/login-attempt.service.ts`, `auth/auth.service.ts`, `captcha.service.ts`, `test/login-protection.e2e-spec.ts` | `docs/development/rate-limiting.md`, `docs/development/auth.md`, `docs/security/vulnerability-management.md` | `fix(auth): предотвратить глобальную блокировку аккаунта при переборе пароля` | выполнено |
| **H-04a** | Потоковая загрузка вложений в S3 без буферизации 100 МБ в памяти API (diskStorage/temp или streaming multipart); лимиты/тесты | `files/attachments.controller.ts`, `files/attachments.service.ts`, тесты вложений | `docs/security/file-uploads.md`, `docs/development/backend.md`, `docs/operations/docker.md` | `fix(files): загружать вложения в S3 потоково без буферизации в памяти` | выполнено |
| **H-04b** | Потоковое сканирование ClamAV с backpressure, без `streamToBuffer` и без `socket.write` всего буфера; ограничить concurrency/память worker | `worker/system-jobs.processor.ts`, `files/clamav.service.ts`, тесты | `docs/development/queues.md`, `docs/security/file-uploads.md`, `docs/operations/docker.md` | `fix(worker): сканировать вложения потоково с backpressure` | выполнено |
| **H-05** | Автоматический идемпотентный `ensureIndex` при старте API/worker (или init-job в compose); защита от автосоздания concrete-индекса `entries`; health-check индекса/алиаса; тест чистого окружения | `search/search-index.service.ts`, `search.module.ts`, `main.ts`/`worker.ts`, `docker-compose.yml`, интеграционные тесты поиска | `docs/development/search-index.md`, `docs/development/search-sync.md`, `docs/operations/docker.md`, `docs/adr/0029-search-index-and-analyzers.md`, `docs/project/status.md` | `fix(search): автоматически создавать поисковый индекс и алиас при старте` | выполнено |
| **H-06** | Восстановление зависших `processing`-событий outbox по lease/таймауту; миграция при необходимости; тест «падение между claim и process» | `search/search-outbox.processor.ts`, `database/schema.ts`, миграция `0009`, тесты `search-sync` | `docs/development/search-sync.md`, `docs/database/schema.md`, `docs/adr/0030-search-outbox-sync.md`, `docs/project/status.md` | `fix(search): восстанавливать зависшие outbox-события после падения worker` | выполнено |

---

## 5. Этап P1 — безопасность и надёжность MVP

| ID | Что исправляем | Основные файлы | Документация | Коммит | Статус |
|---|---|---|---|---|---|
| **M-01** | Отдельный ключ HMAC для подписанных ссылок вложений (HKDF/`ATTACHMENT_URL_SECRET`), не использовать raw `JWT_ACCESS_SECRET` | `files/attachments.service.ts`, `config/env.schema.ts`, `.env.example` | `docs/security/file-uploads.md`, `docs/development/backend.md`, `docs/operations/docker.md` | `fix(files): вывести отдельный ключ для подписи ссылок вложений` | выполнено |
| **M-02** | Проверка сигнатур аватаров (JPEG/PNG/WebP), ограничение `avatarUrl`; явный `nosniff`/корректный кеш | `profile/profile.service.ts`, `profile/avatar.controller.ts`, `dto/update-profile.dto.ts`, тесты профиля | `docs/security/file-uploads.md`, `docs/development/profile.md`, `docs/security/security-baseline.md` | `fix(profile): проверять сигнатуры аватаров и ограничить avatarUrl` | выполнено |
| **M-03** | Добавить `X-Captcha-Token` в CORS `allowedHeaders`; тест preflight | `app.setup.ts`, `test/app.e2e-spec.ts` | `docs/development/auth.md`, `docs/development/rate-limiting.md` | `fix(auth): разрешить заголовок X-Captcha-Token в CORS` | выполнено |
| **M-04** | Валидировать UUID sessionId в refresh-токене; malformed cookie → 401 + очистка, не 500 | `auth/auth.service.ts`, `auth/auth.controller.ts`, тесты сессий | `docs/development/sessions.md`, `docs/security/security-baseline.md` | `fix(auth): возвращать 401 вместо 500 для некорректного refresh-cookie` | выполнено |
| **M-05** | Идемпотентный logout с очисткой refresh-cookie даже при истёкшем access/refresh | `auth/auth.controller.ts`, `apps/web/src/api.ts`, тесты | `docs/development/auth.md`, `docs/development/sessions.md` | `fix(auth): всегда очищать refresh-cookie при выходе` | выполнено |
| **M-06a** | Синхронизировать `viewsCount` с поисковым индексом (отдельное событие/debounce) | `entries/entries.service.ts`, `search/search-outbox.processor.ts`, `search/search-indexer.service.ts`, тесты | `docs/development/search-sync.md`, `docs/development/search-api.md` | `fix(search): синхронизировать просмотры записей с поисковым индексом` | выполнено |
| **M-06b** | Убрать хардкод 30 дней в `restoreUntil` поисковой выдачи; брать из настроек | `search/search.service.ts`, тесты | `docs/development/search-api.md`, `docs/development/settings.md` | `fix(search): учитывать настройку срока восстановления в выдаче` | выполнено |
| **M-07** | Cursor-пагинация в SearchPage (`nextCursor`) и защита от ES `max_result_window`/offset-лимитов | `apps/web/src/pages/SearchPage.tsx`, `search.service.ts`, тесты | `docs/development/search-ui.md`, `docs/development/search-api.md`, `docs/development/performance.md` | `fix(search): перевести пагинацию выдачи на cursor и ограничить offset` | выполнено |
| **M-16** | Синхронизировать валидацию пароля/тегов на фронте с настройками платформы | `RegisterPage.tsx`, `ResetPasswordPage.tsx`, `ProfilePage.tsx`, `EntryEditorForm.tsx`, `api.ts`, backend endpoint настроек при необходимости | `docs/development/settings.md`, `docs/development/auth.md`, `docs/development/entry-editor.md` | `fix(web): синхронизировать валидацию пароля и тегов с настройками платформы` | выполнено |
| **M-17** | `EntryEditPage`: показывать загрузку вместо ложной ошибки; `key={entry.id}` для формы | `apps/web/src/pages/EntryEditPage.tsx`, тесты | `docs/development/entry-editor.md`, `docs/development/my-entries.md` | `fix(web): показывать загрузку и сбрасывать форму при смене редактируемой записи` | выполнено |
| **M-18** | XHR-загрузка вложений: refresh при 401 и стабильный `Idempotency-Key` на файл | `apps/web/src/api.ts`, `AttachmentsSection.tsx`, тесты | `docs/development/attachments-ui.md`, `docs/development/sessions.md` | `fix(web): обновлять сессию и сохранять идемпотентность при загрузке вложений` | выполнено |

---

## 6. Этап P2 — качество, эксплуатация, UX

| ID | Что исправляем | Документация | Коммит | Статус |
|---|---|---|---|---|
| **M-08** | Экранировать `%`/`_`/`\` в `ILIKE` (записи, теги, пользователи, аудит) | `docs/development/entries.md`, `docs/development/filters.md`, `docs/development/admin-users.md`, `docs/development/audit.md` | `fix(api): экранировать wildcard-символы в ILIKE-фильтрах` | выполнено |
| **M-09** | Единая максимальная длина slug тегов (50) в фильтрах, поиске и хранении | `docs/development/tags.md`, `docs/development/filters.md`, `docs/development/search-api.md` | `fix(tags): согласовать длину slug тегов между фильтрами и хранением` | выполнено |
| **M-10** | Убрать/запретить `roomId` в публичных фильтрах до реализации комнат | `docs/development/filters.md`, `docs/development/search-api.md` | `fix(entries): убрать противоречивый roomId из публичных фильтров` | выполнено |
| **M-11** | Включить `bodyMd` в hash идемпотентного создания записи | `docs/development/entries.md`, `docs/development/api-conventions.md` | `fix(entries): включать bodyMd в хеш идемпотентности` | выполнено |
| **M-12** | Блокировка строки/условные UPDATE при переходах статусов записи | `docs/development/entries.md`, `docs/development/entry-page.md`, `docs/development/audit.md` | `fix(entries): защитить переходы статусов записи от гонок` | выполнено |
| **M-13** | Nginx: сохранять `X-Forwarded-Proto` и `X-Request-Id` за Caddy/TLS | `docs/operations/docker.md`, `docs/adr/0009-docker-stack-and-images.md` | `fix(docker): сохранять X-Forwarded-Proto и X-Request-Id за reverse proxy` | выполнено |
| **M-14** | Настраиваемые пул PostgreSQL и `query_timeout` (env + дефолты) | `docs/development/backend.md`, `docs/development/performance.md`, `docs/operations/docker.md`, `.env.example` | `fix(api): сделать пул PostgreSQL и таймауты запросов настраиваемыми` | выполнено |
| **M-15** | Retention для failed/DLQ-задач, обслуживание DLQ и метрики | `docs/development/queues.md`, `docs/operations/docker.md`, `docs/project/status.md` | `fix(worker): ограничить хранение упавших задач и добавить обслуживание DLQ` | выполнено |
| **Low-1** | Добавить 404-роут, обновить устаревшую главную страницу | `docs/user-guide.md`, `docs/development/ui.md` | `fix(web): добавить страницу 404 и актуализировать главную страницу` | выполнено |
| **Low-2** | Убрать ремоунт `Topbar` по `locationKey`; исправить ссылку health в футере; `resolveApiUrl` для аватаров | `docs/development/ui.md`, `docs/development/profile.md`, `docs/operations/docker.md` | `fix(web): убрать лишний ремоунт шапки и исправить URL аватаров и health-ссылки` | выполнено |
| **Low-3** | Уточнить сброс фильтров поиска и тексты срока восстановления; лимиты вложений из настроек | `docs/development/search-ui.md`, `docs/development/my-entries.md`, `docs/development/attachments-ui.md` | `fix(web): уточнить сброс фильтров, сроки восстановления и лимиты вложений` | выполнено |
| **Low-4** | Дополнить фильтр `targetType` в аудите (`category`, `tag`, `settings`) | `docs/development/audit.md`, `docs/admin-guide.md` | `fix(admin): дополнить фильтр типов объектов в журнале аудита` | выполнено |
| **Low-5** | `tags.rename`: не менять slug, если передан только `name`; обработать гонки категорий/тегов | `docs/development/tags.md`, `docs/development/taxonomy.md` | `fix(taxonomy): сохранять slug при переименовании тега и обрабатывать конкурентные изменения` | выполнено |
| **Low-6** | Тайминг user enumeration в логине; проверка токена до Argon2 в reset; очистка/retention аудита логинов | `docs/development/auth.md`, `docs/security/security-baseline.md`, `docs/development/audit.md` | `fix(auth): снизить user enumeration и оптимизировать проверку reset-токена` | выполнено |

---

## 7. Этап P3 — CI, тесты, зависимости

| # | Что делаем | Документация | Коммит | Статус |
|---|---|---|---|---|
| 1 | Регрессионные тесты по всем P0/P1-находкам (XSS поиска, CSRF после рестарта, Redis outage, malformed refresh, outbox recovery, чистый индекс, память загрузок) | `docs/security/vulnerability-management.md`, `docs/development/e2e.md`, `docs/project/status.md` | `test: добавить регрессионные тесты по находкам код-ревью` | выполнено |
| 2 | Убрать дублирующую сборку API/worker в CI, добавить `timeout-minutes` docker job, выровнять Node 20→22 | `docs/operations/docker.md`, `docs/development/infrastructure.md`, `docs/project/status.md` | `ci: устранить дублирующую сборку и выровнять окружение Node` | выполнено |
| 3 | Закрепить версии/теги образов и action’ов, `playwright-core`; зависимость обновлений через Dependabot | `docs/security/vulnerability-management.md`, `docs/operations/docker.md` | `ci: закрепить версии зависимостей и ужесточить supply-chain` | выполнено |
| 4 | Добавить smoke-job `docker compose --profile app up` (миграции, API/worker/web, health, `search:ensure`) | `docs/operations/docker.md`, `docs/project/status.md` | `ci: добавить smoke-проверку полного Docker-стека` | выполнено |
| 5 | Финальная актуализация статуса, changelog, acceptance-отчёта и трекера | `docs/project/status.md`, `docs/CHANGELOG.md`, `docs/reports/MVP-acceptance-report.md`, `docs/reports/code-review-remediation-plan.md` | `docs: актуализировать статус и отчёты после исправлений` | выполнено |

---

## 8. Порядок выполнения

1. **Этап 0** — создать трекер и закоммитить.
2. **P0 строго по одному:** `C-01` → `H-01` → `H-02` → `H-07` → `H-03` → `H-04a` → `H-04b` → `H-05` → `H-06`.
3. **P1:** `M-01` → `M-02` → `M-03` → `M-04` → `M-05` → `M-06a/b` → `M-07` → `M-16` → `M-17` → `M-18`.
4. **P2:** по списку, каждый пункт отдельным коммитом.
5. **P3:** тесты, CI, smoke, финальные доки.
6. После каждого коммита — `git status --short` (чисто), обновлённый чек-лист в трекере, пройденные проверки.
7. Push в `origin/dev` — только по отдельной явной команде; после push проверить новые прогоны GitHub Actions (`CI` и `Security`).

---

## 9. Чек-лист прогресса

- [x] Этап 0: трекер плана создан
- [x] C-01: HTML/XSS в поисковой выдаче
- [x] H-01: CSRF/сессия после перезапуска браузера
- [x] H-02: переподключение Redis
- [x] H-07: безопасные дефолты production
- [x] H-03: антибрутфорс без глобальной блокировки
- [x] H-04a: потоковая загрузка вложений
- [x] H-04b: потоковое сканирование ClamAV
- [x] H-05: автоматическая инициализация поискового индекса
- [x] H-06: восстановление зависших outbox-событий
- [x] M-01: отдельный ключ HMAC для вложений
- [x] M-02: проверка сигнатур аватаров и ограничение `avatarUrl`
- [x] M-03: `X-Captcha-Token` в CORS
- [x] M-04: malformed refresh-cookie → 401
- [x] M-05: logout всегда очищает refresh-cookie
- [x] M-06a: синхронизация просмотров с поиском
- [x] M-06b: `restoreUntil` из настроек в поиске
- [x] M-07: cursor-пагинация поиска
- [x] M-16: валидация пароля/тегов из настроек
- [x] M-17: загрузка и сброс формы в `EntryEditPage`
- [x] M-18: refresh и идемпотентность XHR-загрузки
- [x] M-08: экранирование `ILIKE`-wildcard
- [x] M-09: единая длина slug тегов
- [x] M-10: убрать противоречивый `roomId`
- [x] M-11: `bodyMd` в idempotency hash
- [x] M-12: блокировки переходов статусов записи
- [x] M-13: nginx proxy headers
- [x] M-14: настраиваемый пул PostgreSQL и таймауты
- [x] M-15: retention очередей и DLQ
- [x] Low-1: 404 и главная страница
- [x] Low-2: ремоунт `Topbar`, health-ссылка, URL аватаров
- [x] Low-3: сброс фильтров, сроки, лимиты вложений
- [x] Low-4: фильтр типов в аудите
- [x] Low-5: slug тега и гонки таксономии
- [x] Low-6: user enumeration и reset-токен
- [x] P3-1: регрессионные тесты
- [x] P3-2: CI-окружение и timeout
- [x] P3-3: закрепление версий зависимостей
- [x] P3-4: smoke-проверка Docker Compose
- [x] P3-5: финальные доки и отчёты

---

## 10. Итоги выполнения

- Все находки P0 (9), P1 (11), P2 (`M-08`–`M-15`, `Low-1`–`Low-6`) и задачи P3 (регрессионные тесты, CI-окружение, supply-chain, Docker smoke, финальные отчёты) закрыты отдельными коммитами с обновлением документации и трекера.
- Проверки на 28.12.2026: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm openapi:validate`, `docker compose config --quiet`; `pnpm test` — shared 2, web 237, api 245 passed / 31 skipped (интеграционные файлы без `RUN_*`); `pnpm test:db` — 8; `pnpm test:queues` — 9; `pnpm test:search` — 14; `pnpm test:e2e` — 7/7 passed.
- Push в `origin/dev` не выполнялся: после отдельной явной команды нужно проверить новые прогоны GitHub Actions `CI` (включая job `smoke`) и `Security`.
