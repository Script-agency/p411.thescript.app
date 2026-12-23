import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AttachmentsSection } from './AttachmentsSection';

describe('AttachmentsSection', () => {
  it('renders upload controls and a size hint for editors', () => {
    const html = renderToStaticMarkup(<AttachmentsSection entryId="entry-1" canUpload />);

    expect(html).toContain('Вложения');
    expect(html).toContain('Выбрать файлы');
    expect(html).toContain('до 25 МБ');
    expect(html).toContain('Загружаем вложения…');
  });
});
