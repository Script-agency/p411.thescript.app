import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ConfirmDialog, ConfirmProvider, useConfirm } from './confirm';

function HookProbe() {
  const confirm = useConfirm();
  return <button type="button">confirm:{typeof confirm}</button>;
}

describe('ConfirmDialog', () => {
  it('renders an accessible alertdialog with title, description and actions', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog
        title="Удаление записи"
        message="Удалить запись «Тест»?"
        confirmLabel="Удалить"
        tone="danger"
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    );

    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="confirm-dialog-title"');
    expect(html).toContain('aria-describedby="confirm-dialog-description"');
    expect(html).toContain('id="confirm-dialog-title"');
    expect(html).toContain('Удаление записи');
    expect(html).toContain('id="confirm-dialog-description"');
    expect(html).toContain('Удалить запись «Тест»?');
    expect(html).toContain('class="confirm-dialog confirm-dialog--danger"');
    expect(html).toContain('button--danger');
    expect(html).toContain('type="button"');
    expect(html).toContain('Отмена');
    expect(html).toContain('Удалить');
  });

  it('omits aria-describedby when there is no message', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog title="Продолжить?" onConfirm={() => undefined} onCancel={() => undefined} />,
    );

    expect(html).toContain('role="alertdialog"');
    expect(html).not.toContain('aria-describedby');
    expect(html).toContain('Подтвердить');
  });

  it('provides a confirm function via context and outside the provider', () => {
    const inside = renderToStaticMarkup(
      <ConfirmProvider>
        <HookProbe />
      </ConfirmProvider>,
    );
    expect(inside).toContain('confirm:function');
    expect(inside).not.toContain('role="alertdialog"');

    const outside = renderToStaticMarkup(<HookProbe />);
    expect(outside).toContain('confirm:function');
  });
});
