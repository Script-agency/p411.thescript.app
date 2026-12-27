import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Alert } from '../../ui/Alert';
import { EmptyState, ErrorState, ForbiddenState, LimitExceededState, LoadingState } from './index';

describe('StateViews', () => {
  it('renders a loading state with status role, skeleton and reduced-motion friendly markup', () => {
    const html = renderToStaticMarkup(<LoadingState label="Загружаем записи…" />);

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Загружаем записи…');
    expect(html).toContain('state__spinner');
    expect(html).toContain('state__skeleton');
  });

  it('renders an empty state with title, description and action', () => {
    const html = renderToStaticMarkup(
      <EmptyState
        title="Записей пока нет"
        description="Опубликуйте первую запись."
        action={<button type="button">Создать запись</button>}
      />,
    );

    expect(html).toContain('empty-state');
    expect(html).toContain('<h2 class="state__title">Записей пока нет</h2>');
    expect(html).toContain('Опубликуйте первую запись.');
    expect(html).toContain('Создать запись');
  });

  it('renders an error state with reason, next action and retry button', () => {
    const html = renderToStaticMarkup(
      <ErrorState
        title="Не удалось загрузить данные"
        message="Сервер не смог выполнить операцию."
        nextAction="Повторите попытку чуть позже."
        onRetry={() => undefined}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Не удалось загрузить данные');
    expect(html).toContain('Сервер не смог выполнить операцию.');
    expect(html).toContain('Повторите попытку чуть позже.');
    expect(html).toContain('Повторить');
  });

  it('renders forbidden and limit states with icons hidden from assistive tech', () => {
    const forbidden = renderToStaticMarkup(
      <ForbiddenState title="Нужен вход" description="Войдите, чтобы продолжить." />,
    );
    expect(forbidden).toContain('<h1 class="auth-title state__title">Нужен вход</h1>');
    expect(forbidden).toContain('aria-hidden="true"');
    expect(forbidden).toContain('state__icon--forbidden');

    const limit = renderToStaticMarkup(
      <LimitExceededState description="Файл больше 25 МБ." hint="Уменьшите файл." />,
    );
    expect(limit).toContain('role="alert"');
    expect(limit).toContain('Файл больше 25 МБ.');
    expect(limit).toContain('Уменьшите файл.');
    expect(limit).toContain('state__icon--limit');
  });

  it('renders alerts with assertive role for errors and polite status for success', () => {
    const error = renderToStaticMarkup(<Alert tone="error">Не удалось сохранить</Alert>);
    expect(error).toContain('alert--error');
    expect(error).toContain('role="alert"');
    expect(error).toContain('aria-live="assertive"');

    const success = renderToStaticMarkup(<Alert tone="success">Сохранено</Alert>);
    expect(success).toContain('alert--success');
    expect(success).toContain('role="status"');
    expect(success).toContain('aria-live="polite"');
  });
});
