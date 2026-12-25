import { Injectable } from '@nestjs/common';

import { SettingsService } from '../settings/settings.service';
import type { FilePolicy } from './file-policy';

@Injectable()
export class FilePolicyService {
  constructor(private readonly settings: SettingsService) {}

  async getPolicy(): Promise<FilePolicy> {
    return this.settings.getFilePolicy();
  }
}
