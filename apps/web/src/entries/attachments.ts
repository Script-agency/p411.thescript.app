import { ApiError, type AttachmentKind } from '../api';

export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = {
  image: 'Изображение',
  file: 'Файл',
  archive: 'Архив',
};

export const ATTACHMENT_SCAN_LABELS = {
  pending: 'Проверяется антивирусом',
  clean: 'Готово к скачиванию',
  infected: 'Заблокировано: обнаружен вирус',
  failed: 'Проверка не удалась',
} as const;

export function formatFileSize(sizeBytes: number): string {
  if (sizeBytes < 1024) {
    return `${sizeBytes} Б`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} КБ`;
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function attachmentErrorMessage(error: unknown, fileName?: string): string {
  const prefix = fileName ? `Файл «${fileName}»: ` : '';

  if (error instanceof ApiError) {
    switch (error.code) {
      case 'FILE_TOO_LARGE':
        return `${prefix}превышен допустимый размер (25 МБ для файла, 100 МБ для архива).`;
      case 'UNSUPPORTED_FILE_TYPE':
        return `${prefix}тип файла не поддерживается.`;
      case 'FILE_MIME_NOT_ALLOWED':
        return `${prefix}тип файла не совпадает с расширением.`;
      case 'FILE_SIGNATURE_MISMATCH':
        return `${prefix}содержимое не совпадает с расширением.`;
      case 'FILE_REQUIRED':
        return 'Выберите файл для загрузки.';
      case 'ENTRY_DELETED':
        return 'Нельзя загрузить вложение в удалённую запись.';
      case 'ENTRY_FORBIDDEN':
        return 'Нет прав на загрузку вложений этой записи.';
      case 'IDEMPOTENCY_KEY_REUSED':
        return 'Загрузка уже была выполнена с другими данными. Повторите попытку.';
      case 'UPLOAD_ABORTED':
        return 'Загрузка отменена.';
      case 'NETWORK_ERROR':
        return 'Нет соединения с сервером. Проверьте сеть и повторите попытку.';
    }

    if (error.status === 401) {
      return 'Сессия истекла. Войдите снова.';
    }

    if (error.status === 403) {
      return 'Нет прав на загрузку вложений этой записи.';
    }

    if (error.status === 404) {
      return 'Запись или вложение не найдены.';
    }

    if (error.status === 413) {
      return `${prefix}файл слишком большой.`;
    }

    if (error.status === 429) {
      return 'Слишком много запросов. Попробуйте позже.';
    }

    return error.message;
  }

  return 'Не удалось выполнить операцию с вложением.';
}
