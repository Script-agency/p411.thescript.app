import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const workloads = JSON.parse(open('./workloads.json'));
const baseUrl = (__ENV.PERF_BASE_URL ?? 'http://localhost:3000/api/v1').replace(/\/+$/, '');
const vus = Number(__ENV.K6_VUS ?? 10);
const duration = __ENV.K6_DURATION ?? '15s';

const apiDuration = new Trend('api_duration', true);

export const options = {
  scenarios: {
    entries_filtered: {
      executor: 'constant-vus',
      vus,
      duration,
      exec: 'entriesFiltered',
    },
    entry_detail: {
      executor: 'constant-vus',
      vus: Math.max(1, Math.round(vus / 2)),
      duration,
      exec: 'entryDetail',
    },
    me: {
      executor: 'constant-vus',
      vus: Math.max(1, Math.round(vus / 2)),
      duration,
      exec: 'me',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    api_duration: ['p(95)<300', 'p(99)<1000'],
  },
};

export function setup() {
  const categoriesResponse = http.get(`${baseUrl}/categories`);
  const entriesResponse = http.get(`${baseUrl}/entries?page=1&pageSize=10&sort=createdAt:desc`);
  const categories =
    categoriesResponse.status === 200 ? (categoriesResponse.json('items') ?? []) : [];
  const entries = entriesResponse.status === 200 ? (entriesResponse.json('items') ?? []) : [];
  const email = __ENV.PERF_EMAIL ?? 'perf-load@example.com';
  const password = __ENV.PERF_PASSWORD ?? 'PerfLoadPass123!';
  const loginResponse = http.post(`${baseUrl}/auth/login`, JSON.stringify({ email, password }), {
    headers: { 'Content-Type': 'application/json' },
  });
  const token = loginResponse.status === 200 ? loginResponse.json('accessToken') : null;

  return {
    categoryIds: categories.map((category) => category.id),
    entryIds: entries.map((entry) => entry.id),
    token,
  };
}

export function entriesFiltered(data) {
  const categories = data.categoryIds;
  const tags = workloads.apiTags;
  const queries = workloads.entriesQueries;
  const categoryId = categories[(__VU + __ITER) % Math.max(1, categories.length)] ?? '';
  const tag = tags[(__VU + __ITER) % tags.length];
  const variants = [
    `page=1&pageSize=10&categoryId=${categoryId}&type=article&sort=createdAt:desc`,
    `page=1&pageSize=10&categoryId=${categoryId}&language=typescript&sort=viewsCount:desc`,
    `page=1&pageSize=10&tags=${tag}&tagsMode=or&sort=publishedAt:desc`,
    `page=1&pageSize=10&dateFrom=2026-01-01&dateTo=2026-12-31&sort=updatedAt:desc`,
    `page=2&pageSize=10&categoryId=${categoryId}&isTemplate=true&sort=createdAt:desc`,
    `page=1&pageSize=10&q=${encodeURIComponent(queries[(__VU + __ITER) % queries.length])}`,
  ];
  const query = variants[(__VU * 3 + __ITER) % variants.length];
  const response = http.get(`${baseUrl}/entries?${query}`, { tags: { name: 'entries_filtered' } });

  apiDuration.add(response.timings.duration);
  check(response, {
    'entries status 200': (res) => res.status === 200,
    'entries has pagination': (res) => typeof res.json('pagination.total') === 'number',
  });
  sleep(0.05);
}

export function entryDetail(data) {
  const ids = data.entryIds;

  if (ids.length === 0) {
    return;
  }

  const id = ids[(__VU + __ITER) % ids.length];
  const response = http.get(`${baseUrl}/entries/${id}`, { tags: { name: 'entry_detail' } });

  apiDuration.add(response.timings.duration);
  check(response, {
    'entry status 200': (res) => res.status === 200,
    'entry returns id': (res) => typeof res.json('id') === 'string',
  });
  sleep(0.05);
}

export function me(data) {
  if (!data.token) {
    return;
  }

  const response = http.get(`${baseUrl}/me`, {
    headers: { Authorization: `Bearer ${data.token}` },
    tags: { name: 'me' },
  });

  apiDuration.add(response.timings.duration);
  check(response, { 'me status 200': (res) => res.status === 200 });
  sleep(0.05);
}
