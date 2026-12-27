#!/usr/bin/env node
/**
 * PERF-01 dependency-free load runner.
 *
 * Reproduces the k6 workloads (scripts/perf/k6/workloads.json) with native
 * fetch so the MVP load test can be executed and verified in the offline
 * workspace where the k6 binary is not installed. k6 scripts in
 * scripts/perf/k6/ remain the canonical scenarios for CI/stage.
 *
 * Environment:
 *   PERF_BASE_URL             API base (default http://localhost:3000/api/v1)
 *   PERF_SCENARIO_DURATION_MS duration per scenario (default 10000)
 *   PERF_CONCURRENCY          virtual users for most scenarios (default 10)
 *   PERF_LOGIN_CONCURRENCY    virtual users for login (default 2)
 *   PERF_SCENARIOS            comma list (default search,suggest,entries,entry,categories,tags,me,login)
 *   PERF_EMAIL / PERF_PASSWORD override perf user
 *   PERF_REPORT_DIR           report dir (default .tools/perf)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus, freemem, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..', '..');
const baseUrl = (process.env.PERF_BASE_URL ?? 'http://localhost:3000/api/v1').replace(/\/+$/, '');
const manifestPath = resolve(root, '.tools', 'perf', 'seed.json');
const workloads = JSON.parse(readFileSync(resolve(__dirname, 'k6', 'workloads.json'), 'utf8'));
const durationMs = Number(process.env.PERF_SCENARIO_DURATION_MS ?? 10_000);
const concurrency = Number(process.env.PERF_CONCURRENCY ?? 10);
const loginConcurrency = Number(process.env.PERF_LOGIN_CONCURRENCY ?? 2);
const allScenarios = ['search', 'suggest', 'entries', 'entry', 'categories', 'tags', 'me', 'login'];
const selectedScenarios = (process.env.PERF_SCENARIOS ?? allScenarios.join(','))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const reportDir = resolve(root, process.env.PERF_REPORT_DIR ?? '.tools/perf');
const loginCredentials = {
  email: process.env.PERF_EMAIL ?? 'perf-load@example.com',
  password: process.env.PERF_PASSWORD ?? 'PerfLoadPass123!',
};

if (!Number.isFinite(durationMs) || durationMs < 1000) {
  throw new Error(`PERF_SCENARIO_DURATION_MS must be >= 1000, got ${durationMs}`);
}

let manifest;

try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch {
  throw new Error(
    `Dataset manifest not found at ${manifestPath}. Run "pnpm perf:generate" (and pnpm infra:up) first.`,
  );
}

function log(message) {
  console.log(message);
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index];
}

function summarize(values) {
  if (values.length === 0) {
    return { count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  }

  const sorted = [...values].sort((left, right) => left - right);
  const sum = sorted.reduce((acc, value) => acc + value, 0);

  return {
    count: sorted.length,
    mean: sum / sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1],
  };
}

async function timedFetch(pathname, options = {}) {
  const started = performance.now();
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    signal: AbortSignal.timeout(30_000),
  });
  await response.arrayBuffer();
  const duration = performance.now() - started;

  return { status: response.status, ok: response.ok, duration };
}

async function getAccessToken() {
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(loginCredentials),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(`Perf login failed with ${response.status}: ${await response.text()}`);
  }

  const body = await response.json();
  return body.accessToken;
}

function createWorkload(scenario, context) {
  const categories = manifest.categories ?? [];
  const tags = workloads.apiTags ?? [];
  const sampleIds = manifest.sampleEntryIds ?? [];
  const queries = workloads.searchQueries ?? [];
  const prefixes = workloads.suggestPrefixes ?? [];
  const entryQueries = workloads.entriesQueries ?? [];
  const tagSlugs = (manifest.tags ?? []).map((tag) => tag.slug);

  let counter = 0;

  return async function runOne() {
    const current = counter;
    counter += 1;
    const seed = current + (context.vu ?? 1) * 31;

    if (scenario === 'search') {
      const query = queries[seed % queries.length];
      return timedFetch(`/search?q=${encodeURIComponent(query)}&limit=10`);
    }

    if (scenario === 'suggest') {
      const base = prefixes[seed % prefixes.length];
      const suffix =
        String.fromCharCode(97 + (seed % 26)) +
        String.fromCharCode(97 + (Math.floor(seed / 26) % 26));
      return timedFetch(`/search/suggest?q=${encodeURIComponent(base + suffix)}&limit=8`);
    }

    if (scenario === 'entries') {
      const categoryId = categories.length ? categories[seed % categories.length].id : '';
      const tag = tags.length ? tags[seed % tags.length] : (tagSlugs[0] ?? 'perf-sql');
      const variants = [
        `page=1&pageSize=10&categoryId=${categoryId}&type=article&sort=createdAt:desc`,
        `page=1&pageSize=10&categoryId=${categoryId}&language=typescript&sort=viewsCount:desc`,
        `page=1&pageSize=10&tags=${tag}&tagsMode=or&sort=publishedAt:desc`,
        `page=1&pageSize=10&dateFrom=2026-01-01&dateTo=2026-12-31&sort=updatedAt:desc`,
        `page=2&pageSize=10&categoryId=${categoryId}&isTemplate=true&sort=createdAt:desc`,
        `page=1&pageSize=10&q=${encodeURIComponent(entryQueries[seed % entryQueries.length])}`,
      ];
      return timedFetch(`/entries?${variants[seed % variants.length]}`);
    }

    if (scenario === 'entry') {
      const id = sampleIds[seed % Math.max(1, sampleIds.length)];
      return timedFetch(`/entries/${id}`);
    }

    if (scenario === 'categories') {
      return timedFetch('/categories');
    }

    if (scenario === 'tags') {
      return timedFetch('/tags');
    }

    if (scenario === 'me') {
      return timedFetch('/me', {
        headers: { Authorization: `Bearer ${context.token}` },
      });
    }

    if (scenario === 'login') {
      return timedFetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginCredentials),
      });
    }

    throw new Error(`Unknown scenario: ${scenario}`);
  };
}

function thresholdsFor(scenario) {
  if (scenario === 'search') {
    return [
      { metric: 'p95', target: 2000, actual: null },
      { metric: 'p50', target: 1000, actual: null },
    ];
  }

  if (scenario === 'suggest') {
    return [{ metric: 'p95', target: 300, actual: null }];
  }

  return [
    { metric: 'p95', target: 300, actual: null },
    { metric: 'p99', target: 1000, actual: null },
  ];
}

async function warmup(scenario, context, workload) {
  const attempts = scenario === 'login' ? 0 : 3;

  for (let index = 0; index < attempts; index += 1) {
    await workload().catch(() => undefined);
  }
}

async function runScenario(name, context) {
  const isLogin = name === 'login';
  const vuCount = isLogin ? loginConcurrency : concurrency;
  const scenarioDuration = isLogin
    ? Number(process.env.PERF_LOGIN_DURATION_MS ?? durationMs)
    : durationMs;
  const workload = createWorkload(name, context);

  await warmup(name, context, workload);

  const durations = [];
  const statusCounts = new Map();
  let errorCount = 0;

  async function worker(vu) {
    const localContext = { ...context, vu };
    const workerWorkload = createWorkload(name, localContext);
    const deadline = performance.now() + scenarioDuration;

    while (performance.now() < deadline) {
      const started = performance.now();
      let result;

      try {
        result = await workerWorkload();
      } catch {
        errorCount += 1;
        durations.push(performance.now() - started);
        statusCounts.set('ERR', (statusCounts.get('ERR') ?? 0) + 1);
        continue;
      }

      durations.push(result.duration);

      if (!result.ok) {
        errorCount += 1;
      }

      statusCounts.set(String(result.status), (statusCounts.get(String(result.status)) ?? 0) + 1);
    }
  }

  const startedAt = performance.now();
  await Promise.all(Array.from({ length: vuCount }, (_, index) => worker(index + 1)));
  const elapsedMs = performance.now() - startedAt;
  const stats = summarize(durations);
  const thresholds = thresholdsFor(name).map((threshold) => {
    const actual = stats[threshold.metric];
    return {
      ...threshold,
      actual: Math.round(actual * 100) / 100,
      passed: actual <= threshold.target,
    };
  });
  const errorRate = durations.length > 0 ? errorCount / durations.length : 0;
  const passed =
    thresholds.every((threshold) => threshold.passed) && errorRate < 0.01 && stats.count > 0;

  return {
    name,
    concurrency: vuCount,
    durationMs: Math.round(elapsedMs),
    requests: stats.count,
    errors: errorCount,
    errorRate,
    rps: stats.count / (elapsedMs / 1000),
    meanMs: Math.round(stats.mean * 100) / 100,
    p50Ms: Math.round(stats.p50 * 100) / 100,
    p95Ms: Math.round(stats.p95 * 100) / 100,
    p99Ms: Math.round(stats.p99 * 100) / 100,
    maxMs: Math.round(stats.max * 100) / 100,
    statusCounts: Object.fromEntries([...statusCounts.entries()].sort()),
    thresholds,
    passed,
  };
}

async function main() {
  log(
    `PERF-01: dataset=${manifest.entries} entries (ES indexed=${manifest.indexCount}), scenarios=${selectedScenarios.join(',')}, duration=${durationMs}ms, concurrency=${concurrency}`,
  );

  const token = await getAccessToken();
  const context = { token };
  const results = [];

  for (const scenario of selectedScenarios) {
    log(`  running ${scenario}...`);
    const result = await runScenario(scenario, context);
    results.push(result);
    log(
      `  ${result.passed ? 'PASS' : 'FAIL'} ${scenario}: ${result.requests} req, ${result.errors} errors, p50=${result.p50Ms}ms p95=${result.p95Ms}ms p99=${result.p99Ms}ms, rps=${result.rps.toFixed(1)}`,
    );
  }

  const finishedAt = new Date();
  const report = {
    startedAt: new Date(
      finishedAt.getTime() - results.reduce((sum, item) => sum + item.durationMs, 0),
    ).toISOString(),
    finishedAt: finishedAt.toISOString(),
    environment: {
      baseUrl,
      platform: `${platform()} ${release()}`,
      cpuCount: cpus().length,
      cpuModel: cpus()[0]?.model ?? 'unknown',
      totalMemoryGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
      freeMemoryGb: Math.round((freemem() / 1024 ** 3) * 10) / 10,
      node: process.version,
    },
    dataset: {
      entries: manifest.entries,
      indexed: manifest.indexed,
      indexCount: manifest.indexCount,
      categories: manifest.categories?.length ?? 0,
      tags: manifest.tags?.length ?? 0,
      generatedAt: manifest.generatedAt,
    },
    config: {
      scenarioDurationMs: durationMs,
      loginDurationMs: Number(process.env.PERF_LOGIN_DURATION_MS ?? durationMs),
      concurrency,
      loginConcurrency,
      scenarios: selectedScenarios,
    },
    passed: results.every((result) => result.passed),
    results,
  };

  mkdirSync(reportDir, { recursive: true });
  writeFileSync(resolve(reportDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

  const markdown = [
    '# Отчёт нагрузочного теста PERF-01 (локальный прогон)',
    '',
    `- Время: ${report.startedAt} — ${report.finishedAt}`,
    `- API: ${baseUrl}`,
    `- Набор данных: ${manifest.entries} записей (в индексе: ${manifest.indexCount})`,
    `- Условия: длительность сценария ${durationMs} мс, concurrency ${concurrency} (login — ${loginConcurrency})`,
    `- Железо: ${report.environment.platform}, ${report.environment.cpuCount} CPU (${report.environment.cpuModel}), ${report.environment.totalMemoryGb} GB RAM, Node ${report.environment.node}`,
    `- Итог: ${report.passed ? 'PASS' : 'FAIL'}`,
    '',
    '| Сценарий | Запросов | Ошибок | RPS | p50, мс | p95, мс | p99, мс | Порог | Статус |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |',
    ...results.map((result) => {
      const thresholdText = result.thresholds
        .map((threshold) => `${threshold.metric} ≤ ${threshold.target} мс`)
        .join(', ');
      return `| ${result.name} | ${result.requests} | ${result.errors} | ${result.rps.toFixed(1)} | ${result.p50Ms} | ${result.p95Ms} | ${result.p99Ms} | ${thresholdText} | ${result.passed ? 'PASS' : 'FAIL'} |`;
    }),
    '',
    ...results.flatMap((result) => [
      `## ${result.name}`,
      '',
      `- Запросов: ${result.requests}, ошибок: ${result.errors} (${(result.errorRate * 100).toFixed(2)}%), статусы: ${JSON.stringify(result.statusCounts)}`,
      `- p50=${result.p50Ms} мс, p95=${result.p95Ms} мс, p99=${result.p99Ms} мс, max=${result.maxMs} мс, mean=${result.meanMs} мс`,
      `- Пороги: ${result.thresholds.map((threshold) => `${threshold.metric} ${threshold.actual} ≤ ${threshold.target} ${threshold.passed ? '✓' : '✗'}`).join('; ')}`,
      '',
    ]),
  ].join('\n');
  writeFileSync(resolve(reportDir, 'report.md'), markdown, 'utf8');

  const failed = results.filter((result) => !result.passed);

  if (failed.length > 0) {
    process.exitCode = 1;
  }

  log(
    `\nPERF-01 ${report.passed ? 'PASS' : 'FAIL'}; report: ${relative(root, resolve(reportDir, 'report.md'))}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
