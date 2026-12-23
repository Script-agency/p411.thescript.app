import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/auth.types';
import { ListMyEntriesQueryDto } from './dto/list-my-entries.query';
import { EntriesService, type EntryListResponse } from './entries.service';

@Controller('me/entries')
export class MeEntriesController {
  constructor(private readonly entries: EntriesService) {}

  @Get()
  list(
    @Query() query: ListMyEntriesQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryListResponse> {
    if (!request.auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    return this.entries.listMine(
      {
        id: request.auth.user.id,
        globalRole: request.auth.user.globalRole,
      },
      query,
    );
  }
}
