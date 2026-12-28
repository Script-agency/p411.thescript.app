import { Controller, Get } from '@nestjs/common';

import { Public } from '../auth/access.decorators';
import type { PlatformSettings } from './settings.schema';
import { SettingsService } from './settings.service';

@Controller('settings')
@Public()
export class PublicSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get('public')
  getSettings(): Promise<PlatformSettings> {
    return this.settings.getSettings();
  }
}
