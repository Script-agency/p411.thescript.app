import { describe, expect, it } from 'vitest';

import { ApiError } from '../api';
import { categoryErrorMessage, tagErrorMessage } from './errors';

describe('categoryErrorMessage', () => {
  it.each([
    ['CATEGORY_HAS_CHILDREN', 'дочерние категории'],
    ['CATEGORY_HAS_ENTRIES', 'в ней есть записи'],
    ['CATEGORY_CYCLE', 'внутрь самой себя или её потомка'],
    ['CATEGORY_SLUG_CONFLICT', 'таким slug уже существует'],
    ['CATEGORY_PARENT_NOT_FOUND', 'Родительская категория не найдена'],
    ['CATEGORY_NOT_FOUND', 'Категория не найдена'],
    ['CATEGORY_SLUG_INVALID', 'Slug категории не может быть пустым'],
  ])('maps %s to a clear Russian message', (code, expected) => {
    const error = new ApiError(409, code, 'Backend detail');

    expect(categoryErrorMessage(error, 'fallback')).toContain(expected);
  });

  it('joins validation errors when the server returns them', () => {
    const error = new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', [
      'name must be shorter than 120 characters',
      'sortOrder must not be less than 0',
    ]);

    expect(categoryErrorMessage(error, 'fallback')).toBe(
      'name must be shorter than 120 characters sortOrder must not be less than 0',
    );
  });

  it('falls back to the API detail for unknown codes', () => {
    const error = new ApiError(500, 'SOMETHING_ELSE', 'Backend detail');

    expect(categoryErrorMessage(error, 'fallback')).toBe('Backend detail');
  });

  it('uses the fallback for non-API errors', () => {
    expect(categoryErrorMessage(new Error('network down'), 'Не удалось сохранить')).toBe(
      'Не удалось сохранить',
    );
    expect(categoryErrorMessage('unexpected', 'Не удалось сохранить')).toBe('Не удалось сохранить');
  });
});

describe('tagErrorMessage', () => {
  it.each([
    ['TAG_ALREADY_EXISTS', 'Тег с таким названием уже существует'],
    ['TAG_SLUG_CONFLICT', 'Тег с таким slug уже существует'],
    ['TAG_MERGE_SAME', 'Нельзя объединить тег с самим собой'],
    ['TAG_TOO_LONG', 'слишком длинное'],
    ['TAG_SLUG_INVALID', 'Slug тега не может быть пустым'],
    ['TAG_NOT_FOUND', 'Тег не найден'],
  ])('maps %s to a clear Russian message', (code, expected) => {
    const error = new ApiError(409, code, 'Backend detail');

    expect(tagErrorMessage(error, 'fallback')).toContain(expected);
  });

  it('uses the fallback for non-API errors', () => {
    expect(tagErrorMessage(new Error('network down'), 'Не удалось загрузить теги')).toBe(
      'Не удалось загрузить теги',
    );
  });
});
