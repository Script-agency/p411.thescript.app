export const APP_NAME = 'Authority';

export const API_PREFIX = '/api/v1';

export interface ApiHealthResponse {
  status: 'ok';
  service: string;
}

export function getApiHealth(): ApiHealthResponse {
  return {
    status: 'ok',
    service: 'api',
  };
}
