import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  ApiError,
  autocompleteTags,
  fetchCategories,
  type CategoryNode,
  type EntryTag,
  type EntryType,
} from '../api';
import { ENTRY_TYPE_LABELS } from './entry-ui';
import { MarkdownPreview } from './MarkdownPreview';

export type EntryFormValues = {
  type: EntryType;
  title: string;
  description: string;
  categoryId: string | null;
  language: string;
  tags: string[];
  bodyMd: string;
};

type EntryEditorFormProps = {
  mode: 'create' | 'edit';
  initialValues: EntryFormValues;
  allowPublish: boolean;
  onSubmit: (values: EntryFormValues, publish: boolean) => Promise<void>;
  onCancelPath: string;
};

const LANGUAGE_OPTIONS = [
  'javascript',
  'typescript',
  'python',
  'java',
  'csharp',
  'cpp',
  'go',
  'php',
  'ruby',
  'rust',
  'kotlin',
  'swift',
  'sql',
  'bash',
  'powershell',
  'yaml',
  'json',
  'html',
  'css',
  'dockerfile',
];

function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function flattenCategories(
  categories: CategoryNode[],
  depth = 0,
): Array<{ node: CategoryNode; depth: number }> {
  return categories.flatMap((node) => [
    { node, depth },
    ...flattenCategories(node.children, depth + 1),
  ]);
}

export function EntryEditorForm({
  mode,
  initialValues,
  allowPublish,
  onSubmit,
  onCancelPath,
}: EntryEditorFormProps) {
  const [type, setType] = useState<EntryType>(initialValues.type);
  const [title, setTitle] = useState(initialValues.title);
  const [description, setDescription] = useState(initialValues.description);
  const [categoryId, setCategoryId] = useState(initialValues.categoryId ?? '');
  const [language, setLanguage] = useState(initialValues.language ?? '');
  const [bodyMd, setBodyMd] = useState(initialValues.bodyMd);
  const [tags, setTags] = useState<string[]>(initialValues.tags);
  const [tagInput, setTagInput] = useState('');
  const [tagSuggestions, setTagSuggestions] = useState<EntryTag[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'editor' | 'preview'>('editor');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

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
          setCategoriesError('Не удалось загрузить категории');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const query = tagInput.trim();

    if (!query) {
      return;
    }

    let active = true;
    const timeout = window.setTimeout(() => {
      autocompleteTags(query)
        .then((response) => {
          if (active) {
            setTagSuggestions(response.items.filter((tag) => !tags.includes(tag.name)));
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
      window.clearTimeout(timeout);
    };
  }, [tagInput, tags]);

  function addTags(raw: string): void {
    const next = [...tags];

    for (const candidate of raw.split(',')) {
      const normalized = normalizeTag(candidate);

      if (!normalized || next.includes(normalized)) {
        continue;
      }

      if (next.length >= 10) {
        setFormError('На запись можно добавить не более 10 тегов.');
        break;
      }

      if (normalized.length > 50) {
        setFormError('Длина тега не должна превышать 50 символов.');
        continue;
      }

      next.push(normalized);
    }

    setTags(next);
    setTagInput('');
    setTagSuggestions([]);
  }

  function removeTag(tag: string): void {
    setTags((current) => current.filter((item) => item !== tag));
  }

  function applyWrap(prefix: string, suffix: string, placeholder: string): void {
    const textarea = bodyRef.current;

    if (!textarea) {
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = bodyMd.slice(start, end) || placeholder;
    const next = `${bodyMd.slice(0, start)}${prefix}${selected}${suffix}${bodyMd.slice(end)}`;

    setBodyMd(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  }

  function insertBlock(block: string): void {
    const textarea = bodyRef.current;
    const start = textarea?.selectionStart ?? bodyMd.length;
    const end = textarea?.selectionEnd ?? bodyMd.length;
    const next = `${bodyMd.slice(0, start)}${block}${bodyMd.slice(end)}`;

    setBodyMd(next);
    window.requestAnimationFrame(() => {
      textarea?.focus();
      const position = start + block.length;
      textarea?.setSelectionRange(position, position);
    });
  }

  async function submit(publish: boolean): Promise<void> {
    if (saving) {
      return;
    }

    const pendingTags = tagInput
      .split(',')
      .map((tag) => normalizeTag(tag))
      .filter(Boolean);
    const finalTags = [...new Set([...tags, ...pendingTags])];

    if (finalTags.length > 10) {
      setFormError('На запись можно добавить не более 10 тегов.');
      return;
    }

    if (finalTags.some((tag) => tag.length > 50)) {
      setFormError('Длина тега не должна превышать 50 символов.');
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      await onSubmit(
        {
          type,
          title: title.trim(),
          description: description.trim(),
          categoryId: categoryId || null,
          language: language.trim(),
          tags: finalTags,
          bodyMd,
        },
        publish,
      );
    } catch (requestError) {
      setFormError(
        requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить запись',
      );
    } finally {
      setSaving(false);
    }
  }

  const categoryOptions = flattenCategories(categories);
  const canPublish = allowPublish;

  return (
    <form
      className={`entry-editor entry-editor--${viewMode}`}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      {formError ? <p className="alert alert--error">{formError}</p> : null}

      <div className="entry-editor-grid">
        <label>
          <span>Тип</span>
          <select value={type} onChange={(event) => setType(event.target.value as EntryType)}>
            {(Object.keys(ENTRY_TYPE_LABELS) as EntryType[]).map((entryType) => (
              <option key={entryType} value={entryType}>
                {ENTRY_TYPE_LABELS[entryType]}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Категория</span>
          <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Без категории</option>
            {categoryOptions.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {'— '.repeat(depth)}
                {node.name}
              </option>
            ))}
          </select>
          {categoriesError ? <span className="field-error">{categoriesError}</span> : null}
        </label>
      </div>

      <label>
        <span className="field-label-row">
          <span>Заголовок</span>
          <span className="field-counter">{title.length}/200</span>
        </span>
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Например, Retry запроса с проверкой ошибки"
          required
          minLength={3}
          maxLength={200}
        />
      </label>

      <label>
        <span className="field-label-row">
          <span>Описание</span>
          <span className="field-counter">{description.length}/2000</span>
        </span>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="Кратко опишите, что содержит запись"
        />
      </label>

      <div className="entry-editor-grid">
        <label>
          <span className="field-label-row">
            <span>Язык программирования</span>
            <span className="field-counter">{language.length}/50</span>
          </span>
          <input
            type="text"
            list="entry-languages"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            maxLength={50}
            placeholder="typescript"
          />
          <datalist id="entry-languages">
            {LANGUAGE_OPTIONS.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        </label>

        <div>
          <div className="field-label-row">
            <span className="field-label">Теги</span>
            <span className="field-counter">{tags.length}/10</span>
          </div>
          <div className="tag-picker">
            {tags.map((tag) => (
              <span className="tag tag--removable" key={tag}>
                {tag}
                <button
                  type="button"
                  aria-label={`Удалить тег ${tag}`}
                  onClick={() => removeTag(tag)}
                >
                  ×
                </button>
              </span>
            ))}
            <div className="tag-input-row">
              <input
                type="text"
                value={tagInput}
                onChange={(event) => {
                  setTagInput(event.target.value);

                  if (!event.target.value.trim()) {
                    setTagSuggestions([]);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ',') {
                    event.preventDefault();
                    addTags(`${tagInput},`);
                  }
                }}
                placeholder="Добавить тег"
              />
              <button
                className="button button--secondary button--small"
                type="button"
                onClick={() => addTags(`${tagInput},`)}
                disabled={!tagInput.trim()}
              >
                Добавить
              </button>
            </div>
            {tagSuggestions.length > 0 ? (
              <div className="tag-suggestions">
                {tagSuggestions.map((suggestion) => (
                  <button
                    className="tag tag--suggestion"
                    type="button"
                    key={suggestion.id}
                    onClick={() => addTags(`${suggestion.name},`)}
                  >
                    {suggestion.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="markdown-editor-head">
        <span className="field-label">Содержимое</span>
        <div className="markdown-tabs" role="tablist" aria-label="Режим редактора">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'editor'}
            className={viewMode === 'editor' ? 'is-active' : ''}
            onClick={() => setViewMode('editor')}
          >
            Редактор
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'preview'}
            className={viewMode === 'preview' ? 'is-active' : ''}
            onClick={() => setViewMode('preview')}
          >
            Предпросмотр
          </button>
        </div>
      </div>

      <div className="markdown-toolbar" aria-label="Форматирование Markdown">
        <button type="button" onClick={() => applyWrap('## ', '', 'Заголовок')}>
          H2
        </button>
        <button type="button" onClick={() => applyWrap('**', '**', 'жирный текст')}>
          B
        </button>
        <button type="button" onClick={() => applyWrap('*', '*', 'курсив')}>
          I
        </button>
        <button type="button" onClick={() => applyWrap('`', '`', 'код')}>
          Код
        </button>
        <button type="button" onClick={() => applyWrap('```\n', '\n```', 'код')}>
          Блок кода
        </button>
        <button type="button" onClick={() => applyWrap('[', '](https://)', 'ссылка')}>
          Ссылка
        </button>
        <button type="button" onClick={() => applyWrap('![', '](https://)', 'изображение')}>
          Изображение
        </button>
        <button type="button" onClick={() => applyWrap('> ', '', 'цитата')}>
          Цитата
        </button>
        <button type="button" onClick={() => applyWrap('- ', '', 'пункт')}>
          Список
        </button>
        <button
          type="button"
          onClick={() =>
            insertBlock('\n| Колонка 1 | Колонка 2 |\n| --- | --- |\n| Значение | Значение |\n')
          }
        >
          Таблица
        </button>
      </div>

      {viewMode === 'editor' ? (
        <textarea
          ref={bodyRef}
          className="markdown-editor"
          value={bodyMd}
          onChange={(event) => setBodyMd(event.target.value)}
          rows={18}
          placeholder="Напишите статью или вставьте код в Markdown..."
        />
      ) : (
        <div className="markdown-preview-shell">
          <MarkdownPreview markdown={bodyMd} />
        </div>
      )}

      <div className="entry-actions">
        <button className="button" type="submit" disabled={saving}>
          {saving ? 'Сохраняем…' : mode === 'create' ? 'Сохранить черновик' : 'Сохранить'}
        </button>
        {canPublish ? (
          <button
            className="button button--secondary"
            type="button"
            disabled={saving}
            onClick={() => void submit(true)}
          >
            {saving ? 'Сохраняем…' : 'Опубликовать'}
          </button>
        ) : null}
        <Link className="button button--secondary" to={onCancelPath}>
          Отмена
        </Link>
      </div>
    </form>
  );
}
