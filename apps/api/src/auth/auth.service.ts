import { randomBytes, randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { RateLimitExceededException } from '../common/rate-limit/rate-limit.exception';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { AuditService, type AuditRequestContext } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import type { Env } from '../config/env.schema';
import {
  emailVerificationTokens,
  passwordResetTokens,
  refreshSessions,
  users,
  type User,
} from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { MailService } from '../mail/mail.service';
import { createVerificationToken, hashToken } from './auth.tokens';
import type { AccessTokenPayload, Database, PublicUser, SessionResult } from './auth.types';
import { publicUserColumns } from './auth.types';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import { LoginAttemptService } from './login-attempt.service';
import { DUMMY_PASSWORD_HASH, PasswordService } from './password.service';

export interface RegisterResult {
  user: PublicUser;
  message: string;
}

interface ParsedRefreshToken {
  sessionId: string;
  secret: string;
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

function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'INVALID_CREDENTIALS',
    detail: 'Invalid email or password',
  });
}

function invalidRefreshToken(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'INVALID_REFRESH_TOKEN',
    detail: 'Refresh token is invalid or expired',
  });
}

function withoutPasswordHash(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    jobTitle: user.jobTitle,
    stack: user.stack,
    theme: user.theme,
    globalRole: user.globalRole,
    status: user.status,
    emailVerifiedAt: user.emailVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function createRefreshToken(sessionId: string): { token: string; tokenHash: string } {
  const secret = randomBytes(32).toString('base64url');

  return {
    token: `${sessionId}.${secret}`,
    tokenHash: hashToken(secret),
  };
}

const REFRESH_SESSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseRefreshToken(token: string): ParsedRefreshToken | null {
  const separatorIndex = token.indexOf('.');

  if (separatorIndex <= 0 || separatorIndex === token.length - 1) {
    return null;
  }

  const sessionId = token.slice(0, separatorIndex);

  if (!REFRESH_SESSION_ID_PATTERN.test(sessionId)) {
    return null;
  }

  return {
    sessionId,
    secret: token.slice(separatorIndex + 1),
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly config: ConfigService<Env, true>,
    private readonly passwords: PasswordService,
    private readonly rateLimit: RateLimitService,
    private readonly loginAttempts: LoginAttemptService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly jwt: JwtService,
    @InjectPinoLogger(AuthService.name) private readonly logger: PinoLogger,
  ) {}

  async register(dto: RegisterDto, ip: string): Promise<RegisterResult> {
    await this.assertPasswordPolicy(dto.password);
    const registerLimit = this.config.get('AUTH_RATE_LIMIT_REGISTER_PER_HOUR', {
      infer: true,
    });
    const limit = await this.rateLimit.consume(`register:${ip}`, registerLimit, 60 * 60);

    if (!limit.allowed) {
      throw new RateLimitExceededException(limit.retryAfterSeconds);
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
      throw new RateLimitExceededException(limit.retryAfterSeconds);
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

  async requestPasswordReset(rawEmail: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const forgotLimit = this.config.get('AUTH_RATE_LIMIT_PASSWORD_FORGOT_PER_HOUR', {
      infer: true,
    });
    const limit = await this.rateLimit.consume(
      `password-forgot:${hashToken(email)}`,
      forgotLimit,
      60 * 60,
    );

    if (!limit.allowed) {
      throw new RateLimitExceededException(limit.retryAfterSeconds);
    }

    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (!user) {
      return;
    }

    const ttlMinutes = this.config.get('PASSWORD_RESET_TTL_MINUTES', { infer: true });
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const reset = createVerificationToken();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

      await transaction.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: reset.tokenHash,
        expiresAt,
      });
    });

    await this.sendPasswordResetEmail(user, reset.token);
  }

  async initiatePasswordResetForUser(userId: string): Promise<void> {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        detail: 'User not found',
      });
    }

    const ttlMinutes = this.config.get('PASSWORD_RESET_TTL_MINUTES', { infer: true });
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const reset = createVerificationToken();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

      await transaction.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: reset.tokenHash,
        expiresAt,
      });
    });

    await this.sendPasswordResetEmail(user, reset.token);
  }

  async resetPassword(rawToken: string, newPassword: string, ip: string): Promise<void> {
    await this.assertPasswordPolicy(newPassword);
    const resetLimit = this.config.get('AUTH_RATE_LIMIT_PASSWORD_RESET_PER_HOUR', {
      infer: true,
    });
    const limit = await this.rateLimit.consume(`password-reset:${ip}`, resetLimit, 60 * 60);

    if (!limit.allowed) {
      throw new RateLimitExceededException(limit.retryAfterSeconds);
    }

    const now = new Date();
    const tokenHash = hashToken(rawToken);
    const [existingToken] = await this.db
      .select({ usedAt: passwordResetTokens.usedAt, expiresAt: passwordResetTokens.expiresAt })
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash))
      .limit(1);

    if (!existingToken || existingToken.usedAt || existingToken.expiresAt <= now) {
      throw new BadRequestException({
        code: 'PASSWORD_RESET_TOKEN_INVALID',
        detail: 'Password reset token is invalid or expired',
      });
    }

    const passwordHash = await this.passwords.hash(newPassword);

    await this.db.transaction(async (transaction) => {
      const [token] = await transaction
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1)
        .for('update');

      if (!token || token.usedAt || token.expiresAt <= now) {
        throw new BadRequestException({
          code: 'PASSWORD_RESET_TOKEN_INVALID',
          detail: 'Password reset token is invalid or expired',
        });
      }

      const [updatedUser] = await transaction
        .update(users)
        .set({
          passwordHash,
          updatedAt: now,
        })
        .where(eq(users.id, token.userId))
        .returning({ id: users.id });

      if (!updatedUser) {
        throw new BadRequestException({
          code: 'PASSWORD_RESET_TOKEN_INVALID',
          detail: 'Password reset token is invalid or expired',
        });
      }

      await transaction
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(
          and(eq(passwordResetTokens.userId, token.userId), isNull(passwordResetTokens.usedAt)),
        );

      await transaction
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(and(eq(refreshSessions.userId, token.userId), isNull(refreshSessions.revokedAt)));
    });
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    await this.assertPasswordPolicy(newPassword);
    const [record] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);

    if (!record || !(await this.passwords.verify(record.passwordHash, currentPassword))) {
      throw new BadRequestException({
        code: 'INVALID_CURRENT_PASSWORD',
        detail: 'Current password is incorrect',
      });
    }

    const passwordHash = await this.passwords.hash(newPassword);
    const now = new Date();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(users)
        .set({
          passwordHash,
          updatedAt: now,
        })
        .where(eq(users.id, userId));

      await transaction
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(and(eq(passwordResetTokens.userId, userId), isNull(passwordResetTokens.usedAt)));

      await transaction
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshSessions.userId, userId),
            ne(refreshSessions.id, currentSessionId),
            isNull(refreshSessions.revokedAt),
          ),
        );
    });
  }

  async login(
    dto: LoginDto,
    ip: string,
    userAgent: string | null,
    captchaToken: string | null,
  ): Promise<SessionResult> {
    const email = normalizeEmail(dto.email);
    const emailHash = hashToken(email);
    const loginLimit = this.config.get('AUTH_RATE_LIMIT_LOGIN_PER_HOUR', {
      infer: true,
    });
    const limit = await this.rateLimit.consume(`login-ip:${ip}`, loginLimit, 60 * 60);

    if (!limit.allowed) {
      await this.audit.record({
        actorId: null,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        targetType: 'user',
        targetId: null,
        metadata: { email, reason: 'rate_limited' },
        ip,
        userAgent,
      });
      throw new RateLimitExceededException(limit.retryAfterSeconds);
    }

    try {
      await this.loginAttempts.assertNotBlocked(emailHash, ip, captchaToken);
    } catch (error) {
      await this.audit.record({
        actorId: null,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        targetType: 'user',
        targetId: null,
        metadata: { email, reason: 'login_blocked' },
        ip,
        userAgent,
      });
      throw error;
    }

    const [record] = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    const passwordMatches = await this.passwords.verify(
      record?.passwordHash ?? DUMMY_PASSWORD_HASH,
      dto.password,
    );

    if (!record || !passwordMatches) {
      await this.loginAttempts.recordFailure(emailHash, ip);
      await this.audit.record({
        actorId: record?.id ?? null,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        targetType: 'user',
        targetId: record?.id ?? null,
        metadata: { email, reason: 'invalid_credentials' },
        ip,
        userAgent,
      });
      throw invalidCredentials();
    }

    await this.loginAttempts.reset(emailHash, ip);

    if (record.status !== 'active') {
      await this.audit.record({
        actorId: record.id,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        targetType: 'user',
        targetId: record.id,
        metadata: { email, reason: 'account_blocked' },
        ip,
        userAgent,
      });
      throw new ForbiddenException({
        code: 'ACCOUNT_BLOCKED',
        detail: 'Account is blocked',
      });
    }

    if (!record.emailVerifiedAt) {
      await this.audit.record({
        actorId: record.id,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        targetType: 'user',
        targetId: record.id,
        metadata: { email, reason: 'email_not_verified' },
        ip,
        userAgent,
      });
      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        detail: 'Email is not verified',
      });
    }

    const now = new Date();
    const sessionId = randomUUID();
    const refresh = createRefreshToken(sessionId);
    const refreshTtlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    const refreshExpiresAt = new Date(now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1000);

    await this.db.transaction(async (transaction) => {
      await transaction.insert(refreshSessions).values({
        id: sessionId,
        userId: record.id,
        tokenHash: refresh.tokenHash,
        expiresAt: refreshExpiresAt,
        userAgent,
        ip,
      });

      await transaction.update(users).set({ lastLoginAt: now }).where(eq(users.id, record.id));

      await this.audit.record(
        {
          actorId: record.id,
          action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED,
          targetType: 'user',
          targetId: record.id,
          metadata: {},
          ip,
          userAgent,
        },
        transaction,
      );
    });

    const user: PublicUser = {
      ...withoutPasswordHash(record),
      lastLoginAt: now,
    };

    return {
      response: {
        accessToken: await this.signAccessToken(user.id, sessionId),
        user,
      },
      refreshToken: refresh.token,
      refreshExpiresAt,
    };
  }

  async refreshSession(
    rawToken: string,
    ip: string,
    userAgent: string | null,
  ): Promise<SessionResult> {
    const parsed = parseRefreshToken(rawToken);

    if (!parsed) {
      throw invalidRefreshToken();
    }

    const now = new Date();
    const refreshTtlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    const outcome = await this.db.transaction(async (transaction) => {
      const [session] = await transaction
        .select()
        .from(refreshSessions)
        .where(eq(refreshSessions.id, parsed.sessionId))
        .limit(1)
        .for('update');

      if (!session || session.revokedAt || session.expiresAt <= now) {
        return { kind: 'invalid' as const };
      }

      if (session.tokenHash !== hashToken(parsed.secret)) {
        await transaction
          .update(refreshSessions)
          .set({ revokedAt: now })
          .where(
            and(eq(refreshSessions.userId, session.userId), isNull(refreshSessions.revokedAt)),
          );
        return {
          kind: 'reused' as const,
          userId: session.userId,
        };
      }

      const [record] = await transaction
        .select()
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);

      if (!record) {
        return { kind: 'invalid' as const };
      }

      if (record.status !== 'active') {
        await transaction
          .update(refreshSessions)
          .set({ revokedAt: now })
          .where(eq(refreshSessions.id, session.id));
        return { kind: 'blocked' as const };
      }

      if (!record.emailVerifiedAt) {
        await transaction
          .update(refreshSessions)
          .set({ revokedAt: now })
          .where(eq(refreshSessions.id, session.id));
        return { kind: 'unverified' as const };
      }

      const rotated = createRefreshToken(session.id);
      const refreshExpiresAt = new Date(now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1000);

      await transaction
        .update(refreshSessions)
        .set({
          tokenHash: rotated.tokenHash,
          expiresAt: refreshExpiresAt,
        })
        .where(eq(refreshSessions.id, session.id));

      return {
        kind: 'success' as const,
        user: withoutPasswordHash(record),
        refreshToken: rotated.token,
        refreshExpiresAt,
      };
    });

    if (outcome.kind === 'reused') {
      this.logger.warn(
        {
          userId: outcome.userId,
          sessionId: parsed.sessionId,
          ip,
          userAgent,
        },
        'Refresh token reuse detected',
      );
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSED',
        detail: 'Refresh token reuse detected',
      });
    }

    if (outcome.kind === 'blocked') {
      throw new ForbiddenException({
        code: 'ACCOUNT_BLOCKED',
        detail: 'Account is blocked',
      });
    }

    if (outcome.kind === 'unverified') {
      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        detail: 'Email is not verified',
      });
    }

    if (outcome.kind !== 'success') {
      throw invalidRefreshToken();
    }

    return {
      response: {
        accessToken: await this.signAccessToken(outcome.user.id, parsed.sessionId),
        user: outcome.user,
      },
      refreshToken: outcome.refreshToken,
      refreshExpiresAt: outcome.refreshExpiresAt,
    };
  }

  async logout(
    userId: string,
    sessionId: string,
    context: AuditRequestContext = {},
  ): Promise<void> {
    const now = new Date();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(and(eq(refreshSessions.id, sessionId), isNull(refreshSessions.revokedAt)));

      await this.audit.record(
        {
          actorId: userId,
          action: AUDIT_ACTIONS.AUTH_LOGOUT,
          targetType: 'session',
          targetId: sessionId,
          metadata: {},
          ip: context.ip,
          userAgent: context.userAgent,
        },
        transaction,
      );
    });
  }

  async logoutAll(userId: string, context: AuditRequestContext = {}): Promise<void> {
    const now = new Date();

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)));

      await this.audit.record(
        {
          actorId: userId,
          action: AUDIT_ACTIONS.AUTH_LOGOUT_ALL,
          targetType: 'user',
          targetId: userId,
          metadata: {},
          ip: context.ip,
          userAgent: context.userAgent,
        },
        transaction,
      );
    });
  }

  private async signAccessToken(userId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync({
      sub: userId,
      sid: sessionId,
    } satisfies AccessTokenPayload);
  }

  private async sendPasswordResetEmail(
    user: Pick<PublicUser, 'id' | 'email' | 'displayName'>,
    token: string,
  ): Promise<void> {
    try {
      await this.mail.sendPasswordResetEmail({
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
        'Failed to send password reset email',
      );
    }
  }

  private async assertPasswordPolicy(password: string): Promise<void> {
    const { limits } = await this.settings.getSettings();

    if (password.length < limits.minPasswordLength) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        detail: 'Request validation failed',
        errors: [`Password must be at least ${limits.minPasswordLength} characters`],
      });
    }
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
