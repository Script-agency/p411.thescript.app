import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { EntryDownloadButton } from './EntryDownloadButton';

describe('EntryDownloadButton', () => {
  it('renders the download control in its idle state', () => {
    const html = renderToStaticMarkup(<EntryDownloadButton entryId="entry-1" />);

    expect(html).toContain('Скачать Markdown');
    expect(html).toContain('type="button"');
    expect(html).toContain('button--secondary');
    expect(html).not.toContain('Готовим файл');
    expect(html).not.toContain('alert--error');
    expect(html).not.toContain('disabled');
    expect(html).not.toContain('aria-busy');
  });

  it('supports a custom class name', () => {
    const html = renderToStaticMarkup(
      <EntryDownloadButton entryId="entry-1" className="button button--small" />,
    );

    expect(html).toContain('class="button button--small"');
  });
});
