import { useRef, useState, type KeyboardEvent } from 'react';

import { MarkdownPreview } from './MarkdownPreview';
import {
  applyMarkdownBlock,
  applyMarkdownWrap,
  getMarkdownHotkeyAction,
  MARKDOWN_TABLE_BLOCK,
  MARKDOWN_WRAP_SPECS,
  resolveMarkdownEditorMode,
  type MarkdownEditorMode,
  type MarkdownWrapSpec,
} from './markdown-editor-utils';
import { useMediaQuery } from './useMediaQuery';

type MarkdownEditorProps = {
  value: string;
  onChange: (value: string) => void;
};

export function MarkdownEditor({ value, onChange }: MarkdownEditorProps) {
  const [mode, setMode] = useState<MarkdownEditorMode>('split');
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const effectiveMode = resolveMarkdownEditorMode(mode, isNarrow);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function applyWrap(spec: MarkdownWrapSpec): void {
    const textarea = textareaRef.current;

    if (!textarea) {
      return;
    }

    const result = applyMarkdownWrap(value, textarea.selectionStart, textarea.selectionEnd, spec);

    onChange(result.value);
    window.requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  function applyBlock(block: string): void {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    const result = applyMarkdownBlock(value, start, end, block);

    onChange(result.value);
    window.requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    const action = getMarkdownHotkeyAction(event);

    if (!action) {
      return;
    }

    event.preventDefault();
    applyWrap(MARKDOWN_WRAP_SPECS[action]);
  }

  function keepSelection(event: { preventDefault: () => void }): void {
    event.preventDefault();
  }

  return (
    <div className="markdown-editor-component">
      <div className="markdown-editor-head">
        <span className="field-label">Содержимое</span>
        <div className="markdown-tabs" role="group" aria-label="Режим редактора">
          <button
            type="button"
            aria-pressed={mode === 'editor'}
            className={effectiveMode === 'editor' ? 'is-active' : ''}
            onClick={() => setMode('editor')}
          >
            Редактор
          </button>
          {!isNarrow ? (
            <button
              type="button"
              aria-pressed={mode === 'split'}
              className={effectiveMode === 'split' ? 'is-active' : ''}
              onClick={() => setMode('split')}
            >
              Разделённый
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={mode === 'preview'}
            className={effectiveMode === 'preview' ? 'is-active' : ''}
            onClick={() => setMode('preview')}
          >
            Предпросмотр
          </button>
        </div>
      </div>

      {effectiveMode !== 'preview' ? (
        <div className="markdown-toolbar" aria-label="Форматирование Markdown">
          <button
            type="button"
            title="Заголовок второго уровня"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.heading)}
          >
            H2
          </button>
          <button
            type="button"
            title="Жирный текст (Ctrl/Cmd+B)"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.bold)}
          >
            B
          </button>
          <button
            type="button"
            title="Курсив (Ctrl/Cmd+I)"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.italic)}
          >
            I
          </button>
          <button
            type="button"
            title="Инлайн-код"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.inlineCode)}
          >
            Код
          </button>
          <button
            type="button"
            title="Блок кода"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.codeBlock)}
          >
            Блок кода
          </button>
          <button
            type="button"
            title="Ссылка (Ctrl/Cmd+K)"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.link)}
          >
            Ссылка
          </button>
          <button
            type="button"
            title="Изображение"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.image)}
          >
            Изображение
          </button>
          <button
            type="button"
            title="Цитата"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.quote)}
          >
            Цитата
          </button>
          <button
            type="button"
            title="Список"
            onMouseDown={keepSelection}
            onClick={() => applyWrap(MARKDOWN_WRAP_SPECS.list)}
          >
            Список
          </button>
          <button
            type="button"
            title="Таблица"
            onMouseDown={keepSelection}
            onClick={() => applyBlock(MARKDOWN_TABLE_BLOCK)}
          >
            Таблица
          </button>
        </div>
      ) : null}

      <div className={`markdown-editor-layout markdown-editor-layout--${effectiveMode}`}>
        {effectiveMode !== 'preview' ? (
          <textarea
            ref={textareaRef}
            className="markdown-editor"
            aria-label="Markdown-редактор"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={18}
            placeholder="Напишите статью или вставьте код в Markdown..."
          />
        ) : null}

        {effectiveMode !== 'editor' ? (
          <div className="markdown-preview-shell">
            <MarkdownPreview markdown={value} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
