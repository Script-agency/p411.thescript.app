import { resolveApiUrl, type EntryAuthor as EntryAuthorType } from '../api';

type EntryAuthorProps = {
  author: EntryAuthorType;
  compact?: boolean;
};

export function EntryAuthor({ author, compact = false }: EntryAuthorProps) {
  const fallback = author.displayName.slice(0, 1).toUpperCase() || 'A';
  const subtitle = [author.jobTitle, author.stack].filter(Boolean).join(' · ');

  return (
    <div className={compact ? 'entry-author entry-author--compact' : 'entry-author'}>
      {author.avatarUrl ? (
        <img
          className="entry-author-avatar"
          src={resolveApiUrl(author.avatarUrl)}
          alt={`Аватар ${author.displayName}`}
        />
      ) : (
        <div className="entry-author-avatar entry-author-avatar--fallback" aria-hidden="true">
          {fallback}
        </div>
      )}
      <div className="entry-author-text">
        <span className="entry-author-name">{author.displayName}</span>
        {subtitle ? <span className="entry-author-subtitle">{subtitle}</span> : null}
      </div>
    </div>
  );
}
