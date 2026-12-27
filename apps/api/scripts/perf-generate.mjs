#!/usr/bin/env node
/**
 * PERF-01 dataset generator.
 *
 * Creates a dedicated author, up to 100 000 published entries with tags,
 * bulk-indexes them into Elasticsearch (same document shape as
 * SearchIndexerService), and writes a manifest for load-test scripts:
 *   .tools/perf/seed.json
 *
 * Usage (from apps/api workspace):
 *   pnpm --filter @authority/api perf:generate
 *   PERF_ENTRIES=100000 pnpm --filter @authority/api perf:generate
 *   node scripts/perf-generate.mjs --entries 100000
 *
 * Requires PostgreSQL and Elasticsearch from `pnpm infra:up`; run
 * `pnpm search:ensure` once before the first generation.
 * Re-running recreates only the dedicated perf author's entries/tags/docs.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { hash } from '@node-rs/argon2';
import { Client as ElasticClient } from '@elastic/elasticsearch';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const { Client: PgClient } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');

loadEnv({ path: resolve(repoRoot, '.env'), quiet: true });

const PERF_AUTHOR_EMAIL = 'perf-author@authority.local';
const PERF_USER_EMAIL = 'perf-load@example.com';
const PERF_USER_PASSWORD = 'PerfLoadPass123!';
const PERF_TAG_PREFIX = 'perf-';
const ENTRY_BATCH_SIZE = 500;
const ENTRY_TAG_BATCH_SIZE = 2000;
const ES_BULK_SIZE = 1000;

const TOPICS = [
  {
    ru: 'Оптимизация SQL запросов',
    en: 'SQL query optimization',
    lang: 'sql',
    tags: ['sql', 'postgres', 'performance'],
    code: `EXPLAIN ANALYZE SELECT id, title FROM entries WHERE status = 'published' ORDER BY published_at DESC LIMIT 10;`,
  },
  {
    ru: 'Retry запроса с проверкой ошибки',
    en: 'HTTP retry request with error handling',
    lang: 'typescript',
    tags: ['retry', 'http', 'typescript'],
    code: `export async function retryRequest<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {\n  let lastError: unknown;\n  for (let i = 0; i < attempts; i += 1) {\n    try {\n      return await fn();\n    } catch (error) {\n      lastError = error;\n    }\n  }\n  throw lastError;\n}`,
  },
  {
    ru: 'Настройка Docker Compose',
    en: 'Docker Compose local stack setup',
    lang: 'yaml',
    tags: ['docker', 'compose', 'devops'],
    code: `services:\n  api:\n    build: .\n    ports:\n      - "3000:3000"\n    environment:\n      DATABASE_URL: postgresql://authority:password@postgres:5432/authority`,
  },
  {
    ru: 'Elasticsearch анализаторы и маппинг',
    en: 'Elasticsearch analyzers and mapping',
    lang: 'json',
    tags: ['elasticsearch', 'search', 'json'],
    code: `{ "analyzer": "text_ru_en", "filter": ["lowercase", "russian_stemmer", "english_stemmer"], "field": "title^15" }`,
  },
  {
    ru: 'React хуки и управление состоянием',
    en: 'React hooks and state management',
    lang: 'typescript',
    tags: ['react', 'frontend', 'typescript'],
    code: `const [value, setValue] = useState<string>('');\nuseEffect(() => { document.title = value; }, [value]);`,
  },
  {
    ru: 'NestJS guards и RBAC',
    en: 'NestJS guards and RBAC policy',
    lang: 'typescript',
    tags: ['nestjs', 'rbac', 'backend'],
    code: `@Injectable()\nexport class RolesGuard implements CanActivate {\n  canActivate(context: ExecutionContext): boolean {\n    return checkRoles(context);\n  }\n}`,
  },
  {
    ru: 'Redis кеширование и инвалидация',
    en: 'Redis caching and invalidation',
    lang: 'javascript',
    tags: ['redis', 'cache', 'backend'],
    code: `const cached = await redis.get(cacheKey);\nif (!cached) await redis.set(cacheKey, JSON.stringify(value), 'EX', 30);`,
  },
  {
    ru: 'Python обработка данных',
    en: 'Python data processing pipeline',
    lang: 'python',
    tags: ['python', 'pandas', 'data'],
    code: `import pandas as pd\nframe = pd.read_csv('report.csv')\nsummary = frame.groupby('category').size()`,
  },
  {
    ru: 'Playwright E2E тесты',
    en: 'Playwright end-to-end tests',
    lang: 'typescript',
    tags: ['playwright', 'testing', 'e2e'],
    code: `await page.goto('/login');\nawait page.fill('input[name="email"]', email);\nawait page.click('button[type="submit"]');`,
  },
  {
    ru: 'Kubernetes деплой и rollout',
    en: 'Kubernetes deployment and rollout',
    lang: 'yaml',
    tags: ['kubernetes', 'devops', 'deploy'],
    code: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: authority-api\nspec:\n  replicas: 2`,
  },
  {
    ru: 'TypeScript строгие типы',
    en: 'TypeScript strict types',
    lang: 'typescript',
    tags: ['typescript', 'types', 'strict'],
    code: `type Result<T> = { ok: true; value: T } | { ok: false; error: string };\nfunction unwrap<T>(result: Result<T>): T { return result.ok ? result.value : throw new Error(result.error); }`,
  },
  {
    ru: 'Go конкурентность и каналы',
    en: 'Go concurrency and channels',
    lang: 'go',
    tags: ['go', 'concurrency', 'goroutines'],
    code: `results := make(chan string, len(urls))\nfor _, url := range urls {\n  go func(u string) { results <- fetch(u) }(url)\n}`,
  },
];

function parseEntriesArg() {
  const args = process.argv.slice(2);
  let value = process.env.PERF_ENTRIES;

  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--entries' && args[index + 1]) {
      value = args[index + 1];
    } else if (args[index].startsWith('--entries=')) {
      value = args[index].split('=')[1];
    }
  }

  const parsed = Number(value ?? 10_000);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200_000) {
    throw new Error(`PERF_ENTRIES must be an integer between 1 and 200000, got: ${value}`);
  }

  return parsed;
}

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildEntries(count, authorId, categories, tagsBySlug, baseTime) {
  const entries = [];
  const entryTags = [];
  const esDocs = [];
  const tagList = [...tagsBySlug.values()];
  const dayMs = 24 * 60 * 60 * 1000;
  const categoriesList =
    categories.length > 0 ? categories : [{ id: null, name: 'Backend', slug: 'backend' }];

  for (let index = 0; index < count; index += 1) {
    const topic = TOPICS[index % TOPICS.length];
    const id = randomUUID();
    const title = `${topic.ru}: практическое руководство ${index + 1} (${index % 1000})`;
    const description = `${topic.en} — пример ${index + 1}. Краткое описание материала для поиска и фильтрации.`;
    const bodyMd = [
      `## ${topic.ru}`,
      '',
      `Материал ${index + 1} по теме ${topic.en}. Ключевые слова: ${topic.tags.join(', ')}.`,
      'Используйте этот пример как основу для собственного решения.',
      '',
      `\`\`\`${topic.lang}`,
      topic.code,
      '```',
      '',
      `Идентификаторы: retryRequest, snake_case_value_${index % 97}, camelCase${index % 97}, kebab-case-${index % 97}.`,
      `Дополнительный контекст: ${topic.en.toLowerCase()} для команды разработки, версия ${index % 50}.`,
    ].join('\n');
    const category = categoriesList[index % categoriesList.length];
    const type = index % 5 === 0 ? 'snippet' : 'article';
    const isOfficialTemplate = index % 10 === 0;
    const viewsCount = (index * 7919 + 13) % 100_000;
    const createdAtMs = baseTime - (count - index) * 5 * 60 * 1000 - (index % 7) * dayMs;
    const createdAt = new Date(createdAtMs);
    const updatedAt = new Date(createdAtMs + (index % 24) * 60 * 60 * 1000);
    const publishedAt = new Date(createdAtMs + 60 * 1000);

    const entry = {
      id,
      type,
      title,
      description,
      bodyMd,
      authorId,
      categoryId: category.id,
      status: 'published',
      language: topic.lang,
      isOfficialTemplate,
      viewsCount,
      createdAt,
      updatedAt,
      publishedAt,
    };
    entries.push(entry);

    const selectedTags = new Map();
    for (const slug of topic.tags) {
      const tag = tagsBySlug.get(slug);
      if (tag) selectedTags.set(tag.id, tag);
    }

    if (tagList.length > 0 && index % 3 === 0) {
      const extra = tagList[index % tagList.length];
      selectedTags.set(extra.id, extra);
    }

    for (const tag of selectedTags.values()) {
      entryTags.push({ entryId: id, tagId: tag.id });
    }

    esDocs.push({
      id,
      type,
      status: 'published',
      roomId: null,
      authorId,
      categoryId: category.id,
      language: topic.lang,
      isOfficialTemplate,
      title,
      description,
      bodyMd,
      code: bodyMd,
      tags: [...selectedTags.values()].map((tag) => tag.slug),
      tagsText: [...selectedTags.values()].map((tag) => tag.name).join(' '),
      fileNames: [],
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      publishedAt: publishedAt.toISOString(),
      viewsCount,
      suggest: [{ input: title, weight: 10 }],
      suggest_ngram: title,
    });
  }

  return { entries, entryTags, esDocs };
}

async function bulkIndex(esClient, docs, onProgress) {
  const interval = await esClient.indices.existsAlias({ name: 'entries' });

  if (!interval) {
    throw new Error(
      'Index alias "entries" is missing. Run `pnpm search:ensure` before generation.',
    );
  }

  await esClient.indices
    .putSettings({ index: 'entries', settings: { index: { refresh_interval: '-1' } } })
    .catch(() => undefined);

  let processed = 0;

  for (let offset = 0; offset < docs.length; offset += ES_BULK_SIZE) {
    const batch = docs.slice(offset, offset + ES_BULK_SIZE);
    const operations = [];

    for (const doc of batch) {
      operations.push(
        { index: { _index: 'entries', _id: doc.id, version: 1, version_type: 'external_gte' } },
        doc,
      );
    }

    const response = await esClient.bulk({ operations, refresh: false });
    const failures = (response.items ?? []).map((item) => item.index?.error).filter(Boolean);

    if (response.errors || failures.length > 0) {
      throw new Error(
        `Elasticsearch bulk failed for ${failures.length} docs: ${JSON.stringify(failures[0])}`,
      );
    }

    processed += batch.length;

    if (onProgress && processed % 10_000 === 0) {
      onProgress(processed);
    }
  }

  await esClient.indices
    .putSettings({ index: 'entries', settings: { index: { refresh_interval: '1s' } } })
    .catch(() => undefined);
  await esClient.indices.refresh({ index: 'entries' });

  return processed;
}

async function main() {
  const totalEntries = parseEntriesArg();
  const startedAt = performance.now();
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required (root .env or environment)');
  }

  const db = new PgClient({ connectionString: databaseUrl });
  await db.connect();

  const esClient = new ElasticClient({
    node: process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200',
    requestTimeout: 120_000,
  });

  try {
    console.log(`PERF-01: generating ${totalEntries} entries...`);

    // 1. Dedicated author (not a login account).
    let authorId;
    const existingAuthor = await db.query('SELECT id FROM users WHERE lower(email) = lower($1)', [
      PERF_AUTHOR_EMAIL,
    ]);

    if (existingAuthor.rowCount > 0) {
      authorId = existingAuthor.rows[0].id;
    } else {
      const inserted = await db.query(
        `INSERT INTO users (email, password_hash, display_name, email_verified_at, global_role, status)
         VALUES ($1, $2, $3, now(), 'user', 'active')
         RETURNING id`,
        [PERF_AUTHOR_EMAIL, 'perf-seed-not-a-valid-hash', 'PERF-01 Author'],
      );
      authorId = inserted.rows[0].id;
    }

    // 2. Dedicated load-test login user.
    const passwordHash = await hash(PERF_USER_PASSWORD, {
      algorithm: 2,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    let userId;
    const existingUser = await db.query('SELECT id FROM users WHERE lower(email) = lower($1)', [
      PERF_USER_EMAIL,
    ]);

    if (existingUser.rowCount > 0) {
      userId = existingUser.rows[0].id;
      await db.query(
        `UPDATE users
            SET password_hash = $2,
                display_name = $3,
                email_verified_at = COALESCE(email_verified_at, now()),
                status = 'active',
                updated_at = now()
          WHERE id = $1`,
        [userId, passwordHash, 'PERF-01 Load User'],
      );
    } else {
      const inserted = await db.query(
        `INSERT INTO users (email, password_hash, display_name, email_verified_at, global_role, status)
         VALUES ($1, $2, $3, now(), 'user', 'active')
         RETURNING id`,
        [PERF_USER_EMAIL, passwordHash, 'PERF-01 Load User'],
      );
      userId = inserted.rows[0].id;
    }

    // 3. Clean previous perf dataset (DB + ES), keeping shared categories/tags.
    await db.query('DELETE FROM entries WHERE author_id = $1', [authorId]);
    await db.query("DELETE FROM tags WHERE slug LIKE 'perf-%'");
    await esClient
      .deleteByQuery(
        {
          index: 'entries',
          query: { term: { authorId } },
          conflicts: 'proceed',
          refresh: true,
        },
        { maxRetries: 2 },
      )
      .catch((error) => {
        const status = error?.meta?.statusCode;

        if (status !== 404 && status !== 409) {
          throw error;
        }
      });

    // 4. Categories and perf tags.
    const categoryResult = await db.query(
      'SELECT id, name, slug FROM categories ORDER BY sort_order ASC, name ASC',
    );

    if (categoryResult.rowCount === 0) {
      throw new Error(
        'No categories found. Run migrations first (`pnpm --filter @authority/api db:migrate`).',
      );
    }

    const tagSlugs = new Map();

    for (const topic of TOPICS) {
      for (const name of topic.tags) {
        const slug = `${PERF_TAG_PREFIX}${slugify(name)}`;
        tagSlugs.set(slug, { name: `perf-${name}`, slug });
      }
    }

    for (let index = 1; index <= 20; index += 1) {
      const slug = `${PERF_TAG_PREFIX}topic-${String(index).padStart(2, '0')}`;
      tagSlugs.set(slug, { name: `perf-topic-${String(index).padStart(2, '0')}`, slug });
    }

    const tagsBySlug = new Map();

    for (const tag of tagSlugs.values()) {
      const inserted = await db.query(
        `INSERT INTO tags (name, slug)
         VALUES ($1, $2)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, name, slug`,
        [tag.name, tag.slug],
      );
      const row = inserted.rows[0];
      tagsBySlug.set(row.slug, row);
    }

    // 5. Build and insert entries in batches.
    const { entries, entryTags, esDocs } = buildEntries(
      totalEntries,
      authorId,
      categoryResult.rows,
      tagsBySlug,
      Date.now(),
    );

    const dbStarted = performance.now();
    await db.query('BEGIN');

    try {
      for (let offset = 0; offset < entries.length; offset += ENTRY_BATCH_SIZE) {
        const batch = entries.slice(offset, offset + ENTRY_BATCH_SIZE);
        const values = [];
        const placeholders = [];

        for (const entry of batch) {
          const start = values.length;
          values.push(
            entry.id,
            entry.type,
            entry.title,
            entry.description,
            entry.bodyMd,
            entry.authorId,
            entry.categoryId,
            entry.status,
            entry.language,
            entry.isOfficialTemplate,
            entry.viewsCount,
            entry.publishedAt,
            entry.createdAt,
            entry.updatedAt,
          );
          placeholders.push(
            `($${start + 1}, $${start + 2}, $${start + 3}, $${start + 4}, $${start + 5}, $${start + 6}, $${start + 7}, $${start + 8}, $${start + 9}, $${start + 10}, $${start + 11}, $${start + 12}, $${start + 13}, $${start + 14})`,
          );
        }

        await db.query(
          `INSERT INTO entries
             (id, type, title, description, body_md, author_id, category_id, status, language,
              is_official_template, views_count, published_at, created_at, updated_at)
           VALUES ${placeholders.join(', ')}`,
          values,
        );
      }

      for (let offset = 0; offset < entryTags.length; offset += ENTRY_TAG_BATCH_SIZE) {
        const batch = entryTags.slice(offset, offset + ENTRY_TAG_BATCH_SIZE);
        const values = [];
        const placeholders = [];

        for (const link of batch) {
          const start = values.length;
          values.push(link.entryId, link.tagId);
          placeholders.push(`($${start + 1}, $${start + 2})`);
        }

        await db.query(
          `INSERT INTO entry_tags (entry_id, tag_id) VALUES ${placeholders.join(', ')}
           ON CONFLICT DO NOTHING`,
          values,
        );
      }

      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }

    const dbMs = Math.round(performance.now() - dbStarted);
    console.log(
      `PostgreSQL: inserted ${entries.length} entries and ${entryTags.length} tag links in ${dbMs} ms`,
    );

    // 6. Bulk index into Elasticsearch (same shape as SearchIndexerService).
    const esStarted = performance.now();
    const indexed = await bulkIndex(esClient, esDocs, (processed) => {
      console.log(`Elasticsearch: indexed ${processed}/${esDocs.length}...`);
    });
    const esMs = Math.round(performance.now() - esStarted);
    const countResponse = await esClient.count({
      index: 'entries',
      query: { term: { authorId } },
    });
    const durationMs = Math.round(performance.now() - startedAt);

    const manifestDir = resolve(repoRoot, '.tools', 'perf');
    mkdirSync(manifestDir, { recursive: true });
    const manifest = {
      generatedAt: new Date().toISOString(),
      entries: totalEntries,
      indexed,
      indexCount: countResponse.count,
      authorId,
      userId,
      categories: categoryResult.rows,
      tags: [...tagsBySlug.values()],
      sampleEntryIds: entries.slice(0, 20).map((entry) => entry.id),
      loadUser: { email: PERF_USER_EMAIL, password: PERF_USER_PASSWORD },
      durations: {
        totalMs: durationMs,
        postgresMs: dbMs,
        elasticsearchMs: esMs,
      },
    };

    writeFileSync(resolve(manifestDir, 'seed.json'), JSON.stringify(manifest, null, 2), 'utf8');
    console.log(
      JSON.stringify({
        entries: totalEntries,
        indexed,
        indexCount: countResponse.count,
        durationMs,
      }),
    );
  } finally {
    await esClient.close();
    await db.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
