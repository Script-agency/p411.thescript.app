export type MarkdownEditorMode = 'editor' | 'split' | 'preview';

export type MarkdownWrapSpec = {
  prefix: string;
  suffix: string;
  placeholder: string;
};

export type MarkdownEditResult = {
  value: string;
  selectionStart: number;
  selectionEnd: number;
};

export type MarkdownHotkeyAction = 'bold' | 'italic' | 'link';

export const MARKDOWN_WRAP_SPECS = {
  heading: { prefix: '## ', suffix: '', placeholder: 'Заголовок' },
  bold: { prefix: '**', suffix: '**', placeholder: 'жирный текст' },
  italic: { prefix: '*', suffix: '*', placeholder: 'курсив' },
  inlineCode: { prefix: '`', suffix: '`', placeholder: 'код' },
  codeBlock: { prefix: '```\n', suffix: '\n```', placeholder: 'код' },
  link: { prefix: '[', suffix: '](https://)', placeholder: 'ссылка' },
  image: { prefix: '![', suffix: '](https://)', placeholder: 'изображение' },
  quote: { prefix: '> ', suffix: '', placeholder: 'цитата' },
  list: { prefix: '- ', suffix: '', placeholder: 'пункт' },
} satisfies Record<string, MarkdownWrapSpec>;

export const MARKDOWN_TABLE_BLOCK =
  '\n| Колонка 1 | Колонка 2 |\n| --- | --- |\n| Значение | Значение |\n';

export function applyMarkdownWrap(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  spec: MarkdownWrapSpec,
): MarkdownEditResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end) || spec.placeholder;
  const nextValue = `${value.slice(0, start)}${spec.prefix}${selected}${spec.suffix}${value.slice(end)}`;

  return {
    value: nextValue,
    selectionStart: start + spec.prefix.length,
    selectionEnd: start + spec.prefix.length + selected.length,
  };
}

export function applyMarkdownBlock(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  block: string,
): MarkdownEditResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const nextValue = `${value.slice(0, start)}${block}${value.slice(end)}`;

  return {
    value: nextValue,
    selectionStart: start + block.length,
    selectionEnd: start + block.length,
  };
}

export function resolveMarkdownEditorMode(
  mode: MarkdownEditorMode,
  isNarrow: boolean,
): MarkdownEditorMode {
  return isNarrow && mode === 'split' ? 'editor' : mode;
}

export function getMarkdownHotkeyAction(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey?: boolean;
}): MarkdownHotkeyAction | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null;
  }

  switch (event.key.toLowerCase()) {
    case 'b':
      return 'bold';
    case 'i':
      return 'italic';
    case 'k':
      return 'link';
    default:
      return null;
  }
}
