import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const baseUrl = (__ENV.PERF_BASE_URL ?? 'http://localhost:3000/api/v1').replace(/\/+$/, '');
const vus = Number(__ENV.K6_LOGIN_VUS ?? 2);
const duration = __ENV.K6_LOGIN_DURATION ?? __ENV.K6_DURATION ?? '10s';
const email = __ENV.PERF_EMAIL ?? 'perf-load@example.com';
const password = __ENV.PERF_PASSWORD ?? 'PerfLoadPass123!';

const apiDuration = new Trend('api_duration', true);

export const options = {
  scenarios: {
    login: {
      executor: 'constant-vus',
      vus,
      duration,
      exec: 'loginScenario',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    api_duration: ['p(95)<300', 'p(99)<1000'],
  },
};

export function loginScenario() {
  const response = http.post(`${baseUrl}/auth/login`, JSON.stringify({ email, password }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'login' },
  });

  apiDuration.add(response.timings.duration);
  check(response, {
    'login status 200': (res) => res.status === 200,
    'login returns accessToken': (res) => typeof res.json('accessToken') === 'string',
  });
  sleep(0.2);
}
