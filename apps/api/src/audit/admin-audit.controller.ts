import { Controller, Get, Query } from '@nestjs/common';

import { Roles } from '../auth/access.decorators';
import { AdminAuditService, type AuditListResponse } from './admin-audit.service';
import { ListAuditQueryDto } from './dto/list-audit.query';

@Controller('admin/audit')
@Roles('admin')
export class AdminAuditController {
  constructor(private readonly audit: AdminAuditService) {}

  @Get()
  list(@Query() query: ListAuditQueryDto): Promise<AuditListResponse> {
    return this.audit.list(query);
  }
}
