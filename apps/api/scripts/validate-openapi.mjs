import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import SwaggerParser from '@apidevtools/swagger-parser';
import { parse } from 'yaml';

const here = dirname(fileURLToPath(import.meta.url));
const specPath = resolve(here, '..', 'openapi', 'authority.openapi.yaml');

const document = parse(await readFile(specPath, 'utf8'));

await SwaggerParser.validate(document);

process.stdout.write(`OpenAPI specification is valid: ${specPath}\n`);
