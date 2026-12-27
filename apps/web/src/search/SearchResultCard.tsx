import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

import type { SearchResultItem } from '../api';
import { EntryAuthor } from '../entries/EntryAuthor';
import { ENTRY_TYPE_LABELS, formatDateTime } from '../entries/entry-ui';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const code =
        entity[1]?.toLowerCase() === 'x'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);

      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }

      return match;
    }

    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function renderHighlightedText(value: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of value.matchAll(/<mark>([\s\S]*?)<\/mark>/g)) {
    const index = match.index ?? 0;

    if (index > lastIndex) {
      nodes.push(
        <Fragment key={key++}>{decodeHtmlEntities(value.slice(lastIndex, index))}</Fragment>,
      );
    }

    nodes.push(<mark key={key++}>{decodeHtmlEntities(match[1] ?? '')}</mark>);
    lastIndex = index + match[0].length;
  }

  if (lastIndex < value.length) {
    nodes.push(<Fragment key={key}>{decodeHtmlEntities(value.slice(lastIndex))}</Fragment>);
  }

  return nodes;
}

function HighlightedText({ value }: { value: string }) {
  return <>{renderHighlightedText(value)}</>;
}

type SearchResultCardProps = {
  item: SearchResultItem;
};

export function SearchResultCard({ item }: SearchResultCardProps) {
  const title = item.highlights.title?.[0] ?? item.title;
  const date = item.publishedAt ?? item.createdAt;

  return (
    <article className="search-result-card">
      <div className="entry-card-badges">
        <span className="badge badge--neutral">{ENTRY_TYPE_LABELS[item.type]}</span>
        {item.isOfficialTemplate ? (
          <span className="badge badge--template">Официальный шаблон</span>
        ) : null}
      </div>

      <h2 className="search-result-title">
        <Link to={`/entries/${item.id}`}>
          <HighlightedText value={title} />
        </Link>
      </h2>

      <p className="search-result-snippet">
        <HighlightedText value={item.snippet} />
      </p>

      <div className="search-result-meta">
        <Link className="entry-author-link" to={`/entries?authorId=${item.authorId}`}>
          <EntryAuthor author={item.author} compact />
        </Link>
        <span className="muted">{formatDateTime(date)}</span>
        <span className="muted">Просмотров: {item.viewsCount}</span>
      </div>

      {item.tags.length > 0 ? (
        <div className="entry-tags">
          {item.tags.slice(0, 6).map((tag) => (
            <Link className="tag" key={tag.id} to={`/search?tags=${encodeURIComponent(tag.slug)}`}>
              {tag.name}
            </Link>
          ))}
          {item.tags.length > 6 ? <span className="tag">+{item.tags.length - 6}</span> : null}
        </div>
      ) : null}
    </article>
  );
}
