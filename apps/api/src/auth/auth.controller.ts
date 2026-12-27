import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import {
  REFRESH_COOKIE_NAME,
  getClearRefreshCookieOptions,
  getRefreshCookieOptions,
} from '../common/security/auth-cookies';
import type { AuditRequestContext } from '../audit/audit.service';
import type { Env } from '../config/env.schema';
import { Public } from './access.decorators';
import { AuthService, type RegisterResult } from './auth.service';
import type { AuthResponse, AuthenticatedRequest } from './auth.types';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { PasswordForgotDto } from './dto/password-forgot.dto';
import { PasswordResetDto } from './dto/password-reset.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { TokenDto } from './dto/token.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() request: Request): Promise<RegisterResult> {
    return this.authService.register(dto, request.ip ?? 'unknown');
  }

  @Public()
  @Post('email/verify')
  @HttpCode(204)
  async verifyEmail(@Body() dto: TokenDto): Promise<void> {
    await this.authService.verifyEmail(dto.token);
  }

  @Public()
  @Post('email/resend')
  @HttpCode(204)
  async resendVerification(@Body() dto: ResendVerificationDto): Promise<void> {
    await this.authService.resendVerification(dto.email);
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(202)
  async requestPasswordReset(@Body() dto: PasswordForgotDto): Promise<void> {
    await this.authService.requestPasswordReset(dto.email);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(204)
  async resetPassword(
    @Body() dto: PasswordResetDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.resetPassword(dto.token, dto.newPassword, request.ip ?? 'unknown');
    this.clearRefreshCookie(response);
  }

  @Post('password/change')
  @HttpCode(204)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const auth = request.auth;

    if (!auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    await this.authService.changePassword(
      auth.user.id,
      auth.sessionId,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.login(
      dto,
      request.ip ?? 'unknown',
      request.get('user-agent') ?? null,
      request.get('x-captcha-token') ?? null,
    );

    this.setRefreshCookie(response, result.refreshToken, result.refreshExpiresAt);

    return result.response;
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const rawToken = request.cookies?.[REFRESH_COOKIE_NAME];

    try {
      if (typeof rawToken !== 'string' || rawToken.length === 0) {
        throw new UnauthorizedException({
          code: 'INVALID_REFRESH_TOKEN',
          detail: 'Refresh token is missing',
        });
      }

      const result = await this.authService.refreshSession(
        rawToken,
        request.ip ?? 'unknown',
        request.get('user-agent') ?? null,
      );

      this.setRefreshCookie(response, result.refreshToken, result.refreshExpiresAt);

      return result.response;
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) {
        this.clearRefreshCookie(response);
      }

      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const auth = request.auth;

    if (!auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    await this.authService.logout(auth.user.id, auth.sessionId, this.getAuditContext(request));
    this.clearRefreshCookie(response);
  }

  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const auth = request.auth;

    if (!auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    await this.authService.logoutAll(auth.user.id, this.getAuditContext(request));
    this.clearRefreshCookie(response);
  }

  private getAuditContext(request: Request): AuditRequestContext {
    return {
      ip: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
  }

  private setRefreshCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(
      REFRESH_COOKIE_NAME,
      token,
      getRefreshCookieOptions(
        this.config.get('COOKIE_SECURE', { infer: true }),
        Math.max(0, expiresAt.getTime() - Date.now()),
      ),
    );
  }

  private clearRefreshCookie(response: Response): void {
    response.clearCookie(
      REFRESH_COOKIE_NAME,
      getClearRefreshCookieOptions(this.config.get('COOKIE_SECURE', { infer: true })),
    );
  }
}
