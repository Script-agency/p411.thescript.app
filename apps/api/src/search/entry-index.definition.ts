import type { estypes } from '@elastic/elasticsearch';

export const ENTRY_INDEX_VERSION = 'v1';
export const ENTRY_INDEX_NAME = `entries_${ENTRY_INDEX_VERSION}`;
export const ENTRY_INDEX_ALIAS = 'entries';
export const ENTRY_INDEX_TEMPLATE_NAME = 'authority-entries-template';
export const ENTRY_INDEX_PATTERN = 'entries_v*';

export const ENTRY_INDEX_SETTINGS: estypes.IndicesIndexSettings = {
  number_of_shards: 1,
  number_of_replicas: 0,
  analysis: {
    filter: {
      russian_stop: {
        type: 'stop',
        stopwords: '_russian_',
      },
      russian_stemmer: {
        type: 'stemmer',
        language: 'russian',
      },
      english_stop: {
        type: 'stop',
        stopwords: '_english_',
      },
      english_stemmer: {
        type: 'stemmer',
        language: 'english',
      },
      code_word_delimiter: {
        type: 'word_delimiter_graph',
        generate_word_parts: true,
        generate_number_parts: true,
        catenate_words: false,
        split_on_case_change: true,
        split_on_numerics: true,
        preserve_original: true,
      },
      autocomplete_edge_ngram: {
        type: 'edge_ngram',
        min_gram: 2,
        max_gram: 20,
        preserve_original: true,
      },
    },
    analyzer: {
      text_ru_en: {
        type: 'custom',
        tokenizer: 'standard',
        filter: ['lowercase', 'russian_stop', 'russian_stemmer', 'english_stop', 'english_stemmer'],
      },
      code_identifier: {
        type: 'custom',
        tokenizer: 'standard',
        filter: ['code_word_delimiter', 'lowercase', 'unique'],
      },
      path_analyzer: {
        type: 'custom',
        tokenizer: 'path_hierarchy',
        filter: ['lowercase'],
      },
      autocomplete: {
        type: 'custom',
        tokenizer: 'standard',
        filter: ['lowercase', 'autocomplete_edge_ngram'],
      },
    },
  },
};

export const ENTRY_INDEX_MAPPINGS: estypes.MappingTypeMapping = {
  dynamic: 'strict',
  properties: {
    id: { type: 'keyword' },
    type: { type: 'keyword' },
    status: { type: 'keyword' },
    roomId: { type: 'keyword' },
    authorId: { type: 'keyword' },
    categoryId: { type: 'keyword' },
    language: { type: 'keyword' },
    isOfficialTemplate: { type: 'boolean' },
    title: {
      type: 'text',
      analyzer: 'text_ru_en',
      fields: {
        keyword: { type: 'keyword', ignore_above: 256 },
      },
    },
    description: { type: 'text', analyzer: 'text_ru_en' },
    bodyMd: { type: 'text', analyzer: 'text_ru_en' },
    code: { type: 'text', analyzer: 'code_identifier' },
    tags: { type: 'keyword' },
    tagsText: { type: 'text', analyzer: 'text_ru_en' },
    fileNames: {
      type: 'text',
      analyzer: 'path_analyzer',
      fields: {
        text: { type: 'text', analyzer: 'text_ru_en' },
      },
    },
    fileContent: { type: 'text', analyzer: 'text_ru_en' },
    createdAt: { type: 'date' },
    updatedAt: { type: 'date' },
    publishedAt: { type: 'date' },
    viewsCount: { type: 'integer' },
    suggest: {
      type: 'completion',
      analyzer: 'simple',
      search_analyzer: 'simple',
      max_input_length: 200,
    },
    suggest_ngram: { type: 'text', analyzer: 'autocomplete' },
  },
};

export const ENTRY_INDEX_TEMPLATE = {
  name: ENTRY_INDEX_TEMPLATE_NAME,
  index_patterns: [ENTRY_INDEX_PATTERN],
  priority: 500,
  template: {
    settings: ENTRY_INDEX_SETTINGS,
    mappings: ENTRY_INDEX_MAPPINGS,
  },
};
