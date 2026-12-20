import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../server/worker.mjs';
import {createCloudflareHandler} from '../server/cloudflare.mjs';
import {renderPage, sitemapXml, robotsTxt, structuredData, SHOWROOM, dressSlugs} from '../server/seo.mjs';
import seed from '../server/seed.json' with {type:'json'};

const origin = 'https://goldenlines.store';
const pages = ['index', 'dresses', 'collections', 'designers', 'about', 'booking', 'contact', 'dress-lian'];
const render = (name, query = '') => renderPage(fs.readFileSync(`public/${name}.html`, 'utf8'), seed, new URL(`${origin}/${name}.html${query}`), origin);
const pick = (html, re) => (html.match(re) || [])[1];

test('every public page gets its own title, description, canonical link and share card', () => {
  const titles = new Set(), descriptions = new Set();
  for (const name of pages) {
    const html = render(name);
    const title = pick(html, /<title>([^<]+)<\/title>/), description = pick(html, /<meta name="description" content="([^"]+)">/);
    assert.ok(title && description, name);
    assert.ok(description.length <= 160, name + ' description length');
    titles.add(title); descriptions.add(description);
    assert.match(html, new RegExp(`<link rel="canonical" href="${origin}/`), name);
    for (const tag of ['og:title', 'og:description', 'og:url', 'og:image']) assert.ok(html.includes(`property="${tag}"`), name + ' ' + tag);
    assert.equal((html.match(/<title>/g) || []).length, 1, name + ' single title');
  }
  assert.equal(titles.size, pages.length, 'titles are unique');
  assert.equal(descriptions.size, pages.length, 'descriptions are unique');
  assert.equal(pick(render('index'), /<link rel="canonical" href="([^"]+)">/), origin + '/');
});

test('pages carry readable content and real contact details before JavaScript runs', () => {
  for (const name of pages) {
    const html = render(name);
    const app = pick(html, /<div id="app">([\s\S]*?)<\/div><noscript>/);
    assert.ok(app && /<h1>[^<]+<\/h1>/.test(app), name + ' prerendered heading');
    assert.ok(!html.includes('+966500000000') && !html.includes('goldenlines.com'), name + ' placeholder contact removed');
    assert.ok(html.includes(SHOWROOM.phone), name + ' real WhatsApp number');
  }
  assert.ok(render('dresses').includes('href="/dresses/reem"'));
});

test('dress pages describe the requested dress and fall back safely', () => {
  const reem = render('dress-lian', '?dress=reem');
  assert.match(reem, /<title>فستان زفاف ريم للتأجير والتفصيل في جدة/);
  assert.match(reem, /<li>متاح للتأجير والتفصيل<\/li>/);
  assert.equal(pick(reem, /<link rel="canonical" href="([^"]+)">/), origin + '/dresses/reem');
  const unknown = render('dress-lian', '?dress=missing');
  assert.equal(pick(unknown, /<link rel="canonical" href="([^"]+)">/), origin + '/dresses/lian');
});

test('structured data describes the Jeddah showroom with opening hours', () => {
  const [site, store] = structuredData(seed, origin);
  assert.equal(site['@type'], 'WebSite');
  assert.equal(store['@type'], 'ClothingStore');
  assert.equal(store.telephone, '+' + SHOWROOM.phone);
  assert.equal(store.address.addressLocality, 'جدة');
  assert.ok(!store.openingHoursSpecification[0].dayOfWeek.includes('Friday'));
  assert.equal(store.openingHoursSpecification[0].opens, '09:00');
  const json = pick(render('index'), /<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.equal(JSON.parse(json).length, 2);
});

test('admin-entered text cannot break out of the page markup', () => {
  const data = structuredClone(seed);
  data.dresses[0].name = '</script><script>alert(1)</script>';
  data.dresses[0].desc = '"><img src=x onerror=alert(1)>';
  data.settings.seoDescription = '</script><b>x</b>';
  const html = renderPage(fs.readFileSync('public/dress-lian.html', 'utf8'), data, new URL(origin + '/dress-lian.html'), origin);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(!html.includes('<img src=x'));
  assert.equal((html.match(/<\/script>/g) || []).length, (html.match(/<script\b/g) || []).length);
});

test('sitemap lists every public page and published dress only; robots points to it', () => {
  const data = structuredClone(seed);
  const xml = sitemapXml({...data, dresses: data.dresses.filter(d => d.id !== 'dana')}, origin);
  for (const p of ['/', '/dresses.html', '/contact.html', '/dresses/lian', '/dresses/reem']) assert.ok(xml.includes(`<loc>${origin}${p}</loc>`), p);
  assert.ok(!xml.includes('/dresses/dana'));
  const robots = robotsTxt(origin);
  assert.ok(robots.includes(`Sitemap: ${origin}/sitemap.xml`) && robots.includes('Disallow: /admin') && robots.includes('Disallow: /api/'));
});

test('worker serves robots, sitemap and enriched pages, but leaves admin untouched', async () => {
  const assets = {fetch: request => {
    const file = 'public' + new URL(request.url).pathname;
    return fs.existsSync(file) ? new Response(fs.readFileSync(file), {headers: {'Content-Type': 'text/html'}}) : new Response('missing', {status: 404});
  }};
  const env = {ASSETS: assets, SITE_URL: origin};
  const get = path => worker.fetch(new Request('https://shop.test' + path), env);
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/goldenlines\.store\/sitemap\.xml/);
  const sitemap = await get('/sitemap.xml');
  assert.match(sitemap.headers.get('content-type'), /xml/);
  assert.ok((await sitemap.text()).includes('/dresses/reem'), 'sitemap falls back to the shipped catalogue when the database is unavailable');
  const page = await (await get('/collections')).text();
  assert.ok(page.includes(`<link rel="canonical" href="${origin}/collections.html">`));
  const missing = await get('/not-a-page');
  assert.equal(missing.status, 404);
});

test('www redirects to the main domain and workers.dev is kept out of search results', async () => {
  const application = {async fetch() { return new Response('ok'); }};
  const handler = createCloudflareHandler({application});
  const www = await handler.fetch(new Request('https://www.goldenlines.store/dresses.html?q=1'), {});
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://goldenlines.store/dresses.html?q=1');
  const dev = await handler.fetch(new Request('https://golden-lines.ramez-store.workers.dev/'), {});
  assert.equal(dev.headers.get('x-robots-tag'), 'noindex');
  const main = await handler.fetch(new Request('https://goldenlines.store/'), {});
  assert.equal(main.headers.get('x-robots-tag'), null);
});

test('sale, rental and custom pages each target their own search and list only matching dresses', () => {
  const cases = {sale: ['فساتين زفاف للبيع في جدة', 'sale'], rental: ['تأجير فساتين زفاف في جدة', 'rent'], custom: ['تفصيل فساتين زفاف في جدة', 'custom']};
  for (const [name, [title, kind]] of Object.entries(cases)) {
    const html = render(name);
    assert.ok(html.includes(`<title>${title}`), name + ' title');
    assert.equal(pick(html, /<link rel="canonical" href="([^"]+)">/), `${origin}/${name}.html`);
    const listed = [...html.matchAll(/"\/dresses\/([a-z0-9-]+)"/g)].map(m => m[1]);
    const expected = seed.dresses.filter(d => d.services.includes(kind)).map(d => d.id);
    assert.deepEqual([...new Set(listed)].sort(), expected.sort(), name + ' lists matching dresses');
    assert.ok(sitemapXml(seed, origin).includes(`${origin}/${name}.html`));
  }
});

test('pages preload their first photo and carry the catalogue inline, safely escaped', () => {
  const home = render('index');
  assert.match(home, /<link rel="preload" as="image" href="\/images\/hero-bride\.jpg" fetchpriority="high">/);
  const json = pick(home, /<script id="catalog-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.equal(JSON.parse(json).dresses.length, seed.dresses.length);
  const tricky = structuredClone(seed); tricky.dresses[0].desc = "</script><script>alert(1)</script> $' $&";
  const html = renderPage(fs.readFileSync('public/index.html', 'utf8'), tricky, new URL(origin + '/'), origin);
  assert.ok(!html.includes('</script><script>alert(1)'));
  assert.equal(JSON.parse(pick(html, /<script id="catalog-data" type="application\/json">([\s\S]*?)<\/script>/)).dresses[0].desc, tricky.dresses[0].desc);
  assert.match(render('custom'), /rel="preload" as="image" href="\/images\/embroidery\.jpg"/);
  assert.match(render('dress-lian', '?dress=reem'), new RegExp(`rel="preload" as="image" href="${seed.dresses.find(d => d.id === 'reem').image}"`));
});

test('dresses get readable URLs from their English name, stay unique, and fall back to the id', () => {
  const list = [{id: 'lian', name: 'جُوري (Jouri)'}, {id: 'reem', name: 'لؤلؤة الشتاء (Pearl Frost)'}, {id: 'x1', name: 'ثانية (Jouri)'}, {id: 'dress-mv1', name: 'غيم'}, {id: 'pearl-frost', name: 'بدون'}];
  const slugs = dressSlugs(list);
  assert.equal(slugs.get('lian'), 'jouri');
  assert.equal(slugs.get('reem'), 'reem', 'a slug that equals another dress id is not used');
  assert.equal(slugs.get('x1'), 'x1', 'duplicate English names fall back to the id');
  assert.equal(slugs.get('dress-mv1'), 'dress-mv1');
});

test('worker serves /dresses/<slug>, redirects old dress links permanently, and sends unknown dresses to the catalogue', async () => {
  const assets = {fetch: request => { const file = 'public' + new URL(request.url).pathname; return fs.existsSync(file) ? new Response(fs.readFileSync(file), {headers: {'Content-Type': 'text/html'}}) : new Response('missing', {status: 404}); }};
  const env = {ASSETS: assets, SITE_URL: origin};
  const get = path => worker.fetch(new Request('https://shop.test' + path), env);
  let r = await get('/dress-lian.html?dress=reem');
  assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'https://shop.test/dresses/reem');
  r = await get('/dress-lian.html');
  assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'https://shop.test/dresses/lian');
  r = await get('/dresses/reem/');
  assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'https://shop.test/dresses/reem');
  r = await get('/dresses/reem');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes(`<link rel="canonical" href="${origin}/dresses/reem">`));
  assert.match(html, /<title>فستان زفاف ريم/);
  assert.ok(html.includes('src="/main.js"') && html.includes('href="/style.css"'), 'assets resolve from the site root under /dresses/');
  r = await get('/dresses/no-such-dress');
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), 'https://shop.test/dresses.html');
  r = await get('/dresses/%E0%A4%A');
  assert.equal(r.status, 302, 'malformed escapes are handled, not crashed');
  assert.equal((await get('/dresses')).status, 200, 'catalogue page still works');
});

test('style and collection pages: own title and canonical, only matching dresses, listed in sitemap only when not empty', async () => {
  const {STYLES, listings} = await import('../server/seo.mjs');
  const data = structuredClone(seed);
  data.dresses.forEach((d, i) => { d.cut = i < 3 ? 'mermaid' : 'ball'; });
  const page = path => renderPage(fs.readFileSync('public/listing.html', 'utf8'), data, new URL(origin + path), origin);
  const mermaid = page('/styles/mermaid');
  assert.match(mermaid, /<title>فساتين زفاف حورية \(ميرميد\) في جدة/);
  assert.equal(pick(mermaid, /<link rel="canonical" href="([^"]+)">/), origin + '/styles/mermaid');
  const linked = [...mermaid.match(/<h1>[\s\S]*?<h2>/)[0].matchAll(/href="\/dresses\/([a-z0-9-]+)"/g)].map(m => m[1]);
  assert.deepEqual(linked.sort(), data.dresses.slice(0, 3).map(d => d.id).sort());
  const royal = page('/collections/royal');
  assert.equal(pick(royal, /<link rel="canonical" href="([^"]+)">/), origin + '/collections/royal');
  const xml = sitemapXml(data, origin);
  assert.ok(xml.includes('/styles/mermaid') && xml.includes('/styles/ball-gown'));
  assert.ok(!xml.includes('/styles/a-line'), 'empty style pages are not published');
  assert.equal(listings(data).every(l => l.dresses.length > 0), true);
  const client = fs.readFileSync('public/main.js', 'utf8');
  for (const [k, s] of Object.entries(STYLES)) assert.ok(client.includes(`'${k}':{title:'${s.title}',intro:'${s.intro}'`), 'browser and server agree on ' + k);
});

test('worker routes category pages and sends empty or unknown ones to the catalogue', async () => {
  const assets = {fetch: request => { const file = 'public' + new URL(request.url).pathname; return fs.existsSync(file) ? new Response(fs.readFileSync(file), {headers: {'Content-Type': 'text/html'}}) : new Response('missing', {status: 404}); }};
  const env = {ASSETS: assets, SITE_URL: origin};
  const get = path => worker.fetch(new Request('https://shop.test' + path), env);
  const ball = await get('/styles/ball-gown');
  assert.equal(ball.status, 200);
  assert.ok((await ball.text()).includes(`<link rel="canonical" href="${origin}/styles/ball-gown">`));
  assert.equal((await get('/collections/royal')).status, 200);
  for (const p of ['/styles/nope', '/collections/nope', '/styles/__proto__', '/styles/%E0%A4%A']) { const r = await get(p); assert.equal(r.status, 302, p); assert.equal(r.headers.get('location'), 'https://shop.test/dresses.html'); }
  assert.equal((await get('/collections')).status, 200, 'collections overview still works');
});

test('dress pages carry Product and breadcrumb data; offers only when a price is set', () => {
  const ld = html => JSON.parse(pick(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
  const data = structuredClone(seed);
  const reem = data.dresses.find(d => d.id === 'reem');
  let html = renderPage(fs.readFileSync('public/dress-lian.html', 'utf8'), data, new URL(origin + '/dresses/reem'), origin);
  let items = ld(html);
  const product = items.find(x => x['@type'] === 'Product');
  assert.equal(product.name, 'فستان زفاف ' + reem.name);
  assert.equal(product.sku, reem.code);
  assert.ok(product.image.every(u => u.startsWith('https://')));
  assert.equal(product.offers, undefined, 'no invented prices');
  const crumbs = items.find(x => x['@type'] === 'BreadcrumbList');
  assert.equal(crumbs.itemListElement.at(-1).item, origin + '/dresses/reem');
  reem.services = ['sale', 'rent']; reem.price = 12000; reem.rentPrice = 3500;
  items = ld(renderPage(fs.readFileSync('public/dress-lian.html', 'utf8'), data, new URL(origin + '/dresses/reem'), origin));
  const offers = items.find(x => x['@type'] === 'Product').offers;
  assert.deepEqual(offers.map(o => [o.price, o.priceCurrency, o.businessFunction.split('#')[1]]), [['12000', 'SAR', 'Sell'], ['3500', 'SAR', 'LeaseOut']]);
  reem.design = 'القصّة: منفوش\nاللون: أبيض';
  html = renderPage(fs.readFileSync('public/dress-lian.html', 'utf8'), data, new URL(origin + '/dresses/reem'), origin);
  assert.match(html, /<h2>تفاصيل التصميم<\/h2><ul><li>القصّة: منفوش<\/li><li>اللون: أبيض<\/li><\/ul>/);
});

test('blog: index and articles have their own titles, full text for search engines, article data, and sitemap entries', async () => {
  const {POSTS} = await import('../server/blog.mjs');
  assert.ok(POSTS.length >= 2);
  const slugs = new Set();
  for (const p of POSTS) {
    assert.match(p.slug, /^[a-z0-9-]+$/); assert.ok(!slugs.has(p.slug)); slugs.add(p.slug);
    assert.ok(fs.existsSync('public' + p.image), 'image exists: ' + p.image);
    assert.ok(p.description.length > 60 && p.description.length < 170, 'description length for search results: ' + p.slug);
    for (const sec of p.sections) for (const [, href] of sec.links || []) assert.ok(href.startsWith('/'), 'internal links only');
    const html = renderPage(fs.readFileSync('public/blog.html', 'utf8'), seed, new URL(origin + '/blog/' + p.slug), origin);
    assert.ok(html.includes(`<title>${p.seoTitle || p.title} | `));
    assert.ok((p.seoTitle || p.title).length + ' | الخطوط الذهبية'.length <= 70, 'title fits in search results: ' + p.slug);
    assert.equal(pick(html, /<link rel="canonical" href="([^"]+)">/), `${origin}/blog/${p.slug}`);
    assert.ok(html.includes('<meta property="og:type" content="article">'));
    const lastPara = p.sections.at(-1).p?.at(-1) || p.sections.at(-1).list.at(-1);
    assert.ok(html.includes(lastPara), 'full article text is in the page');
    const ld = JSON.parse(pick(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
    assert.equal(ld.find(x => x['@type'] === 'BlogPosting').headline, p.title);
    assert.ok(html.includes('<script id="blog-data" type="application/json">'));
  }
  const index = renderPage(fs.readFileSync('public/blog.html', 'utf8'), seed, new URL(origin + '/blog'), origin);
  assert.equal(pick(index, /<link rel="canonical" href="([^"]+)">/), origin + '/blog');
  const xml = sitemapXml(seed, origin);
  for (const p of ['/blog', ...POSTS.map(p => '/blog/' + p.slug)]) assert.ok(xml.includes(`<loc>${origin}${p}</loc>`), p);
  assert.ok(!renderPage(fs.readFileSync('public/dresses.html', 'utf8'), seed, new URL(origin + '/dresses.html'), origin).includes('blog-data'), 'other pages stay light');
});

test('worker serves blog pages and sends unknown articles to the blog index', async () => {
  const {POSTS} = await import('../server/blog.mjs');
  const assets = {fetch: request => { const file = 'public' + new URL(request.url).pathname; return fs.existsSync(file) ? new Response(fs.readFileSync(file), {headers: {'Content-Type': 'text/html'}}) : new Response('missing', {status: 404}); }};
  const env = {ASSETS: assets, SITE_URL: origin};
  const get = path => worker.fetch(new Request('https://shop.test' + path), env);
  assert.equal((await get('/blog')).status, 200);
  const article = await get('/blog/' + POSTS[0].slug);
  assert.equal(article.status, 200);
  assert.ok((await article.text()).includes(`<link rel="canonical" href="${origin}/blog/${POSTS[0].slug}">`));
  for (const p of ['/blog/nope', '/blog/UPPER', '/blog/a/b']) { const r = await get(p); assert.equal(r.status, 302, p); assert.equal(r.headers.get('location'), 'https://shop.test/blog'); }
});

test('privacy page: own title and canonical, full text for search engines, linked from the sitemap', async () => {
  const {PRIVACY} = await import('../server/pages.mjs');
  const html = renderPage(fs.readFileSync('public/privacy.html', 'utf8'), seed, new URL(origin + '/privacy'), origin);
  assert.ok(html.includes('<title>سياسة الخصوصية — '));
  assert.equal(pick(html, /<link rel="canonical" href="([^"]+)">/), origin + '/privacy');
  for (const sec of PRIVACY.sections) for (const t of [...(sec.p || []), ...(sec.list || [])]) assert.ok(html.includes(t), t.slice(0, 30));
  assert.ok(html.includes('<script id="doc-data" type="application/json">'));
  assert.ok(sitemapXml(seed, origin).includes(`<loc>${origin}/privacy</loc>`));
  const client = fs.readFileSync('public/main.js', 'utf8');
  assert.ok(client.includes("['/privacy','سياسة الخصوصية']") && client.includes('href="/privacy"'), 'linked from footer and contact form');
});

test('terms page: own title, full text, sitemap, and linked from the service pages', async () => {
  const {TERMS} = await import('../server/pages.mjs');
  const html = renderPage(fs.readFileSync('public/terms.html', 'utf8'), seed, new URL(origin + '/terms'), origin);
  assert.ok(html.includes('<title>الشروط والأحكام — '));
  assert.equal(pick(html, /<link rel="canonical" href="([^"]+)">/), origin + '/terms');
  for (const sec of TERMS.sections) for (const t of [...(sec.p || []), ...(sec.list || [])]) assert.ok(html.includes(t), t.slice(0, 30));
  assert.ok(sitemapXml(seed, origin).includes(`<loc>${origin}/terms</loc>`));
  const client = fs.readFileSync('public/main.js', 'utf8');
  assert.ok(client.includes('href="/terms"') && client.includes("['/terms','الشروط والأحكام']"));
  const privacy = renderPage(fs.readFileSync('public/privacy.html', 'utf8'), seed, new URL(origin + '/privacy'), origin);
  assert.ok(privacy.includes('<title>سياسة الخصوصية — '), 'privacy still renders');
});

test('branches: page lists every branch with directions and WhatsApp, search data per branch, falls back to one showroom', async () => {
  const {branchesOf} = await import('../server/seo.mjs');
  const data = structuredClone(seed);
  data.settings.branches = [{name: 'فرع السلام مول', address: 'السلام مول، العمارة الزرقاء، جدة', phone: '966500000001', hours: 'يوميًا 4:30 م – 12:30 ص', map: ''}, {name: 'فرع الحمراء', address: 'حي الحمراء، شارع فلسطين، جدة 23323', phone: '', hours: '', map: 'https://share.google/abc'}];
  const html = renderPage(fs.readFileSync('public/branches.html', 'utf8'), data, new URL(origin + '/branches.html'), origin);
  assert.match(html, /<title>فروع الخطوط الذهبية لفساتين الزفاف في جدة/);
  assert.ok(html.includes('<h2>فرع السلام مول (الفرع الرئيسي)</h2>') && html.includes('<h2>فرع الحمراء</h2>'));
  assert.ok(html.includes('https://wa.me/966500000001') && html.includes('https://wa.me/' + SHOWROOM.phone), 'branch without its own number uses the store number');
  assert.ok(html.includes('https://share.google/abc') && html.includes('https://www.google.com/maps/search/?api=1&amp;query='));
  const ld = JSON.parse(pick(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
  const stores = ld.filter(x => x['@id']?.includes('#branch-'));
  assert.equal(stores.length, 2); assert.equal(stores[0].parentOrganization['@id'], origin + '/#store');
  assert.equal(branchesOf(seed.settings).length, 1, 'no branches configured: one showroom');
  assert.ok(sitemapXml(seed, origin).includes(`<loc>${origin}/branches.html</loc>`));
});

test('no protocol-relative internal links in client templates', async () => {
  const {readFile} = await import('node:fs/promises');
  for (const f of ['public/main.js', 'public/admin.js', 'public/site-cms.js']) {
    const s = await readFile(new URL('../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /(href|src|action)=["'`]\/\/(?!\/)/, f);
  }
});

test('branch structured data carries each branch opening hours', () => {
  const d = structuredClone(seed);
  d.settings.branches = [{name: 'فرع الحمراء', address: 'حي الحمراء، جدة', phone: '966582620880', hours: 'يوميًا من 4:30 م حتى 12:30 ص', opens: '16:30', closes: '00:30', map: ''}, {name: 'فرع قديم', address: 'جدة', phone: '', hours: 'نص فقط', map: ''}];
  const html = renderPage(fs.readFileSync('public/branches.html', 'utf8'), d, new URL('https://goldenlines.store/branches.html'), 'https://goldenlines.store');
  const ld = [].concat(...[...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])));
  const branches = ld.filter(x => x['@type'] === 'ClothingStore' && String(x['@id']).includes('#branch-'));
  assert.equal(branches.length, 2);
  assert.deepEqual(branches[0].openingHoursSpecification[0].opens + '-' + branches[0].openingHoursSpecification[0].closes, '16:30-00:30');
  assert.equal(branches[1].openingHoursSpecification, undefined);
  assert.match(html, /يوميًا من 4:30 م حتى 12:30 ص/);
});
