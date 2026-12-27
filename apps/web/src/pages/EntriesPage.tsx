import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import {
  fetchCategories,
  fetchEntries,
  type CategoryNode,
  type EntryAuthor,
  type EntryListResponse,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { CopyTextButton } from '../entries/CopyTextButton';
import { EntryCard } from '../entries/EntryCard';
import { EntryFiltersPanel } from '../entries/EntryFiltersPanel';
import {
  buildEntrySearchParams,
  countActiveEntryFilters,
  createDefaultEntryFilters,
  flattenCategories,
  parseEntryFilters,
  type EntryFilters,
} from '../entries/entry-filters';
import { useMediaQuery } from '../entries/useMediaQuery';
import { Alert } from '../ui/Alert';
import { errorTitle, userErrorMessage } from '../ui/errors';

const PAGE_SIZE = 10;

export function EntriesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const filterKey = searchParams.toString();
  const filters = useMemo(() => parseEntryFilters(new URLSearchParams(filterKey)), [filterKey]);
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const [data, setData] = useState<EntryListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isNarrow = useMediaQuery('(max-width: 768px)');

  useEffect(() => {
    let active = true;

    fetchCategories()
      .then((response) => {
        if (active) {
          setCategories(response.items);
          setCategoriesError(null);
        }
      })
      .catch(() => {
        if (active) {
          setCategoriesError('Не удалось загрузить категории');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    fetchEntries({
      page,
      pageSize: PAGE_SIZE,
      q: filters.q || undefined,
      categoryId: filters.categoryId || undefined,
      tags: filters.tags.length > 0 ? filters.tags : undefined,
      tagsMode: filters.tags.length > 0 ? filters.tagsMode : undefined,
      authorId: filters.authorId || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      type: filters.type || undefined,
      language: filters.language || undefined,
      isTemplate: filters.isTemplate === '' ? undefined : filters.isTemplate === 'true',
      sort: filters.sort,
    })
      .then((response) => {
        if (!active) {
          return;
        }

        setData(response);
        setError(null);
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setData(null);
        setError(requestError);
      });

    return () => {
      active = false;
    };
  }, [filters, page, reloadToken]);

  const activeFilterCount = countActiveEntryFilters(filters);
  const categoryNames = useMemo(
    () => new Map(flattenCategories(categories).map(({ node }) => [node.id, node.name])),
    [categories],
  );
  const authors = useMemo<EntryAuthor[]>(() => {
    const map = new Map<string, EntryAuthor>();

    for (const entry of data?.items ?? []) {
      map.set(entry.author.id, entry.author);
    }

    if (filters.authorId && !map.has(filters.authorId)) {
      map.set(filters.authorId, {
        id: filters.authorId,
        displayName: filters.authorId,
        avatarUrl: null,
        jobTitle: null,
        stack: null,
      });
    }

    return [...map.values()];
  }, [data, filters.authorId]);

  function applyFilters(next: EntryFilters): void {
    setSearchParams(buildEntrySearchParams(next, 1));

    if (isNarrow) {
      setFiltersOpen(false);
    }
  }

  function resetFilters(): void {
    setSearchParams(buildEntrySearchParams(createDefaultEntryFilters(), 1));
  }

  function setPage(nextPage: number): void {
    setSearchParams(buildEntrySearchParams(filters, nextPage));
  }

  function removeTag(tag: string): void {
    applyFilters({ ...filters, tags: filters.tags.filter((item) => item !== tag) });
  }

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];

  if (filters.q) {
    activeChips.push({
      key: 'q',
      label: `Поиск: ${filters.q}`,
      onRemove: () => applyFilters({ ...filters, q: '' }),
    });
  }

  if (filters.categoryId) {
    activeChips.push({
      key: 'category',
      label: `Категория: ${categoryNames.get(filters.categoryId) ?? filters.categoryId}`,
      onRemove: () => applyFilters({ ...filters, categoryId: '' }),
    });
  }

  for (const tag of filters.tags) {
    activeChips.push({
      key: `tag-${tag}`,
      label: `Тег: ${tag}`,
      onRemove: () => removeTag(tag),
    });
  }

  if (filters.tags.length > 1 && filters.tagsMode === 'or') {
    activeChips.push({
      key: 'tags-mode',
      label: 'Теги: любой из выбранных',
      onRemove: () => applyFilters({ ...filters, tagsMode: 'and' }),
    });
  }

  if (filters.authorId) {
    const authorName = authors.find((author) => author.id === filters.authorId)?.displayName;
    activeChips.push({
      key: 'author',
      label: `Автор: ${authorName ?? filters.authorId}`,
      onRemove: () => applyFilters({ ...filters, authorId: '' }),
    });
  }

  if (filters.dateFrom) {
    activeChips.push({
      key: 'date-from',
      label: `С даты: ${filters.dateFrom}`,
      onRemove: () => applyFilters({ ...filters, dateFrom: '' }),
    });
  }

  if (filters.dateTo) {
    activeChips.push({
      key: 'date-to',
      label: `По дату: ${filters.dateTo}`,
      onRemove: () => applyFilters({ ...filters, dateTo: '' }),
    });
  }

  if (filters.type) {
    activeChips.push({
      key: 'type',
      label: `Тип: ${filters.type === 'article' ? 'статья' : 'фрагмент кода'}`,
      onRemove: () => applyFilters({ ...filters, type: '' }),
    });
  }

  if (filters.language) {
    activeChips.push({
      key: 'language',
      label: `Язык: ${filters.language}`,
      onRemove: () => applyFilters({ ...filters, language: '' }),
    });
  }

  if (filters.isTemplate) {
    activeChips.push({
      key: 'template',
      label: filters.isTemplate === 'true' ? 'Только шаблоны' : 'Без шаблонов',
      onRemove: () => applyFilters({ ...filters, isTemplate: '' }),
    });
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <div className="entries-heading">
          <div>
            <p className="eyebrow">Публичная база знаний</p>
            <h1 className="auth-title">Записи</h1>
          </div>
          <div className="entries-heading-actions">
            {user ? (
              <Link className="button button--small" to="/entries/new">
                Создать запись
              </Link>
            ) : null}
            <CopyTextButton
              className="button button--secondary button--small"
              text={typeof window === 'undefined' ? '' : window.location.href}
              label="Поделиться"
              copiedLabel="Ссылка скопирована"
            />
          </div>
        </div>

        <div className="filter-panel-toolbar">
          {isNarrow ? (
            <button
              className="button button--secondary button--small"
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="entry-filters-panel"
              onClick={() => setFiltersOpen((value) => !value)}
            >
              Фильтры ({activeFilterCount})
            </button>
          ) : null}
          {activeFilterCount > 0 ? (
            <button
              className="button button--secondary button--small"
              type="button"
              onClick={resetFilters}
            >
              Сбросить все
            </button>
          ) : null}
        </div>

        {!isNarrow || filtersOpen ? (
          <div id="entry-filters-panel">
            <EntryFiltersPanel
              key={filterKey}
              filters={filters}
              categories={categories}
              authors={authors}
              onApply={applyFilters}
              onReset={resetFilters}
            />
          </div>
        ) : null}

        {categoriesError ? (
          <Alert tone="error">{categoriesError}. Повторите попытку позже.</Alert>
        ) : null}

        {activeChips.length > 0 ? (
          <div className="active-filters" aria-label="Активные фильтры">
            <span className="active-filters-count">Фильтров: {activeFilterCount}</span>
            <div className="active-filter-chips">
              {activeChips.map((chip) => (
                <span className="filter-chip" key={chip.key}>
                  {chip.label}
                  <button
                    type="button"
                    aria-label={`Убрать фильтр ${chip.label}`}
                    onClick={chip.onRemove}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {error ? (
          <ErrorState
            title={errorTitle(error, 'Не удалось загрузить записи')}
            message={userErrorMessage(error, 'Не удалось загрузить записи')}
            onRetry={() => {
              setError(null);
              setReloadToken((value) => value + 1);
            }}
          />
        ) : null}
        {data === null && !error ? <LoadingState label="Загружаем записи…" /> : null}

        {data && data.items.length === 0 ? (
          <EmptyState
            title={activeFilterCount > 0 ? 'Ничего не найдено' : 'Записей нет'}
            description={
              activeFilterCount > 0
                ? 'Попробуйте изменить или снять часть фильтров.'
                : 'Опубликованные материалы появятся здесь.'
            }
            action={
              activeFilterCount > 0 ? (
                <>
                  <button
                    className="button button--secondary button--small"
                    type="button"
                    onClick={resetFilters}
                  >
                    Снять фильтры
                  </button>
                  <button
                    className="button button--secondary button--small"
                    type="button"
                    disabled
                    title="Доступно после подключения ИИ"
                  >
                    Спросить ИИ
                  </button>
                </>
              ) : undefined
            }
          />
        ) : null}

        {data && data.items.length > 0 ? (
          <>
            <div className="entry-list">
              {data.items.map((entry) => (
                <EntryCard entry={entry} key={entry.id} />
              ))}
            </div>

            <div className="pagination">
              <span className="muted">Всего записей: {data.pagination.total}</span>
              <div className="pagination-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Назад
                </button>
                <span className="muted">
                  {data.pagination.page} / {Math.max(1, data.pagination.totalPages)}
                </span>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Вперёд
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
