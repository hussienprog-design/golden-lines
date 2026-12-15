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

import {kvBucket} from '../server/cloudflare.test.mjs';
const fakeKV = () => { const m = new Map(); return {map: m,
  async put(k, v, o) { const bytes = v instanceof ReadableStream ? new Uint8Array(await new Response(v).arrayBuffer()) : new Uint8Array(v); m.set(k, {bytes, metadata: o?.metadata}); },
  async getWithMetadata(k) { const e = m.get(k); return e ? {value: new Response(e.bytes).body, metadata: e.metadata} : {value: null, metadata: null}; },
  async get(k) { const e = m.get(k); return e ? new Response(e.bytes).body : null; },
  async delete(k) { m.delete(k); } }; };

test('test media library on KV: stores, serves and deletes like R2', async () => {
  const kv = fakeKV(), b = kvBucket(kv);
  await b.put('a', new Uint8Array([1, 2, 3]), {httpMetadata: {contentType: 'image/png'}});
  const o = await b.get('a');
  assert.equal(o.httpMetadata.contentType, 'image/png');
  assert.deepEqual([...new Uint8Array(await new Response(o.body).arrayBuffer())], [1, 2, 3]);
  await b.put('v', new Response(new Uint8Array([9])).body, {httpMetadata: {contentType: 'video/mp4'}});
  assert.equal((await b.get('v')).httpMetadata.contentType, 'video/mp4');
  await b.delete('a'); assert.equal(await b.get('a'), null);
});

test('test site serves new photos from KV and old ones from the live site', async () => {
  const kv = fakeKV(); const id = '11111111-2222-3333-4444-555555555555', old = '5d5d9373-1032-4a5f-a7c4-92956c19fc98';
  await kv.put(id, new Uint8Array([7]), {metadata: {contentType: 'image/jpeg'}});
  const e = {...env, MEDIA_KV: kv, MEDIA_ORIGIN: 'https://goldenlines.store'};
  let r = await handler.fetch(new Request(`https://t.workers.dev/media/${old}?thumb`), e);
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), `https://goldenlines.store/media/${old}?thumb`);
  r = await handler.fetch(new Request(`https://t.workers.dev/media/${id}`), e);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg');
  r = await handler.fetch(new Request(`https://t.workers.dev/media/${id}?thumb`), e);
  assert.equal(r.status, 200, 'falls back to the original when there is no thumbnail');
});
