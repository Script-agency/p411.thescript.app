import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const workloads = JSON.parse(open('./workloads.json'));
const baseUrl = (__ENV.PERF_BASE_URL ?? 'http://localhost:3000/api/v1').replace(/\/+$/, '');
const vus = Number(__ENV.K6_VUS ?? 10);
const duration = __ENV.K6_DURATION ?? '15s';
const suggestVus = Number(__ENV.K6_SUGGEST_VUS ?? 5);

const searchDuration = new Trend('search_duration', true);
const suggestDuration = new Trend('suggest_duration', true);

export const options = {
  scenarios: {
    search: {
      executor: 'constant-vus',
      vus,
      duration,
      exec: 'searchScenario',
    },
    suggest: {
      executor: 'constant-vus',
      vus: suggestVus,
      duration,
      exec: 'suggestScenario',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    search_duration: ['p(95)<2000', 'p(50)<1000'],
    suggest_duration: ['p(95)<300'],
  },
};

export function searchScenario() {
  const queries = workloads.searchQueries;
  const query = queries[(__VU + __ITER) % queries.length];
  const response = http.get(`${baseUrl}/search?q=${encodeURIComponent(query)}&limit=10`, {
    tags: { name: 'search' },
  });

  searchDuration.add(response.timings.duration);
  check(response, {
    'search status 200': (res) => res.status === 200,
    'search returns items array': (res) => Array.isArray(res.json('items')),
  });
  sleep(0.1);
}

export function suggestScenario() {
  const prefixes = workloads.suggestPrefixes;
  const base = prefixes[(__VU + __ITER) % prefixes.length];
  // Vary the suffix so the 30s Redis suggest cache is mostly bypassed and
  // the measurement reflects the uncached ES/DB path.
  const suffix = String.fromCharCode(97 + ((__VU * 7 + __ITER) % 26));
  const query = `${base}${suffix}`;
  const response = http.get(`${baseUrl}/search/suggest?q=${encodeURIComponent(query)}&limit=8`, {
    tags: { name: 'suggest' },
  });

  suggestDuration.add(response.timings.duration);
  check(response, {
    'suggest status 200': (res) => res.status === 200,
    'suggest returns items array': (res) => Array.isArray(res.json('items')),
  });
  sleep(0.1);
}
