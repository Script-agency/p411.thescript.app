import { describe, expect, it } from 'vitest';

import { API_PREFIX, APP_NAME, getApiHealth } from './index';

describe('shared contracts', () => {
  it('exposes the application name and API prefix', () => {
    expect(APP_NAME).toBe('Authority');
    expect(API_PREFIX).toBe('/api/v1');
  });

  it('builds a healthy API response', () => {
    expect(getApiHealth()).toEqual({
      status: 'ok',
      service: 'api',
    });
  });
});
