import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';

import {
  autocompleteTags,
  type CategoryNode,
  type EntryAuthor,
  type EntryTag,
  type EntryType,
} from '../api';
import { Alert } from '../ui/Alert';
import {
  ENTRY_FILTER_LANGUAGES,
  ENTRY_FILTER_SORTS,
  flattenCategories,
  isUuid,
  normalizeFilterTag,
  type EntryFilters,
} from './entry-filters';

type EntryFiltersPanelProps = {
  filters: EntryFilters;
  categories: CategoryNode[];
  authors: EntryAuthor[];
  onApply: (filters: EntryFilters) => void;
  onReset: () => void;
  showQuery?: boolean;
  sortOptions?: ReadonlyArray<{ value: string; label: string }>;
  ariaLabel?: string;
};

const DEFAULT_SORT_OPTIONS = ENTRY_FILTER_SORTS.map((value) => ({ value, label: value }));

export function EntryFiltersPanel({
  filters,
  categories,
  authors,
  onApply,
  onReset,
  showQuery = true,
  sortOptions = DEFAULT_SORT_OPTIONS,
  ariaLabel = 'Фильтры записей',
}: EntryFiltersPanelProps) {
  const [q, setQ] = useState(filters.q);
  const [categoryId, setCategoryId] = useState(filters.categoryId);
  const [tags, setTags] = useState<string[]>(filters.tags);
  const [tagsMode, setTagsMode] = useState<'and' | 'or'>(filters.tagsMode);
  const [tagInput, setTagInput] = useState('');
  const [tagSuggestions, setTagSuggestions] = useState<EntryTag[]>([]);
  const [authorId, setAuthorId] = useState(filters.authorId);
  const [dateFrom, setDateFrom] = useState(filters.dateFrom);
  const [dateTo, setDateTo] = useState(filters.dateTo);
  const [type, setType] = useState<EntryType | ''>(filters.type);
  const [language, setLanguage] = useState(filters.language);
  const [isTemplate, setIsTemplate] = useState(filters.isTemplate);
  const [sort, setSort] = useState(filters.sort);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const query = tagInput.trim();

    if (!query) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      autocompleteTags(query)
        .then((response) => {
          if (active) {
            setTagSuggestions(response.items);
          }
        })
        .catch(() => {
          if (active) {
            setTagSuggestions([]);
          }
        });
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [tagInput]);

  function addTag(raw: string): void {
    const normalized = normalizeFilterTag(raw);

    if (!normalized || tags.includes(normalized) || tags.length >= 10) {
      return;
    }

    setTags((current) => [...current, normalized]);
    setTagInput('');
    setTagSuggestions([]);
  }

  function removeTag(tag: string): void {
    setTags((current) => current.filter((item) => item !== tag));
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      addTag(tagInput);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (authorId.trim() && !isUuid(authorId)) {
      setFormError('ID автора должен быть UUID.');
      return;
    }

    if (dateFrom && dateTo && dateFrom > dateTo) {
      setFormError('Дата «с» не может быть позже даты «по».');
      return;
    }

    setFormError(null);
    onApply({
      q: q.trim(),
      categoryId,
      tags,
      tagsMode,
      authorId: authorId.trim(),
      dateFrom,
      dateTo,
      type,
      language: language.trim(),
      isTemplate,
      sort,
    });
  }

  const categoryOptions = flattenCategories(categories);
  const authorOptions = [...new Map(authors.map((author) => [author.id, author])).values()];

  return (
    <form className="entry-filters-panel" aria-label={ariaLabel} onSubmit={handleSubmit}>
      <div className="filter-grid">
        {showQuery ? (
          <label>
            <span>Поиск</span>
            <input
              type="search"
              value={q}
              maxLength={200}
              placeholder="Заголовок или описание"
              onChange={(event) => setQ(event.target.value)}
            />
          </label>
        ) : null}

        <label>
          <span>Категория</span>
          <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Все категории</option>
            {categoryOptions.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {'— '.repeat(depth)}
                {node.name}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Тип записи</span>
          <select value={type} onChange={(event) => setType(event.target.value as EntryType | '')}>
            <option value="">Все типы</option>
            <option value="article">Статья</option>
            <option value="snippet">Фрагмент кода</option>
          </select>
        </label>

        <label>
          <span>Автор</span>
          <input
            type="text"
            list="filter-authors"
            value={authorId}
            placeholder="UUID автора"
            onChange={(event) => setAuthorId(event.target.value)}
          />
          <datalist id="filter-authors">
            {authorOptions.map((author) => (
              <option key={author.id} value={author.id}>
                {author.displayName}
              </option>
            ))}
          </datalist>
        </label>

        <label>
          <span>Язык</span>
          <input
            type="text"
            list="filter-languages"
            value={language}
            maxLength={50}
            placeholder="typescript"
            onChange={(event) => setLanguage(event.target.value)}
          />
          <datalist id="filter-languages">
            {ENTRY_FILTER_LANGUAGES.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </label>

        <label>
          <span>Шаблон</span>
          <select
            value={isTemplate}
            onChange={(event) => setIsTemplate(event.target.value as '' | 'true' | 'false')}
          >
            <option value="">Все записи</option>
            <option value="true">Только шаблоны</option>
            <option value="false">Без шаблонов</option>
          </select>
        </label>

        <label>
          <span>Дата с</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </label>

        <label>
          <span>Дата по</span>
          <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
        </label>

        <label>
          <span>Сортировка</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            {sortOptions.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="filter-tags">
        <div className="filter-tags-head">
          <span>Теги</span>
          <select
            aria-label="Совпадение тегов"
            value={tagsMode}
            onChange={(event) => setTagsMode(event.target.value as 'and' | 'or')}
          >
            <option value="and">Все теги (И)</option>
            <option value="or">Любой тег (ИЛИ)</option>
          </select>
        </div>

        <div className="filter-tag-input">
          <input
            type="text"
            value={tagInput}
            maxLength={50}
            placeholder="Начните вводить тег"
            aria-label="Добавить тег"
            onChange={(event) => {
              setTagInput(event.target.value);

              if (!event.target.value.trim()) {
                setTagSuggestions([]);
              }
            }}
            onKeyDown={handleTagKeyDown}
          />
          <button
            className="button button--secondary button--small"
            type="button"
            onClick={() => addTag(tagInput)}
          >
            Добавить
          </button>
        </div>

        {tagSuggestions.length > 0 ? (
          <div className="tag-suggestions">
            {tagSuggestions.map((tag) => (
              <button
                className="tag tag--suggestion"
                type="button"
                key={tag.id}
                onClick={() => addTag(tag.slug)}
              >
                {tag.name}
              </button>
            ))}
          </div>
        ) : null}

        {tags.length > 0 ? (
          <div className="entry-tags filter-tags-list">
            {tags.map((tag) => (
              <span className="tag filter-chip" key={tag}>
                {tag}
                <button
                  type="button"
                  aria-label={`Убрать тег ${tag}`}
                  onClick={() => removeTag(tag)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="muted">Теги не выбраны. Максимум 10.</p>
        )}
      </div>

      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <div className="filter-actions">
        <button className="button button--small" type="submit">
          Применить фильтры
        </button>
        <button className="button button--secondary button--small" type="button" onClick={onReset}>
          Сбросить
        </button>
      </div>
    </form>
  );
}
