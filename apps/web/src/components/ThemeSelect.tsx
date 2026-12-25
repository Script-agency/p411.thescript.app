import type { ChangeEvent } from 'react';

import { useTheme } from '../theme/ThemeProvider';
import { THEME_OPTIONS, parseThemePreference } from '../theme/theme';

export function ThemeSelect() {
  const { preference, setPreference, saving, error } = useTheme();
  const errorId = 'theme-select-error';

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const nextPreference = parseThemePreference(event.target.value);

    if (nextPreference) {
      void setPreference(nextPreference);
    }
  }

  return (
    <div className="theme-control">
      <label className="sr-only" htmlFor="theme-select">
        Тема оформления
      </label>
      <select
        id="theme-select"
        className="theme-select"
        aria-label="Тема оформления"
        aria-describedby={error ? errorId : undefined}
        aria-busy={saving || undefined}
        value={preference}
        disabled={saving}
        onChange={handleChange}
      >
        {THEME_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <span id={errorId} className="theme-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
