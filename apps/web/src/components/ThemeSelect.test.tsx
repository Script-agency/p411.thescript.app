import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeSelect } from './ThemeSelect';

const themeState = vi.hoisted(() => ({
  preference: 'dark' as 'dark' | 'light' | 'system',
  resolvedTheme: 'dark' as 'dark' | 'light',
  saving: false,
  error: null as string | null,
}));

vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({
    ...themeState,
    setPreference: vi.fn(),
  }),
}));

function renderSelect(): string {
  return renderToStaticMarkup(<ThemeSelect />);
}

function findOption(html: string, value: string): string {
  const options = html.match(/<option\b[^>]*>.*?<\/option>/g) ?? [];

  return options.find((option) => option.includes(`value="${value}"`)) ?? '';
}

describe('ThemeSelect', () => {
  beforeEach(() => {
    themeState.preference = 'dark';
    themeState.resolvedTheme = 'dark';
    themeState.saving = false;
    themeState.error = null;
  });

  it('renders an accessible labelled select with all theme options and dark selected', () => {
    const html = renderSelect();
    const select = html.match(/<select\b[^>]*>/)?.[0] ?? '';

    expect(html).toContain('class="theme-control"');
    expect(html).toContain('<label class="sr-only" for="theme-select">Тема оформления</label>');
    expect(select).toContain('id="theme-select"');
    expect(select).toContain('class="theme-select"');
    expect(select).toContain('aria-label="Тема оформления"');
    expect(select).not.toContain('disabled');
    expect(select).not.toContain('aria-busy');
    expect(select).not.toContain('aria-describedby');
    expect(findOption(html, 'dark')).toContain('selected');
    expect(findOption(html, 'dark')).toContain('Тёмная');
    expect(findOption(html, 'light')).toContain('Светлая');
    expect(findOption(html, 'system')).toContain('Системная');
    expect(findOption(html, 'light')).not.toContain('selected');
    expect(findOption(html, 'system')).not.toContain('selected');
    expect(html.indexOf('value="dark"')).toBeLessThan(html.indexOf('value="light"'));
    expect(html.indexOf('value="light"')).toBeLessThan(html.indexOf('value="system"'));
    expect(html).not.toContain('theme-error');
  });

  it('reflects a non-default preference from the theme context', () => {
    themeState.preference = 'system';
    themeState.resolvedTheme = 'light';

    const html = renderSelect();

    expect(findOption(html, 'system')).toContain('selected');
    expect(findOption(html, 'dark')).not.toContain('selected');
    expect(findOption(html, 'light')).not.toContain('selected');
  });

  it('renders a saving state as a disabled select with aria-busy', () => {
    themeState.saving = true;

    const html = renderSelect();
    const select = html.match(/<select\b[^>]*>/)?.[0] ?? '';

    expect(select).toContain('disabled');
    expect(select).toContain('aria-busy="true"');
  });

  it('renders an accessible error and associates it with the select', () => {
    themeState.error = 'Не удалось сохранить тему. Проверьте соединение — изменение отменено.';

    const html = renderSelect();
    const select = html.match(/<select\b[^>]*>/)?.[0] ?? '';

    expect(select).toContain('aria-describedby="theme-select-error"');
    expect(html).toContain(
      '<span id="theme-select-error" class="theme-error" role="alert">Не удалось сохранить тему. Проверьте соединение — изменение отменено.</span>',
    );
  });
});
