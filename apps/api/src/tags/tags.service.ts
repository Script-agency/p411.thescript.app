import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, ilike, inArray, ne, sql } from 'drizzle-orm';

import type { Database } from '../auth/auth.types';
import { slugify } from '../common/text/slugify';
import { entryTags, tags, type Tag } from '../database/schema';
import { normalizeTagName } from '../entries/entries.utils';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { OutboxService } from '../outbox/outbox.service';
import { SettingsService } from '../settings/settings.service';
import type { MergeTagsDto } from './dto/merge-tags.dto';
import type { UpdateTagDto } from './dto/update-tag.dto';

export type TagResponse = Pick<Tag, 'id' | 'name' | 'slug'>;

function tagNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'TAG_NOT_FOUND',
    detail: 'Tag not found',
  });
}

@Injectable()
export class TagsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService,
  ) {}

  async list(query?: string, limit = 100): Promise<{ items: TagResponse[] }> {
    const normalizedQuery = query?.trim();

    const rows = await this.db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
      })
      .from(tags)
      .where(normalizedQuery ? ilike(tags.name, `%${normalizedQuery}%`) : undefined)
      .orderBy(asc(tags.name))
      .limit(limit);

    return { items: rows };
  }

  async autocomplete(query: string | undefined): Promise<{ items: TagResponse[] }> {
    const normalizedQuery = query?.trim();

    if (!normalizedQuery) {
      return { items: [] };
    }

    return this.list(normalizedQuery, 20);
  }

  async rename(id: string, dto: UpdateTagDto): Promise<TagResponse> {
    const tag = await this.findTag(id);

    if (!tag) {
      throw tagNotFound();
    }

    if (dto.name === undefined && dto.slug === undefined) {
      throw new BadRequestException({
        code: 'EMPTY_TAG_UPDATE',
        detail: 'At least one tag field is required',
      });
    }

    const name = dto.name !== undefined ? normalizeTagName(dto.name) : tag.name;
    const slug = dto.slug !== undefined ? this.normalizeSlug(dto.slug) : slugify(name, 50);

    const { limits } = await this.settings.getSettings();

    if (name.length > limits.maxTagLength) {
      throw new BadRequestException({
        code: 'TAG_TOO_LONG',
        detail: `Tag length must be at most ${limits.maxTagLength} characters`,
      });
    }

    if (!slug) {
      throw new BadRequestException({
        code: 'TAG_SLUG_INVALID',
        detail: 'Tag slug cannot be empty',
      });
    }

    await this.assertUnique(name, slug, id);

    try {
      const result = await this.db.transaction(async (transaction) => {
        const affectedEntries = await transaction
          .select({ entryId: entryTags.entryId })
          .from(entryTags)
          .where(eq(entryTags.tagId, id));
        const [updated] = await transaction
          .update(tags)
          .set({ name, slug })
          .where(eq(tags.id, id))
          .returning();

        if (!updated) {
          throw tagNotFound();
        }

        await this.outbox.publish(transaction, {
          eventType: 'tag.renamed',
          aggregateType: 'tag',
          aggregateId: updated.id,
          payload: {
            tagId: updated.id,
            name: updated.name,
            slug: updated.slug,
            affectedEntryIds: affectedEntries.map((row) => row.entryId),
          },
        });

        return updated;
      });

      return this.toResponse(result);
    } catch (error) {
      this.rethrowConflict(error);
      throw error;
    }
  }

  async merge(dto: MergeTagsDto): Promise<TagResponse> {
    if (dto.sourceTagId === dto.targetTagId) {
      throw new BadRequestException({
        code: 'TAG_MERGE_SAME',
        detail: 'Source and target tags must differ',
      });
    }

    const source = await this.findTag(dto.sourceTagId);
    const target = await this.findTag(dto.targetTagId);

    if (!source || !target) {
      throw tagNotFound();
    }

    const result = await this.db.transaction(async (transaction) => {
      const affectedEntries = await transaction
        .select({ entryId: entryTags.entryId })
        .from(entryTags)
        .where(inArray(entryTags.tagId, [source.id, target.id]));
      const targetEntryIds = await transaction
        .select({ entryId: entryTags.entryId })
        .from(entryTags)
        .where(eq(entryTags.tagId, target.id));

      if (targetEntryIds.length > 0) {
        await transaction.delete(entryTags).where(
          and(
            eq(entryTags.tagId, source.id),
            inArray(
              entryTags.entryId,
              targetEntryIds.map((row) => row.entryId),
            ),
          ),
        );
      }

      await transaction
        .update(entryTags)
        .set({ tagId: target.id })
        .where(eq(entryTags.tagId, source.id));
      await transaction.delete(tags).where(eq(tags.id, source.id));
      await this.outbox.publish(transaction, {
        eventType: 'tag.merged',
        aggregateType: 'tag',
        aggregateId: target.id,
        payload: {
          sourceTagId: source.id,
          targetTagId: target.id,
          affectedEntryIds: affectedEntries.map((row) => row.entryId),
        },
      });

      return target;
    });

    return this.toResponse(result);
  }

  async remove(id: string): Promise<void> {
    const tag = await this.findTag(id);

    if (!tag) {
      throw tagNotFound();
    }

    await this.db.transaction(async (transaction) => {
      const affectedEntries = await transaction
        .select({ entryId: entryTags.entryId })
        .from(entryTags)
        .where(eq(entryTags.tagId, id));
      await transaction.delete(tags).where(eq(tags.id, id));
      await this.outbox.publish(transaction, {
        eventType: 'tag.deleted',
        aggregateType: 'tag',
        aggregateId: tag.id,
        payload: {
          tagId: tag.id,
          name: tag.name,
          slug: tag.slug,
          affectedEntryIds: affectedEntries.map((row) => row.entryId),
        },
      });
    });
  }

  private async findTag(id: string): Promise<Tag | undefined> {
    const [tag] = await this.db.select().from(tags).where(eq(tags.id, id)).limit(1);

    return tag;
  }

  private async assertUnique(name: string, slug: string, excludedId: string): Promise<void> {
    const [nameConflict] = await this.db
      .select({ id: tags.id })
      .from(tags)
      .where(and(sql`lower(${tags.name}) = ${name}`, ne(tags.id, excludedId)))
      .limit(1);

    if (nameConflict) {
      throw new ConflictException({
        code: 'TAG_ALREADY_EXISTS',
        detail: 'Tag with this name already exists',
      });
    }

    const [slugConflict] = await this.db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.slug, slug), ne(tags.id, excludedId)))
      .limit(1);

    if (slugConflict) {
      throw new ConflictException({
        code: 'TAG_SLUG_CONFLICT',
        detail: 'Tag slug is already in use',
      });
    }
  }

  private normalizeSlug(value: string): string {
    return slugify(value, 50);
  }

  private rethrowConflict(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === '23505'
    ) {
      throw new ConflictException({
        code: 'TAG_ALREADY_EXISTS',
        detail: 'Tag with this name or slug already exists',
      });
    }
  }

  private toResponse(tag: Tag): TagResponse {
    return {
      id: tag.id,
      name: tag.name,
      slug: tag.slug,
    };
  }
}
