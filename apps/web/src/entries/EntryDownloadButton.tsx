import { useState } from 'react';

import { downloadEntryMarkdown } from '../api';
import { triggerBlobDownload } from './entry-export';
import { entryActionErrorMessage } from './entry-ui';

type EntryDownloadButtonProps = {
  entryId: string;
  className?: string;
};

export function EntryDownloadButton({
  entryId,
  className = 'button button--secondary button--small',
}: EntryDownloadButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDownload(): Promise<void> {
    if (busy) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const { blob, fileName } = await downloadEntryMarkdown(entryId);
      triggerBlobDownload(blob, fileName);
    } catch (requestError) {
      setError(entryActionErrorMessage(requestError, 'Не удалось скачать запись в Markdown'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className={className}
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void handleDownload()}
      >
        {busy ? 'Готовим файл…' : 'Скачать Markdown'}
      </button>
      {error ? (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
