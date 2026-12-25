import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { AuditService, type AuditRequestContext } from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import { comments, entries, users, type Entry, type User } from '../database/schema';
import { canViewEntry, isPublicKnowledgeEntry } from '../entries/entry.policy';
import type { EntryActor } from '../entries/entries.types';
import { assertSafeMarkdown } from '../entries/markdown-safety';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import type { CreateCommentDto } from './dto/create-comment.dto';
import type { ListCommentsQueryDto } from './dto/list-comments.query';

type CommentAuthor = Pick<User, 'id' | 'displayName' | 'avatarUrl' | 'jobTitle' | 'stack'>;

type CommentRow = typeof comments.$inferSelect;

export type CommentResponse = {
  id: string;
  entryId: string;
  authorId: string;
  author: CommentAuthor;
  bodyMd: string;
  status: CommentRow['status'];
  createdAt: Date;
  updatedAt: Date;
};

export type CommentListResponse = {
  items: CommentResponse[];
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

function commentNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'COMMENT_NOT_FOUND',
    detail: 'Comment not found',
  });
}

function forbidden(): ForbiddenException {
  return new ForbiddenException({
    code: 'FORBIDDEN',
    detail: 'Insufficient permissions',
  });
}

@Injectable()
export class CommentsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(
    entryId: string,
    actor: EntryActor | null,
    query: ListCommentsQueryDto,
  ): Promise<CommentListResponse> {
    const entry = await this.findEntry(entryId);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    const where = and(
      eq(comments.entryId, entry.id),
      eq(comments.status, 'visible'),
      isNull(comments.deletedAt),
    );
    const totalRows = await this.db.select({ total: count() }).from(comments).where(where);
    const total = totalRows[0]?.total ?? 0;
    const rows = await this.db
      .select()
      .from(comments)
      .where(where)
      .orderBy(asc(comments.createdAt), asc(comments.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    const authors = await this.getAuthorsForComments(rows);

    return {
      items: rows.map((comment) =>
        this.serializeComment(
          comment,
          authors.get(comment.authorId) ?? this.unknownAuthor(comment.authorId),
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

  async create(
    actor: EntryActor,
    entryId: string,
    dto: CreateCommentDto,
  ): Promise<CommentResponse> {
    const entry = await this.findEntry(entryId);

    if (!entry || !canViewEntry(entry, actor)) {
      throw entryNotFound();
    }

    if (entry.status === 'deleted' || entry.deletedAt) {
      throw new ConflictException({
        code: 'ENTRY_DELETED',
        detail: 'Comments cannot be added to a deleted entry',
      });
    }

    assertSafeMarkdown(dto.bodyMd);
    const [created] = await this.db
      .insert(comments)
      .values({
        entryId: entry.id,
        authorId: actor.id,
        bodyMd: dto.bodyMd,
        status: 'visible',
      })
      .returning();

    if (!created) {
      throw new Error('Comment was not created');
    }

    const author = await this.getAuthorForComment(created.authorId);
    return this.serializeComment(created, author);
  }

  async update(
    actor: EntryActor,
    commentId: string,
    dto: CreateCommentDto,
  ): Promise<CommentResponse> {
    const comment = await this.findComment(commentId);

    if (!comment || comment.status !== 'visible' || comment.deletedAt) {
      throw commentNotFound();
    }

    if (comment.authorId !== actor.id) {
      throw forbidden();
    }

    assertSafeMarkdown(dto.bodyMd);
    const [updated] = await this.db
      .update(comments)
      .set({
        bodyMd: dto.bodyMd,
        updatedAt: new Date(),
      })
      .where(eq(comments.id, comment.id))
      .returning();

    if (!updated) {
      throw commentNotFound();
    }

    const author = await this.getAuthorForComment(updated.authorId);
    return this.serializeComment(updated, author);
  }

  async remove(
    actor: EntryActor,
    commentId: string,
    context: AuditRequestContext = {},
  ): Promise<void> {
    const comment = await this.findComment(commentId);

    if (!comment || comment.status !== 'visible' || comment.deletedAt) {
      throw commentNotFound();
    }

    if (comment.authorId !== actor.id) {
      if (actor.globalRole !== 'admin') {
        throw forbidden();
      }

      const entry = await this.findEntry(comment.entryId);

      if (!entry || !isPublicKnowledgeEntry(entry)) {
        throw forbidden();
      }
    }

    const isAdminModeration = comment.authorId !== actor.id && actor.globalRole === 'admin';
    const now = new Date();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(comments)
        .set({
          status: 'deleted',
          deletedAt: now,
          updatedAt: now,
        })
        .where(eq(comments.id, comment.id));

      if (isAdminModeration) {
        await this.audit.record(
          {
            actorId: actor.id,
            action: AUDIT_ACTIONS.COMMENT_ADMIN_DELETED,
            targetType: 'comment',
            targetId: comment.id,
            metadata: {
              entryId: comment.entryId,
              authorId: comment.authorId,
            },
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      }
    });
  }

  private async findEntry(entryId: string): Promise<Entry | undefined> {
    const [entry] = await this.db.select().from(entries).where(eq(entries.id, entryId)).limit(1);

    return entry;
  }

  private async findComment(commentId: string): Promise<CommentRow | undefined> {
    const [comment] = await this.db
      .select()
      .from(comments)
      .where(eq(comments.id, commentId))
      .limit(1);

    return comment;
  }

  private unknownAuthor(authorId: string): CommentAuthor {
    return {
      id: authorId,
      displayName: 'Неизвестный автор',
      avatarUrl: null,
      jobTitle: null,
      stack: null,
    };
  }

  private async getAuthorForComment(authorId: string): Promise<CommentAuthor> {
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

  private async getAuthorsForComments(rows: CommentRow[]): Promise<Map<string, CommentAuthor>> {
    const authorIds = [...new Set(rows.map((comment) => comment.authorId))];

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

  private serializeComment(comment: CommentRow, author: CommentAuthor): CommentResponse {
    return {
      id: comment.id,
      entryId: comment.entryId,
      authorId: comment.authorId,
      author,
      bodyMd: comment.bodyMd,
      status: comment.status,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
    };
  }
}
