import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { parsePort } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import { Router } from '../src/http/router.js';

let server;
let port;

before(async () => {
  // A route that crashes, to check that no details reach the client.
  const router = new Router().add('GET', '/api/crash', () => {
    throw new Error('secret detail');
  });
  server = createApp({ router });
  await new Promise((resolve) => server.listen(0, resolve)); // 0 = any free port
  port = server.address().port;
});

after(() => new Promise((resolve) => server.close(resolve)));

// Sends the path exactly as written. fetch() would tidy up ".." first.
function send(path, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ port, path, method }, (response) => {
      let text = '';
      response.on('data', (chunk) => (text += chunk));
      response.on('end', () => resolve({ status: response.statusCode, text }));
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

function assertError(result, status, code) {
  assert.equal(result.status, status);
  const parsed = JSON.parse(result.text);
  assert.deepEqual(Object.keys(parsed), ['error']);
  assert.deepEqual(Object.keys(parsed.error), ['code', 'message']);
  assert.equal(parsed.error.code, code);
}

describe('server', () => {
  test('GET /health responds to a real HTTP request', async () => {
    const response = await fetch(`http://localhost:${port}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  test('serves the home page from public/', async () => {
    const result = await send('/');
    assert.equal(result.status, 200);
    assert.match(result.text, /<h1 [^>]*>What’s on<\/h1>/);
  });

  test('unknown API paths and missing files are JSON 404s', async () => {
    assertError(await send('/api/nothing'), 404, 'NOT_FOUND');
    assertError(await send('/missing.html'), 404, 'NOT_FOUND');
  });

  test('bad JSON is a JSON 400', async () => {
    assertError(await send('/api/nothing', { method: 'POST', body: '{bad' }), 400, 'INVALID_JSON');
  });

  test('paths cannot escape public/', async () => {
    const attacks = ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/..%5cpackage.json'];
    for (const path of attacks) {
      assertError(await send(path), 404, 'NOT_FOUND');
    }
  });

  test('an unexpected error is a 500 with no details', async (t) => {
    t.mock.method(console, 'error', () => {}); // keep the test output clean
    const result = await send('/api/crash');
    assertError(result, 500, 'INTERNAL_ERROR');
    assert.doesNotMatch(result.text, /secret|stack|\.js/);
  });
});

describe('PORT setting', () => {
  test('defaults to 3000, accepts a valid port and rejects bad ones', () => {
    assert.equal(parsePort(undefined), 3000);
    assert.equal(parsePort(''), 3000);
    assert.equal(parsePort('8080'), 8080);
    for (const bad of ['abc', '-1', '1.5', '70000']) {
      assert.throws(() => parsePort(bad), RangeError);
    }
  });
});