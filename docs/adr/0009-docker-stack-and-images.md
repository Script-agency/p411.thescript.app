# ADR-0009: Docker-образы и полный Compose-профиль

- **Статус:** принято
- **Дата:** 23.12.2026
- **Обновлено:** 28.12.2026 — образы и actions закреплены версиями/digest/SHA, CI использует Node.js 22, добавлены job `docker` с `timeout-minutes: 45` и job `smoke` полного Compose-стека (`P3-2`–`P3-4`)
- **Связанные документы:** [Docker-развёртывание](../operations/docker.md), [Архитектурный обзор](../architecture/overview.md), [Рекомендации CI](../project/status.md)

## Контекст

После `INF-02` в Docker поднималась только инфраструктура, а API, worker и SPA запускались на хосте. Для stage и воспроизводимого развёртывания нужны образы приложений, отдельный шаг миграций и единая точка входа через reverse proxy.

## Решение

- Добавить multi-stage `docker/api.Dockerfile` для API и worker.
- Добавить multi-stage `docker/web.Dockerfile` со сборкой Vite и Nginx.
- Добавить сервисы `migrate`, `api`, `worker`, `web` в `docker-compose.yml` под профилем `app`, не меняя поведение базового `docker compose up -d` для инфраструктуры.
- Запускать миграции отдельным одноразовым сервисом до старта API и worker.
- Использовать Nginx для SPA и proxy `/api/` на API.
- Передавать `VITE_API_URL=/api/v1`, чтобы браузер обращался к API через тот же origin.
- В Nginx сохранять входящие `X-Forwarded-Proto` и `X-Request-Id` (fallback на `$scheme`/`$request_id`), чтобы за Caddy/TLS API видел HTTPS-origin и исходный request id (`M-13`).
- Собирать образы в CI и публиковать их в GHCR на push в `main`/`dev`.
- Stage-деплой оставить отдельным шагом, так как площадка и доступы ещё не определены.

## Последствия

Положительные:

- полный стек можно поднять одной командой `pnpm stack:up`;
- API, worker, SPA и миграции собираются воспроизводимо;
- CI проверяет сборку образов;
- образы публикуются в registry для будущего stage.

Ограничения:

- runtime-образ API/worker с 27.12.2026 собирается только с production-зависимостями (`prod-deps` stage) на `alpine:3.22.8` (digest-пин) + `nodejs` без npm/corepack; build на `node:22.24.0-alpine`; web — на `nginx:1.30.9-alpine` (digest-пин) с `apk upgrade`; первоначально runtime-образ API копировал dev-зависимости из build stage; образ API/worker собирается один раз с двумя тегами;
- stage-стенд и HTTPS ещё не настроены;
- для публикации образов нужны права package write в GitHub;
- локальный `docker compose --profile app up` занимает порты 3000 и 8080/8088.

## Рассмотренные альтернативы

- **Отдельный `apps/worker` и отдельный Dockerfile.** Пока отклонено: worker использует тот же код, конфигурацию и зависимости, что и API; достаточно другой команды запуска.
- **Полный стек в базовом `docker compose up`.** Отклонено, чтобы сохранить быстрый запуск только инфраструктуры и не ломать локальный `pnpm dev`.
- **Только CI-сборка без Compose.** Не даёт воспроизводимого локального full-stack сценария; закрыто добавлением job `smoke` с `docker compose --profile app up` (`P3-4`).
