# ADR-0010: Security-заголовки, CSP, CSRF и HTTPS-профиль

- **Статус:** принято
- **Дата:** 23.12.2026
- **Связанные документы:** [Security baseline](../security/security-baseline.md), [Docker-развёртывание](../operations/docker.md), [Соглашения API](../development/api-conventions.md)

## Контекст

Нужен базовый security-контур до появления аутентификации: строгие браузерные заголовки, CSP без небезопасных скриптов, CORS allowlist, ограничение тела запроса, CSRF-защита для будущих cookie-сессий и HTTPS-терминация на stage.

## Решение

- Использовать **Helmet** для security-заголовков API.
- CSP API: `script-src 'self'`, `script-src-attr 'none'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`; `style-src` допускает `'unsafe-inline'` только для Swagger UI.
- Отключить `X-Powered-By`.
- Добавить `Permissions-Policy`, `Referrer-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, HSTS.
- В Nginx для SPA задать отдельную строгую CSP без `unsafe-inline`/`unsafe-eval` для скриптов.
- Ограничить CORS конфигурируемым allowlist и явным списком методов/заголовков.
- Ограничить JSON/form body до 1 MB.
- Реализовать double-submit CSRF:
  - cookie `csrf_token` доступна JavaScript, `SameSite=Lax`, `Secure` из конфигурации;
  - заголовок `X-CSRF-Token` обязателен для небезопасных методов при наличии refresh-cookie;
  - для refresh-cookie подготовить `HttpOnly`, `Secure`, `SameSite=Lax`, path `/api/v1/auth`.
- Добавить Caddy-профиль `stage` для автоматического HTTPS, HTTP→HTTPS редиректа и TLS 1.2+.
- Проверять заголовки и CSRF e2e-тестами.

## Последствия

Положительные:

- приложение защищено от типовых browser-атак на уровне заголовков;
- CSP не разрешает inline/eval для скриптов;
- будущие cookie-сессии получат CSRF-защиту и безопасные атрибуты;
- TLS-конфигурация готова к stage.

Ограничения:

- аутентификация и реальная refresh-cookie появятся в `ACC-02`;
- CSRF-проверка активируется только при наличии refresh-cookie;
- Swagger UI использует `'unsafe-inline'` для стилей, но не для скриптов;
- внешний stage-деплой и проверка ZAP/securityheaders на реальном домене ещё не выполнены;
- rate limiting и WAF относятся к последующим задачам.

## Рассмотренные альтернативы

- **CSP с nonce для Swagger UI.** Отложено: текущий Swagger UI не требует inline-скриптов, а inline-стили допустимы.
- **Отключить Swagger UI в production.** Отклонено: документация нужна на stage.
- **`csurf` как готовая библиотека.** Отклонено: пакет устарел; double-submit реализован явно.
- **Только Nginx-заголовки без Helmet.** Отклонено: API используется и напрямую, и через разные reverse proxy.
