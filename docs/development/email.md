# Email-сервис и транзакционные шаблоны (NTF-01)

Актуально на **26.12.2026**. Реализована задача `NTF-01`: транзакционные письма отправляются через абстракцию провайдера и BullMQ-очередь, имеют русскоязычные шаблоны, журнал доставки и защиту токенов. Логика подтверждения email и сброса пароля по-прежнему принадлежит `ACC-01`/`ACC-03`/`ACC-08`.

## 1. Компоненты

| Компонент | Где находится | Назначение |
| --- | --- | --- |
| `MailService` | `apps/api/src/mail/mail.service.ts` | API-точка входа: создаёт запись журнала, шифрует токен и ставит задачу в очередь |
| `MailDeliveryModule` | `apps/api/src/mail/mail-delivery.module.ts` | Общие сервисы для API и worker: журнал, шифрование, провайдер |
| `MailDeliveryLogService` | `apps/api/src/mail/mail-delivery-log.service.ts` | Чтение и обновление `mail_deliveries` |
| `MailTokenCipher` | `apps/api/src/mail/mail-token.cipher.ts` | AES-256-GCM-шифрование токенов в задаче очереди |
| `MAIL_PROVIDER` / `SmtpMailProvider` | `apps/api/src/mail/mail.provider.ts`, `smtp-mail.provider.ts` | Абстракция провайдера и SMTP-реализация на Nodemailer |
| Шаблоны и ссылки | `apps/api/src/mail/mail.templates.ts`, `mail-links.ts` | Русские HTML/text-шаблоны и построение HTTPS-ссылок |
| Редакция ошибок | `apps/api/src/mail/mail-redaction.ts` | Удаление токенов, ссылок и паролей из логов и `last_error` |
| `QueueProducerService.enqueueMailJob` | `apps/api/src/queue/queue-producer.service.ts` | Постановка задачи `mail.send` с `jobId = deliveryId` |
| `MailProcessor` | `apps/api/src/worker/mail.processor.ts` | Worker-обработчик: расшифровка, рендер, отправка, обновление журнала |
| `DeadLetterService` | `apps/api/src/worker/dead-letter.service.ts` | Перенос окончательно неуспешных писем в DLQ |
| `QueueMetricsService` | `apps/api/src/worker/queue-metrics.service.ts` | Метрики системной, mail- и DLQ-очередей |
| Таблица `mail_deliveries` | `apps/api/src/database/schema.ts`, миграция `0006` | Журнал доставки без токенов и тел писем |

## 2. Поток отправки

1. `AuthService` (или будущий код комнат) вызывает `MailService.sendVerificationEmail`, `sendPasswordResetEmail` или `sendRoomInvitationEmail` с уже сгенерированным одноразовым токеном.
2. `MailService` создаёт запись `mail_deliveries` со статусом `queued` и `attempts = 0`.
3. Токен шифруется `MailTokenCipher`; открытый токен не попадает в payload задачи.
4. Задача `mail.send` ставится в очередь `authority-mail` с `jobId = deliveryId`.
5. Worker:
   - фиксирует попытку в журнале (`attempts`, `last_attempt_at`);
   - расшифровывает токен;
   - строит ссылку от первого origin из `WEB_ORIGIN`;
   - рендерит русский HTML/text-шаблон;
   - вызывает `MailProvider.send`;
   - при успехе ставит `sent`, `sent_at`, `provider_message_id`;
   - при ошибке ставит `retrying` (если попытки остались) или `failed` (последняя попытка), сохраняя только безопасный `last_error`, и пробрасывает безопасную ошибку.
6. После последней неуспешной попытки BullMQ вызывает `@OnWorkerEvent('failed')`; `DeadLetterService` переносит задачу в `authority-dead-letter`.
7. Если поставить задачу в очередь не удалось, `MailService` помечает запись `failed` и пробрасывает безопасную ошибку. `AuthService` ловит её и не откатывает регистрацию или запрос сброса (`ACC-08`).

Отправка является **at-least-once**: при падении worker между успешной SMTP-отправкой и обновлением журнала письмо может быть отправлено повторно. Это осознанный компромисс без провайдерской идемпотентности.

## 3. Очередь и повторы

| Параметр | Значение |
| --- | --- |
| Очередь | `authority-mail` (`authority-test-mail` при `NODE_ENV=test`) |
| Задача | `mail.send` |
| Job id | `deliveryId` — повторная постановка не создаёт дубликат задания |
| Попытки | 5 |
| Backoff | экспоненциальный, от 5000 мс |
| Успешные задачи | хранятся 7 дней, не более 1000 |
| Неуспешные задачи | не удаляются автоматически |
| DLQ | общая `authority-dead-letter`; в `originalQueue` указывается `authority-mail` |

Payload задачи содержит только: `deliveryId`, `type`, `to`, `displayName`, `tokenCiphertext` и опциональные `roomName`/`inviterName`. Токен в открытом виде, пароль, HTML и текст письма в payload отсутствуют.

`QueueMetricsService` дополнительно снимает `mailQueue`, `mailCounts` и `mailOldestWaitingAgeMs`. Очередь зарегистрирована в `QueueModule` (API, producer) и `WorkerModule` (worker, processor).

## 4. Журнал доставки

Таблица `mail_deliveries` (миграция `0006_jazzy_gorilla_man.sql`):

| Поле | Назначение |
| --- | --- |
| `id` | UUID записи; одновременно `jobId` задачи |
| `type` | `email_verification`, `password_reset`, `room_invitation` |
| `recipient` | Email получателя (до 320 символов) |
| `status` | `queued`, `retrying`, `sent`, `failed` |
| `attempts` | Число фактически начатых попыток |
| `last_error` | Безопасное описание последней ошибки (токены/ссылки/пароли удалены) |
| `provider_message_id` | Идентификатор письма у провайдера, если вернулся |
| `created_at`, `updated_at` | Время создания и последнего изменения |
| `last_attempt_at` | Время последней попытки |
| `sent_at` | Время успешной отправки |

Правила:

- токены, ссылки, тела писем и пароли в журнал не пишутся;
- при первой ошибке с оставшимися попытками статус становится `retrying`; при последней — `failed`;
- после успешного повтора статус становится `sent`, но `last_error` может сохранить описание предыдущей временной ошибки как историю;
- при ошибке постановки в очередь запись сразу получает `failed` с `attempts = 0`;
- индексы: `(status, created_at)`, `recipient`, `type`;
- административного API/UI для просмотра журнала в `NTF-01` нет; записи доступны через SQL/операционный мониторинг. Автоматическая очистка старых записей пока не реализована.

## 5. Защита токенов

- В БД токены подтверждения и сброса по-прежнему хранятся только как SHA-256-хеши (`ACC-01`, `ACC-03`).
- В очереди токен хранится только в зашифрованном виде: `MailTokenCipher` использует AES-256-GCM со случайным 12-байтовым IV и аутентификационным тегом; версия формата входит в AAD.
- Ключ получается через HKDF-SHA256 из `MAIL_TOKEN_ENCRYPTION_KEY` (если задан, минимум 32 символа) или из `JWT_ACCESS_SECRET` с доменным разделением.
- В `mail_deliveries` и application-логах токенов, ссылок и паролей нет.
- Ошибки провайдера, очереди и worker санитизируются: известные секреты, URL с `token=...`, `Bearer`, `password=...` заменяются на `[REDACTED]`/`[REDACTED_URL]` до записи в `last_error`, `failedReason`, DLQ и логи.
- DLQ хранит payload задачи (с зашифрованным токеном) и санитизированный `failedReason`; при разборе DLQ токен расшифровывается только кодом worker, а не человеком.
- Ротация `MAIL_TOKEN_ENCRYPTION_KEY`/`JWT_ACCESS_SECRET` делает ранее поставленные в очередь задачи нерасшифровываемыми; такие задачи попадут в DLQ и должны быть переотправлены после ротации.

## 6. Шаблоны и ссылки

| Тип | Тема | Ссылка |
| --- | --- | --- |
| `email_verification` | «Подтвердите email — Authority» | `/verify-email?token=...` |
| `password_reset` | «Сброс пароля — Authority» | `/reset-password?token=...` |
| `room_invitation` | «Приглашение в комнату «…» — Authority» | `/rooms/invite?token=...` |

- HTML-письма используют табличную вёрстку, inline-стили, ширину до 600 px, preheader, CTA-кнопку, fallback-URL и текстовую альтернативу; внешние картинки и CSS не используются.
- Пользовательские значения (`displayName`, `roomName`, `inviterName`) очищаются от управляющих символов и экранируются в HTML.
- Ссылка строится от первого origin из `WEB_ORIGIN`; HTTPS обязателен. Исключение — `localhost`, `127.0.0.1` и `::1` для локальной разработки и Docker.
- В `NODE_ENV=production` не-local `http://` origin в `WEB_ORIGIN` отклоняется валидацией окружения.
- `room_invitation` и `MailService.sendRoomInvitationEmail` готовы к этапу 2; публичного endpoint/вызова пока нет.

## 7. SMTP и локальная разработка

- Провайдер по умолчанию — SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`).
- Опциональная аутентификация: `SMTP_USER` и `SMTP_PASSWORD`; задавать нужно парой, иначе конфигурация отклоняется.
- `MAIL_TOKEN_ENCRYPTION_KEY` — опциональный отдельный ключ шифрования токенов.
- В Docker Compose проброшены `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_TOKEN_ENCRYPTION_KEY`; локально письма по-прежнему принимает Mailpit (`SMTP localhost:1025`, UI `http://localhost:8025`).
- Для фактической отправки в dev должен быть запущен worker (`pnpm worker:dev`): API только ставит задачу.
- В тестах `MailService` подменяется, а SMTP-провайдер очереди — `fakeProvider`; CI не зависит от Mailpit.
- Рекомендации по SPF/DKIM/DMARC и production-SMTP: [Доставляемость писем](../operations/email-deliverability.md).

## 8. Поведение при сбоях (`ACC-08`)

- Ошибка постановки письма в очередь или ошибка SMTP не откатывает создание пользователя/токена и не меняет ответ `POST /auth/register` или `POST /auth/password/forgot`.
- Письмо остаётся в очереди/журнале; при временной недоступности SMTP задача повторяется, после исчерпания попыток попадает в DLQ.
- Пользователь может запросить повторную отправку; старый токен при этом инвалидируется существующей логикой `resend`.
- `apps/api/test/auth.e2e-spec.ts` проверяет, что при ошибке `sendVerificationEmail` регистрация возвращает `201`, пользователь и токен созданы; `MailService` покрыт тестами на ошибку постановки в очередь.

## 9. Тесты

- `src/mail/mail.templates.spec.ts` — три русскоязычных шаблона, HTML/text, экранирование, CTA и fallback-ссылка;
- `src/mail/mail-links.spec.ts` — HTTPS-ссылки, localhost-исключение, отклонение небезопасного origin;
- `src/mail/mail-token.cipher.spec.ts` — round-trip, случайный IV, tamper, отсутствие открытого токена;
- `src/mail/mail-redaction.spec.ts` — удаление URL с токеном, query-параметров, Bearer и паролей;
- `src/mail/mail.service.spec.ts` — создание журнала, шифрование, enqueue с `jobId`, ошибки постановки;
- `src/worker/mail.processor.spec.ts` — успех, retry, финальная ошибка, DLQ-обработчик, malformed payload;
- `test/mail-queue.integration-spec.ts` — реальный BullMQ/Redis + worker: успешная отправка, retry, финальный failed + DLQ, дедупликация по `deliveryId`, отсутствие raw token в задаче/БД/DLQ;
- `test/queues.integration-spec.ts` — метрики mail-очереди, существующие system/DLQ-сценарии;
- `test/auth.e2e-spec.ts` — `ACC-08`: регистрация без отката при ошибке письма;
- `test/migrations.integration-spec.ts` — таблица `mail_deliveries`, индексы и значения по умолчанию;
- `src/config/env.schema.spec.ts` — SMTP-пара, HTTPS-origin в production, опциональный ключ.

## 10. Ограничения

- Провайдер пока только SMTP; вебхуки доставки/жалоб и bounce-обработка не подключены.
- Административного API/UI журнала доставки и ручной переотправки из DLQ нет.
- Постоянные SMTP-ошибки (5xx) также проходят общий retry-цикл; классификация permanent/temporary не реализована.
- Автоматической очистки старых записей `mail_deliveries` нет.
- Гарантия доставки — at-least-once; возможны дубли при сбое worker после отправки.
- Письма-приглашения в комнаты пока не вызываются, так как комнаты появятся на этапе 2.
