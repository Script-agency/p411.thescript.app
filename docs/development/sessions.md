# Вход и сессии

Актуально на **28.12.2026**. Реализована backend- и frontend-часть задачи `ACC-02`; сессия сохраняется после перезапуска браузера при CSRF-проверке (`H-01`).

## 1. Endpoints

| Метод | Путь | Назначение |
| --- | --- | --- |
| `POST` | `/api/v1/auth/login` | Проверка пароля, выдача access/refresh-токенов |
| `POST` | `/api/v1/auth/refresh` | Ротация refresh-токена и выдача нового access-токена |
| `POST` | `/api/v1/auth/logout` | Отзыв текущей сессии |
| `POST` | `/api/v1/auth/logout-all` | Отзыв всех сессий пользователя |
| `GET` | `/api/v1/me` | Текущий пользователь по Bearer-токену |

В OpenAPI операции `login`, `refresh`, `logout`, `logout-all` и `GET /me` имеют статус `implemented`.

## 2. Access-токен

- JWT подписывается секретом `JWT_ACCESS_SECRET`;
- время жизни — `JWT_ACCESS_TTL_SECONDS`, по умолчанию 900 секунд;
- claims: `sub` — id пользователя, `sid` — id refresh-сессии;
- передаётся в `Authorization: Bearer <token>`;
- не хранится в `localStorage`: SPA держит его в памяти.

`JwtAuthGuard` на каждом защищённом запросе:

1. проверяет подпись и срок JWT;
2. находит сессию по `sid` и пользователю;
3. отклоняет запрос, если сессия отозвана или истекла;
4. проверяет `users.status = active` и наличие `email_verified_at`;
5. возвращает `401` для недействительного токена/сессии и `403` для заблокированного или неподтверждённого пользователя.

## 3. Refresh-токен и сессия

Refresh-токен — непрозрачная строка `sessionId.secret`:

- `sessionId` — UUID строки `refresh_sessions`;
- `secret` — 32 случайных байта в base64url;
- в БД хранится только SHA-256-хеш секрета;
- cookie `refresh_token` имеет `HttpOnly`, `Secure` (по `COOKIE_SECURE`), `SameSite=Lax`, path `/api/v1/auth`;
- cookie `csrf_token` доступна JavaScript, `SameSite=Lax`, `Secure` (по `COOKIE_SECURE`), path `/` и имеет `Max-Age` 30 дней — как и refresh-cookie по умолчанию, поэтому переживает перезапуск браузера;
- в `refresh_sessions` сохраняются `user_agent` и `ip` как информативные метаданные.

Для modify-запросов с refresh-cookie (`refresh`, `logout`, `logout-all`) требуется CSRF-заголовок. `login` не требует CSRF, пока у клиента нет refresh-cookie; если cookie уже есть, CSRF-защита применяется ко всем небезопасным методам автоматически. При отсутствии или несовпадении CSRF-токена API возвращает `403 CSRF_TOKEN_INVALID` и выдаёт новую читаемую cookie `csrf_token`; SPA повторяет refresh один раз с новым токеном. Если refresh-токен недействителен, просрочен, отозван, имеет некорректный формат (`sessionId` не UUID) или аккаунт заблокирован/не подтверждён, API возвращает `401 INVALID_REFRESH_TOKEN` и очищает refresh-cookie; некорректный формат не приводит к `500` (`M-04`).

## 4. Ротация и reuse detection

При `POST /auth/refresh`:

1. сессия блокируется на время транзакции (`FOR UPDATE`);
2. проверяется срок и `revoked_at`;
3. хеш представленного секрета сравнивается с текущим хешем сессии;
4. при совпадении создаётся новый секрет, хеш и срок обновляются в той же строке;
5. при несовпадении активной сессии считается, что используется старый токен:
   - все активные сессии пользователя отзываются;
   - факт фиксируется в логах без значений токенов;
   - возвращается `401 REFRESH_TOKEN_REUSED`.

После reuse-detection старые access-токены перестают работать, потому что guard проверяет `revoked_at` сессии.

## 5. Logout и logout-all

- `logout` отзывает текущую сессию и очищает refresh-cookie;
- `logout-all` отзывает все активные сессии пользователя и очищает cookie;
- access-токен сразу перестаёт проходить guard, не дожидаясь истечения 15 минут;
- успешный сброс пароля также отзывает все сессии (см. [восстановление пароля](password-reset.md)).

## 6. Frontend

- `AuthProvider` при загрузке страницы выполняет silent refresh по cookie;
- если после перезапуска браузера refresh-cookie сохранилась, а CSRF-cookie отсутствует, `refreshSession` получает `403 CSRF_TOKEN_INVALID` с новой CSRF-cookie и автоматически повторяет запрос один раз;
- при недействительном refresh-токене refresh не повторяется, access-токен очищается, а сервер удаляет refresh-cookie;
- access-токен хранится в памяти;
- `apiRequest` автоматически повторяет запрос после `401` один раз, предварительно обновив access-токен;
- формы входа и выхода добавлены в SPA;
- отображаются кнопки «Выйти» и «Выйти везде»;
- `/me` показывает профиль, полученный по защищённому запросу;
- `X-CSRF-Token` читается из cookie и добавляется к небезопасным запросам.

## 7. Конфигурация

```env
JWT_ACCESS_SECRET=...
JWT_ACCESS_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=30
COOKIE_SECURE=true
TRUST_PROXY=true
```

`JWT_ACCESS_SECRET` должен быть не короче 32 символов; на stage используется отдельный секрет.

## 8. Тесты

`apps/api/test/sessions.e2e-spec.ts` проверяет:

- login и `GET /me`;
- срок жизни access-токена;
- атрибуты refresh-cookie и метаданные сессии;
- отказ при неверном пароле и неподтверждённом email;
- CSRF-защиту refresh, перевыдачу CSRF-cookie и успешный повтор после «перезапуска браузера» (refresh-cookie без CSRF-cookie);
- `Max-Age` CSRF-cookie и очистку refresh-cookie при недействительном refresh-токене, включая malformed cookie (`M-04`);
- ротацию refresh и reuse detection с отзывом всех сессий;
- logout и logout-all;
- немедленный отказ после блокировки пользователя.

## 9. Ограничения

- login rate limiting и антибрутфорс остаются на `SEC-02`;
- список активных сессий пока доступен только в БД, UI для него не реализован;
- очистка просроченных строк `refresh_sessions` пока не автоматизирована;
- access-токен хранится только в памяти вкладки; после перезагрузки или перезапуска браузера сессия восстанавливается через refresh-cookie и persistent CSRF-cookie.
