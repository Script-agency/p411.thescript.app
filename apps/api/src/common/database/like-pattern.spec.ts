import { describe, expect, it } from 'vitest';

import { containsLikePattern, escapeLikePattern } from './like-pattern';

describe('LIKE pattern escaping', () => {
  it('escapes percent, underscore and backslash wildcards', () => {
    expect(escapeLikePattern('100%_test\\path')).toBe('100\\%\\_test\\\\path');
    expect(containsLikePattern('a%b_c')).toBe('%a\\%b\\_c%');
  });

  it('leaves ordinary search text unchanged', () => {
    expect(escapeLikePattern('nestjs search')).toBe('nestjs search');
  });
});
