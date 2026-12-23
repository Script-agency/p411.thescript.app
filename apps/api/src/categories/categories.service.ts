import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, count, eq, ne } from 'drizzle-orm';

import type { Database } from '../auth/auth.types';
import { slugify } from '../common/text/slugify';
import { categories, entries, type Category } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import type { CreateCategoryDto } from './dto/create-category.dto';
import type { UpdateCategoryDto } from './dto/update-category.dto';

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
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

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

  async create(actorId: string, dto: CreateCategoryDto): Promise<CategoryResponse> {
    const slug = this.normalizeSlug(dto.slug ?? dto.name);

    if (dto.parentId) {
      await this.assertParentExists(dto.parentId);
    }

    await this.assertSlugAvailable(slug);

    try {
      const [created] = await this.db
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

      if (!created) {
        throw new Error('Category was not created');
      }

      return this.toResponse(created);
    } catch (error) {
      this.rethrowSlugConflict(error);
      throw error;
    }
  }

  async update(id: string, dto: UpdateCategoryDto): Promise<CategoryResponse> {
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
      const [updated] = await this.db
        .update(categories)
        .set(values)
        .where(eq(categories.id, id))
        .returning();

      if (!updated) {
        throw categoryNotFound();
      }

      return this.toResponse(updated);
    } catch (error) {
      this.rethrowSlugConflict(error);
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    const category = await this.findCategory(id);

    if (!category) {
      throw categoryNotFound();
    }

    const [childRow] = await this.db
      .select({ total: count() })
      .from(categories)
      .where(eq(categories.parentId, id));

    if ((childRow?.total ?? 0) > 0) {
      throw new ConflictException({
        code: 'CATEGORY_HAS_CHILDREN',
        detail: 'Category has child categories',
      });
    }

    const [entryRow] = await this.db
      .select({ total: count() })
      .from(entries)
      .where(eq(entries.categoryId, id));

    if ((entryRow?.total ?? 0) > 0) {
      throw new ConflictException({
        code: 'CATEGORY_HAS_ENTRIES',
        detail: 'Category has entries',
      });
    }

    await this.db.delete(categories).where(eq(categories.id, id));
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
