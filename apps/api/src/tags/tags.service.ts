import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import {
  AuditService,
  type AuditEventInput,
  type AuditRequestContext,
} from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import { containsLikePattern } from '../common/database/like-pattern';
import { slugify } from '../common/text/slugify';
import { entryTags, tags, type Tag } from '../database/schema';
import { normalizeTagName } from '../entries/entries.utils';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { OutboxService } from '../outbox/outbox.service';
import { SettingsService } from '../settings/settings.service';
import type { MergeTagsDto } from './dto/merge-tags.dto';
import type { UpdateTagDto } from './dto/update-tag.dto';

export type TagResponse = Pick<Tag, 'id' | 'name' | 'slug'>;

export type AdminTagResponse = TagResponse & {
  entriesCount: number;
};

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
    private readonly audit: AuditService,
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
      .where(normalizedQuery ? ilike(tags.name, containsLikePattern(normalizedQuery)) : undefined)
      .orderBy(asc(tags.name))
      .limit(limit);

    return { items: rows };
  }

  async listForAdmin(query?: string, limit = 200): Promise<{ items: AdminTagResponse[] }> {
    const normalizedQuery = query?.trim();
    const pattern = normalizedQuery ? containsLikePattern(normalizedQuery) : null;

    const rows = await this.db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        entriesCount: count(entryTags.entryId),
      })
      .from(tags)
      .leftJoin(entryTags, eq(entryTags.tagId, tags.id))
      .where(pattern ? or(ilike(tags.name, pattern), ilike(tags.slug, pattern)) : undefined)
      .groupBy(tags.id, tags.name, tags.slug)
      .orderBy(asc(tags.name))
      .limit(limit);

    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        entriesCount: Number(row.entriesCount),
      })),
    };
  }

  async autocomplete(query: string | undefined): Promise<{ items: TagResponse[] }> {
    const normalizedQuery = query?.trim();

    if (!normalizedQuery) {
      return { items: [] };
    }

    return this.list(normalizedQuery, 20);
  }

  async rename(
    id: string,
    dto: UpdateTagDto,
    actorId: string,
    context: AuditRequestContext = {},
  ): Promise<TagResponse> {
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
    const slug = dto.slug !== undefined ? this.normalizeSlug(dto.slug) : tag.slug;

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

        const affectedEntryIds = [...new Set(affectedEntries.map((row) => row.entryId))];

        await this.outbox.publish(transaction, {
          eventType: 'tag.renamed',
          aggregateType: 'tag',
          aggregateId: updated.id,
          payload: {
            tagId: updated.id,
            name: updated.name,
            slug: updated.slug,
            affectedEntryIds,
          },
        });
        await this.audit.record(
          this.auditEvent(
            actorId,
            AUDIT_ACTIONS.TAG_RENAMED,
            updated.id,
            {
              tagId: updated.id,
              name: updated.name,
              slug: updated.slug,
              affectedEntryCount: affectedEntryIds.length,
              affectedEntryIds,
            },
            context,
          ),
          transaction,
        );

        return updated;
      });

      return this.toResponse(result);
    } catch (error) {
      this.rethrowConflict(error);
      throw error;
    }
  }

  async merge(
    dto: MergeTagsDto,
    actorId: string,
    context: AuditRequestContext = {},
  ): Promise<TagResponse> {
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

      const affectedEntryIds = [...new Set(affectedEntries.map((row) => row.entryId))];

      await this.outbox.publish(transaction, {
        eventType: 'tag.merged',
        aggregateType: 'tag',
        aggregateId: target.id,
        payload: {
          sourceTagId: source.id,
          targetTagId: target.id,
          affectedEntryIds,
        },
      });
      await this.audit.record(
        this.auditEvent(
          actorId,
          AUDIT_ACTIONS.TAG_MERGED,
          target.id,
          {
            sourceTagId: source.id,
            targetTagId: target.id,
            sourceName: source.name,
            targetName: target.name,
            name: target.name,
            slug: target.slug,
            affectedEntryCount: affectedEntryIds.length,
            affectedEntryIds,
          },
          context,
        ),
        transaction,
      );

      return target;
    });

    return this.toResponse(result);
  }

  async remove(id: string, actorId: string, context: AuditRequestContext = {}): Promise<void> {
    const tag = await this.findTag(id);

    if (!tag) {
      throw tagNotFound();
    }

    await this.db.transaction(async (transaction) => {
      const affectedEntries = await transaction
        .select({ entryId: entryTags.entryId })
        .from(entryTags)
        .where(eq(entryTags.tagId, id));
      const affectedEntryIds = [...new Set(affectedEntries.map((row) => row.entryId))];

      await transaction.delete(tags).where(eq(tags.id, id));
      await this.outbox.publish(transaction, {
        eventType: 'tag.deleted',
        aggregateType: 'tag',
        aggregateId: tag.id,
        payload: {
          tagId: tag.id,
          name: tag.name,
          slug: tag.slug,
          affectedEntryIds,
        },
      });
      await this.audit.record(
        this.auditEvent(
          actorId,
          AUDIT_ACTIONS.TAG_DELETED,
          tag.id,
          {
            tagId: tag.id,
            name: tag.name,
            slug: tag.slug,
            affectedEntryCount: affectedEntryIds.length,
            affectedEntryIds,
          },
          context,
        ),
        transaction,
      );
    });
  }

  private auditEvent(
    actorId: string,
    action: string,
    tagId: string,
    metadata: Record<string, unknown>,
    context: AuditRequestContext,
  ): AuditEventInput {
    return {
      actorId,
      action,
      targetType: 'tag',
      targetId: tagId,
      metadata,
      ip: context.ip,
      userAgent: context.userAgent,
    };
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
      const constraint =
        'constraint' in error ? String((error as { constraint?: unknown }).constraint ?? '') : '';

      if (constraint.includes('slug')) {
        throw new ConflictException({
          code: 'TAG_SLUG_CONFLICT',
          detail: 'Tag slug is already in use',
        });
      }

      throw new ConflictException({
        code: 'TAG_ALREADY_EXISTS',
        detail: 'Tag with this name already exists',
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
