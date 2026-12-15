import test from 'node:test';
import assert from 'node:assert/strict';
import handler, {passwordOk} from '../server/cloudflare.test.mjs';

const pass = 'a-long-test-password-123';
const env = {TEST_ADMIN_PASSWORD: pass, ADMIN_OWNER_EMAIL: 'Owner@Example.com', ASSETS: {fetch: () => new Response('<html></html>', {headers: {'Content-Type': 'text/html'}})}};
const basic = p => 'Basic ' + btoa('admin:' + p);

test('test admin: asks for a password, rejects wrong or missing setup, accepts the right one', async () => {
  let r = await handler.fetch(new Request('https://t.workers.dev/admin'), env);
  assert.equal(r.status, 401); assert.match(r.headers.get('www-authenticate'), /^Basic /);
  r = await handler.fetch(new Request('https://t.workers.dev/api/admin/me', {headers: {Authorization: basic('wrong')}}), env);
  assert.equal(r.status, 401);
  assert.equal(await passwordOk(new Request('https://t', {headers: {Authorization: basic(pass)}}), env), true);
  assert.equal(await passwordOk(new Request('https://t', {headers: {Authorization: basic(pass)}}), {...env, TEST_ADMIN_PASSWORD: 'short'}), false, 'weak passwords never work');
  assert.equal(await passwordOk(new Request('https://t', {headers: {Authorization: basic(pass)}}), {...env, ADMIN_OWNER_EMAIL: ''}), false);
  assert.equal(await passwordOk(new Request('https://t', {headers: {Authorization: 'Basic %%%'}}), env), false);
  r = await handler.fetch(new Request('https://t.workers.dev/'), env);
  assert.notEqual(r.status, 401, 'public pages stay open');
});
