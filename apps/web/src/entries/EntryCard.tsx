import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import type { EntrySummary } from '../api';
import { EntryAuthor } from './EntryAuthor';
import { ENTRY_STATUS_LABELS, ENTRY_TYPE_LABELS, formatDateTime } from './entry-ui';

type EntryCardProps = {
  entry: EntrySummary;
  children?: ReactNode;
};

export function EntryCard({ entry, children }: EntryCardProps) {
  const visibleTags = entry.tags.slice(0, 5);
  const hiddenTags = entry.tags.length - visibleTags.length;

  return (
    <article className="entry-card">
      <div className="entry-card-head">
        <div className="entry-card-badges">
          <span className={`badge badge--${entry.status}`}>
            {ENTRY_STATUS_LABELS[entry.status]}
          </span>
          <span className="badge badge--neutral">{ENTRY_TYPE_LABELS[entry.type]}</span>
          {entry.isOfficialTemplate ? (
            <span className="badge badge--template">Официальный шаблон</span>
          ) : null}
        </div>
        <span className="entry-card-date">{formatDateTime(entry.updatedAt)}</span>
      </div>

      <Link className="entry-card-title" to={`/entries/${entry.id}`}>
        {entry.title}
      </Link>

      <p className="entry-card-description">{entry.description || 'Без описания'}</p>

      <Link className="entry-author-link" to={`/entries?authorId=${entry.authorId}`}>
        <EntryAuthor author={entry.author} compact />
      </Link>

      <div className="entry-meta">
        <span>
          Категория:{' '}
          {entry.category ? (
            <Link to={`/entries?categoryId=${entry.categoryId}`}>{entry.category.name}</Link>
          ) : (
            'не выбрана'
          )}
        </span>
        <span>Язык: {entry.language ?? 'не указан'}</span>
        <span>Просмотров: {entry.viewsCount}</span>
        <span>{entry.roomId ? 'Комната' : 'Глобальная БЗ'}</span>
      </div>

      {visibleTags.length > 0 ? (
        <div className="entry-tags">
          {visibleTags.map((tag) => (
            <Link className="tag" key={tag.id} to={`/entries?tag=${encodeURIComponent(tag.slug)}`}>
              {tag.name}
            </Link>
          ))}
          {hiddenTags > 0 ? <span className="tag">+{hiddenTags}</span> : null}
        </div>
      ) : null}

      {entry.status === 'deleted' ? (
        <p className="muted">
          Удалена: {formatDateTime(entry.deletedAt)} · окончательно:{' '}
          {formatDateTime(entry.restoreUntil)}
        </p>
      ) : null}

      {children ? <div className="entry-actions">{children}</div> : null}
    </article>
  );
}
