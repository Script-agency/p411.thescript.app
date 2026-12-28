import { useEffect, useRef, useState, type DragEvent } from 'react';

import {
  ApiError,
  fetchAttachmentLink,
  fetchAttachments,
  uploadAttachment,
  type AttachmentRecord,
} from '../api';
import { EmptyState, ErrorState, LimitExceededState, LoadingState } from '../components/states';
import { usePlatformSettings } from '../settings/PlatformSettingsContext';
import { Alert } from '../ui/Alert';
import { describeApiError, userErrorMessage } from '../ui/errors';
import {
  ATTACHMENT_KIND_LABELS,
  ATTACHMENT_SCAN_LABELS,
  attachmentErrorMessage,
  formatFileSize,
} from './attachments';

type AttachmentsSectionProps = {
  entryId: string;
  canUpload: boolean;
};

export function AttachmentsSection({ entryId, canUpload }: AttachmentsSectionProps) {
  const { filePolicy } = usePlatformSettings();
  const maxFileSizeMb = Math.max(1, Math.round(filePolicy.maxFileSizeBytes / (1024 * 1024)));
  const maxArchiveSizeMb = Math.max(1, Math.round(filePolicy.maxArchiveSizeBytes / (1024 * 1024)));
  const [items, setItems] = useState<AttachmentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentFileName, setCurrentFileName] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasPending = items.some((item) => item.scanStatus === 'pending');

  useEffect(() => {
    let active = true;

    fetchAttachments(entryId)
      .then((response) => {
        if (active) {
          setItems(response.items);
          setError(null);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(requestError);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [entryId, reloadToken]);

  useEffect(() => {
    if (!hasPending) {
      return;
    }

    const timer = window.setInterval(() => {
      setReloadToken((value) => value + 1);
    }, 2000);

    return () => window.clearInterval(timer);
  }, [hasPending]);

  async function uploadFiles(files: File[]): Promise<void> {
    if (!canUpload || uploading || files.length === 0) {
      return;
    }

    setUploading(true);
    setUploadError(null);
    setLimitError(null);
    let failedFileName: string | null = null;

    try {
      for (const file of files) {
        failedFileName = file.name;
        setCurrentFileName(file.name);
        setProgress(0);
        await uploadAttachment(entryId, file, crypto.randomUUID(), setProgress);
        setReloadToken((value) => value + 1);
      }
    } catch (requestError) {
      const isLimit =
        requestError instanceof ApiError &&
        (requestError.code === 'FILE_TOO_LARGE' || requestError.status === 413);

      if (isLimit) {
        setLimitError(attachmentErrorMessage(requestError, failedFileName ?? undefined));
      } else {
        setUploadError(
          `${attachmentErrorMessage(requestError, failedFileName ?? undefined)} Проверьте файл и повторите загрузку.`,
        );
      }
    } finally {
      setUploading(false);
      setCurrentFileName(null);
      setProgress(0);
      setReloadToken((value) => value + 1);
    }
  }

  async function handleDownload(attachment: AttachmentRecord): Promise<void> {
    setDownloadingId(attachment.id);
    setActionError(null);

    try {
      const url = await fetchAttachmentLink(attachment.id);
      window.location.assign(url);
    } catch (requestError) {
      setActionError(
        describeApiError(requestError, 'Не удалось получить ссылку на вложение').message,
      );
    } finally {
      setDownloadingId(null);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragActive(false);

    if (canUpload) {
      void uploadFiles(Array.from(event.dataTransfer.files));
    }
  }

  if (!loading && !canUpload && items.length === 0 && !error) {
    return null;
  }

  return (
    <section className="attachments-section" aria-labelledby="attachments-title">
      <div className="attachments-head">
        <div>
          <p className="eyebrow">Файлы</p>
          <h2 id="attachments-title">Вложения</h2>
        </div>
        {items.length > 0 ? <span className="muted">{items.length} шт.</span> : null}
      </div>

      {canUpload ? (
        <div
          className={`attachment-dropzone${dragActive ? ' is-dragging' : ''}`}
          onDragEnter={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setDragActive(false);
          }}
          onDrop={handleDrop}
        >
          <p>Перетащите файлы сюда или выберите на компьютере.</p>
          <div className="entry-actions">
            <button
              className="button button--secondary button--small"
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              Выбрать файлы
            </button>
            <input
              ref={inputRef}
              className="sr-only"
              type="file"
              multiple
              tabIndex={-1}
              aria-label="Файлы для загрузки"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                void uploadFiles(files);
              }}
            />
          </div>
          <p className="muted">
            Изображения, PDF, текстовые и кодовые файлы; до {maxFileSizeMb} МБ, архивы — до{' '}
            {maxArchiveSizeMb} МБ.
          </p>
          {uploading ? (
            <div className="attachment-upload-state" aria-live="polite">
              <span title={currentFileName ?? undefined}>
                Загружаем {currentFileName ?? 'файл'}… {progress}%
              </span>
              <progress max={100} value={progress} />
            </div>
          ) : null}
        </div>
      ) : null}

      {limitError ? (
        <LimitExceededState
          description={limitError}
          hint="Уменьшите размер файла или загрузите его частями и повторите попытку."
          compact
        />
      ) : null}
      {uploadError ? <Alert tone="error">{uploadError}</Alert> : null}
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}
      {!loading && items.length > 0 && error ? (
        <Alert tone="error">{userErrorMessage(error, 'Не удалось обновить список вложений')}</Alert>
      ) : null}
      {loading && items.length === 0 ? <LoadingState label="Загружаем вложения…" compact /> : null}
      {!loading && !error && items.length === 0 && canUpload ? (
        <EmptyState
          title="Вложений пока нет"
          description="Прикрепите изображения, документы или архивы — они появятся в этом списке."
          compact
        />
      ) : null}
      {!loading && error && items.length === 0 ? (
        <ErrorState
          title="Не удалось загрузить вложения"
          message={attachmentErrorMessage(error)}
          nextAction="Проверьте подключение и повторите попытку."
          onRetry={() => {
            setError(null);
            setLoading(true);
            setReloadToken((value) => value + 1);
          }}
          compact
        />
      ) : null}

      {items.length > 0 ? (
        <ul className="attachment-list">
          {items.map((attachment) => (
            <li
              className={`attachment-item attachment-item--${attachment.scanStatus}`}
              key={attachment.id}
            >
              <div className="attachment-item-main">
                <span className="attachment-name" title={attachment.fileName}>
                  {attachment.fileName}
                </span>
                <span className="muted">
                  {formatFileSize(attachment.sizeBytes)} · {ATTACHMENT_KIND_LABELS[attachment.kind]}
                </span>
                <span className={`attachment-status attachment-status--${attachment.scanStatus}`}>
                  {ATTACHMENT_SCAN_LABELS[attachment.scanStatus]}
                </span>
              </div>
              <button
                className="button button--secondary button--small"
                type="button"
                disabled={attachment.scanStatus !== 'clean' || downloadingId === attachment.id}
                onClick={() => void handleDownload(attachment)}
              >
                {downloadingId === attachment.id ? 'Получаем ссылку…' : 'Скачать'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
