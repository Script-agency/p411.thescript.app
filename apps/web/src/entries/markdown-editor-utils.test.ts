import { describe, expect, it } from 'vitest';

import {
  applyMarkdownBlock,
  applyMarkdownWrap,
  getMarkdownHotkeyAction,
  MARKDOWN_TABLE_BLOCK,
  MARKDOWN_WRAP_SPECS,
  resolveMarkdownEditorMode,
} from './markdown-editor-utils';

describe('markdown editor utilities', () => {
  it('wraps selected text and keeps the selection', () => {
    const result = applyMarkdownWrap('hello world', 6, 11, MARKDOWN_WRAP_SPECS.bold);

    expect(result).toEqual({
      value: 'hello **world**',
      selectionStart: 8,
      selectionEnd: 13,
    });
  });

  it('inserts a placeholder when there is no selection', () => {
    const result = applyMarkdownWrap('', 0, 0, MARKDOWN_WRAP_SPECS.link);

    expect(result.value).toBe('[ссылка](https://)');
    expect(result.selectionStart).toBe(1);
    expect(result.selectionEnd).toBe(7);
  });

  it('inserts a table block and moves the cursor after it', () => {
    const result = applyMarkdownBlock('', 0, 0, MARKDOWN_TABLE_BLOCK);

    expect(result.value).toBe(MARKDOWN_TABLE_BLOCK);
    expect(result.selectionStart).toBe(MARKDOWN_TABLE_BLOCK.length);
    expect(result.selectionEnd).toBe(result.selectionStart);
  });

  it('falls back to editor tabs on narrow screens', () => {
    expect(resolveMarkdownEditorMode('split', true)).toBe('editor');
    expect(resolveMarkdownEditorMode('split', false)).toBe('split');
    expect(resolveMarkdownEditorMode('preview', true)).toBe('preview');
  });

  it('maps Ctrl/Cmd shortcuts to formatting actions', () => {
    expect(getMarkdownHotkeyAction({ key: 'b', ctrlKey: true, metaKey: false })).toBe('bold');
    expect(getMarkdownHotkeyAction({ key: 'I', ctrlKey: false, metaKey: true })).toBe('italic');
    expect(getMarkdownHotkeyAction({ key: 'k', ctrlKey: true, metaKey: false })).toBe('link');
    expect(getMarkdownHotkeyAction({ key: 'b', ctrlKey: false, metaKey: false })).toBeNull();
    expect(
      getMarkdownHotkeyAction({ key: 'b', ctrlKey: true, metaKey: false, altKey: true }),
    ).toBeNull();
  });
});
