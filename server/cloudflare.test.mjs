// مدخل النسخة التجريبية فقط (wrangler.test.json). لا يُنقل إلى الموقع الحقيقي.
// الموقع الحقيقي يحمي لوحة التحكم بـ Cloudflare Access. النسخة التجريبية بلا Access،
// فتُحمى لوحتها بكلمة مرور واحدة (HTTP Basic عبر HTTPS) محفوظة سرًا في Cloudflare باسم TEST_ADMIN_PASSWORD.
import {createCloudflareHandler} from './cloudflare.mjs';

const REALM = 'Basic realm="Golden Lines test admin", charset="UTF-8"';
const isProtected = p => p === '/admin' || p === '/admin.html' || p === '/api/admin' || p.startsWith('/api/admin/');

async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map(v => crypto.subtle.digest('SHA-256', enc.encode(String(v)))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

// بعض المتصفحات المدمجة لا تعرض نافذة كلمة المرور، فنستخدم صفحة دخول تضع ملف تعريف (cookie) موقّعًا.
const COOKIE = 'gl_test_admin';
async function sessionToken(password) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('golden-lines-test-admin-session'));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const cookieOf = (request, name) => (request.headers.get('cookie') || '').split(/;\s*/).map(c => c.split('=')).find(([k]) => k === name)?.[1] || '';

export async function passwordOk(request, env) {
  const password = env.TEST_ADMIN_PASSWORD;
  if (!password || password.length < 16 || !env.ADMIN_OWNER_EMAIL) return false;
  const cookie = cookieOf(request, COOKIE);
  if (cookie && await sameSecret(cookie, await sessionToken(password))) return true;
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Basic ')) return false;
  let decoded = '';
  try { decoded = new TextDecoder().decode(Uint8Array.from(atob(header.slice(6)), c => c.charCodeAt(0))); } catch { return false; }
  const given = decoded.slice(decoded.indexOf(':') + 1);
  return sameSecret(given, password);
}

// مكتبة صور للنسخة التجريبية فوق Cloudflare KV (مجاني بلا بطاقة) بنفس واجهة R2 التي يستخدمها الموقع:
// put / get / delete. الصور الجديدة تُحفظ هنا، والصور القديمة غير الموجودة هنا تُعرض من MEDIA_ORIGIN.
export function kvBucket(kv) {
  return {
    async put(key, value, options = {}) {
      const contentType = options.httpMetadata?.contentType || 'application/octet-stream';
      await kv.put(key, value, {metadata: {contentType}});
      return {key, size: value?.byteLength ?? 0, httpMetadata: {contentType}};
    },
    async get(key) {
      const {value, metadata} = await kv.getWithMetadata(key, {type: 'stream'});
      return value ? {key, body: value, httpMetadata: {contentType: metadata?.contentType || 'application/octet-stream'}} : null;
    },
    async head(key) {
      const {value, metadata} = await kv.getWithMetadata(key, {type: 'stream'});
      if (!value) return null;
      await value.cancel?.();
      return {key, httpMetadata: {contentType: metadata?.contentType || 'application/octet-stream'}};
    },
    async delete(keys) { for (const k of [].concat(keys)) await kv.delete(k); },
  };
}
const withMedia = env => (env.BUCKET || !env.MEDIA_KV) ? env : {...env, BUCKET: kvBucket(env.MEDIA_KV)};

const loginPage = (error, status) => new Response(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>دخول لوحة التحكم التجريبية</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fcfaf7;font-family:Tahoma,Arial,sans-serif;color:#302b25}form{background:#fff;border:1px solid #e7ddd0;padding:36px;width:min(360px,90vw);display:grid;gap:14px}h1{font-size:20px;margin:0 0 4px;color:#947446}p{margin:0;font-size:13px;color:#7a6f63}input{padding:12px;border:1px solid #d9cdbd;font-size:16px}button{padding:12px;border:0;background:#947446;color:#fff;font-size:16px;cursor:pointer}.err{color:#b3261e}</style></head><body><form method="post" action="/test-login"><h1>لوحة التحكم التجريبية</h1><p>الخطوط الذهبية · نسخة تجريبية</p>${error ? `<p class="err">${error}</p>` : ''}<input type="password" name="password" placeholder="كلمة المرور" required autofocus autocomplete="current-password"><button>دخول</button></form></body></html>`, {status, headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY'}});

const inner = createCloudflareHandler({
  verifyIdentity: async (request, env) => {
    if (!(await passwordOk(request, env))) throw Object.assign(new Error('unauthorized'), {status: 401});
    return {id: 'test-owner', email: env.ADMIN_OWNER_EMAIL.toLowerCase()};
  },
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/signin-with-chatgpt') return Response.redirect(new URL('/admin', url), 302);
    if (url.pathname === '/signout-with-chatgpt') return new Response(null, {status: 302, headers: {Location: '/test-login', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`, 'Cache-Control': 'no-store'}});
    if (url.pathname === '/test-login') {
      if (request.method === 'POST') {
        const form = await request.formData().catch(() => null);
        const given = String(form?.get('password') || '');
        const ok = env.TEST_ADMIN_PASSWORD && env.TEST_ADMIN_PASSWORD.length >= 16 && env.ADMIN_OWNER_EMAIL && await sameSecret(given, env.TEST_ADMIN_PASSWORD);
        if (ok) return new Response(null, {status: 303, headers: {Location: '/admin', 'Set-Cookie': `${COOKIE}=${await sessionToken(env.TEST_ADMIN_PASSWORD)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict`, 'Cache-Control': 'no-store'}});
        return loginPage('كلمة المرور غير صحيحة.', 401);
      }
      return loginPage('', 200);
    }
    if (isProtected(url.pathname) && !(await passwordOk(request, env))) {
      if (url.pathname === '/admin' || url.pathname === '/admin.html') return Response.redirect(new URL('/test-login', url), 302);
      return new Response(JSON.stringify({error: 'سجّلي الدخول من صفحة الإدارة للوصول إلى حسابك.'}), {status: 401, headers: {'WWW-Authenticate': REALM, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'}});
    }
    const m = url.pathname.match(/^\/media\/([a-f0-9-]{36})$/);
    if (m && ['GET', 'HEAD'].includes(request.method) && env.MEDIA_KV && /^https:\/\/[a-z0-9.-]+$/.test(env.MEDIA_ORIGIN || '')) {
      const keys = url.searchParams.has('thumb') ? ['thumb-' + m[1], m[1]] : [m[1]];
      let found = false;
      for (const k of keys) if (await env.MEDIA_KV.get(k, {type: 'stream'}).then(v => { v?.cancel?.(); return !!v; })) { found = true; break; }
      if (!found) return Response.redirect(env.MEDIA_ORIGIN + url.pathname + url.search, 302);
    }
    return inner.fetch(request, withMedia(env), ctx);
  },
};
