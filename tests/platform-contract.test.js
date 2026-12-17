import assert from 'node:assert/strict';
import { test } from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createPlatform } from '../server/platform/app.js';

const contract = SwaggerParser.validate('docs/platform.openapi.yaml');
const staff = ['admin', 'super_admin', 'catalogue', 'exit'];
const grants = {
  'GET /pos/{code}': [],
  'PUT /pos/{code}': [],
  'GET /session': [],
  'POST /session': [],
  'DELETE /session': [],
  'POST /nearby': ['shopper'],
  'POST /visit': ['shopper'],
  'PUT /cart': ['shopper'],
  'GET /console': staff,
  'POST /marts': ['admin'],
  'PUT /marts/{code}': ['super_admin'],
  'PUT /staff': ['super_admin'],
  'PUT /products/{barcode}': ['catalogue'],
  'POST /orders': ['shopper'],
  'GET /orders': ['shopper'],
  'GET /orders/{id}': ['shopper'],
  'POST /orders/{id}/simulate': ['shopper'],
  'POST /orders/{id}/action': ['shopper', 'admin'],
  'GET /refunds': ['admin'],
  'POST /exit': ['exit'],
  'POST /webhooks/razorpay': [],
};

test('platform OpenAPI and Express expose the same routes', async () => {
  const { paths } = await contract;
  const expected = Object.entries(paths).flatMap(([path, entry]) =>
    Object.keys(entry)
      .filter((method) => method !== 'parameters')
      .map((method) => method + ' /api' + path.replace(/\{(\w+)\}/g, ':$1')),
  );
  // Register the production handlers without creating a DB or contacting GoTrue.
  const installed = createPlatform({ demo: true })
    .router.stack.filter((layer) => layer.route)
    .flatMap(({ route }) => Object.keys(route.methods).map((method) => method + ' ' + route.path));
  assert.deepEqual(expected.sort(), installed.sort());
});

test('platform OpenAPI covers the agreed operations, portal roles and security requirements', async () => {
  const spec = await contract;
  assert.equal(spec.servers[0].url, '/api');
  const { session, signature } = spec.components.securitySchemes;
  assert.deepEqual([session.in, session.name], ['cookie', 'mart_session']);
  assert.deepEqual([signature.in, signature.name], ['header', 'X-Razorpay-Signature']);

  const documented = {};
  const ids = new Set();
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (method === 'parameters') continue;
      const request = method.toUpperCase() + ' ' + path;
      documented[request] = operation['x-roles'] ?? [];
      assert.ok(operation.operationId && !ids.has(operation.operationId), request);
      ids.add(operation.operationId);
      assert.ok(operation.responses['200'].content['application/json'].schema, request);
      assert.deepEqual(operation.responses.default.content['application/json'].schema.required, [
        'error',
      ]);
      const security = operation.security ?? spec.security;
      if (path === '/webhooks/razorpay') assert.deepEqual(security, [{ signature: [] }]);
      else if (path === '/pos/{code}') assert.deepEqual(security, [{ retailer: [] }]);
      else if (path !== '/session') assert.deepEqual(security, [{ session: [] }], request);
      else assert.deepEqual(security, method === 'post' ? [] : [{}, { session: [] }], request);
      if (['put', 'post'].includes(method)) {
        assert.equal(operation.requestBody.required, true, request);
        assert.ok(operation.requestBody.content['application/json'].schema, request);
      }
    }
  }
  assert.deepEqual(documented, grants);
});

test('platform OpenAPI separates registration from role assignment and versions carts and orders', async () => {
  const { schemas } = (await contract).components;
  assert.deepEqual(schemas.Credentials.oneOf[0].properties.role.enum, ['shopper']);
  const possibleRoles = schemas.Assignment.oneOf.flatMap((variant) => variant.properties.role.enum);
  assert.deepEqual(possibleRoles.sort(), ['admin', 'catalogue', 'exit', 'shopper']);
  assert.deepEqual(
    schemas.CartChange.oneOf.map((variant) => variant.required),
    [['scan'], ['barcode', 'quantity']],
  );
  for (const schema of [schemas.CartChange, schemas.Checkout]) {
    for (const key of ['code', 'position', 'version']) assert.ok(schema.required.includes(key));
  }
  assert.equal(schemas.Checkout.properties.requestId.format, 'uuid');
  assert.ok(schemas.Checkout.required.includes('total'));
  assert.equal(schemas.Bill.properties.status.enum.includes('refunded'), true);
});

test('staff response schemas limit bill fields and actions to the relevant order states', async () => {
  const {
    paths,
    components: { schemas },
  } = await contract;
  const exit = paths['/exit'].post.responses['200'].content['application/json'].schema;
  const cases = paths['/refunds'].get.responses['200'].content['application/json'].schema;
  assert.deepEqual(Object.keys(schemas.Bill.properties).sort(), [
    'code',
    'id',
    'items',
    'status',
    'total',
  ]);
  assert.deepEqual(exit.allOf[0], schemas.Bill);
  assert.deepEqual(exit.allOf[1].properties.status.enum, ['paid', 'exited']);
  assert.deepEqual(cases.items.allOf[0], schemas.Bill);
  assert.deepEqual(cases.items.allOf[1].properties.status.enum, [
    'requested',
    'processing',
    'review',
  ]);
  assert.deepEqual(cases.items.allOf[1].required, ['reason', 'late', 'external']);
});
