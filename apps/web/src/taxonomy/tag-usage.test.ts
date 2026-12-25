import { describe, expect, it } from 'vitest';

import {
  buildTagDeleteConfirmation,
  buildTagMergeConfirmation,
  formatEntriesCount,
  formatEntriesCountIn,
  formatTagUsage,
  tagUsageTone,
} from './tag-usage';

describe('formatEntriesCount', () => {
  it.each([
    [0, '0 записей'],
    [1, '1 запись'],
    [2, '2 записи'],
    [4, '4 записи'],
    [5, '5 записей'],
    [11, '11 записей'],
    [12, '12 записей'],
    [14, '14 записей'],
    [21, '21 запись'],
    [22, '22 записи'],
    [25, '25 записей'],
    [101, '101 запись'],
    [111, '111 записей'],
    [1011, '1011 записей'],
  ])('formats %i as «%s»', (count, expected) => {
    expect(formatEntriesCount(count)).toBe(expected);
  });

  it('normalizes negative and non-finite values to zero', () => {
    expect(formatEntriesCount(-3)).toBe('0 записей');
    expect(formatEntriesCount(Number.NaN)).toBe('0 записей');
    expect(formatEntriesCount(2.9)).toBe('2 записи');
  });
});

describe('formatEntriesCountIn', () => {
  it.each([
    [1, 'в 1 записи'],
    [2, 'в 2 записях'],
    [5, 'в 5 записях'],
    [11, 'в 11 записях'],
    [21, 'в 21 записи'],
    [22, 'в 22 записях'],
  ])('formats %i as «%s»', (count, expected) => {
    expect(formatEntriesCountIn(count)).toBe(expected);
  });
});

describe('formatTagUsage', () => {
  it('marks a tag without entries as unused', () => {
    expect(formatTagUsage(0)).toBe('Не используется');
  });

  it('uses the right Russian case for used tags', () => {
    expect(formatTagUsage(1)).toBe('Используется в 1 записи');
    expect(formatTagUsage(2)).toBe('Используется в 2 записях');
    expect(formatTagUsage(5)).toBe('Используется в 5 записях');
    expect(formatTagUsage(21)).toBe('Используется в 21 записи');
  });
});

describe('tagUsageTone', () => {
  it('distinguishes used and unused tags', () => {
    expect(tagUsageTone(0)).toBe('unused');
    expect(tagUsageTone(1)).toBe('used');
    expect(tagUsageTone(42)).toBe('used');
  });
});

describe('buildTagDeleteConfirmation', () => {
  it('warns about entries and suggests merging for a used tag', () => {
    const confirmation = buildTagDeleteConfirmation({ name: 'typescript', entriesCount: 3 });

    expect(confirmation).toContain('typescript');
    expect(confirmation).toContain('используется в 3 записях');
    expect(confirmation).toContain('будет удалён из этих записей');
    expect(confirmation).toContain('Объединить');
  });

  it('mentions that an unused tag is safe to remove', () => {
    const confirmation = buildTagDeleteConfirmation({ name: 'unused', entriesCount: 0 });

    expect(confirmation).toContain('unused');
    expect(confirmation).toContain('не используется');
    expect(confirmation).not.toContain('Объединить');
  });
});

describe('buildTagMergeConfirmation', () => {
  it('explains which tag is removed and where its entries go', () => {
    const confirmation = buildTagMergeConfirmation(
      { name: 'js', entriesCount: 2 },
      { name: 'javascript', entriesCount: 5 },
    );

    expect(confirmation).toContain('js');
    expect(confirmation).toContain('javascript');
    expect(confirmation).toContain('используется в 2 записях');
    expect(confirmation).toContain('используется в 5 записях');
    expect(confirmation).toContain('будет удалён');
    expect(confirmation).toContain('Дубликаты');
  });

  it('handles unused source and target tags', () => {
    const confirmation = buildTagMergeConfirmation(
      { name: 'empty-source', entriesCount: 0 },
      { name: 'empty-target', entriesCount: 0 },
    );

    expect(confirmation).toContain('Тег «empty-source» (не используется) будет удалён');
    expect(confirmation).toContain('«empty-target» (не используется)');
  });
});
