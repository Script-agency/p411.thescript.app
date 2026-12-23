import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AvatarController } from './avatar.controller';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';

@Module({
  imports: [AuthModule],
  controllers: [ProfileController, AvatarController],
  providers: [ProfileService],
  exports: [ProfileService],
})
export class ProfileModule {}
