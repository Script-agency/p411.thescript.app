# Фоновая обработка задач (BullMQ)

Актуально на **28.12.2026**. Инфраструктура фоновых задач реализована в `INF-05`; email-очередь добавлена в `NTF-01`, асинхронное сканирование вложений — в `SEC-03`, потоковое сканирование без буферизации — в `H-04b`.

## 1. Компоненты

| Компонент | Где находится | Назначение |
| --- | --- | --- |
| `QueueModule` | `apps/api/src/queue` | Подключение BullMQ и producer-сервис для API |
| `QueueProducerService` | `apps/api/src/queue` | Постановка системных и mail-задач в очередь |
| `WorkerModule` | `apps/api/src/worker` | Отдельный Nest application context для обработчиков |
| `SystemJobsProcessor` | `apps/api/src/worker` | Обработчик системных задач и сканирования вложений |
| `MailProcessor` | `apps/api/src/worker` | Обработчик отправки писем (`mail.send`) |
| `DeadLetterService` | `apps/api/src/worker` | Перенос окончательно упавших задач в DLQ |
| `DeadLetterMaintenanceService` | `apps/api/src/worker` | Очистка ожидающих DLQ-задач старше 30 дней (`M-15`) |
| `ExpiredEntriesCleanupService` | `apps/api/src/worker` | Окончательная очистка записей после окна восстановления (`KB-07`) |
| `LoginAuditCleanupService` | `apps/api/src/worker` | Удаление событий входов старше 365 дней (`Low-6`) |
| `QueueMetricsService` | `apps/api/src/worker` | Снимки размеров очередей и возраста ожидания |
| `worker.ts` | `apps/api/src/worker.ts` | Точка входа отдельного процесса worker |

API и worker используют один Redis, но запускаются разными процессами. API ставит задачи, worker обрабатывает. Для писем API только создаёт запись журнала и задачу; SMTP-отправка выполняется worker-ом.

## 2. Очереди

| Очередь | Назначение |
| --- | --- |
| `authority-system` | Системные задачи инфраструктуры и сканирование вложений |
| `authority-mail` | Транзакционные письма |
| `authority-dead-letter` | Недоставленные задачи после исчерпания попыток |

В тестовом окружении (`NODE_ENV=test`) используются изолированные очереди `authority-test-system`, `authority-test-mail` и `authority-test-dead-letter`, чтобы тесты не затрагивали задачи локального worker.

### 2.1. Системные задачи

| Задача | Payload | Результат |
| --- | --- | --- |
| `system.echo` | `{ message: string, correlationId?: string }` | `{ message, processedAt }` |
| `attachment.scan` | `{ attachmentId: string, storageKey: string, correlationId?: string }` | `{ attachmentId, scanStatus }` |

`system.echo` — диагностическая задача для проверки работоспособности очереди. `attachment.scan` запускает ClamAV-проверку вложения; подробнее — в [Безопасной загрузке вложений](../security/file-uploads.md).

`SystemJobsProcessor` обрабатывает не более 2 задач одновременно. Для `attachment.scan` тело объекта из S3 (`Readable`) передаётся потоково в `ClamAvService.scanStream`: кадры `zINSTREAM` отправляются с учётом `drain`/backpressure, без `streamToBuffer` и без буферизации 100 МБ в памяти worker-а (`H-04b`).

### 2.2. Mail-задачи

| Задача | Payload | Результат |
| --- | --- | --- |
| `mail.send` | `{ deliveryId, type, to, displayName, tokenCiphertext, roomName?, inviterName? }` | `{ deliveryId, status: 'sent', providerMessageId }` |

- `jobId` равен `deliveryId` из таблицы `mail_deliveries`.
- Токен в payload зашифрован; открытый токен, пароль, HTML и текст письма в очередь не попадают.
- Задача может завершиться ошибкой и повториться; журнал доставки обновляется в `mail_deliveries`.
- Подробнее — в [Email-сервисе и шаблонах](email.md).

## 3. Повторы и DLQ

### 3.1. Системные задачи

- 5 попыток;
- экспоненциальная задержка от 1000 мс;
- успешные задачи хранятся до 24 часов, но не более 1000 штук;
- упавшие задачи хранятся 7 дней, но не более 1000 штук (`M-15`).

### 3.2. Mail-задачи

- 5 попыток;
- экспоненциальная задержка от 5000 мс;
- успешные задачи хранятся 7 дней, но не более 1000 штук;
- упавшие задачи хранятся 7 дней, но не более 1000 штук (`M-15`);
- временная ошибка SMTP переводит запись журнала в `retrying`, последняя — в `failed`.

После последней неуспешной попытки `DeadLetterService` создаёт задачу в `authority-dead-letter` с данными:

- исходная очередь;
- исходный job id;
- имя задачи;
- payload;
- причина ошибки;
- число попыток;
- время ошибки.

Повторное событие `failed` не создаёт дубликат DLQ-задачи: job id DLQ детерминирован. Для mail-задач причина ошибки и payload не содержат открытых токенов: токен зашифрован, а ошибка санитизирована.

DLQ-задачи ограничены retention-политикой (30 дней / до 5000 completed/failed), а `DeadLetterMaintenanceService` worker-а раз в час удаляет ожидающие DLQ-задачи старше 30 дней (при старте worker также выполняет очистку). В метрику очередей добавлен возраст самой старой DLQ-задачи (`deadLetterOldestAgeMs`) (`M-15`).

## 4. Идемпотентность

- Producer может передать `jobId` в `QueueProducerService.enqueueSystemJob`.
- `enqueueMailJob` всегда использует `jobId = deliveryId`.
- BullMQ не создаёт вторую задачу с тем же `jobId`, пока первая существует.
- Для фоновых операций, которые меняют данные, обработчик также должен быть идемпотентным: проверять статус сущности или использовать уникальный ключ операции.
- Для писем доставка является at-least-once: при падении worker после SMTP-отправки возможен повтор; провайдерская идемпотентность не используется.

## 5. Worker-процесс

Запуск в development:

```bash
pnpm worker:dev
```

Запуск собранного worker:

```bash
pnpm worker:start
```

API и SPA запускаются отдельно:

```bash
pnpm dev
```

Worker не поднимает HTTP-сервер. Он создаёт Nest application context, подключается к BullMQ и обрабатывает зарегистрированные очереди: системные задачи, сканирование вложений и отправку писем; также работают периодические задачи `SearchOutboxProcessor`, `DeadLetterMaintenanceService`, `ExpiredEntriesCleanupService` и `LoginAuditCleanupService`. Без запущенного worker письма остаются в очереди, а сканирование вложений не завершается.

При остановке процесса Nest закрывает worker, очереди и Redis-соединения. Задачи, находящиеся в Redis, сохраняются и обрабатываются после повторного запуска.

## 6. Логи и метрики

- В логах задач есть `queue`, `jobId`, `jobName`, `attemptsMade`, `durationMs` и `correlationId` из payload.
- Для mail-задач логируются `deliveryId`, `type`, число попыток и санитизированная ошибка; токены, ссылки и тела писем не логируются.
- `QueueMetricsService` раз в 60 секунд пишет снимок: количества waiting/active/delayed/completed/failed для системной и mail-очередей, возраст самой старой ожидающей задачи, размер DLQ, его счётчики и `deadLetterOldestAgeMs` (`M-15`).
- `getSnapshot()` можно использовать для будущего admin-мониторинга и Prometheus-экспорта.
- Bull Board пока не подключён: его публикация должна быть закрыта административной авторизацией.

## 7. Добавление новой очереди

1. Добавить имя очереди и job names в `queue.constants.ts`.
2. Зарегистрировать очередь через `BullModule.registerQueue` в нужном модуле.
3. Добавить producer-сервис с типизированным payload.
4. Добавить processor, наследующий `WorkerHost`, и зарегистрировать его в `WorkerModule`.
5. В processor обработать финальную ошибку через `DeadLetterService` или общий обработчик.
6. Обеспечить идемпотентность обработчика.
7. Добавить тесты успеха, ретрая и DLQ.
8. Описать новые job names и payload в документации.

## 8. Проверка

```bash
pnpm test:queues
```

Unit-тесты `src/files/clamav.service.spec.ts` и `src/worker/system-jobs.processor.spec.ts` дополнительно проверяют потоковую передачу S3 → ClamAV, `zINSTREAM`-кадрирование, backpressure на медленном сокете и отсутствие `scanBuffer` в processor. `src/worker/dead-letter-maintenance.service.spec.ts` проверяет retention failed/DLQ-задач и удаление только просроченных DLQ-задач (`M-15`), `src/worker/login-audit-cleanup.service.spec.ts` — удаление событий входов старше 365 дней (`Low-6`).

Интеграционные тесты проверяют:

- успешную обработку системной задачи;
- ретрай и перенос в DLQ после исчерпания попыток;
- дедупликацию по `jobId`;
- сбор метрик, включая mail-очередь;
- сохранение задачи после остановки и повторного запуска worker;
- отправку письма, retry после временной ошибки SMTP и финальный переход в DLQ;
- отсутствие открытого токена в задаче, БД, логах и DLQ.

Тесты используют отдельное пространство имён очередей, очищают его после завершения и запускаются без параллельного выполнения файлов.

## 9. Известные ограничения

- Bull Board не подключён.
- Метрики пишутся в логи; endpoint для Prometheus появится позже.
- При недоступности Redis API и worker не смогут работать с очередями, но health API остаётся доступным.
- Outbox-синхронизация поиска выполняется polling-процессором worker-а, а не BullMQ-очередью.
- Автоматической переотправки из DLQ и административного UI очередей нет.
