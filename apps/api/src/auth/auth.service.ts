import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import type { Env } from '../config/env.schema';
import { emailVerificationTokens, type DatabaseSchema, type User, users } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { MailService } from '../mail/mail.service';
import { createVerificationToken, hashToken } from './auth.tokens';
import type { RegisterDto } from './dto/register.dto';
import { PasswordService } from './password.service';

type Database = NodePgDatabase<DatabaseSchema>;
type PublicUser = Omit<User, 'passwordHash'>;

const publicUserColumns = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  avatarUrl: users.avatarUrl,
  globalRole: users.globalRole,
  status: users.status,
  emailVerifiedAt: users.emailVerifiedAt,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

export interface RegisterResult {
  user: PublicUser;
  message: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

function rateLimited(): HttpException {
  return new HttpException(
    {
      code: 'RATE_LIMITED',
      detail: 'Too many attempts. Try again later.',
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly config: ConfigService<Env, true>,
    private readonly passwords: PasswordService,
    private readonly rateLimit: RateLimitService,
    private readonly mail: MailService,
    @InjectPinoLogger(AuthService.name) private readonly logger: PinoLogger,
  ) {}

  async register(dto: RegisterDto, ip: string): Promise<RegisterResult> {
    const registerLimit = this.config.get('AUTH_RATE_LIMIT_REGISTER_PER_HOUR', {
      infer: true,
    });
    const limit = await this.rateLimit.consume(`register:${ip}`, registerLimit, 60 * 60);

    if (!limit.allowed) {
      throw rateLimited();
    }

    const email = normalizeEmail(dto.email);
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_REGISTERED',
        detail: 'Email is already registered',
      });
    }

    const passwordHash = await this.passwords.hash(dto.password);
    const ttlMinutes = this.config.get('EMAIL_VERIFICATION_TTL_MINUTES', { infer: true });
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

    let registration: { user: PublicUser; token: string };

    try {
      registration = await this.db.transaction(async (transaction) => {
        const [created] = await transaction
          .insert(users)
          .values({
            email,
            passwordHash,
            displayName: dto.displayName.trim(),
          })
          .returning(publicUserColumns);

        if (!created) {
          throw new Error('Failed to create user');
        }

        const verification = createVerificationToken();

        await transaction.insert(emailVerificationTokens).values({
          userId: created.id,
          tokenHash: verification.tokenHash,
          expiresAt,
        });

        return {
          user: created,
          token: verification.token,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_REGISTERED',
          detail: 'Email is already registered',
        });
      }

      throw error;
    }

    await this.sendVerificationEmail(registration.user, registration.token);

    return {
      user: registration.user,
      message: 'Подтвердите email',
    };
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const now = new Date();
    const tokenHash = hashToken(rawToken);

    await this.db.transaction(async (transaction) => {
      const [token] = await transaction
        .select()
        .from(emailVerificationTokens)
        .where(eq(emailVerificationTokens.tokenHash, tokenHash))
        .limit(1);

      if (!token || token.usedAt || token.expiresAt <= now) {
        throw new BadRequestException({
          code: 'EMAIL_VERIFICATION_TOKEN_INVALID',
          detail: 'Email verification token is invalid or expired',
        });
      }

      const [verifiedUser] = await transaction
        .update(users)
        .set({
          emailVerifiedAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, token.userId))
        .returning({ id: users.id });

      if (!verifiedUser) {
        throw new BadRequestException({
          code: 'EMAIL_VERIFICATION_TOKEN_INVALID',
          detail: 'Email verification token is invalid or expired',
        });
      }

      await transaction
        .update(emailVerificationTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(emailVerificationTokens.userId, token.userId),
            isNull(emailVerificationTokens.usedAt),
          ),
        );
    });
  }

  async resendVerification(rawEmail: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const resendLimit = this.config.get('AUTH_RATE_LIMIT_RESEND_PER_HOUR', {
      infer: true,
    });
    const limit = await this.rateLimit.consume(`resend:${hashToken(email)}`, resendLimit, 60 * 60);

    if (!limit.allowed) {
      throw rateLimited();
    }

    const [user] = await this.db
      .select(publicUserColumns)
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (!user || user.emailVerifiedAt) {
      return;
    }

    const ttlMinutes = this.config.get('EMAIL_VERIFICATION_TTL_MINUTES', { infer: true });
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const verification = createVerificationToken();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(emailVerificationTokens)
        .set({ usedAt: new Date() })
        .where(
          and(eq(emailVerificationTokens.userId, user.id), isNull(emailVerificationTokens.usedAt)),
        );

      await transaction.insert(emailVerificationTokens).values({
        userId: user.id,
        tokenHash: verification.tokenHash,
        expiresAt,
      });
    });

    await this.sendVerificationEmail(user, verification.token);
  }

  private async sendVerificationEmail(user: PublicUser, token: string): Promise<void> {
    try {
      await this.mail.sendVerificationEmail({
        to: user.email,
        displayName: user.displayName,
        token,
      });
    } catch (error) {
      this.logger.error(
        {
          userId: user.id,
          err: error instanceof Error ? error.message : String(error),
        },
        'Failed to send verification email',
      );
    }
  }
}
