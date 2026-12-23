import { describe, expect, it } from 'vitest';

import {
  getLanguageLabel,
  highlightCode,
  normalizeLanguage,
  SUPPORTED_LANGUAGES,
} from './code-highlight';

describe('code highlighting', () => {
  it('supports at least fifteen languages and aliases', () => {
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(15);
    expect(normalizeLanguage('JS')).toBe('javascript');
    expect(normalizeLanguage('ts')).toBe('typescript');
    expect(normalizeLanguage('c++')).toBe('cpp');
    expect(normalizeLanguage('yml')).toBe('yaml');
    expect(normalizeLanguage('docker')).toBe('dockerfile');
    expect(getLanguageLabel('JS')).toBe('JavaScript');
  });

  it('highlights JavaScript keywords, strings, functions and comments', () => {
    const tokens = highlightCode('const x = "hello"; // note\nfunction run() {}', 'javascript');

    expect(tokens.some((token) => token.type === 'keyword' && token.value === 'const')).toBe(true);
    expect(tokens.some((token) => token.type === 'string' && token.value === '"hello"')).toBe(true);
    expect(tokens.some((token) => token.type === 'comment' && token.value === '// note')).toBe(
      true,
    );
    expect(tokens.some((token) => token.type === 'function' && token.value === 'run')).toBe(true);
  });

  it('highlights SQL keywords case-insensitively', () => {
    const tokens = highlightCode('SELECT * FROM users -- note', 'sql');

    expect(tokens.some((token) => token.type === 'keyword' && token.value === 'SELECT')).toBe(true);
    expect(tokens.some((token) => token.type === 'keyword' && token.value === 'FROM')).toBe(true);
    expect(tokens.some((token) => token.type === 'comment' && token.value === '-- note')).toBe(
      true,
    );
  });

  it('highlights Dockerfile instructions', () => {
    const tokens = highlightCode('FROM node:22-alpine\nRUN echo "hi"', 'dockerfile');

    expect(tokens.some((token) => token.type === 'keyword' && token.value === 'FROM')).toBe(true);
    expect(tokens.some((token) => token.type === 'keyword' && token.value === 'RUN')).toBe(true);
  });

  it('falls back to plain text for unknown languages', () => {
    const code = '<script>alert(1)</script>';
    const tokens = highlightCode(code, 'unknown-language');

    expect(tokens).toEqual([{ type: 'plain', value: code }]);
  });

  it('does not throw for any supported language', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      expect(highlightCode('const value = "text" // comment', language.id).length).toBeGreaterThan(
        0,
      );
    }
  });
});
