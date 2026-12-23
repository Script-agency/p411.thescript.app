import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CommentForm } from './CommentForm';

describe('CommentForm', () => {
  it('renders editor, preview switch and submit action', () => {
    const html = renderToStaticMarkup(
      <CommentForm submitLabel="Добавить комментарий" onSubmit={async () => true} />,
    );

    expect(html).toContain('Комментарий');
    expect(html).toContain('Редактор');
    expect(html).toContain('Предпросмотр');
    expect(html).toContain('aria-label="Текст комментария"');
    expect(html).toContain('Добавить комментарий');
    expect(html).toContain('0/10000');
  });
});
