import { useEffect, useMemo, useRef, useState } from 'react';

import { copyText } from './clipboard';
import {
  getLanguageLabel,
  highlightCode,
  normalizeLanguage,
  type CodeToken,
} from './code-highlight';

type CodeBlockProps = {
  code: string;
  language?: string | null;
  highlight?: boolean;
};

type CopyState = 'idle' | 'copied' | 'failed';

export function CodeBlock({ code, language, highlight = true }: CodeBlockProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const resetTimer = useRef<number | null>(null);
  const languageLabel = getLanguageLabel(language);
  const normalizedLanguage = normalizeLanguage(language);
  const tokens = useMemo<CodeToken[]>(() => {
    if (!highlight) {
      return [{ type: 'plain', value: code }];
    }

    try {
      return highlightCode(code, language);
    } catch {
      return [{ type: 'plain', value: code }];
    }
  }, [code, highlight, language]);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) {
        window.clearTimeout(resetTimer.current);
      }
    },
    [],
  );

  async function handleCopy(): Promise<void> {
    const copied = await copyText(code);

    setCopyState(copied ? 'copied' : 'failed');

    if (resetTimer.current !== null) {
      window.clearTimeout(resetTimer.current);
    }

    resetTimer.current = window.setTimeout(() => {
      setCopyState('idle');
      resetTimer.current = null;
    }, 1600);
  }

  return (
    <div className="code-block">
      <div className="code-block-head">
        <span className="code-block-language">{languageLabel}</span>
        <button
          className="code-block-copy"
          type="button"
          aria-label="Скопировать код"
          title="Скопировать код"
          onClick={() => void handleCopy()}
        >
          {copyState === 'copied'
            ? 'Скопировано'
            : copyState === 'failed'
              ? 'Не удалось'
              : 'Копировать'}
        </button>
      </div>
      <pre className="code-block-pre">
        <code className={normalizedLanguage ? `language-${normalizedLanguage}` : undefined}>
          {tokens.map((token, index) => (
            <span
              className={
                token.type === 'plain' ? undefined : `code-token code-token--${token.type}`
              }
              key={`${index}-${token.type}`}
            >
              {token.value}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
