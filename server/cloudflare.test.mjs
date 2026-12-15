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

export async function passwordOk(request, env) {
  const password = env.TEST_ADMIN_PASSWORD;
  if (!password || password.length < 16 || !env.ADMIN_OWNER_EMAIL) return false;
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Basic ')) return false;
  let decoded = '';
  try { decoded = new TextDecoder().decode(Uint8Array.from(atob(header.slice(6)), c => c.charCodeAt(0))); } catch { return false; }
  const given = decoded.slice(decoded.indexOf(':') + 1);
  return sameSecret(given, password);
}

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
    if (url.pathname === '/signout-with-chatgpt') return new Response('تم تسجيل الخروج. أغلقي المتصفح لإنهاء الجلسة.', {status: 401, headers: {'WWW-Authenticate': REALM, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'}});
    if (isProtected(url.pathname) && !(await passwordOk(request, env))) {
      return new Response('يلزم تسجيل الدخول إلى لوحة التحكم التجريبية.', {status: 401, headers: {'WWW-Authenticate': REALM, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'}});
    }
    return inner.fetch(request, env, ctx);
  },
};
