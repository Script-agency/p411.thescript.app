import { createHash } from 'node:crypto';

import type { Redis } from 'ioredis';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import {
  AuditService,
  type AuditEventInput,
  type AuditRequestContext,
} from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import { containsLikePattern } from '../common/database/like-pattern';
import { buildEntryMarkdownExport, type EntryMarkdownExport } from './entry-export';
import { EntryPurgeService } from './entry-purge.service';
import { assertSafeMarkdown } from './markdown-safety';
import {
  categories,
  entries,
  entryTags,
  tags,
  type Category,
  users,
  type Entry,
  type Tag,
  type User,
} from '../database/schema';
import { DRIZZLE, REDIS_CLIENT } from '../infrastructure/infrastructure.tokens';
import { OutboxService } from '../outbox/outbox.service';
import { SettingsService } from '../settings/settings.service';
import type { CreateEntryDto } from './dto/create-entry.dto';
import type { ListEntriesQueryDto } from './dto/list-entries.query';
import type { ListMyEntriesQueryDto } from './dto/list-my-entries.query';
import type { UpdateEntryDto } from './dto/update-entry.dto';
import { normalizeTagNames, slugifyTag } from './entries.utils';
import { canManageEntry, canViewEntry, isPublicEntry } from './entry.policy';
import type { EntryActor } from './entries.types';
import type { EntryStatus, EntryType } from './entries.types';

type TagResponse = Pick<Tag, 'id' | 'name' | 'slug'>;
type CategoryResponse = Pick<Category, 'id' | 'name' | 'slug' | 'sortOrder'>;
type AuthorResponse = Pick<User, 'id' | 'displayName' | 'avatarUrl' | 'jobTitle' | 'stack'>;

type EntryResponseBase = {
  id: string;
  type: EntryType;
  title: string;
  description: string;
  authorId: string;
  author: AuthorResponse;
  categoryId: string | null;
  category: CategoryResponse | null;
  roomId: string | null;
  status: EntryStatus;
  language: string | null;
  isOfficialTemplate: boolean;
  viewsCount: number;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  restoreUntil: Date | null;
  tags: TagResponse[];
};

export type EntrySummaryResponse = EntryResponseBase;

export type EntryResponse = EntryResponseBase & {
  bodyMd: string;
};

export type EntryListResponse = {
  items: EntrySummaryResponse[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

function entryNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'ENTRY_NOT_FOUND',
    detail: 'Entry not found',
  });
}

function forbidden(): ForbiddenException {
  return new ForbiddenException({
    code: 'FORBIDDEN',
    detail: 'Insufficient permissions',
  });
}

function entryDeleted(): ConflictException {
  return new ConflictException({
    code: 'ENTRY_DELETED',
    detail: 'Deleted entry cannot be changed',
  });
}

function entryNotPublishable(): ConflictException {
  return new ConflictException({
    code: 'ENTRY_NOT_PUBLISHABLE',
    detail: 'Hidden entry cannot be published by the author',
  });
}

function entryNotPublished(): ConflictException {
  return new ConflictException({
    code: 'ENTRY_NOT_PUBLISHED',
    detail: 'Only published entries can be unpublished',
  });
}

function entryNotHideable(): ConflictException {
  return new ConflictException({
    code: 'ENTRY_NOT_HIDEABLE',
    detail: 'Only published entries can be hidden',
  });
}

function entryNotHidden(): ConflictException {
  return new ConflictException({
    code: 'ENTRY_NOT_HIDDEN',
    detail: 'Entry is not hidden',
  });
}

function isDeleted(entry: Entry): boolean {
  return entry.status === 'deleted' || entry.deletedAt !== null;
}

function parseDateBoundary(value: string, endOfDay: boolean): Date {
  const date = new Date(value);

  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCHours(23, 59, 59, 999);
  }

  return date;
}

function isIdempotencyUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const code = 'code' in error ? (error as { code?: unknown }).code : undefined;
  const constraint =
    'constraint' in error ? (error as { constraint?: unknown }).constraint : undefined;

  return (
    code === '23505' &&
    (String(constraint ?? '').includes('idempotency') ||
      (error instanceof Error && error.message.includes('idempotency')))
  );
}

@Injectable()
export class EntriesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly entryPurge: EntryPurgeService,
  ) {}

  async list(query: ListEntriesQueryDto): Promise<EntryListResponse> {
    const pageSize = query.limit ?? query.pageSize;
    const conditions: SQL[] = [
      eq(entries.status, 'published'),
      isNull(entries.deletedAt),
      isNull(entries.roomId),
    ];

    if (query.q) {
      const pattern = containsLikePattern(query.q);
      conditions.push(or(ilike(entries.title, pattern), ilike(entries.description, pattern))!);
    }

    if (query.type) {
      conditions.push(eq(entries.type, query.type));
    }

    if (query.categoryId) {
      const categoryIds = await this.getCategoryIdsIncludingDescendants(query.categoryId);
      conditions.push(inArray(entries.categoryId, categoryIds));
    }

    if (query.authorId) {
      conditions.push(eq(entries.authorId, query.authorId));
    }

    if (query.dateFrom) {
      conditions.push(gte(entries.createdAt, parseDateBoundary(query.dateFrom, false)));
    }

    if (query.dateTo) {
      conditions.push(lte(entries.createdAt, parseDateBoundary(query.dateTo, true)));
    }

    if (query.dateFrom && query.dateTo) {
      const dateFrom = parseDateBoundary(query.dateFrom, false);
      const dateTo = parseDateBoundary(query.dateTo, true);

      if (dateFrom > dateTo) {
        throw new BadRequestException({
          code: 'INVALID_DATE_RANGE',
          detail: 'dateFrom must be earlier than or equal to dateTo',
        });
      }
    }

    if (query.language) {
      conditions.push(eq(entries.language, query.language));
    }

    if (query.isTemplate !== undefined) {
      conditions.push(eq(entries.isOfficialTemplate, query.isTemplate));
    }

    const rawTags = (query.tags ?? (query.tag ? [query.tag] : []))
      .map((tag) => tag.trim())
      .filter(Boolean);
    const tagSlugs = [
      ...new Set(rawTags.map((tag) => slugifyTag(tag)).filter((tag) => tag.length > 0)),
    ];

    if (tagSlugs.length > 0) {
      if (query.tagsMode === 'or') {
        conditions.push(
          exists(
            this.db
              .select({ one: sql`1` })
              .from(entryTags)
              .innerJoin(tags, eq(tags.id, entryTags.tagId))
              .where(and(eq(entryTags.entryId, entries.id), inArray(tags.slug, tagSlugs))),
          ),
        );
      } else {
        for (const tagSlug of tagSlugs) {
          conditions.push(
            exists(
              this.db
                .select({ one: sql`1` })
                .from(entryTags)
                .innerJoin(tags, eq(tags.id, entryTags.tagId))
                .where(and(eq(entryTags.entryId, entries.id), eq(tags.slug, tagSlug))),
            ),
          );
        }
      }
    }

    const [sortField, sortDirection] = query.sort.split(':') as [
      'createdAt' | 'updatedAt' | 'publishedAt' | 'viewsCount',
      'asc' | 'desc',
    ];
    const sortColumn =
      sortField === 'updatedAt'
        ? entries.updatedAt
        : sortField === 'publishedAt'
          ? entries.publishedAt
          : sortField === 'viewsCount'
            ? entries.viewsCount
            : entries.createdAt;
    const orderBy = sortDirection === 'asc' ? asc(sortColumn) : desc(sortColumn);
    const offset = (query.page - 1) * pageSize;
    const where = and(...conditions);

    const totalRows = await this.db.select({ total: count() }).from(entries).where(where);
    const total = totalRows[0]?.total ?? 0;
    const rows = await this.db
      .select()
      .from(entries)
      .where(where)
      .orderBy(orderBy, desc(entries.id))
      .limit(pageSize)
      .offset(offset);

    const [tagsByEntry, categoriesByEntry, authorsByEntry, restoreWindowDays] = await Promise.all([
      this.getTagsByEntryIds(rows.map((entry) => entry.id)),
      this.getCategoriesByEntryIds(rows),
      this.getAuthorsByEntryIds(rows),
      this.getRestoreWindowDays(),
    ]);

    return {
      items: rows.map((entry) =>
        this.toEntrySummary(
          entry,
          tagsByEntry.get(entry.id) ?? [],
          categoriesByEntry.get(entry.id) ?? null,
          authorsByEntry.get(entry.authorId) ?? this.unknownAuthor(entry.authorId),
          restoreWindowDays,
        ),
      ),
      pagination: {
        page: query.page,
        pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      },
    };
  }

  async listMine(actor: EntryActor, query: ListMyEntriesQueryDto): Promise<EntryListResponse> {
    const conditions: SQL[] = [eq(entries.authorId, actor.id)];

    if (query.status) {
      conditions.push(eq(entries.status, query.status));
    }

    if (query.type) {
      conditions.push(eq(entries.type, query.type));
    }

    const [sortField, sortDirection] = query.sort.split(':') as [
      'createdAt' | 'updatedAt' | 'publishedAt',
      'asc' | 'desc',
    ];
    const sortColumn =
      sortField === 'updatedAt'
        ? entries.updatedAt
        : sortField === 'publishedAt'
          ? entries.publishedAt
          : entries.createdAt;
    const orderBy = sortDirection === 'asc' ? asc(sortColumn) : desc(sortColumn);
    const offset = (query.page - 1) * query.pageSize;
    const where = and(...conditions);

    const totalRows = await this.db.select({ total: count() }).from(entries).where(where);
    const total = totalRows[0]?.total ?? 0;
    const rows = await this.db
      .select()
      .from(entries)
      .where(where)
      .orderBy(orderBy, desc(entries.id))
      .limit(query.pageSize)
      .offset(offset);
    const [tagsByEntry, categoriesByEntry, authorsByEntry, restoreWindowDays] = await Promise.all([
      this.getTagsByEntryIds(rows.map((entry) => entry.id)),
      this.getCategoriesByEntryIds(rows),
      this.getAuthorsByEntryIds(rows),
      this.getRestoreWindowDays(),
    ]);

    return {
      items: rows.map((entry) =>
        this.toEntrySummary(
          entry,
          tagsByEntry.get(entry.id) ?? [],
          categoriesByEntry.get(entry.id) ?? null,
          authorsByEntry.get(entry.authorId) ?? this.unknownAuthor(entry.authorId),
          restoreWindowDays,
        ),
      ),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
      },
    };
  }

  async getById(
    id: string,
    actor: EntryActor | null,
    viewerKey?: string | null,
  ): Promise<EntryResponse> {
    let entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (viewerKey && isPublicEntry(entry) && (await this.recordView(entry.id, viewerKey))) {
      const viewedEntryId = entry.id;
      const updated = await this.db.transaction(async (transaction) => {
        const [row] = await transaction
          .update(entries)
          .set({ viewsCount: sql`${entries.viewsCount} + 1` })
          .where(eq(entries.id, viewedEntryId))
          .returning();

        if (row) {
          await this.outbox.publish(transaction, {
            eventType: 'entry.viewed',
            aggregateType: 'entry',
            aggregateId: row.id,
            payload: { entryId: row.id },
          });
        }

        return row;
      });

      if (updated) {
        entry = updated;
      }
    }

    return this.serializeEntry(entry);
  }

  async exportMarkdown(actor: EntryActor | null, id: string): Promise<EntryMarkdownExport> {
    // getById without a viewerKey checks visibility but does not record a view.
    const entry = await this.getById(id, actor);

    return buildEntryMarkdownExport(entry);
  }

  async create(
    actor: EntryActor,
    dto: CreateEntryDto,
    rawIdempotencyKey: string | undefined,
  ): Promise<EntryResponse> {
    const idempotencyKey = this.validateIdempotencyKey(rawIdempotencyKey);
    assertSafeMarkdown(dto.bodyMd ?? '');
    const tagNames = normalizeTagNames(dto.tags);
    await this.assertTagPolicy(tagNames);
    const requestHash = this.hashCreateRequest(dto, tagNames);
    const existing = await this.findEntryByIdempotencyKey(actor.id, idempotencyKey);

    if (existing) {
      return this.resolveIdempotency(existing, requestHash);
    }

    if (dto.categoryId) {
      await this.assertCategoryExists(dto.categoryId);
    }

    try {
      const created = await this.db.transaction(async (transaction) => {
        const [entry] = await transaction
          .insert(entries)
          .values({
            type: dto.type,
            title: dto.title.trim(),
            description: dto.description.trim(),
            bodyMd: dto.bodyMd ?? '',
            authorId: actor.id,
            categoryId: dto.categoryId ?? null,
            language: dto.language?.trim() || null,
            status: 'draft',
            deletedFromStatus: null,
            isOfficialTemplate: false,
            roomId: null,
            idempotencyKey,
            idempotencyRequestHash: requestHash,
          })
          .returning();

        if (!entry) {
          throw new Error('Entry was not created');
        }

        await this.replaceTags(transaction, entry.id, tagNames);
        await this.outbox.publish(transaction, {
          eventType: 'entry.created',
          aggregateType: 'entry',
          aggregateId: entry.id,
          payload: { entryId: entry.id },
        });

        return entry;
      });

      return this.serializeEntry(created);
    } catch (error) {
      if (isIdempotencyUniqueViolation(error)) {
        const raceWinner = await this.findEntryByIdempotencyKey(actor.id, idempotencyKey);

        if (raceWinner) {
          return this.resolveIdempotency(raceWinner, requestHash);
        }
      }

      throw error;
    }
  }

  async update(
    actor: EntryActor,
    id: string,
    dto: UpdateEntryDto,
    context: AuditRequestContext = {},
  ): Promise<EntryResponse> {
    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (!canManageEntry(entry, actor)) {
      throw forbidden();
    }

    if (isDeleted(entry)) {
      throw entryDeleted();
    }

    const isAdminModeration = actor.globalRole === 'admin' && actor.id !== entry.authorId;

    const hasUpdate =
      dto.type !== undefined ||
      dto.title !== undefined ||
      dto.description !== undefined ||
      dto.bodyMd !== undefined ||
      dto.categoryId !== undefined ||
      dto.language !== undefined ||
      dto.tags !== undefined;

    if (!hasUpdate) {
      throw new BadRequestException({
        code: 'EMPTY_ENTRY_UPDATE',
        detail: 'At least one entry field is required',
      });
    }

    if (dto.bodyMd !== undefined) {
      assertSafeMarkdown(dto.bodyMd);
    }

    if (dto.categoryId) {
      await this.assertCategoryExists(dto.categoryId);
    }

    const tagNames = dto.tags !== undefined ? normalizeTagNames(dto.tags) : null;

    if (tagNames) {
      await this.assertTagPolicy(tagNames);
    }

    const values: Partial<typeof entries.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (dto.type !== undefined) {
      values.type = dto.type;
    }

    if (dto.title !== undefined) {
      values.title = dto.title.trim();
    }

    if (dto.description !== undefined) {
      values.description = dto.description.trim();
    }

    if (dto.bodyMd !== undefined) {
      values.bodyMd = dto.bodyMd;
    }

    if (dto.categoryId !== undefined) {
      values.categoryId = dto.categoryId;
    }

    if (dto.language !== undefined) {
      values.language = dto.language === null ? null : dto.language.trim() || null;
    }

    const updated = await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set(values)
        .where(eq(entries.id, id))
        .returning();

      if (tagNames !== null) {
        await this.replaceTags(transaction, id, tagNames);
      }

      if (!row) {
        throw new Error('Entry was not updated');
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.updated',
        aggregateType: 'entry',
        aggregateId: row.id,
        payload: { entryId: row.id },
      });

      if (isAdminModeration) {
        await this.audit.record(
          {
            actorId: actor.id,
            action: AUDIT_ACTIONS.ENTRY_ADMIN_UPDATED,
            targetType: 'entry',
            targetId: entry.id,
            metadata: {
              authorId: entry.authorId,
              previousStatus: entry.status,
            },
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      }

      return row;
    });

    return this.serializeEntry(updated);
  }

  async remove(actor: EntryActor, id: string, context: AuditRequestContext = {}): Promise<void> {
    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (!canManageEntry(entry, actor)) {
      throw forbidden();
    }

    if (isDeleted(entry)) {
      return;
    }

    const isAdminModeration = actor.globalRole === 'admin' && actor.id !== entry.authorId;
    const now = new Date();

    await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set({
          status: 'deleted',
          deletedFromStatus: entry.status,
          deletedAt: now,
          updatedAt: now,
        })
        .where(and(eq(entries.id, id), ne(entries.status, 'deleted'), isNull(entries.deletedAt)))
        .returning({ id: entries.id });

      if (!row) {
        return;
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.deleted',
        aggregateType: 'entry',
        aggregateId: id,
        payload: { entryId: id },
      });

      if (isAdminModeration) {
        await this.audit.record(
          {
            actorId: actor.id,
            action: AUDIT_ACTIONS.ENTRY_ADMIN_DELETED,
            targetType: 'entry',
            targetId: entry.id,
            metadata: {
              authorId: entry.authorId,
              previousStatus: entry.status,
            },
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      } else {
        await this.audit.record(
          this.auditLifecycleEvent(
            actor.id,
            AUDIT_ACTIONS.ENTRY_DELETED,
            entry,
            {
              title: entry.title,
              previousStatus: entry.status,
              status: 'deleted',
            },
            context,
          ),
          transaction,
        );
      }
    });
  }

  async publish(
    actor: EntryActor,
    id: string,
    context: AuditRequestContext = {},
  ): Promise<EntryResponse> {
    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (entry.authorId !== actor.id) {
      throw forbidden();
    }

    if (isDeleted(entry)) {
      throw entryDeleted();
    }

    if (entry.status === 'hidden') {
      throw entryNotPublishable();
    }

    if (entry.status === 'published') {
      return this.serializeEntry(entry);
    }

    const now = new Date();
    const updated = await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set({
          status: 'published',
          publishedAt: entry.publishedAt ?? now,
          updatedAt: now,
        })
        .where(
          and(
            eq(entries.id, id),
            eq(entries.status, 'draft'),
            isNull(entries.deletedAt),
            isNull(entries.roomId),
          ),
        )
        .returning();

      if (!row) {
        const [current] = await transaction
          .select()
          .from(entries)
          .where(eq(entries.id, id))
          .limit(1);

        if (!current) {
          throw entryNotFound();
        }

        if (isDeleted(current)) {
          throw entryDeleted();
        }

        if (current.status === 'hidden') {
          throw entryNotPublishable();
        }

        if (current.status === 'published') {
          return current;
        }

        throw new Error('Entry was not published');
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.published',
        aggregateType: 'entry',
        aggregateId: row.id,
        payload: { entryId: row.id },
      });
      await this.audit.record(
        this.auditLifecycleEvent(
          actor.id,
          AUDIT_ACTIONS.ENTRY_PUBLISHED,
          row,
          {
            title: row.title,
            previousStatus: entry.status,
            status: 'published',
          },
          context,
        ),
        transaction,
      );

      return row;
    });

    return this.serializeEntry(updated);
  }

  async unpublish(
    actor: EntryActor,
    id: string,
    context: AuditRequestContext = {},
  ): Promise<EntryResponse> {
    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (entry.authorId !== actor.id) {
      throw forbidden();
    }

    if (isDeleted(entry)) {
      throw entryDeleted();
    }

    if (entry.status === 'hidden') {
      throw entryNotPublished();
    }

    if (entry.status === 'draft') {
      return this.serializeEntry(entry);
    }

    const now = new Date();
    const updated = await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set({
          status: 'draft',
          publishedAt: null,
          updatedAt: now,
        })
        .where(and(eq(entries.id, id), eq(entries.status, 'published'), isNull(entries.deletedAt)))
        .returning();

      if (!row) {
        const [current] = await transaction
          .select()
          .from(entries)
          .where(eq(entries.id, id))
          .limit(1);

        if (!current) {
          throw entryNotFound();
        }

        if (isDeleted(current)) {
          throw entryDeleted();
        }

        if (current.status === 'hidden') {
          throw entryNotPublished();
        }

        if (current.status === 'draft') {
          return current;
        }

        throw new Error('Entry was not unpublished');
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.unpublished',
        aggregateType: 'entry',
        aggregateId: row.id,
        payload: { entryId: row.id },
      });
      await this.audit.record(
        this.auditLifecycleEvent(
          actor.id,
          AUDIT_ACTIONS.ENTRY_UNPUBLISHED,
          row,
          {
            title: row.title,
            previousStatus: entry.status,
            status: 'draft',
          },
          context,
        ),
        transaction,
      );

      return row;
    });

    return this.serializeEntry(updated);
  }

  async hide(
    actor: EntryActor,
    id: string,
    context: AuditRequestContext = {},
  ): Promise<EntryResponse> {
    if (actor.globalRole !== 'admin') {
      throw forbidden();
    }

    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (isDeleted(entry) || entry.status === 'draft' || entry.roomId !== null) {
      throw entryNotHideable();
    }

    if (entry.status === 'hidden') {
      return this.serializeEntry(entry);
    }

    const now = new Date();
    const updated = await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set({
          status: 'hidden',
          updatedAt: now,
        })
        .where(
          and(
            eq(entries.id, id),
            eq(entries.status, 'published'),
            isNull(entries.deletedAt),
            isNull(entries.roomId),
          ),
        )
        .returning();

      if (!row) {
        const [current] = await transaction
          .select()
          .from(entries)
          .where(eq(entries.id, id))
          .limit(1);

        if (!current) {
          throw entryNotFound();
        }

        if (isDeleted(current) || current.status === 'draft' || current.roomId !== null) {
          throw entryNotHideable();
        }

        if (current.status === 'hidden') {
          return current;
        }

        throw new Error('Entry was not hidden');
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.hidden',
        aggregateType: 'entry',
        aggregateId: row.id,
        payload: { entryId: row.id },
      });
      await this.audit.record(
        this.auditLifecycleEvent(
          actor.id,
          AUDIT_ACTIONS.ENTRY_ADMIN_HIDDEN,
          row,
          {
            title: row.title,
            previousStatus: entry.status,
            status: 'hidden',
          },
          context,
        ),
        transaction,
      );

      return row;
    });

    return this.serializeEntry(updated);
  }

  async unhide(
    actor: EntryActor,
    id: string,
    context: AuditRequestContext = {},
  ): Promise<EntryResponse> {
    if (actor.globalRole !== 'admin') {
      throw forbidden();
    }

    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (entry.status !== 'hidden' || entry.deletedAt || entry.roomId !== null) {
      throw entryNotHidden();
    }

    const now = new Date();
    const updated = await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set({
          status: 'published',
          publishedAt: entry.publishedAt ?? now,
          updatedAt: now,
        })
        .where(
          and(
            eq(entries.id, id),
            eq(entries.status, 'hidden'),
            isNull(entries.deletedAt),
            isNull(entries.roomId),
          ),
        )
        .returning();

      if (!row) {
        const [current] = await transaction
          .select()
          .from(entries)
          .where(eq(entries.id, id))
          .limit(1);

        if (!current) {
          throw entryNotFound();
        }

        if (current.status !== 'hidden' || current.deletedAt || current.roomId !== null) {
          throw entryNotHidden();
        }

        throw new Error('Entry was not unhidden');
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.unhidden',
        aggregateType: 'entry',
        aggregateId: row.id,
        payload: { entryId: row.id },
      });
      await this.audit.record(
        this.auditLifecycleEvent(
          actor.id,
          AUDIT_ACTIONS.ENTRY_ADMIN_UNHIDDEN,
          row,
          {
            title: row.title,
            previousStatus: 'hidden',
            status: 'published',
          },
          context,
        ),
        transaction,
      );

      return row;
    });

    return this.serializeEntry(updated);
  }

  async restore(
    actor: EntryActor,
    id: string,
    context: AuditRequestContext = {},
  ): Promise<EntryResponse> {
    const entry = await this.findEntry(id);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (!canManageEntry(entry, actor)) {
      throw forbidden();
    }

    if (entry.status !== 'deleted' || !entry.deletedAt) {
      throw new ConflictException({
        code: 'ENTRY_NOT_DELETED',
        detail: 'Entry is not deleted',
      });
    }

    const restoreWindowDays = await this.getRestoreWindowDays();
    const restoreWindowMs = restoreWindowDays * 24 * 60 * 60 * 1000;

    if (Date.now() - entry.deletedAt.getTime() > restoreWindowMs) {
      await this.entryPurge.purgeEntry(id, { actorId: actor.id, context });

      throw new GoneException({
        code: 'ENTRY_RESTORE_WINDOW_EXPIRED',
        detail: 'Entry restore window has expired',
      });
    }

    const isAdminModeration = actor.globalRole === 'admin' && actor.id !== entry.authorId;
    const now = new Date();
    const restoredStatus =
      entry.deletedFromStatus && entry.deletedFromStatus !== 'deleted'
        ? entry.deletedFromStatus
        : 'draft';
    const updated = await this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .update(entries)
        .set({
          status: restoredStatus,
          deletedFromStatus: null,
          deletedAt: null,
          updatedAt: now,
        })
        .where(and(eq(entries.id, id), eq(entries.status, 'deleted')))
        .returning();

      if (!row) {
        const [current] = await transaction
          .select()
          .from(entries)
          .where(eq(entries.id, id))
          .limit(1);

        if (!current) {
          throw entryNotFound();
        }

        if (current.status !== 'deleted' || !current.deletedAt) {
          throw new ConflictException({
            code: 'ENTRY_NOT_DELETED',
            detail: 'Entry is not deleted',
          });
        }

        throw new Error('Entry was not restored');
      }

      await this.outbox.publish(transaction, {
        eventType: 'entry.restored',
        aggregateType: 'entry',
        aggregateId: row.id,
        payload: { entryId: row.id },
      });

      if (isAdminModeration) {
        await this.audit.record(
          {
            actorId: actor.id,
            action: AUDIT_ACTIONS.ENTRY_ADMIN_RESTORED,
            targetType: 'entry',
            targetId: entry.id,
            metadata: {
              authorId: entry.authorId,
              restoredStatus,
            },
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      } else {
        await this.audit.record(
          this.auditLifecycleEvent(
            actor.id,
            AUDIT_ACTIONS.ENTRY_RESTORED,
            row,
            {
              title: row.title,
              previousStatus: 'deleted',
              restoredStatus,
              status: restoredStatus,
            },
            context,
          ),
          transaction,
        );
      }

      return row;
    });

    return this.serializeEntry(updated);
  }

  private async findEntry(id: string): Promise<Entry | undefined> {
    const [entry] = await this.db.select().from(entries).where(eq(entries.id, id)).limit(1);

    return entry;
  }

  private async findEntryByIdempotencyKey(
    authorId: string,
    idempotencyKey: string,
  ): Promise<Entry | undefined> {
    const [entry] = await this.db
      .select()
      .from(entries)
      .where(and(eq(entries.authorId, authorId), eq(entries.idempotencyKey, idempotencyKey)))
      .limit(1);

    return entry;
  }

  private async resolveIdempotency(entry: Entry, requestHash: string): Promise<EntryResponse> {
    if (entry.idempotencyRequestHash !== requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        detail: 'Idempotency-Key was already used with a different request',
      });
    }

    return this.serializeEntry(entry);
  }

  private validateIdempotencyKey(raw: string | undefined): string {
    if (!raw) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        detail: 'Idempotency-Key header is required',
      });
    }

    const key = raw.trim();

    if (key.length < 8 || key.length > 128) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        detail: 'Idempotency-Key must contain 8 to 128 characters',
      });
    }

    return key;
  }

  private hashCreateRequest(dto: CreateEntryDto, tagNames: string[]): string {
    const payload = {
      type: dto.type,
      title: dto.title.trim(),
      description: dto.description.trim(),
      bodyMd: dto.bodyMd ?? '',
      categoryId: dto.categoryId ?? null,
      language: dto.language?.trim() || null,
      tags: [...tagNames].sort(),
    };

    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async assertCategoryExists(categoryId: string): Promise<void> {
    const [category] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, categoryId))
      .limit(1);

    if (!category) {
      throw new BadRequestException({
        code: 'INVALID_CATEGORY',
        detail: 'Category does not exist',
      });
    }
  }

  private async replaceTags(
    transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
    entryId: string,
    tagNames: string[],
  ): Promise<void> {
    await transaction.delete(entryTags).where(eq(entryTags.entryId, entryId));

    if (tagNames.length === 0) {
      return;
    }

    const tagIds: string[] = [];

    for (const name of tagNames) {
      const tag = await this.ensureTag(transaction, name);
      tagIds.push(tag.id);
    }

    await transaction.insert(entryTags).values(
      tagIds.map((tagId) => ({
        entryId,
        tagId,
      })),
    );
  }

  private async ensureTag(
    transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
    name: string,
  ): Promise<Tag> {
    const [existing] = await transaction
      .select()
      .from(tags)
      .where(sql`lower(${tags.name}) = ${name}`)
      .limit(1);

    if (existing) {
      return existing;
    }

    let slug = slugifyTag(name);
    const [slugOwner] = await transaction
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.slug, slug))
      .limit(1);

    if (slugOwner) {
      const suffix = createHash('sha256').update(name).digest('hex').slice(0, 8);
      slug = `${slug.slice(0, 41)}-${suffix}`;
    }

    const [created] = await transaction
      .insert(tags)
      .values({ name, slug })
      .onConflictDoNothing()
      .returning();

    if (created) {
      return created;
    }

    const [byName] = await transaction
      .select()
      .from(tags)
      .where(sql`lower(${tags.name}) = ${name}`)
      .limit(1);

    if (byName) {
      return byName;
    }

    const [bySlug] = await transaction.select().from(tags).where(eq(tags.slug, slug)).limit(1);

    if (bySlug) {
      return bySlug;
    }

    throw new Error(`Unable to resolve tag "${name}"`);
  }

  private async getTagsForEntry(entryId: string): Promise<Tag[]> {
    return this.db
      .select({
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        createdAt: tags.createdAt,
      })
      .from(entryTags)
      .innerJoin(tags, eq(tags.id, entryTags.tagId))
      .where(eq(entryTags.entryId, entryId))
      .orderBy(asc(tags.name));
  }

  private async getTagsByEntryIds(entryIds: string[]): Promise<Map<string, Tag[]>> {
    if (entryIds.length === 0) {
      return new Map();
    }

    const rows = await this.db
      .select({
        entryId: entryTags.entryId,
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        createdAt: tags.createdAt,
      })
      .from(entryTags)
      .innerJoin(tags, eq(tags.id, entryTags.tagId))
      .where(inArray(entryTags.entryId, entryIds))
      .orderBy(asc(tags.name));

    const result = new Map<string, Tag[]>();

    for (const row of rows) {
      const entryTagsForRow = result.get(row.entryId) ?? [];
      entryTagsForRow.push({
        id: row.id,
        name: row.name,
        slug: row.slug,
        createdAt: row.createdAt,
      });
      result.set(row.entryId, entryTagsForRow);
    }

    return result;
  }

  private async getCategoriesByEntryIds(rows: Entry[]): Promise<Map<string, CategoryResponse>> {
    const categoryIds = [
      ...new Set(
        rows
          .map((entry) => entry.categoryId)
          .filter((categoryId): categoryId is string => categoryId !== null),
      ),
    ];

    if (categoryIds.length === 0) {
      return new Map();
    }

    const categoryRows = await this.db
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        sortOrder: categories.sortOrder,
      })
      .from(categories)
      .where(inArray(categories.id, categoryIds));
    const byId = new Map(categoryRows.map((category) => [category.id, category]));
    const result = new Map<string, CategoryResponse>();

    for (const entry of rows) {
      if (entry.categoryId) {
        const category = byId.get(entry.categoryId);

        if (category) {
          result.set(entry.id, category);
        }
      }
    }

    return result;
  }

  private async getCategoryIdsIncludingDescendants(categoryId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories);
    const childrenByParent = new Map<string, string[]>();

    for (const row of rows) {
      if (!row.parentId) {
        continue;
      }

      const children = childrenByParent.get(row.parentId) ?? [];
      children.push(row.id);
      childrenByParent.set(row.parentId, children);
    }

    const result = new Set<string>([categoryId]);
    const queue = [categoryId];

    while (queue.length > 0) {
      const current = queue.shift();

      if (!current) {
        continue;
      }

      for (const childId of childrenByParent.get(current) ?? []) {
        if (!result.has(childId)) {
          result.add(childId);
          queue.push(childId);
        }
      }
    }

    return [...result];
  }

  private async getCategoryForEntry(categoryId: string | null): Promise<CategoryResponse | null> {
    if (!categoryId) {
      return null;
    }

    const [category] = await this.db
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        sortOrder: categories.sortOrder,
      })
      .from(categories)
      .where(eq(categories.id, categoryId))
      .limit(1);

    return category ?? null;
  }

  private async recordView(entryId: string, viewerKey: string): Promise<boolean> {
    try {
      const result = await this.redis.set(
        `entry-view:${entryId}:${viewerKey}`,
        '1',
        'EX',
        24 * 60 * 60,
        'NX',
      );

      return result === 'OK';
    } catch {
      return false;
    }
  }

  private unknownAuthor(authorId: string): AuthorResponse {
    return {
      id: authorId,
      displayName: 'Неизвестный автор',
      avatarUrl: null,
      jobTitle: null,
      stack: null,
    };
  }

  private async getAuthorForEntry(authorId: string): Promise<AuthorResponse> {
    const [author] = await this.db
      .select({
        id: users.id,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        jobTitle: users.jobTitle,
        stack: users.stack,
      })
      .from(users)
      .where(eq(users.id, authorId))
      .limit(1);

    return author ?? this.unknownAuthor(authorId);
  }

  private async getAuthorsByEntryIds(rows: Entry[]): Promise<Map<string, AuthorResponse>> {
    const authorIds = [...new Set(rows.map((entry) => entry.authorId))];

    if (authorIds.length === 0) {
      return new Map();
    }

    const authorRows = await this.db
      .select({
        id: users.id,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        jobTitle: users.jobTitle,
        stack: users.stack,
      })
      .from(users)
      .where(inArray(users.id, authorIds));

    return new Map(authorRows.map((author) => [author.id, author]));
  }

  private async serializeEntry(entry: Entry): Promise<EntryResponse> {
    const [entryTagsForEntry, category, author, restoreWindowDays] = await Promise.all([
      this.getTagsForEntry(entry.id),
      this.getCategoryForEntry(entry.categoryId),
      this.getAuthorForEntry(entry.authorId),
      this.getRestoreWindowDays(),
    ]);

    return this.toEntryResponse(entry, entryTagsForEntry, category, author, restoreWindowDays);
  }

  private toTagResponse(tag: Tag): TagResponse {
    return {
      id: tag.id,
      name: tag.name,
      slug: tag.slug,
    };
  }

  private toEntryBase(
    entry: Entry,
    entryTagsForEntry: Tag[],
    category: CategoryResponse | null,
    author: AuthorResponse,
    restoreWindowDays: number,
  ): EntryResponseBase {
    return {
      id: entry.id,
      type: entry.type,
      title: entry.title,
      description: entry.description,
      authorId: entry.authorId,
      author,
      categoryId: entry.categoryId,
      category,
      roomId: entry.roomId,
      status: entry.status,
      language: entry.language,
      isOfficialTemplate: entry.isOfficialTemplate,
      viewsCount: entry.viewsCount,
      publishedAt: entry.publishedAt,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      deletedAt: entry.deletedAt,
      restoreUntil: entry.deletedAt
        ? new Date(entry.deletedAt.getTime() + restoreWindowDays * 24 * 60 * 60 * 1000)
        : null,
      tags: entryTagsForEntry.map((tag) => this.toTagResponse(tag)),
    };
  }

  private toEntrySummary(
    entry: Entry,
    entryTagsForEntry: Tag[],
    category: CategoryResponse | null,
    author: AuthorResponse,
    restoreWindowDays: number,
  ): EntrySummaryResponse {
    return this.toEntryBase(entry, entryTagsForEntry, category, author, restoreWindowDays);
  }

  private toEntryResponse(
    entry: Entry,
    entryTagsForEntry: Tag[],
    category: CategoryResponse | null,
    author: AuthorResponse,
    restoreWindowDays: number,
  ): EntryResponse {
    return {
      ...this.toEntryBase(entry, entryTagsForEntry, category, author, restoreWindowDays),
      bodyMd: entry.bodyMd,
    };
  }

  private auditLifecycleEvent(
    actorId: string,
    action: string,
    entry: Entry,
    metadata: Record<string, unknown>,
    context: AuditRequestContext,
  ): AuditEventInput {
    return {
      actorId,
      action,
      targetType: 'entry',
      targetId: entry.id,
      metadata: {
        authorId: entry.authorId,
        ...metadata,
      },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    };
  }

  private async getRestoreWindowDays(): Promise<number> {
    const { limits } = await this.settings.getSettings();
    return limits.restoreWindowDays;
  }

  private async assertTagPolicy(tags: string[]): Promise<void> {
    const { limits } = await this.settings.getSettings();

    if (tags.length > limits.maxTagsPerEntry) {
      throw new BadRequestException({
        code: 'TAG_LIMIT_EXCEEDED',
        detail: `At most ${limits.maxTagsPerEntry} tags are allowed`,
      });
    }

    if (tags.some((tag) => tag.length > limits.maxTagLength)) {
      throw new BadRequestException({
        code: 'TAG_TOO_LONG',
        detail: `Tag length must be at most ${limits.maxTagLength} characters`,
      });
    }
  }
}
