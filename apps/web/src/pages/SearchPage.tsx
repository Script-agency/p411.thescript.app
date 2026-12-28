import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  fetchCategories,
  searchEntries,
  type CategoryNode,
  type EntryAuthor,
  type SearchResponse,
} from '../api';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { CopyTextButton } from '../entries/CopyTextButton';
import { EntryFiltersPanel } from '../entries/EntryFiltersPanel';
import { useMediaQuery } from '../entries/useMediaQuery';
import { errorTitle, userErrorMessage } from '../ui/errors';
import { SearchResultCard } from '../search/SearchResultCard';
import {
  SEARCH_SORT_OPTIONS,
  buildSearchPageParams,
  countActiveSearchFilters,
  createDefaultSearchFilters,
  parseSearchFilters,
  type SearchFilters,
} from '../search/search-state';

const PAGE_SIZE = 10;

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKey = searchParams.toString();
  const filters = useMemo(() => parseSearchFilters(new URLSearchParams(searchKey)), [searchKey]);
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const cursor = searchParams.get('cursor') ?? undefined;
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isNarrow = useMediaQuery('(max-width: 768px)');

  useEffect(() => {
    let active = true;

    fetchCategories()
      .then((response) => {
        if (active) {
          setCategories(response.items);
        }
      })
      .catch(() => {
        if (active) {
          setCategories([]);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    searchEntries({
      q: filters.q || undefined,
      page,
      limit: PAGE_SIZE,
      cursor,
      sort: filters.sort,
      categoryId: filters.categoryId || undefined,
      tags: filters.tags.length > 0 ? filters.tags : undefined,
      tagsMode: filters.tags.length > 0 ? filters.tagsMode : undefined,
      authorId: filters.authorId || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      type: filters.type || undefined,
      language: filters.language || undefined,
      isTemplate: filters.isTemplate === '' ? undefined : filters.isTemplate === 'true',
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
  }, [filters, page, cursor, reloadToken]);

  const activeFilterCount = countActiveSearchFilters(filters);
  const filterOnlyCount = countActiveSearchFilters({ ...filters, q: '' });
  const authors = useMemo<EntryAuthor[]>(() => {
    const map = new Map<string, EntryAuthor>();

    for (const item of data?.items ?? []) {
      map.set(item.author.id, item.author);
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

  function applyFilters(next: SearchFilters): void {
    setSearchParams(buildSearchPageParams(next, 1));

    if (isNarrow) {
      setFiltersOpen(false);
    }
  }

  function resetFilters(): void {
    applyFilters({ ...createDefaultSearchFilters(), q: filters.q });
  }

  function clearSearch(): void {
    setSearchParams({});
  }

  function setPage(nextPage: number): void {
    setSearchParams(buildSearchPageParams(filters, nextPage));
  }

  function goNextPage(): void {
    const nextCursor = data?.pagination.nextCursor;

    if (!nextCursor || page >= 100) {
      return;
    }

    setSearchParams(buildSearchPageParams(filters, page + 1, nextCursor));
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <div className="entries-heading">
          <div>
            <p className="eyebrow">Поиск по базе знаний</p>
            <h1 className="auth-title">{filters.q ? `Поиск: ${filters.q}` : 'Поиск'}</h1>
          </div>
          <div className="entries-heading-actions">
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
              aria-controls="search-filters-panel"
              onClick={() => setFiltersOpen((value) => !value)}
            >
              Фильтры ({activeFilterCount})
            </button>
          ) : null}
          {filterOnlyCount > 0 ? (
            <button
              className="button button--secondary button--small"
              type="button"
              onClick={resetFilters}
            >
              Сбросить фильтры
            </button>
          ) : null}
        </div>

        {!isNarrow || filtersOpen ? (
          <div id="search-filters-panel">
            <EntryFiltersPanel
              key={searchKey}
              filters={filters}
              categories={categories}
              authors={authors}
              onApply={applyFilters}
              onReset={resetFilters}
              showQuery={false}
              sortOptions={SEARCH_SORT_OPTIONS}
              ariaLabel="Фильтры поиска"
            />
          </div>
        ) : null}

        {error ? (
          <ErrorState
            title={errorTitle(error, 'Не удалось выполнить поиск')}
            message={userErrorMessage(error, 'Не удалось выполнить поиск')}
            onRetry={() => {
              setError(null);
              setReloadToken((value) => value + 1);
            }}
          />
        ) : null}
        {data === null && !error ? <LoadingState label="Ищем…" /> : null}

        {data && data.items.length === 0 ? (
          <EmptyState
            title={activeFilterCount > 0 ? 'Ничего не найдено' : 'Записей пока нет'}
            description={
              activeFilterCount > 0
                ? 'Попробуйте изменить запрос или снять часть фильтров.'
                : 'Опубликованные материалы появятся здесь.'
            }
            action={
              activeFilterCount > 0 ? (
                <>
                  {filterOnlyCount > 0 ? (
                    <button
                      className="button button--secondary button--small"
                      type="button"
                      onClick={resetFilters}
                    >
                      Снять фильтры
                    </button>
                  ) : null}
                  {filters.q ? (
                    <button
                      className="button button--secondary button--small"
                      type="button"
                      onClick={clearSearch}
                    >
                      Очистить поиск
                    </button>
                  ) : null}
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
            <p className="muted">Найдено: {data.pagination.total}</p>
            <div className="search-results">
              {data.items.map((item) => (
                <SearchResultCard item={item} key={item.id} />
              ))}
            </div>

            <div className="pagination">
              <span className="muted">
                Страница {data.pagination.page} из {Math.max(1, data.pagination.totalPages)}
              </span>
              <div className="pagination-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Назад
                </button>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={
                    !data.pagination.nextCursor ||
                    page >= 100 ||
                    page >= Math.max(1, data.pagination.totalPages)
                  }
                  onClick={goNextPage}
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
