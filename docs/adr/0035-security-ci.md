# ADR-0035: Security-проверки в CI

- **Статус:** принято
- **Дата:** 24.12.2026
- **Обновлено:** 28.12.2026 — actions закреплены на commit SHA, образы — на версии/digest, `playwright-core@1.66.1`, CI/Docker используют Node.js 22, добавлена job `smoke` (`P3-2`–`P3-4`)
- **Связанные документы:** [Проверки безопасности](../security/vulnerability-management.md), [Security baseline](../security/security-baseline.md), [SEC-05](../issues.md)

## Контекст

Нужно реализовать `SEC-05`: SAST, аудит зависимостей, поиск секретов, DAST baseline, сканирование Docker-образов и прикладные тесты SQLi/XSS/CSRF/IDOR с блокировкой high/critical находок.

## Решение

- Использовать Semgrep для SAST и сохранять SARIF-артефакт.
- Использовать `pnpm audit --audit-level=high` и Dependabot.
- Использовать TruffleHog с `--only-verified --fail`.
- Добавить Trivy-сканирование API, worker и web в CI после сборки; high/critical исправимые находки блокируют job.
- Добавить OWASP ZAP baseline job, запускаемый по `STAGE_URL` или вручную.
- Сохранять отчёты всех сканирований артефактами.
- Описать сроки реакции и процесс исключений.

## Последствия

Положительные:

- security-проверки воспроизводимы и видны в CI;
- high/critical находки блокируют сборку;
- прикладные SQLi/CSRF-тесты дополняют статические проверки;
- DAST готов к включению сразу после появления stage.

Ограничения:

- внешний stage пока не настроен;
- DAST требует настроить `STAGE_URL`;
- GitHub native secret scanning и branch protection требуют ручной настройки репозитория.
