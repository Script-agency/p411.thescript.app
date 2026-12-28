import { describe, expect, it } from 'vitest';

import { slugifyTag } from './entries.utils';

describe('slugifyTag', () => {
  it('uses the same 50-character limit as tag storage and filters', () => {
    const slug = slugifyTag('a'.repeat(80));

    expect(slug).toHaveLength(50);
  });
});
