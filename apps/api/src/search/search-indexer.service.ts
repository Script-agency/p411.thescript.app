import { Inject, Injectable } from '@nestjs/common';
import type { Client } from '@elastic/elasticsearch';
import { and, eq } from 'drizzle-orm';

import type { Database } from '../auth/auth.types';
import { attachments, entries, entryTags, tags } from '../database/schema';
import { DRIZZLE, ELASTICSEARCH_CLIENT } from '../infrastructure/infrastructure.tokens';
import { ENTRY_INDEX_ALIAS } from './entry-index.definition';

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  if ('meta' in error) {
    const meta = (error as { meta?: { statusCode?: number } }).meta;
    return meta?.statusCode;
  }

  if ('statusCode' in error) {
    return (error as { statusCode?: number }).statusCode;
  }

  return undefined;
}

@Injectable()
export class SearchIndexerService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(ELASTICSEARCH_CLIENT) private readonly client: Client,
  ) {}

  async indexEntry(entryId: string, version: number): Promise<void> {
    const [entry] = await this.db.select().from(entries).where(eq(entries.id, entryId)).limit(1);

    if (!entry || entry.status !== 'published' || entry.deletedAt || entry.roomId) {
      await this.deleteEntry(entryId, version);
      return;
    }

    const [tagRows, fileRows] = await Promise.all([
      this.db
        .select({ slug: tags.slug, name: tags.name })
        .from(entryTags)
        .innerJoin(tags, eq(tags.id, entryTags.tagId))
        .where(eq(entryTags.entryId, entryId)),
      this.db
        .select({ fileName: attachments.fileName })
        .from(attachments)
        .where(and(eq(attachments.entryId, entryId), eq(attachments.scanStatus, 'clean'))),
    ]);
    const tagSlugs = tagRows.map((tag) => tag.slug);
    const tagNames = tagRows.map((tag) => tag.name);
    const fileNames = fileRows.map((file) => file.fileName);
    const suggestText = [entry.title, ...tagNames].join(' ');

    try {
      await this.client.index({
        index: ENTRY_INDEX_ALIAS,
        id: entry.id,
        version,
        version_type: 'external_gte',
        document: {
          id: entry.id,
          type: entry.type,
          status: entry.status,
          roomId: entry.roomId,
          authorId: entry.authorId,
          categoryId: entry.categoryId,
          language: entry.language,
          isOfficialTemplate: entry.isOfficialTemplate,
          title: entry.title,
          description: entry.description,
          bodyMd: entry.bodyMd,
          code: entry.bodyMd,
          tags: tagSlugs,
          tagsText: tagNames.join(' '),
          fileNames,
          createdAt: entry.createdAt.toISOString(),
          updatedAt: entry.updatedAt.toISOString(),
          publishedAt: entry.publishedAt?.toISOString() ?? null,
          viewsCount: entry.viewsCount,
          suggest: [{ input: [suggestText, entry.title], weight: 10 }],
          suggest_ngram: suggestText,
        },
      });
    } catch (error) {
      if (errorStatus(error) === 409) {
        return;
      }

      throw error;
    }
  }

  async deleteEntry(entryId: string, version: number): Promise<void> {
    try {
      await this.client.delete({
        index: ENTRY_INDEX_ALIAS,
        id: entryId,
        version,
        version_type: 'external_gte',
      });
    } catch (error) {
      const status = errorStatus(error);

      if (status === 404 || status === 409) {
        return;
      }

      throw error;
    }
  }
}
