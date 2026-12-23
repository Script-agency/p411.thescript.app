import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';

import { loadOpenApiDocument } from './openapi';

export function setupOpenApi(app: INestApplication): void {
  const document = loadOpenApiDocument();

  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Authority API',
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: {
      displayRequestDuration: true,
      persistAuthorization: true,
    },
  });
}
