import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { and, desc, eq } from 'drizzle-orm';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';

import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import { attachments, entries, users } from '../database/schema';
import { canManageEntry, canViewEntry } from '../entries/entry.policy';
import type { EntryActor } from '../entries/entries.types';
import { DRIZZLE, S3_CLIENT } from '../infrastructure/infrastructure.tokens';
import { QueueProducerService } from '../queue/queue-producer.service';
import { SYSTEM_JOB_NAMES } from '../queue/queue.constants';
import { deriveAttachmentSigningKey } from './attachment-url-signing';
import { FilePolicyService } from './file-policy.service';
import { validateUploadedFile } from './file-policy';
import { removeTempUpload } from './temp-upload.storage';

const ATTACHMENT_URL_PATH = '/api/v1/attachments';
const GUEST_VIEWER = 'guest';
const USER_VIEWER_PREFIX = 'user:';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ParsedViewer = { kind: 'guest' } | { kind: 'user'; userId: string };

function viewerForActor(actor: EntryActor | null): string {
  return actor ? `${USER_VIEWER_PREFIX}${actor.id}` : GUEST_VIEWER;
}

function parseViewer(raw: string): ParsedViewer | null {
  if (raw === GUEST_VIEWER) {
    return { kind: 'guest' };
  }

  if (raw.startsWith(USER_VIEWER_PREFIX)) {
    const userId = raw.slice(USER_VIEWER_PREFIX.length);

    if (UUID_PATTERN.test(userId)) {
      return { kind: 'user', userId };
    }
  }

  return null;
}

export type AttachmentRow = typeof attachments.$inferSelect;

export type AttachmentResponse = {
  id: string;
  entryId: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  kind: AttachmentRow['kind'];
  scanStatus: AttachmentRow['scanStatus'];
  createdAt: Date;
};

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

function isS3NotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const name = 'name' in error ? (error as { name?: unknown }).name : undefined;
  const metadata =
    '$metadata' in error
      ? (error as { $metadata?: { httpStatusCode?: number } }).$metadata
      : undefined;

  return name === 'NoSuchKey' || metadata?.httpStatusCode === 404;
}

@Injectable()
export class AttachmentsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: ConfigService<Env, true>,
    private readonly policyService: FilePolicyService,
    private readonly queue: QueueProducerService,
  ) {}

  async upload(
    actor: EntryActor,
    entryId: string,
    file: Express.Multer.File | undefined,
    rawIdempotencyKey: string | undefined,
  ): Promise<AttachmentResponse> {
    try {
      return await this.processUpload(actor, entryId, file, rawIdempotencyKey);
    } finally {
      await removeTempUpload(file).catch(() => undefined);
    }
  }

  private async processUpload(
    actor: EntryActor,
    entryId: string,
    file: Express.Multer.File | undefined,
    rawIdempotencyKey: string | undefined,
  ): Promise<AttachmentResponse> {
    const idempotencyKey = this.validateIdempotencyKey(rawIdempotencyKey);
    const entry = await this.findEntry(entryId);

    if (!entry) {
      throw new NotFoundException({
        code: 'ENTRY_NOT_FOUND',
        detail: 'Entry not found',
      });
    }

    // Check viewability first so inaccessible drafts/hidden/deleted entries do
    // not leak their existence through a 403 response.
    if (!canViewEntry(entry, actor)) {
      throw new NotFoundException({
        code: 'ENTRY_NOT_FOUND',
        detail: 'Entry not found',
      });
    }

    if (!canManageEntry(entry, actor)) {
      throw new ForbiddenException({
        code: 'ENTRY_FORBIDDEN',
        detail: 'You cannot manage attachments of this entry',
      });
    }

    if (entry.status === 'deleted' || entry.deletedAt) {
      throw new ConflictException({
        code: 'ENTRY_DELETED',
        detail: 'Attachments cannot be uploaded to a deleted entry',
      });
    }

    const policy = await this.policyService.getPolicy();
    const validated = await validateUploadedFile(file, policy);
    const requestHash = this.hashUploadRequest(entryId, validated);
    const existing = await this.findByIdempotencyKey(entryId, idempotencyKey);

    if (existing) {
      return this.resolveIdempotency(existing, requestHash);
    }

    const attachmentId = randomUUID();
    const storageKey = `attachments/${entryId}/${attachmentId}${validated.extension}`;
    const bucket = this.config.get('S3_BUCKET', { infer: true });

    await this.s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: file?.path ? createReadStream(file.path) : file?.buffer,
        ContentLength: validated.sizeBytes,
        ContentType: 'application/octet-stream',
      }),
    );

    let created: AttachmentRow;

    try {
      const [inserted] = await this.db
        .insert(attachments)
        .values({
          id: attachmentId,
          entryId,
          fileName: validated.fileName,
          storageKey,
          sizeBytes: validated.sizeBytes,
          mimeType: validated.mimeType,
          checksum: validated.checksum,
          kind: validated.kind,
          scanStatus: 'pending',
          idempotencyKey,
          idempotencyRequestHash: requestHash,
        })
        .returning();

      if (!inserted) {
        throw new Error('Attachment was not created');
      }

      created = inserted;
    } catch (error) {
      await this.deleteObjectQuietly(storageKey);

      if (isIdempotencyUniqueViolation(error)) {
        const winner = await this.findByIdempotencyKey(entryId, idempotencyKey);

        if (winner) {
          return this.resolveIdempotency(winner, requestHash);
        }
      }

      throw error;
    }

    try {
      await this.queue.enqueueSystemJob(
        SYSTEM_JOB_NAMES.ATTACHMENT_SCAN,
        {
          attachmentId: created.id,
          storageKey,
          correlationId: created.id,
        },
        { jobId: `attachment-scan-${created.id}` },
      );
    } catch (error) {
      await this.db.delete(attachments).where(eq(attachments.id, created.id));
      await this.deleteObjectQuietly(storageKey);
      throw error;
    }

    return this.serialize(created);
  }

  async list(actor: EntryActor | null, entryId: string): Promise<{ items: AttachmentResponse[] }> {
    const entry = await this.findEntry(entryId);

    if (!entry || !canViewEntry(entry, actor)) {
      throw new NotFoundException({
        code: 'ENTRY_NOT_FOUND',
        detail: 'Entry not found',
      });
    }

    const canManage = actor ? canManageEntry(entry, actor) : false;
    const conditions = [eq(attachments.entryId, entryId)];

    if (!canManage) {
      conditions.push(eq(attachments.scanStatus, 'clean'));
    }

    const rows = await this.db
      .select()
      .from(attachments)
      .where(and(...conditions))
      .orderBy(desc(attachments.createdAt));

    return { items: rows.map((row) => this.serialize(row)) };
  }

  async createSignedUrl(attachmentId: string, actor: EntryActor | null): Promise<string> {
    const attachment = await this.findAttachment(attachmentId);

    if (!attachment) {
      throw this.attachmentNotFound();
    }

    const entry = await this.findEntry(attachment.entryId);

    if (!entry || !canViewEntry(entry, actor)) {
      throw this.attachmentNotFound();
    }

    if (attachment.scanStatus !== 'clean') {
      throw this.attachmentNotFound();
    }

    return this.signDownloadUrl(attachment.id, viewerForActor(actor));
  }

  async getContent(
    attachmentId: string,
    expiresRaw: string | undefined,
    viewerRaw: string | undefined,
    signature: string | undefined,
  ): Promise<{ body: Readable; fileName: string; sizeBytes: number }> {
    const viewer = this.verifySignedUrl(attachmentId, expiresRaw, viewerRaw, signature);

    const attachment = await this.findAttachment(attachmentId);

    if (!attachment || attachment.scanStatus !== 'clean') {
      throw this.attachmentNotFound();
    }

    let actor: EntryActor | null = null;

    if (viewer.kind === 'user') {
      actor = await this.loadActiveViewer(viewer.userId);

      if (!actor) {
        throw this.attachmentNotFound();
      }
    }

    const entry = await this.findEntry(attachment.entryId);

    if (!entry || !canViewEntry(entry, actor)) {
      throw this.attachmentNotFound();
    }

    try {
      const result = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.config.get('S3_BUCKET', { infer: true }),
          Key: attachment.storageKey,
        }),
      );

      if (!result.Body) {
        throw new Error('Attachment body is empty');
      }

      return {
        body: result.Body as Readable,
        fileName: attachment.fileName,
        sizeBytes: attachment.sizeBytes,
      };
    } catch (error) {
      if (isS3NotFound(error)) {
        throw this.attachmentNotFound();
      }

      throw error;
    }
  }

  private async findEntry(entryId: string) {
    const [entry] = await this.db.select().from(entries).where(eq(entries.id, entryId)).limit(1);

    return entry;
  }

  private async findAttachment(attachmentId: string) {
    const [attachment] = await this.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, attachmentId))
      .limit(1);

    return attachment;
  }

  private async findByIdempotencyKey(entryId: string, idempotencyKey: string) {
    const [attachment] = await this.db
      .select()
      .from(attachments)
      .where(and(eq(attachments.entryId, entryId), eq(attachments.idempotencyKey, idempotencyKey)))
      .limit(1);

    return attachment;
  }

  private resolveIdempotency(attachment: AttachmentRow, requestHash: string): AttachmentResponse {
    if (attachment.idempotencyRequestHash !== requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        detail: 'Idempotency-Key was already used with a different request',
      });
    }

    return this.serialize(attachment);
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

  private hashUploadRequest(
    entryId: string,
    validated: Awaited<ReturnType<typeof validateUploadedFile>>,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          entryId,
          fileName: validated.fileName,
          sizeBytes: validated.sizeBytes,
          checksum: validated.checksum,
          mimeType: validated.mimeType,
          kind: validated.kind,
          extension: validated.extension,
        }),
      )
      .digest('hex');
  }

  private signDownloadUrl(attachmentId: string, viewer: string): string {
    const expires = Math.floor(Date.now() / 1000) + this.getUrlTtlSeconds();
    const signature = this.sign(attachmentId, expires, viewer);

    return `${ATTACHMENT_URL_PATH}/${attachmentId}/content?expires=${expires}&viewer=${encodeURIComponent(viewer)}&signature=${signature}`;
  }

  private verifySignedUrl(
    attachmentId: string,
    expiresRaw: string | undefined,
    viewerRaw: string | undefined,
    signature: string | undefined,
  ): ParsedViewer {
    const expires = Number(expiresRaw);

    if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now() / 1000)) {
      throw this.invalidLink();
    }

    const normalizedViewer = viewerRaw ?? '';
    const viewer = parseViewer(normalizedViewer);

    if (!viewer) {
      throw this.invalidLink();
    }

    const expected = this.sign(attachmentId, expires, normalizedViewer);

    if (
      !signature ||
      signature.length !== expected.length ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      throw this.invalidLink();
    }

    return viewer;
  }

  private sign(attachmentId: string, expires: number, viewer: string): string {
    const key = deriveAttachmentSigningKey(
      this.config.get('ATTACHMENT_URL_SECRET', { infer: true }),
      this.config.get('JWT_ACCESS_SECRET', { infer: true }),
    );

    return createHmac('sha256', key)
      .update(`${attachmentId}:${expires}:${viewer}`)
      .digest('base64url');
  }

  private async loadActiveViewer(userId: string): Promise<EntryActor | null> {
    const [user] = await this.db
      .select({
        id: users.id,
        globalRole: users.globalRole,
        status: users.status,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user || user.status !== 'active' || !user.emailVerifiedAt) {
      return null;
    }

    return {
      id: user.id,
      globalRole: user.globalRole,
    };
  }

  private getUrlTtlSeconds(): number {
    return this.config.get('ATTACHMENT_URL_TTL_SECONDS', { infer: true });
  }

  private async deleteObjectQuietly(storageKey: string): Promise<void> {
    try {
      await this.s3.send(
        new DeleteObjectCommand({
          Bucket: this.config.get('S3_BUCKET', { infer: true }),
          Key: storageKey,
        }),
      );
    } catch {
      // The attachment is unavailable by database state even if cleanup fails.
    }
  }

  private serialize(attachment: AttachmentRow): AttachmentResponse {
    return {
      id: attachment.id,
      entryId: attachment.entryId,
      fileName: attachment.fileName,
      sizeBytes: attachment.sizeBytes,
      mimeType: attachment.mimeType,
      kind: attachment.kind,
      scanStatus: attachment.scanStatus,
      createdAt: attachment.createdAt,
    };
  }

  private attachmentNotFound(): NotFoundException {
    return new NotFoundException({
      code: 'ATTACHMENT_NOT_FOUND',
      detail: 'Attachment not found',
    });
  }

  private invalidLink(): NotFoundException {
    return new NotFoundException({
      code: 'ATTACHMENT_LINK_INVALID',
      detail: 'Attachment link is invalid or expired',
    });
  }
}
