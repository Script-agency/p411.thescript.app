import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, eq, inArray, ne, sql } from 'drizzle-orm';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import {
  AuditService,
  type AuditEventInput,
  type AuditRequestContext,
} from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import { slugify } from '../common/text/slugify';
import { categories, entries, type Category } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { OutboxService } from '../outbox/outbox.service';
import type { CreateCategoryDto } from './dto/create-category.dto';
import type { UpdateCategoryDto } from './dto/update-category.dto';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export type CategoryResponse = Pick<
  Category,
  'id' | 'parentId' | 'name' | 'slug' | 'description' | 'sortOrder'
> & {
  children: CategoryResponse[];
};

function categoryNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'CATEGORY_NOT_FOUND',
    detail: 'Category not found',
  });
}

@Injectable()
export class CategoriesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async listTree(): Promise<{ items: CategoryResponse[] }> {
    const rows = await this.db
      .select()
      .from(categories)
      .orderBy(categories.sortOrder, categories.name);
    const byId = new Map<string, CategoryResponse>();

    for (const row of rows) {
      byId.set(row.id, this.toResponse(row));
    }

    const roots: CategoryResponse[] = [];

    for (const row of rows) {
      const node = byId.get(row.id);

      if (!node) {
        continue;
      }

      if (row.parentId) {
        const parent = byId.get(row.parentId);

        if (parent) {
          parent.children.push(node);
        } else {
          roots.push(node);
        }
      } else {
        roots.push(node);
      }
    }

    return { items: roots };
  }

  async create(
    actorId: string,
    dto: CreateCategoryDto,
    context: AuditRequestContext = {},
  ): Promise<CategoryResponse> {
    const slug = this.normalizeSlug(dto.slug ?? dto.name);

    if (dto.parentId) {
      await this.assertParentExists(dto.parentId);
    }

    await this.assertSlugAvailable(slug);

    try {
      const created = await this.db.transaction(async (transaction) => {
        const [row] = await transaction
          .insert(categories)
          .values({
            name: dto.name.trim(),
            slug,
            description: dto.description?.trim() || null,
            parentId: dto.parentId ?? null,
            sortOrder: dto.sortOrder ?? 0,
            createdBy: actorId,
          })
          .returning();

        if (!row) {
          throw new Error('Category was not created');
        }

        const affectedEntryIds: string[] = [];

        await this.publishTaxonomyEvent(transaction, {
          eventType: 'category.created',
          category: row,
          affectedEntryIds,
        });
        await this.audit.record(
          this.auditEvent(actorId, AUDIT_ACTIONS.CATEGORY_CREATED, row, affectedEntryIds, context),
          transaction,
        );

        return row;
      });

      return this.toResponse(created);
    } catch (error) {
      this.rethrowSlugConflict(error);
      throw error;
    }
  }

  async update(
    id: string,
    dto: UpdateCategoryDto,
    actorId: string,
    context: AuditRequestContext = {},
  ): Promise<CategoryResponse> {
    const category = await this.findCategory(id);

    if (!category) {
      throw categoryNotFound();
    }

    const hasUpdate =
      dto.name !== undefined ||
      dto.slug !== undefined ||
      dto.description !== undefined ||
      dto.parentId !== undefined ||
      dto.sortOrder !== undefined;

    if (!hasUpdate) {
      throw new BadRequestException({
        code: 'EMPTY_CATEGORY_UPDATE',
        detail: 'At least one category field is required',
      });
    }

    const values: Partial<typeof categories.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (dto.name !== undefined) {
      values.name = dto.name.trim();
    }

    if (dto.slug !== undefined) {
      const slug = this.normalizeSlug(dto.slug);

      if (slug !== category.slug) {
        await this.assertSlugAvailable(slug, id);
      }

      values.slug = slug;
    }

    if (dto.description !== undefined) {
      values.description = dto.description === null ? null : dto.description.trim() || null;
    }

    if (dto.parentId !== undefined) {
      if (dto.parentId === id) {
        throw new ConflictException({
          code: 'CATEGORY_CYCLE',
          detail: 'Category cannot be its own parent',
        });
      }

      if (dto.parentId !== null) {
        await this.assertNoCycle(id, dto.parentId);
      }

      values.parentId = dto.parentId;
    }

    if (dto.sortOrder !== undefined) {
      values.sortOrder = dto.sortOrder;
    }

    try {
      const updated = await this.db.transaction(async (transaction) => {
        await transaction.execute(
          sql`select pg_advisory_xact_lock(hashtext('authority:categories'))`,
        );

        if (dto.parentId !== undefined && dto.parentId !== null) {
          const hierarchy = await transaction
            .select({ id: categories.id, parentId: categories.parentId })
            .from(categories);
          let current: string | null = dto.parentId;
          const visited = new Set<string>();

          while (current) {
            if (current === id || visited.has(current)) {
              throw new ConflictException({
                code: 'CATEGORY_CYCLE',
                detail: 'Category cannot be moved into its own descendant',
              });
            }

            visited.add(current);
            const parent = hierarchy.find((item) => item.id === current);

            if (!parent) {
              throw new BadRequestException({
                code: 'CATEGORY_PARENT_NOT_FOUND',
                detail: 'Parent category does not exist',
              });
            }

            current = parent.parentId;
          }
        }

        const [row] = await transaction
          .update(categories)
          .set(values)
          .where(eq(categories.id, id))
          .returning();

        if (!row) {
          throw categoryNotFound();
        }

        // Refresh search documents for entries in this category and its
        // descendants, including when only the hierarchy or name changes.
        const affectedEntryIds = await this.findAffectedEntryIds(transaction, id);

        await this.publishTaxonomyEvent(transaction, {
          eventType: 'category.updated',
          category: row,
          affectedEntryIds,
        });
        await this.audit.record(
          this.auditEvent(actorId, AUDIT_ACTIONS.CATEGORY_UPDATED, row, affectedEntryIds, context),
          transaction,
        );

        return row;
      });

      return this.toResponse(updated);
    } catch (error) {
      this.rethrowSlugConflict(error);
      throw error;
    }
  }

  async remove(id: string, actorId: string, context: AuditRequestContext = {}): Promise<void> {
    await this.db.transaction(async (transaction) => {
      const [category] = await transaction
        .select()
        .from(categories)
        .where(eq(categories.id, id))
        .limit(1);

      if (!category) {
        throw categoryNotFound();
      }

      const [childRow] = await transaction
        .select({ total: count() })
        .from(categories)
        .where(eq(categories.parentId, id));

      if ((childRow?.total ?? 0) > 0) {
        throw new ConflictException({
          code: 'CATEGORY_HAS_CHILDREN',
          detail: 'Category has child categories',
        });
      }

      const [entryRow] = await transaction
        .select({ total: count() })
        .from(entries)
        .where(eq(entries.categoryId, id));

      if ((entryRow?.total ?? 0) > 0) {
        throw new ConflictException({
          code: 'CATEGORY_HAS_ENTRIES',
          detail: 'Category has entries',
        });
      }

      await transaction.delete(categories).where(eq(categories.id, id));

      // A category can only be deleted when it has no records, so nothing
      // needs reindexing; the event still notifies the search cache.
      const affectedEntryIds: string[] = [];

      await this.publishTaxonomyEvent(transaction, {
        eventType: 'category.deleted',
        category,
        affectedEntryIds,
      });
      await this.audit.record(
        this.auditEvent(
          actorId,
          AUDIT_ACTIONS.CATEGORY_DELETED,
          category,
          affectedEntryIds,
          context,
        ),
        transaction,
      );
    });
  }

  private async findAffectedEntryIds(
    transaction: Transaction,
    categoryId: string,
  ): Promise<string[]> {
    const allCategories = await transaction
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories);
    const affectedCategoryIds = new Set<string>([categoryId]);
    let discovered = true;

    while (discovered) {
      discovered = false;

      for (const row of allCategories) {
        if (
          row.parentId &&
          affectedCategoryIds.has(row.parentId) &&
          !affectedCategoryIds.has(row.id)
        ) {
          affectedCategoryIds.add(row.id);
          discovered = true;
        }
      }
    }

    const rows = await transaction
      .select({ id: entries.id })
      .from(entries)
      .where(inArray(entries.categoryId, [...affectedCategoryIds]))
      .orderBy(asc(entries.id));

    return rows.map((row) => row.id);
  }

  private async publishTaxonomyEvent(
    transaction: Transaction,
    input: { eventType: string; category: Category; affectedEntryIds: string[] },
  ): Promise<void> {
    await this.outbox.publish(transaction, {
      eventType: input.eventType,
      aggregateType: 'category',
      aggregateId: input.category.id,
      payload: {
        categoryId: input.category.id,
        name: input.category.name,
        slug: input.category.slug,
        parentId: input.category.parentId,
        sortOrder: input.category.sortOrder,
        affectedEntryIds: input.affectedEntryIds,
      },
    });
  }

  private auditEvent(
    actorId: string,
    action: string,
    category: Category,
    affectedEntryIds: string[],
    context: AuditRequestContext,
  ): AuditEventInput {
    return {
      actorId,
      action,
      targetType: 'category',
      targetId: category.id,
      metadata: {
        name: category.name,
        slug: category.slug,
        parentId: category.parentId,
        sortOrder: category.sortOrder,
        affectedEntryIds,
      },
      ip: context.ip,
      userAgent: context.userAgent,
    };
  }

  private async findCategory(id: string): Promise<Category | undefined> {
    const [category] = await this.db
      .select()
      .from(categories)
      .where(eq(categories.id, id))
      .limit(1);

    return category;
  }

  private async assertParentExists(parentId: string): Promise<void> {
    const parent = await this.findCategory(parentId);

    if (!parent) {
      throw new BadRequestException({
        code: 'CATEGORY_PARENT_NOT_FOUND',
        detail: 'Parent category does not exist',
      });
    }
  }

  private async assertNoCycle(id: string, parentId: string): Promise<void> {
    let current: string | null = parentId;
    const visited = new Set<string>();

    while (current) {
      if (current === id) {
        throw new ConflictException({
          code: 'CATEGORY_CYCLE',
          detail: 'Category cannot be moved into its own descendant',
        });
      }

      if (visited.has(current)) {
        throw new ConflictException({
          code: 'CATEGORY_CYCLE',
          detail: 'Category hierarchy already contains a cycle',
        });
      }

      visited.add(current);
      const parent = await this.findCategory(current);

      if (!parent) {
        throw new BadRequestException({
          code: 'CATEGORY_PARENT_NOT_FOUND',
          detail: 'Parent category does not exist',
        });
      }

      current = parent.parentId;
    }
  }

  private async assertSlugAvailable(slug: string, excludedId?: string): Promise<void> {
    const conditions = [eq(categories.slug, slug)];

    if (excludedId) {
      conditions.push(ne(categories.id, excludedId));
    }

    const [existing] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(...conditions))
      .limit(1);

    if (existing) {
      throw new ConflictException({
        code: 'CATEGORY_SLUG_CONFLICT',
        detail: 'Category slug is already in use',
      });
    }
  }

  private normalizeSlug(value: string): string {
    const slug = slugify(value, 120);

    if (!slug) {
      throw new BadRequestException({
        code: 'CATEGORY_SLUG_INVALID',
        detail: 'Category slug cannot be empty',
      });
    }

    return slug;
  }

  private rethrowSlugConflict(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === '23505'
    ) {
      throw new ConflictException({
        code: 'CATEGORY_SLUG_CONFLICT',
        detail: 'Category slug is already in use',
      });
    }
  }

  private toResponse(category: Category, children: CategoryResponse[] = []): CategoryResponse {
    return {
      id: category.id,
      parentId: category.parentId,
      name: category.name,
      slug: category.slug,
      description: category.description,
      sortOrder: category.sortOrder,
      children,
    };
  }
}
