import { Module } from '@nestjs/common';

import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { MailModule } from '../mail/mail.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';

@Module({
  imports: [MailModule],
  controllers: [AuthController],
  providers: [AuthService, PasswordService, RateLimitService],
  exports: [AuthService, PasswordService],
})
export class AuthModule {}
