import { describe, expect, it } from 'vitest';

import { nextSuggestionIndex } from './suggestion-navigation';

describe('suggestion navigation', () => {
  it('moves down and wraps to the first item', () => {
    expect(nextSuggestionIndex(-1, 3, 1)).toBe(0);
    expect(nextSuggestionIndex(0, 3, 1)).toBe(1);
    expect(nextSuggestionIndex(2, 3, 1)).toBe(0);
  });

  it('moves up and wraps to the last item', () => {
    expect(nextSuggestionIndex(-1, 3, -1)).toBe(2);
    expect(nextSuggestionIndex(2, 3, -1)).toBe(1);
    expect(nextSuggestionIndex(0, 3, -1)).toBe(2);
  });

  it('returns -1 for an empty list', () => {
    expect(nextSuggestionIndex(0, 0, 1)).toBe(-1);
  });
});
