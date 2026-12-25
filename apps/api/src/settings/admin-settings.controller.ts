import { Body, Controller, Get, Patch, Req, UnauthorizedException } from '@nestjs/common';

import { Roles } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import type { PlatformSettings } from './settings.schema';
import { SettingsService } from './settings.service';

@Controller('admin/settings')
@Roles('admin')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  getSettings(): Promise<PlatformSettings> {
    return this.settings.getSettings();
  }

  @Patch()
  updateSettings(
    @Body() body: Record<string, unknown>,
    @Req() request: AuthenticatedRequest,
  ): Promise<PlatformSettings> {
    const auth = request.auth;

    if (!auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    return this.settings.updateSettings(body, auth.user.id, {
      ip: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });
  }
}
