import { Controller, Get } from '@nestjs/common';

import { getApiHealth, type ApiHealthResponse } from '@authority/shared';

@Controller('health')
export class HealthController {
  @Get('live')
  live(): ApiHealthResponse {
    return getApiHealth();
  }

  @Get('ready')
  ready(): ApiHealthResponse {
    return getApiHealth();
  }
}
