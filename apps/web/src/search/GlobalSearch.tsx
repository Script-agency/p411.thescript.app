import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { fetchSearchSuggestions, type SearchSuggestion } from '../api';
import { nextSuggestionIndex } from './suggestion-navigation';

const TYPE_LABELS: Record<SearchSuggestion['type'], string> = {
  entry: 'Запись',
  tag: 'Тег',
  query: 'Запрос',
};

export function GlobalSearch() {
  const navigate = useNavigate();
  const location = useLocation();
  const [value, setValue] = useState(() =>
    location.pathname === '/search' ? (new URLSearchParams(location.search).get('q') ?? '') : '',
  );
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    const query = value.trim();

    if (!focused || query.length < 2) {
      return;
    }

    let active = true;

    const timer = window.setTimeout(() => {
      setOpen(true);
      setLoading(true);
      fetchSearchSuggestions(query, 8)
        .then((response) => {
          if (!active) {
            return;
          }

          setSuggestions(response.items);
          setActiveIndex(-1);
          setOpen(true);
        })
        .catch(() => {
          if (active) {
            setSuggestions([]);
            setOpen(false);
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [value, focused]);

  const activeOptionId = useMemo(
    () => (activeIndex >= 0 ? `global-search-option-${activeIndex}` : undefined),
    [activeIndex],
  );
  const suggestionsVisible = focused && open && (suggestions.length > 0 || loading);

  function chooseSuggestion(suggestion: SearchSuggestion): void {
    setOpen(false);
    setActiveIndex(-1);
    navigate(suggestion.target);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const query = value.trim();
    const params = new URLSearchParams(location.pathname === '/search' ? location.search : '');

    if (query) {
      params.set('q', query);
    } else {
      params.delete('q');
    }

    params.delete('page');
    setOpen(false);
    setActiveIndex(-1);
    navigate({
      pathname: '/search',
      search: params.toString(),
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (!open || suggestions.length === 0) {
      if (event.key === 'ArrowDown' && suggestions.length > 0) {
        setOpen(true);
      }

      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => nextSuggestionIndex(current, suggestions.length, 1));
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => nextSuggestionIndex(current, suggestions.length, -1));
      return;
    }

    if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      const suggestion = suggestions[activeIndex];

      if (suggestion) {
        chooseSuggestion(suggestion);
      }

      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <form className="global-search" role="search" onSubmit={handleSubmit}>
      <input
        className="global-search-input"
        type="search"
        role="combobox"
        value={value}
        maxLength={200}
        placeholder="Поиск по базе знаний"
        aria-label="Поиск по базе знаний"
        aria-haspopup="listbox"
        aria-autocomplete="list"
        aria-expanded={suggestionsVisible}
        aria-controls="global-search-suggestions"
        aria-activedescendant={activeOptionId}
        autoComplete="off"
        onChange={(event) => {
          const nextValue = event.target.value;
          setValue(nextValue);

          if (nextValue.trim().length < 2) {
            setSuggestions([]);
            setOpen(false);
            setLoading(false);
            setActiveIndex(-1);
          }
        }}
        onFocus={() => {
          setFocused(true);
          if (suggestions.length > 0) {
            setOpen(true);
          }
        }}
        onBlur={() => {
          setFocused(false);
          setOpen(false);
          setLoading(false);
        }}
        onKeyDown={handleKeyDown}
      />
      <button className="button button--secondary button--small" type="submit">
        Найти
      </button>

      <div
        className="global-search-suggestions"
        id="global-search-suggestions"
        role="listbox"
        aria-label="Подсказки поиска"
        hidden={!suggestionsVisible}
      >
        {suggestionsVisible && loading && suggestions.length === 0 ? (
          <p className="global-search-status" role="status">
            Ищем…
          </p>
        ) : null}
        {suggestionsVisible
          ? suggestions.map((suggestion, index) => (
              <button
                className={`global-search-suggestion${index === activeIndex ? ' is-active' : ''}`}
                key={`${suggestion.type}-${suggestion.value}`}
                id={`global-search-option-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseSuggestion(suggestion)}
              >
                <span className="global-search-suggestion-type">
                  {TYPE_LABELS[suggestion.type]}
                </span>
                <span>{suggestion.label}</span>
              </button>
            ))
          : null}
      </div>
    </form>
  );
}
