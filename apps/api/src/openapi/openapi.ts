import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { OpenAPIObject } from '@nestjs/swagger';
import { parse } from 'yaml';

const SPEC_FILENAME = 'authority.openapi.yaml';

let cachedDocument: OpenAPIObject | undefined;

export function resolveOpenApiSpecPath(): string {
  const candidates = [
    resolve(process.cwd(), 'openapi', SPEC_FILENAME),
    resolve(process.cwd(), 'apps', 'api', 'openapi', SPEC_FILENAME),
    resolve(__dirname, '..', '..', 'openapi', SPEC_FILENAME),
  ];

  const specPath = candidates.find((candidate) => existsSync(candidate));

  if (!specPath) {
    throw new Error(`OpenAPI specification was not found. Checked: ${candidates.join(', ')}`);
  }

  return specPath;
}

export function loadOpenApiDocument(): OpenAPIObject {
  if (cachedDocument) {
    return cachedDocument;
  }

  const specPath = resolveOpenApiSpecPath();
  const parsed = parse(readFileSync(specPath, 'utf8')) as Partial<OpenAPIObject>;

  if (parsed.openapi !== '3.1.0') {
    throw new Error(`Unsupported OpenAPI version in ${specPath}: ${String(parsed.openapi)}`);
  }

  cachedDocument = parsed as OpenAPIObject;
  return cachedDocument;
}
