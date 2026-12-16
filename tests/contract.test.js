import { test } from 'node:test';
import assert from 'node:assert/strict';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApp } from '../server/app.js';

test('valid OpenAPI contract covers every installed API endpoint', async (t) => {
  const doc = await SwaggerParser.validate('docs/openapi.yaml');
  const operations = Object.entries(doc.paths).flatMap(([path, item]) =>
    Object.keys(item)
      .filter((method) => method !== 'parameters')
      .map((method) => method + ' /api' + path.replace(/\{(\w+)\}/g, ':$1')),
  );
  const app = createApp({ dbPath: ':memory:' });
  t.after(() => app.locals.db.close());
  const routes = app.router.stack
    .filter((layer) => layer.route)
    .flatMap(({ route }) => Object.keys(route.methods).map((method) => method + ' ' + route.path));
  assert.deepEqual(operations.sort(), routes.sort());
});
