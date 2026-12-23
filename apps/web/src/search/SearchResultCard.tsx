import { Link } from 'react-router-dom';

import type { SearchResultItem } from '../api';
import { EntryAuthor } from '../entries/EntryAuthor';
import { ENTRY_TYPE_LABELS, formatDateTime } from '../entries/entry-ui';

type SearchResultCardProps = {
  item: SearchResultItem;
};

export function SearchResultCard({ item }: SearchResultCardProps) {
  const titleHtml = item.highlights.title?.[0] ?? item.title;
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
        <Link to={`/entries/${item.id}`} dangerouslySetInnerHTML={{ __html: titleHtml }} />
      </h2>

      <p className="search-result-snippet" dangerouslySetInnerHTML={{ __html: item.snippet }} />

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
