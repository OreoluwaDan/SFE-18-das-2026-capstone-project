import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/http/router.js';

const handler = () => {};
const router = new Router().add('GET', '/events/:id', handler);

describe('Router', () => {
  test('matches the method and path, and reads :params', () => {
    const match = router.match('get', '/events/abc%20123');
    assert.equal(match.handler, handler);
    assert.deepEqual(match.params, { id: 'abc 123' });
  });

  test('returns null for a wrong method, path, length or empty param', () => {
    assert.equal(router.match('POST', '/events/1'), null);
    assert.equal(router.match('GET', '/tickets/1'), null);
    assert.equal(router.match('GET', '/events/1/extra'), null);
    assert.equal(router.match('GET', '/events/'), null);
  });

  test('a badly encoded param is VALIDATION', () => {
    assert.throws(() => router.match('GET', '/events/%E0%A4%A'), { code: 'VALIDATION' });
  });
});