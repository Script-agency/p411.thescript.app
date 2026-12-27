import { useState, type FormEvent } from 'react';

import { Alert } from '../ui/Alert';
import { MarkdownPreview } from './MarkdownPreview';

type CommentFormProps = {
  initialValue?: string;
  submitLabel: string;
  busy?: boolean;
  error?: string | null;
  onSubmit: (bodyMd: string) => Promise<boolean>;
  onCancel?: () => void;
};

export function CommentForm({
  initialValue = '',
  submitLabel,
  busy = false,
  error = null,
  onSubmit,
  onCancel,
}: CommentFormProps) {
  const [body, setBody] = useState(initialValue);
  const [preview, setPreview] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const value = body.trim();

    if (!value) {
      setLocalError('Введите текст комментария.');
      return;
    }

    if (value.length > 10000) {
      setLocalError('Комментарий не должен превышать 10 000 символов.');
      return;
    }

    setLocalError(null);
    const saved = await onSubmit(value);

    if (saved) {
      setBody('');
      setPreview(false);
    }
  }

  const displayedError = localError ?? error;

  return (
    <form className="comment-form" onSubmit={(event) => void handleSubmit(event)}>
      <div className="comment-form-head">
        <span className="field-label">Комментарий</span>
        <div className="markdown-tabs" role="group" aria-label="Режим комментария">
          <button
            aria-pressed={!preview}
            className={!preview ? 'is-active' : ''}
            type="button"
            onClick={() => setPreview(false)}
          >
            Редактор
          </button>
          <button
            aria-pressed={preview}
            className={preview ? 'is-active' : ''}
            type="button"
            onClick={() => setPreview(true)}
          >
            Предпросмотр
          </button>
        </div>
      </div>

      {preview ? (
        <div className="markdown-preview-shell comment-preview">
          <MarkdownPreview markdown={body} />
        </div>
      ) : (
        <textarea
          aria-label="Текст комментария"
          maxLength={10000}
          rows={4}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Напишите комментарий в Markdown..."
        />
      )}

      <div className="comment-form-foot">
        <span className="field-counter">{body.length}/10000</span>
        <div className="entry-actions">
          {onCancel ? (
            <button
              className="button button--secondary button--small"
              type="button"
              disabled={busy}
              onClick={onCancel}
            >
              Отмена
            </button>
          ) : null}
          <button className="button button--small" type="submit" disabled={busy}>
            {busy ? 'Сохраняем…' : submitLabel}
          </button>
        </div>
      </div>

      {displayedError ? <Alert tone="error">{displayedError}</Alert> : null}
    </form>
  );
}
