import { ApiError } from '../api';

const CATEGORY_ERROR_MESSAGES: Record<string, string> = {
  CATEGORY_HAS_CHILDREN:
    'Нельзя удалить категорию: у неё есть дочерние категории. Сначала удалите или переместите их.',
  CATEGORY_HAS_ENTRIES:
    'Нельзя удалить категорию: в ней есть записи. Сначала перенесите записи в другую категорию.',
  CATEGORY_CYCLE: 'Нельзя переместить категорию внутрь самой себя или её потомка.',
  CATEGORY_SLUG_CONFLICT: 'Категория с таким slug уже существует. Укажите другой slug.',
  CATEGORY_PARENT_NOT_FOUND:
    'Родительская категория не найдена. Обновите дерево и выберите другого родителя.',
  CATEGORY_NOT_FOUND: 'Категория не найдена — возможно, её уже удалили. Обновите дерево.',
  CATEGORY_SLUG_INVALID: 'Slug категории не может быть пустым. Укажите название или slug.',
  EMPTY_CATEGORY_UPDATE: 'Нет изменений для сохранения.',
};

const TAG_ERROR_MESSAGES: Record<string, string> = {
  TAG_ALREADY_EXISTS:
    'Тег с таким названием уже существует. Укажите другое название или объедините теги.',
  TAG_SLUG_CONFLICT: 'Тег с таким slug уже существует. Укажите другой slug.',
  TAG_MERGE_SAME: 'Нельзя объединить тег с самим собой. Выберите другой тег-назначение.',
  TAG_TOO_LONG: 'Название тега слишком длинное. Сократите его.',
  TAG_SLUG_INVALID: 'Slug тега не может быть пустым. Укажите название или slug.',
  TAG_NOT_FOUND: 'Тег не найден — возможно, его уже удалили. Обновите список.',
  EMPTY_TAG_UPDATE: 'Нет изменений для сохранения.',
};

function apiErrorMessage(
  error: unknown,
  fallback: string,
  messages: Record<string, string>,
): string {
  if (error instanceof ApiError) {
    const mapped = messages[error.code];

    if (mapped) {
      return mapped;
    }

    if (error.errors?.length) {
      return error.errors.join(' ');
    }

    return error.message || fallback;
  }

  return fallback;
}

export function categoryErrorMessage(error: unknown, fallback: string): string {
  return apiErrorMessage(error, fallback, CATEGORY_ERROR_MESSAGES);
}

export function tagErrorMessage(error: unknown, fallback: string): string {
  return apiErrorMessage(error, fallback, TAG_ERROR_MESSAGES);
}
