export const SUPPORTED_LANGUAGES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'java', label: 'Java' },
  { id: 'csharp', label: 'C#' },
  { id: 'cpp', label: 'C/C++' },
  { id: 'go', label: 'Go' },
  { id: 'php', label: 'PHP' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'rust', label: 'Rust' },
  { id: 'kotlin', label: 'Kotlin' },
  { id: 'swift', label: 'Swift' },
  { id: 'sql', label: 'SQL' },
  { id: 'bash', label: 'Bash' },
  { id: 'powershell', label: 'PowerShell' },
  { id: 'yaml', label: 'YAML' },
  { id: 'json', label: 'JSON' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'dockerfile', label: 'Dockerfile' },
] as const;

export type CanonicalLanguage = (typeof SUPPORTED_LANGUAGES)[number]['id'];

type LanguageConfig = {
  keywords: Set<string>;
  lineComments: string[];
  blockComments: Array<[string, string]>;
  stringDelimiters: string[];
  caseInsensitive?: boolean;
};

export type CodeTokenType =
  'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'function' | 'literal';

export type CodeToken = {
  type: CodeTokenType;
  value: string;
};

const LANGUAGE_ALIASES: Record<string, CanonicalLanguage> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  cs: 'csharp',
  'c#': 'csharp',
  c: 'cpp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  h: 'cpp',
  hpp: 'cpp',
  golang: 'go',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  pwsh: 'powershell',
  yml: 'yaml',
  xml: 'html',
  scss: 'css',
  sass: 'css',
  less: 'css',
  docker: 'dockerfile',
};

const LITERAL_WORDS = new Set(['true', 'false', 'null', 'undefined', 'none', 'nil']);

function words(...values: string[]): Set<string> {
  return new Set(values);
}

const JS_KEYWORDS = words(
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'export',
  'extends',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'let',
  'new',
  'of',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'as',
  'is',
  'interface',
  'type',
  'enum',
  'implements',
  'namespace',
  'declare',
  'abstract',
  'readonly',
  'public',
  'private',
  'protected',
);

const JAVA_KEYWORDS = words(
  'abstract',
  'assert',
  'boolean',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'continue',
  'default',
  'do',
  'double',
  'else',
  'enum',
  'extends',
  'final',
  'finally',
  'float',
  'for',
  'if',
  'implements',
  'import',
  'instanceof',
  'int',
  'interface',
  'long',
  'native',
  'new',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'short',
  'static',
  'strictfp',
  'super',
  'switch',
  'synchronized',
  'this',
  'throw',
  'throws',
  'transient',
  'try',
  'void',
  'volatile',
  'while',
  'record',
  'sealed',
  'permits',
  'var',
);

const CSHARP_KEYWORDS = words(
  ...JAVA_KEYWORDS,
  'async',
  'await',
  'base',
  'bool',
  'decimal',
  'delegate',
  'event',
  'explicit',
  'extern',
  'fixed',
  'foreach',
  'implicit',
  'in',
  'internal',
  'is',
  'lock',
  'namespace',
  'object',
  'operator',
  'out',
  'override',
  'params',
  'ref',
  'sbyte',
  'string',
  'struct',
  'typeof',
  'uint',
  'ulong',
  'unchecked',
  'unsafe',
  'ushort',
  'using',
  'virtual',
  'get',
  'set',
  'init',
  'with',
  'record',
);

const CPP_KEYWORDS = words(
  'alignas',
  'alignof',
  'auto',
  'bool',
  'break',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'constexpr',
  'continue',
  'default',
  'delete',
  'do',
  'double',
  'else',
  'enum',
  'explicit',
  'extern',
  'false',
  'float',
  'for',
  'friend',
  'if',
  'inline',
  'int',
  'long',
  'mutable',
  'namespace',
  'new',
  'noexcept',
  'nullptr',
  'operator',
  'private',
  'protected',
  'public',
  'register',
  'return',
  'short',
  'signed',
  'sizeof',
  'static',
  'struct',
  'switch',
  'template',
  'this',
  'throw',
  'try',
  'typedef',
  'typename',
  'union',
  'unsigned',
  'using',
  'virtual',
  'void',
  'volatile',
  'while',
  'include',
  'define',
);

const GO_KEYWORDS = words(
  'break',
  'case',
  'chan',
  'const',
  'continue',
  'default',
  'defer',
  'else',
  'fallthrough',
  'for',
  'func',
  'go',
  'goto',
  'if',
  'import',
  'interface',
  'map',
  'package',
  'range',
  'return',
  'select',
  'struct',
  'switch',
  'type',
  'var',
);

const PHP_KEYWORDS = words(
  'abstract',
  'and',
  'array',
  'as',
  'break',
  'callable',
  'case',
  'catch',
  'class',
  'clone',
  'const',
  'continue',
  'declare',
  'default',
  'do',
  'echo',
  'else',
  'elseif',
  'empty',
  'enddeclare',
  'endfor',
  'endforeach',
  'endif',
  'endswitch',
  'endwhile',
  'eval',
  'exit',
  'extends',
  'final',
  'finally',
  'fn',
  'for',
  'foreach',
  'function',
  'global',
  'goto',
  'if',
  'implements',
  'include',
  'include_once',
  'instanceof',
  'insteadof',
  'interface',
  'isset',
  'list',
  'match',
  'namespace',
  'new',
  'or',
  'print',
  'private',
  'protected',
  'public',
  'readonly',
  'require',
  'require_once',
  'return',
  'static',
  'switch',
  'throw',
  'trait',
  'try',
  'unset',
  'use',
  'var',
  'while',
  'xor',
  'yield',
  'true',
  'false',
  'null',
);

const RUBY_KEYWORDS = words(
  'alias',
  'and',
  'begin',
  'break',
  'case',
  'class',
  'def',
  'defined?',
  'do',
  'else',
  'elsif',
  'end',
  'ensure',
  'false',
  'for',
  'if',
  'in',
  'module',
  'next',
  'nil',
  'not',
  'or',
  'redo',
  'rescue',
  'retry',
  'return',
  'self',
  'super',
  'then',
  'true',
  'undef',
  'unless',
  'until',
  'when',
  'while',
  'yield',
  'require',
  'require_relative',
  'include',
  'extend',
  'attr_accessor',
);

const RUST_KEYWORDS = words(
  'as',
  'async',
  'await',
  'break',
  'const',
  'continue',
  'crate',
  'dyn',
  'else',
  'enum',
  'extern',
  'false',
  'fn',
  'for',
  'if',
  'impl',
  'in',
  'let',
  'loop',
  'match',
  'mod',
  'move',
  'mut',
  'pub',
  'ref',
  'return',
  'self',
  'Self',
  'static',
  'struct',
  'super',
  'trait',
  'true',
  'type',
  'unsafe',
  'use',
  'where',
  'while',
);

const KOTLIN_KEYWORDS = words(
  'as',
  'break',
  'class',
  'companion',
  'const',
  'constructor',
  'continue',
  'data',
  'do',
  'else',
  'enum',
  'false',
  'finally',
  'for',
  'fun',
  'if',
  'in',
  'interface',
  'is',
  'lateinit',
  'null',
  'object',
  'open',
  'override',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'sealed',
  'super',
  'suspend',
  'this',
  'throw',
  'true',
  'try',
  'typealias',
  'val',
  'var',
  'when',
  'while',
  'import',
  'internal',
  'by',
);

const SWIFT_KEYWORDS = words(
  'actor',
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'continue',
  'default',
  'defer',
  'do',
  'else',
  'enum',
  'extension',
  'fallthrough',
  'false',
  'fileprivate',
  'final',
  'for',
  'func',
  'guard',
  'if',
  'import',
  'in',
  'init',
  'internal',
  'is',
  'let',
  'nil',
  'open',
  'operator',
  'private',
  'protocol',
  'public',
  'repeat',
  'rethrows',
  'return',
  'self',
  'static',
  'struct',
  'super',
  'switch',
  'throw',
  'throws',
  'true',
  'try',
  'typealias',
  'unowned',
  'var',
  'weak',
  'where',
  'while',
);

const SQL_KEYWORDS = words(
  'add',
  'all',
  'alter',
  'and',
  'as',
  'asc',
  'avg',
  'between',
  'by',
  'case',
  'check',
  'column',
  'constraint',
  'count',
  'create',
  'cross',
  'database',
  'default',
  'delete',
  'desc',
  'distinct',
  'drop',
  'else',
  'end',
  'exists',
  'false',
  'foreign',
  'from',
  'full',
  'group',
  'having',
  'in',
  'index',
  'inner',
  'insert',
  'into',
  'is',
  'join',
  'key',
  'left',
  'like',
  'limit',
  'max',
  'min',
  'not',
  'null',
  'offset',
  'on',
  'or',
  'order',
  'outer',
  'primary',
  'references',
  'right',
  'select',
  'set',
  'sum',
  'table',
  'then',
  'true',
  'union',
  'unique',
  'update',
  'values',
  'view',
  'when',
  'where',
  'with',
);

const BASH_KEYWORDS = words(
  'case',
  'declare',
  'do',
  'done',
  'elif',
  'else',
  'esac',
  'exit',
  'export',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'local',
  'readonly',
  'return',
  'set',
  'source',
  'then',
  'typeset',
  'unset',
  'until',
  'while',
  'echo',
  'printf',
  'true',
  'false',
);

const POWERSHELL_KEYWORDS = words(
  'begin',
  'break',
  'catch',
  'class',
  'continue',
  'default',
  'do',
  'else',
  'elseif',
  'end',
  'enum',
  'exit',
  'filter',
  'finally',
  'for',
  'foreach',
  'function',
  'if',
  'param',
  'process',
  'return',
  'switch',
  'throw',
  'trap',
  'try',
  'until',
  'using',
  'while',
);

const YAML_KEYWORDS = words('true', 'false', 'null', 'yes', 'no', 'on', 'off');
const JSON_KEYWORDS = words('true', 'false', 'null');

const HTML_KEYWORDS = words(
  'a',
  'article',
  'aside',
  'body',
  'button',
  'code',
  'div',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'html',
  'img',
  'input',
  'label',
  'li',
  'link',
  'main',
  'meta',
  'nav',
  'ol',
  'p',
  'pre',
  'script',
  'section',
  'span',
  'style',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'title',
  'tr',
  'ul',
  'alt',
  'class',
  'href',
  'id',
  'name',
  'placeholder',
  'rel',
  'src',
  'style',
  'target',
  'type',
  'value',
);

const CSS_KEYWORDS = words(
  'align-items',
  'background',
  'border',
  'border-radius',
  'bottom',
  'box-shadow',
  'color',
  'cursor',
  'display',
  'flex',
  'font',
  'font-size',
  'font-weight',
  'gap',
  'grid',
  'height',
  'justify-content',
  'left',
  'line-height',
  'margin',
  'max-width',
  'min-height',
  'opacity',
  'overflow',
  'padding',
  'position',
  'right',
  'text-align',
  'top',
  'transform',
  'transition',
  'width',
  'z-index',
);

const DOCKERFILE_KEYWORDS = words(
  'add',
  'arg',
  'cmd',
  'copy',
  'entrypoint',
  'env',
  'expose',
  'from',
  'healthcheck',
  'label',
  'onbuild',
  'run',
  'shell',
  'stopsignal',
  'user',
  'volume',
  'workdir',
);

const COMMON_STRING_DELIMITERS = ['"', "'"];

const LANGUAGE_CONFIGS: Record<CanonicalLanguage, LanguageConfig> = {
  javascript: {
    keywords: JS_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: [...COMMON_STRING_DELIMITERS, '`'],
  },
  typescript: {
    keywords: JS_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: [...COMMON_STRING_DELIMITERS, '`'],
  },
  python: {
    keywords: words(
      'False',
      'None',
      'True',
      'and',
      'as',
      'assert',
      'async',
      'await',
      'break',
      'class',
      'continue',
      'def',
      'del',
      'elif',
      'else',
      'except',
      'finally',
      'for',
      'from',
      'global',
      'if',
      'import',
      'in',
      'is',
      'lambda',
      'nonlocal',
      'not',
      'or',
      'pass',
      'raise',
      'return',
      'try',
      'while',
      'with',
      'yield',
      'self',
    ),
    lineComments: ['#'],
    blockComments: [],
    stringDelimiters: ['"""', "'''", "'", '"'],
  },
  java: {
    keywords: JAVA_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  csharp: {
    keywords: CSHARP_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  cpp: {
    keywords: CPP_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  go: {
    keywords: GO_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: [...COMMON_STRING_DELIMITERS, '`'],
  },
  php: {
    keywords: PHP_KEYWORDS,
    lineComments: ['//', '#'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  ruby: {
    keywords: RUBY_KEYWORDS,
    lineComments: ['#'],
    blockComments: [],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  rust: {
    keywords: RUST_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  kotlin: {
    keywords: KOTLIN_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: [...COMMON_STRING_DELIMITERS, '`'],
  },
  swift: {
    keywords: SWIFT_KEYWORDS,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  sql: {
    keywords: SQL_KEYWORDS,
    lineComments: ['--'],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
    caseInsensitive: true,
  },
  bash: {
    keywords: BASH_KEYWORDS,
    lineComments: ['#'],
    blockComments: [],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  powershell: {
    keywords: POWERSHELL_KEYWORDS,
    lineComments: ['#'],
    blockComments: [['<#', '#>']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
    caseInsensitive: true,
  },
  yaml: {
    keywords: YAML_KEYWORDS,
    lineComments: ['#'],
    blockComments: [],
    stringDelimiters: COMMON_STRING_DELIMITERS,
    caseInsensitive: true,
  },
  json: {
    keywords: JSON_KEYWORDS,
    lineComments: [],
    blockComments: [],
    stringDelimiters: COMMON_STRING_DELIMITERS,
  },
  html: {
    keywords: HTML_KEYWORDS,
    lineComments: [],
    blockComments: [['<!--', '-->']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
    caseInsensitive: true,
  },
  css: {
    keywords: CSS_KEYWORDS,
    lineComments: [],
    blockComments: [['/*', '*/']],
    stringDelimiters: COMMON_STRING_DELIMITERS,
    caseInsensitive: true,
  },
  dockerfile: {
    keywords: DOCKERFILE_KEYWORDS,
    lineComments: ['#'],
    blockComments: [],
    stringDelimiters: COMMON_STRING_DELIMITERS,
    caseInsensitive: true,
  },
};

export function normalizeLanguage(
  rawLanguage: string | null | undefined,
): CanonicalLanguage | null {
  const normalized = (rawLanguage ?? '').trim().toLowerCase();

  if (!normalized) {
    return null;
  }

  if (SUPPORTED_LANGUAGES.some((language) => language.id === normalized)) {
    return normalized as CanonicalLanguage;
  }

  return LANGUAGE_ALIASES[normalized] ?? null;
}

export function getLanguageLabel(rawLanguage: string | null | undefined): string {
  const normalized = normalizeLanguage(rawLanguage);

  if (normalized) {
    return SUPPORTED_LANGUAGES.find((language) => language.id === normalized)?.label ?? normalized;
  }

  return rawLanguage?.trim() || 'text';
}

export function highlightCode(code: string, rawLanguage?: string | null): CodeToken[] {
  const language = normalizeLanguage(rawLanguage);

  if (!language) {
    return [{ type: 'plain', value: code }];
  }

  const config = LANGUAGE_CONFIGS[language];
  const delimiters = [...config.stringDelimiters].sort((left, right) => right.length - left.length);
  const tokens: CodeToken[] = [];
  let plain = '';
  let index = 0;

  const flushPlain = (): void => {
    if (plain) {
      tokens.push({ type: 'plain', value: plain });
      plain = '';
    }
  };

  const push = (type: CodeTokenType, value: string): void => {
    flushPlain();
    tokens.push({ type, value });
  };

  while (index < code.length) {
    const rest = code.slice(index);
    let consumed = false;

    for (const [start, end] of config.blockComments) {
      if (code.startsWith(start, index)) {
        const closeIndex = code.indexOf(end, index + start.length);
        const stop = closeIndex === -1 ? code.length : closeIndex + end.length;

        push('comment', code.slice(index, stop));
        index = stop;
        consumed = true;
        break;
      }
    }

    if (consumed) {
      continue;
    }

    for (const marker of config.lineComments) {
      if (code.startsWith(marker, index)) {
        const end = code.indexOf('\n', index);
        const stop = end === -1 ? code.length : end;

        push('comment', code.slice(index, stop));
        index = stop;
        consumed = true;
        break;
      }
    }

    if (consumed) {
      continue;
    }

    for (const delimiter of delimiters) {
      if (code.startsWith(delimiter, index)) {
        let cursor = index + delimiter.length;

        while (cursor < code.length) {
          if (code[cursor] === '\\') {
            cursor += 2;
            continue;
          }

          if (code.startsWith(delimiter, cursor)) {
            cursor += delimiter.length;
            break;
          }

          if (delimiter !== '`' && (code[cursor] === '\n' || code[cursor] === '\r')) {
            break;
          }

          cursor += 1;
        }

        push('string', code.slice(index, cursor));
        index = cursor;
        consumed = true;
        break;
      }
    }

    if (consumed) {
      continue;
    }

    const numberMatch = /^(?:0x[\da-f]+|0b[01]+|0o[0-7]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(rest);

    if (numberMatch) {
      push('number', numberMatch[0]);
      index += numberMatch[0].length;
      continue;
    }

    if (/[A-Za-z_$]/.test(code[index] ?? '')) {
      let end = index + 1;

      while (
        end < code.length &&
        (/[A-Za-z0-9_$]/.test(code[end] ?? '') || (language === 'css' && code[end] === '-'))
      ) {
        end += 1;
      }

      const word = code.slice(index, end);
      const lookup = config.caseInsensitive ? word.toLowerCase() : word;
      const lower = word.toLowerCase();
      const followedByCall = /^\s*\(/.test(code.slice(end));

      if (config.keywords.has(lookup)) {
        push('keyword', word);
      } else if (LITERAL_WORDS.has(lower)) {
        push('literal', word);
      } else if (followedByCall) {
        push('function', word);
      } else {
        plain += word;
      }

      index = end;
      continue;
    }

    plain += code[index] ?? '';
    index += 1;
  }

  flushPlain();
  return tokens;
}
