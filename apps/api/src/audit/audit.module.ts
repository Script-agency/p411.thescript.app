import { Module } from '@nestjs/common';

import { AdminAuditController } from './admin-audit.controller';
import { AdminAuditService } from './admin-audit.service';
import { AuditService } from './audit.service';

@Module({
  controllers: [AdminAuditController],
  providers: [AuditService, AdminAuditService],
  exports: [AuditService],
})
export class AuditModule {}
