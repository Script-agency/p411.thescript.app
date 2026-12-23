import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createDefaultEntryFilters } from './entry-filters';
import { EntryFiltersPanel } from './EntryFiltersPanel';

describe('EntryFiltersPanel', () => {
  it('renders all filter controls and category descendants', () => {
    const filters = createDefaultEntryFilters();
    const html = renderToStaticMarkup(
      <EntryFiltersPanel
        filters={filters}
        categories={[
          {
            id: 'parent',
            parentId: null,
            name: 'Backend',
            slug: 'backend',
            description: null,
            sortOrder: 1,
            children: [
              {
                id: 'child',
                parentId: 'parent',
                name: 'NestJS',
                slug: 'nestjs',
                description: null,
                sortOrder: 2,
                children: [],
              },
            ],
          },
        ]}
        authors={[]}
        onApply={() => undefined}
        onReset={() => undefined}
      />,
    );

    expect(html).toContain('Поиск');
    expect(html).toContain('Категория');
    expect(html).toContain('Backend');
    expect(html).toContain('NestJS');
    expect(html).toContain('Тип записи');
    expect(html).toContain('Автор');
    expect(html).toContain('Язык');
    expect(html).toContain('Шаблон');
    expect(html).toContain('Дата с');
    expect(html).toContain('Дата по');
    expect(html).toContain('Сортировка');
    expect(html).toContain('Теги');
    expect(html).toContain('Все теги (И)');
    expect(html).toContain('Применить фильтры');
  });
});
