# Индекс Elasticsearch и анализаторы

Актуально на **28.12.2026**. Реализована задача `SRCH-01`; синхронизация документов — в [search-sync.md](search-sync.md), автоматическая инициализация на старте и health-check — в `H-05`.

## 1. Имена и шаблон

- шаблон: `authority-entries-template`, pattern `entries_v*`, priority `500`;
- версионированный индекс: `entries_v1`;
- алиас: `entries`.

Версия задаётся константой `ENTRY_INDEX_VERSION` в `entry-index.definition.ts`. Алиас не входит в шаблон, чтобы новая версия индекса не попадала в выдачу до проверки и переключения.

## 2. Анализаторы

- `text_ru_en` — `standard` tokenizer, `lowercase`, русские и английские stop/stemmer-фильтры;
- `code_identifier` — `standard` tokenizer, `word_delimiter_graph` до `lowercase`, `unique`:
  - разделяет `camelCase`, `snake_case`, `kebab-case`;
  - сохраняет исходный идентификатор;
- `path_analyzer` — `path_hierarchy` + `lowercase` для путей файлов;
- `autocomplete` — `standard` + `edge_ngram` 2–20 символов с сохранением оригинала;
- `suggest` — `completion` с `simple` analyzer.

## 3. Маппинг

`dynamic: strict`. Основные поля:

- `id`, `type`, `status`, `roomId`, `authorId`, `categoryId`, `language` — `keyword`;
- `isOfficialTemplate` — `boolean`;
- `title`, `description`, `bodyMd`, `tagsText`, `fileContent` — `text` с `text_ru_en`;
- `title.keyword` — точное совпадение;
- `code` — `text` с `code_identifier`;
- `tags` — `keyword`;
- `fileNames` — `path_analyzer` + текстовый подфилд `fileNames.text`;
- `createdAt`, `updatedAt`, `publishedAt` — `date`;
- `viewsCount` — `integer`;
- `suggest` — `completion`;
- `suggest_ngram` — `text` с `autocomplete`.

Поля `fileNames` и `fileContent` подготовлены для архивов и будут заполняться в `SRCH-02`/`KB-06`.

## 4. Создание и проверка

Из корня репозитория:

```bash
pnpm search:ensure
```

Команда идемпотентно обновляет шаблон, создаёт `entries_v1` при отсутствии и назначает алиас `entries`, если его ещё нет.

`SearchIndexService` также реализует `OnApplicationBootstrap`: API и worker автоматически выполняют `ensureIndex()` при старте, до приёма запросов и запуска фоновой обработки. Повторный/параллельный запуск безопасен: гонки `resource_already_exists_exception` и одновременное создание алиаса обрабатываются идемпотентно. Если в Elasticsearch уже существует concrete-индекс с именем `entries` (например, из-за записи через отсутствующий алиас), старт завершается понятной ошибкой с инструкцией переиндексации/удаления — сервис не стартует с повреждённым алиасом.

`/api/v1/health/ready` проверяет не только cluster health Elasticsearch, но и наличие алиаса `entries`, указывающего на `entries_v1`; при отсутствии алиаса или concrete-конфликте индикатор `elasticsearch` становится `down` (`503`). Ручной `pnpm search:ensure` остаётся для CLI/диагностики.

Модульные тесты `src/search/search-index.service.spec.ts` и `src/health/indicators/elasticsearch.health.spec.ts` проверяют чистое окружение, идемпотентность, гонку создания, concrete-конфликт и health-check. Интеграционные тесты:

```bash
pnpm test:search
```

Тесты проверяют автоматическую инициализацию при старте приложения, шаблон/алиас, русскую и английскую морфологию, `camelCase`/`snake_case`/`kebab-case`, пути файлов, поиск по словам/коду/путям и `edge_ngram`.

## 5. Процедура миграции индекса

1. Изменить маппинг/анализаторы и увеличить `ENTRY_INDEX_VERSION` (например, `v2`).
2. Выполнить `pnpm search:ensure`: шаблон обновится, новый индекс `entries_v2` создастся, алиас останется на старой версии.
3. Заполнить новый индекс через переиндексацию/outbox (`SRCH-02`), проверить количество документов и выборочные запросы.
4. Атомарно переключить алиас `entries` на `entries_v2` через Elasticsearch `_aliases`.
5. Оставить старый индекс для отката, затем удалить после стабилизации.

Откат — переключить алиас обратно на предыдущий индекс.

## 6. Ограничения

- синхронизация документов реализована в `SRCH-02` и описана отдельно;
- поисковый API и UI — `SRCH-03`–`SRCH-05`;
- поля архивов пока не заполняются;
- `dynamic: strict` требует явного обновления маппинга при добавлении новых полей;
- анализатор `text_ru_en` использует оба stemmer-фильтра и может давать дополнительные основы для смешанного текста.
