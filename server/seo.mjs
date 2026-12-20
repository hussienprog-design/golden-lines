import {POSTS, postOf, postPath} from './blog.mjs';
import {PRIVACY, STATIC_PAGES} from './pages.mjs';
// تحسين الظهور في محركات البحث: يُضاف إلى كل صفحة عامة قبل إرسالها
// عنوانٌ ووصفٌ خاصّان بها، ورابطٌ أساسي، وبطاقة مشاركة، وبيانات المحل لجوجل،
// ونسخة نصية من المحتوى يقرؤها محرك البحث قبل تشغيل الجافاسكربت.

export const DEFAULT_ORIGIN = 'https://goldenlines.store';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clip = (value, max) => { const s = String(value ?? '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s; };
const absolute = (origin, path) => !path ? '' : /^https?:\/\//.test(path) ? path : origin + (path.startsWith('/') ? path : '/' + path);
const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const hour = h => String(h).padStart(2, '0') + ':00';

// بيانات المعرض الفعلية (نفسها المستخدمة في خريطة الموقع وزر واتساب). تُستخدم ما لم تُحدَّد في الإعدادات.
export const SHOWROOM = {phone:'966582620880', address:'حي الحمراء، شارع فلسطين، جدة 23323', street:'شارع فلسطين، حي الحمراء', postalCode:'23323'};
const phoneOf = s => s.phone || SHOWROOM.phone;
const addressOf = s => /حي|شارع/.test(s.address || '') ? s.address : SHOWROOM.address;
// فروع المحل من الإعدادات (الأول هو الرئيسي). بدونها يُعرض المعرض الوحيد من العنوان والرقم الحاليين.
export const branchesOf = s => Array.isArray(s.branches) && s.branches.length ? s.branches : [{name: 'المعرض', address: addressOf(s), phone: phoneOf(s), hours: s.hours || '', map: s.mapQuery || ''}];
const mapLink = (s, b) => /^https:\/\//.test(b.map || '') ? b.map : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${s.name} ${b.address}`);

const PAGE_PATHS = {branches:'/branches.html', privacy:'/privacy', terms:'/terms', blog:'/blog', listing:'/dresses.html', home:'/', dresses:'/dresses.html', sale:'/sale.html', rental:'/rental.html', custom:'/custom.html', collections:'/collections.html', designers:'/designers.html', about:'/about.html', booking:'/booking.html', contact:'/contact.html', detail:'/dresses.html'};

// خدمات الفستان: بيع، تأجير، تفصيل. يُقبل الحقل القديم offer للتوافق مع البيانات السابقة.
export const SERVICES = {
  sale: {word: 'البيع', page: 'sale', price: 'price'},
  rent: {word: 'التأجير', page: 'rental', price: 'rentPrice'},
  custom: {word: 'التفصيل', page: 'custom', price: 'customPrice'},
};
export const servicesOf = d => (Array.isArray(d.services) ? d.services : d.offer === 'both' ? ['sale', 'rent'] : d.offer ? [d.offer] : []).filter(k => SERVICES[k]);
// "للبيع والتأجير" / "للتأجير والتفصيل" ...
const servicePhrase = d => servicesOf(d).map((k, i) => (i ? 'و' + SERVICES[k].word : 'لل' + SERVICES[k].word.slice(2))).join(' ');
const sar = n => Number(n).toLocaleString('en-US') + ' ريال';
const priceText = d => servicesOf(d).filter(k => d[SERVICES[k].price]).map(k => `${SERVICES[k].word} يبدأ من ${sar(d[SERVICES[k].price])}`);

// رابط الفستان المقروء: من الاسم الإنجليزي بين القوسين (جُوري (Jouri) ← jouri)، وإلا من المعرّف. يُحسب بنفس الطريقة في الخادم والمتصفح.
export const slugify = v => String(v || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
export function dressSlugs(dresses) {
  const used = new Set(), map = new Map();
  for (const d of dresses) {
    const english = (String(d.name || '').match(/\(([^)]*[A-Za-z][^)]*)\)/) || [])[1];
    let slug = slugify(d.slug) || slugify(english) || slugify(d.id);
    if (!slug || used.has(slug) || dresses.some(x => x !== d && x.id === slug)) slug = slugify(d.id);
    used.add(slug); map.set(d.id, slug);
  }
  return map;
}
export const findDress = (dresses, key) => { if (!key) return null; const slugs = dressSlugs(dresses); return dresses.find(d => slugs.get(d.id) === key) || dresses.find(d => d.id === key) || null; };

export function currentDress(data, url) {
  const m = url.pathname.match(/^\/dresses\/([^/]+)\/?$/);
  const requested = m ? decodeURIComponent(m[1]) : url.searchParams.get('dress');
  return findDress(data.dresses, requested) || data.dresses.find(d => d.id === 'lian') || data.dresses[0] || null;
}

export function dressPath(dress, dresses) {
  return '/dresses/' + encodeURIComponent((dresses ? dressSlugs(dresses).get(dress.id) : null) || slugify(dress.id));
}

// يُرجع العنوان والوصف والرابط الأساسي والصورة لكل صفحة.
export function pageMeta(page, data, url, origin = DEFAULT_ORIGIN) {
  const s = data.settings, name = s.name;
  const place = 'جدة';
  const pageImage = '/images/hero-bride.jpg';
  const metas = {
    home: {title: s.seoTitle || `${name} | فساتين زفاف في ${place}`, description: s.seoDescription || `${name} في ${place}: بيع وتأجير وتفصيل فساتين الزفاف، مع موعد قياس خاص في معرضنا بحي الحمراء عبر واتساب.`, image: pageImage},
    dresses: {title: `فساتين زفاف للبيع والتأجير والتفصيل في ${place} — ${name}`, description: `تصفّحي فساتين الزفاف في ${name} بجدة: ${data.dresses.slice(0, 5).map(d => 'فستان ' + d.name).join('، ')}، مع عارض متعدد الزوايا وحجز موعد للتجربة.`, image: data.dresses[0]?.image || pageImage},
    sale: {title: `فساتين زفاف للبيع في ${place} — ${name}`, description: `فساتين زفاف للبيع في ${place} من ${name} بحي الحمراء: جرّبي الفستان في المعرض واحجزي موعد قياس عبر واتساب.`, image: '/images/showroom.jpg'},
    rental: {title: `تأجير فساتين زفاف في ${place} — ${name}`, description: `تأجير فساتين زفاف في ${place} من ${name} بحي الحمراء: جرّبي الفستان في المعرض واحجزيه لتاريخ مناسبتكِ عبر واتساب.`, image: '/images/showroom.jpg'},
    custom: {title: `تفصيل فساتين زفاف في ${place} — ${name}`, description: `تفصيل فساتين زفاف في ${place} من ${name}: تصميم وخامات ومقاسات خاصة بكِ، مع بروفات في معرضنا بحي الحمراء.`, image: '/images/embroidery.jpg'},
    collections: {title: `مجموعات فساتين الزفاف — ${name}`, description: `مجموعات فساتين الزفاف في ${name} بجدة: ${data.collections.map(c => c.name).join('، ')}.`, image: data.collections[0]?.image || pageImage},
    designers: {title: `مصممو فساتين الزفاف — ${name}`, description: `تعرّفي على مصممي فساتين الزفاف في ${name} بجدة: ${data.designers.map(d => d.name).join('، ')}.`, image: data.designers[0]?.image || pageImage},
    about: {title: `عن ${name} — دار أزياء زفاف في ${place}`, description: `${name} دار أزياء زفاف في ${place} تقدّم تصاميم راقية وتفصيلاً حسب المقاس وتجربة خاصة لكل عروس.`, image: '/images/showroom.jpg'},
    booking: {title: `احجزي موعدك عبر واتساب — ${name}`, description: `تواصلي مع معرض ${name} في جدة عبر واتساب لحجز موعد ${(s.services || []).join(' أو ') || 'تجربة فستان الزفاف'}. ساعات العمل: ${s.hours}.`, image: '/images/entrance.jpg'},
    contact: {title: `تواصل معنا — ${name} في ${place}`, description: `عنوان ${name}: ${addressOf(s)}. ساعات العمل: ${s.hours}. تواصلي معنا عبر واتساب لأي استفسار.`, image: '/images/showroom.jpg'},
  };
  let meta = metas[page], path = PAGE_PATHS[page];
  if (page === 'branches') { const bs = branchesOf(s); meta = {title: `فروع ${name} لفساتين الزفاف في ${place}`, description: `${bs.length > 1 ? bs.length + ' فروع' : 'معرض'} ${name} في ${place}: ${bs.map(b => b.name + '، ' + b.address).join(' · ')}. العناوين والساعات وواتساب والاتجاهات.`, image: '/images/entrance.jpg'}; }
  if (STATIC_PAGES[page]) { const d = STATIC_PAGES[page]; meta = {title: `${d.title} — ${name}`, description: d.description, image: d.image}; }
  if (page === 'blog') {
    const post = postOf(url);
    meta = post ? {title: `${post.seoTitle || post.title} | ${name}`, description: post.description, image: post.image, type: 'article'} : {title: `مدونة ${name}: نصائح لاختيار فستان الزفاف`, description: `نصائح وأدلة من ${name} في جدة لاختيار فستان الزفاف: القصّات والخامات والتجهيز لموعد القياس.`, image: POSTS[0]?.image || pageImage};
    path = post ? postPath(post) : '/blog';
  }
  if (page === 'listing') {
    const l = listingOf(data, url);
    if (l) { meta = {title: `${l.title} في ${place} — ${name}`, description: `${l.intro} ${l.dresses.slice(0, 4).map(d => 'فستان ' + d.name).join('، ')}.`, image: l.dresses[0]?.image || l.image}; path = l.path; }
  }
  if (page === 'detail') {
    const dress = currentDress(data, url);
    if (dress) {
      const offer = servicePhrase(dress);
      meta = {title: `فستان زفاف ${dress.name}${offer ? ' ' + offer : ''} في ${place} | ${name}`, description: `${offer ? 'فستان زفاف ' + offer + ' في ' + place + '. ' : ''}${dress.desc}`, image: dress.image};
      path = dressPath(dress, data.dresses);
    }
  }
  if (!meta) return null;
  return {title: clip(meta.title, 70), description: clip(meta.description, 160), canonical: origin + path, image: absolute(origin, meta.image), type: meta.type};
}

// بيانات المحل بصيغة schema.org، تقرؤها جوجل لعرض الاسم والعنوان وساعات العمل.
export function structuredData(data, origin = DEFAULT_ORIGIN) {
  const s = data.settings;
  const openDays = DAYS.filter((_, i) => !(s.closedDays || []).includes(i));
  const store = {
    '@context': 'https://schema.org', '@type': 'ClothingStore', '@id': origin + '/#store',
    name: s.name, alternateName: [s.englishName, s.tagline].filter(Boolean).join(' '),
    description: s.seoDescription, url: origin + '/', logo: absolute(origin, s.logo), image: absolute(origin, '/images/showroom.jpg'),
    address: {'@type': 'PostalAddress', streetAddress: /حي|شارع/.test(s.address || '') ? s.address : SHOWROOM.street, addressLocality: 'جدة', postalCode: SHOWROOM.postalCode, addressCountry: 'SA'},
  };
  if (Number.isInteger(s.openTime) && Number.isInteger(s.closeTime) && openDays.length) store.openingHoursSpecification = [{'@type': 'OpeningHoursSpecification', dayOfWeek: openDays, opens: hour(s.openTime), closes: hour(s.closeTime)}];
  store.telephone = '+' + phoneOf(s);
  if (s.email) store.email = s.email;
  const sameAs = ['instagram', 'tiktok', 'youtube', 'snapchat'].map(k => s[k]).filter(Boolean);
  if (sameAs.length) store.sameAs = sameAs;
  const site = {'@context': 'https://schema.org', '@type': 'WebSite', '@id': origin + '/#website', name: s.name, alternateName: store.alternateName, url: origin + '/', inLanguage: 'ar'};
  return [site, store];
}

// بيانات خاصة بالصفحة لقوقل: مسار التنقل، وبطاقة المنتج في صفحة الفستان.
export function pageSchema(page, data, url, origin = DEFAULT_ORIGIN) {
  const crumbs = items => ({'@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({'@type': 'ListItem', position: i + 1, name, item: origin + path}))});
  if (page === 'listing') {
    const l = listingOf(data, url);
    return l ? [crumbs([['الرئيسية', '/'], ['فساتين الزفاف', '/dresses.html'], [l.title, l.path]])] : [];
  }
  if (page === 'branches') {
    const s = data.settings;
    return branchesOf(s).map((b, i) => ({'@context': 'https://schema.org', '@type': 'ClothingStore', '@id': `${origin}/branches.html#branch-${i + 1}`, name: `${s.name} - ${b.name}`, address: {'@type': 'PostalAddress', streetAddress: b.address, addressLocality: 'جدة', addressCountry: 'SA'}, telephone: '+' + (b.phone || phoneOf(s)), url: origin + '/branches.html', hasMap: mapLink(s, b), parentOrganization: {'@id': origin + '/#store'}, ...(b.opens && b.closes ? {openingHoursSpecification: [{'@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: b.opens, closes: b.closes}]} : {})}));
  }
  if (page === 'blog') {
    const post = postOf(url);
    if (!post) return [crumbs([['الرئيسية', '/'], ['المدونة', '/blog']])];
    return [{'@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.description, image: absolute(origin, post.image), datePublished: post.date, dateModified: post.updated || post.date, inLanguage: 'ar', mainEntityOfPage: origin + postPath(post), author: {'@type': 'Organization', name: data.settings.name, url: origin + '/'}, publisher: {'@id': origin + '/#store'}}, crumbs([['الرئيسية', '/'], ['المدونة', '/blog'], [post.title, postPath(post)]])];
  }
  if (page !== 'detail') return [];
  const d = currentDress(data, url);
  if (!d) return [];
  const path = dressPath(d, data.dresses), s = data.settings;
  const images = [...new Set([d.image, ...(d.gallery || []), d.detailImage].filter(Boolean))].map(src => absolute(origin, src));
  const offer = (price, fn, label) => ({'@type': 'Offer', price: String(price), priceCurrency: 'SAR', availability: 'https://schema.org/InStock', businessFunction: fn, url: origin + path, description: label, seller: {'@id': origin + '/#store'}});
  const offers = [];
  if (servicesOf(d).includes('sale') && d.price) offers.push(offer(d.price, 'http://purl.org/goodrelations/v1#Sell', 'سعر البيع يبدأ من'));
  if (servicesOf(d).includes('rent') && d.rentPrice) offers.push(offer(d.rentPrice, 'http://purl.org/goodrelations/v1#LeaseOut', 'سعر التأجير يبدأ من'));
  const product = {'@context': 'https://schema.org', '@type': 'Product', '@id': origin + path + '#product', name: 'فستان زفاف ' + d.name, sku: d.code, image: images, description: String(d.desc || '').replace(/\s+/g, ' ').trim(), brand: {'@type': 'Brand', name: s.name}, category: 'فساتين الزفاف', url: origin + path};
  const group = data.collections.find(x => x.id === d.group);
  if (offers.length) product.offers = offers;
  return [product, crumbs([['الرئيسية', '/'], ['فساتين الزفاف', '/dresses.html'], ...(group ? [[group.name, '/collections/' + encodeURIComponent(group.id)]] : []), ['فستان ' + d.name, path]])];
}

function headTags(meta, data, origin, extra = []) {
  const s = data.settings;
  const json = JSON.stringify([...structuredData(data, origin), ...extra]).replace(/</g, '\\u003c');
  return [
    `<link rel="canonical" href="${esc(meta.canonical)}">`,
    `<meta property="og:type" content="${meta.type || 'website'}">`,
    `<meta property="og:site_name" content="${esc(s.name)}">`,
    `<meta property="og:locale" content="ar_SA">`,
    `<meta property="og:title" content="${esc(meta.title)}">`,
    `<meta property="og:description" content="${esc(meta.description)}">`,
    `<meta property="og:url" content="${esc(meta.canonical)}">`,
    meta.image ? `<meta property="og:image" content="${esc(meta.image)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json">${json}</script>`,
  ].filter(Boolean).join('');
}

const link = (href, label) => `<a href="${esc(href)}">${esc(label)}</a>`;
const list = items => items.length ? `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>` : '';

// نسخة نصية من المحتوى داخل #app؛ تستبدلها الواجهة فور تحميلها.
const docBody = doc => doc.sections.map(x => `${x.h ? `<h2>${esc(x.h)}</h2>` : ''}${(x.p || []).map(t => `<p>${esc(t)}</p>`).join('')}${list((x.list || []).map(esc))}${list((x.links || []).map(([t, h]) => link(h, t)))}`).join('');

export function prerender(page, data, url) {
  const s = data.settings;
  const dressItems = data.dresses.map(d => `${link(dressPath(d, data.dresses), 'فستان ' + d.name)} — ${esc(d.desc)}`);
  const contact = `<p>العنوان: ${esc(addressOf(s))}. ساعات العمل: ${esc(s.hours)}. واتساب: ${link('https://wa.me/' + phoneOf(s), '+' + phoneOf(s))}.${s.email ? ' البريد: ' + link('mailto:' + s.email, s.email) + '.' : ''}</p>`;
  const nav = `<nav aria-label="روابط الموقع">${[['/', 'الرئيسية'], ['/dresses.html', 'فساتين الزفاف'], ['/sale.html', 'فساتين زفاف للبيع'], ['/rental.html', 'تأجير فساتين الزفاف'], ['/custom.html', 'تفصيل فساتين الزفاف'], ['/blog', 'المدونة'], ['/branches.html', 'فروعنا'], ['/collections.html', 'المجموعات'], ['/designers.html', 'المصممون'], ['/about.html', 'عن ' + s.name], ['/booking.html', 'حجز موعد'], ['/contact.html', 'تواصل معنا']].map(([h, l]) => link(h, l)).join(' · ')}</nav>`;
  let body;
  switch (page) {
    case 'home': body = `<h1>${esc(s.name)} — فساتين زفاف في جدة</h1><p>${esc(s.seoDescription)}</p><h2>فساتين مختارة</h2>${list(dressItems)}<h2>المجموعات</h2>${list(data.collections.map(c => `${esc(c.name)}: ${esc(c.description)}`))}${contact}`; break;
    case 'dresses': body = `<h1>فساتين زفاف للبيع والتأجير والتفصيل في جدة</h1>${list(dressItems)}`; break;
    case 'sale': case 'rental': case 'custom': {
      const kind = page === 'rental' ? 'rent' : page, word = SERVICES[kind].word, offered = data.dresses.filter(d => servicesOf(d).includes(kind));
      const intro = {sale: `جرّبي فساتين الزفاف المتاحة للبيع في معرض ${esc(s.name)} بحي الحمراء، واحجزي موعد قياس عبر واتساب.`, rent: `احجزي موعد قياس في معرض ${esc(s.name)} بحي الحمراء، جرّبي الفساتين المتاحة للتأجير، واحجزي فستانكِ لتاريخ مناسبتكِ.`, custom: `نفصّل لكِ فستان زفاف على مقاسكِ في ${esc(s.name)}: نختار معكِ التصميم والخامات، ونضبط الفستان في البروفات.`}[kind];
      body = `<h1>${word === 'البيع' ? 'فساتين زفاف للبيع في جدة' : word.slice(2) + ' فساتين الزفاف في جدة'}</h1><p>${intro}</p><h2>فساتين متاحة لل${word.slice(2)}</h2>${list(offered.map(d => `${link(dressPath(d, data.dresses), 'فستان ' + d.name)}${d[SERVICES[kind].price] ? ' — ' + word + ' يبدأ من ' + esc(sar(d[SERVICES[kind].price])) : ''}`))}${contact}`;
      break;
    }
    case 'collections': body = `<h1>مجموعات فساتين الزفاف</h1>${list(data.collections.map(c => `${esc(c.name)}: ${esc(c.description)}`))}`; break;
    case 'designers': body = `<h1>المصممون</h1>${list(data.designers.map(d => `${esc(d.name)} (${esc(d.special)}): ${esc(d.bio)}`))}`; break;
    case 'about': body = `<h1>عن ${esc(s.name)}</h1><p>${esc(s.name)} دار أزياء زفاف في جدة تقدّم تصاميم راقية وتفصيلاً حسب المقاس وتجربة خاصة لكل عروس.</p>${contact}`; break;
    case 'booking': body = `<h1>احجزي موعدك عبر واتساب</h1><p>الخدمات: ${esc((s.services || []).join('، '))}.</p>${contact}`; break;
    case 'contact': body = `<h1>تواصل معنا</h1>${contact}`; break;
    case 'branches': body = `<h1>فروع ${esc(s.name)} في جدة</h1>${branchesOf(s).map((b, i) => `<h2>${esc(b.name)}${i === 0 && branchesOf(s).length > 1 ? ' (الفرع الرئيسي)' : ''}</h2><ul><li>العنوان: ${esc(b.address)}</li>${b.hours ? `<li>ساعات العمل: ${esc(b.hours)}</li>` : ''}<li>واتساب: ${link('https://wa.me/' + (b.phone || phoneOf(s)), '+' + (b.phone || phoneOf(s)))}</li><li>${link(mapLink(s, b), 'الاتجاهات على الخريطة')}</li></ul>`).join('')}`; break;
    case 'privacy': case 'terms': { const d = STATIC_PAGES[page]; body = `<article><h1>${esc(d.title)}</h1><p>آخر تحديث: <time datetime="${d.date}">${d.date}</time></p>${docBody(d)}</article>${contact}`; break; }
    case 'blog': {
      const post = postOf(url);
      if (!post) { body = `<h1>مدونة ${esc(s.name)}</h1>${list(POSTS.map(p => `${link(postPath(p), p.title)} — ${esc(p.description)}`))}`; break; }
      body = `<article><h1>${esc(post.title)}</h1><p><time datetime="${post.date}">${post.date}</time></p>${docBody(post)}</article><h2>مقالات أخرى</h2>${list(POSTS.filter(p => p !== post).map(p => link(postPath(p), p.title)))}${contact}`;
      break;
    }
    case 'listing': {
      const l = listingOf(data, url);
      if (!l) return '';
      const others = listings(data).filter(x => x.path !== l.path);
      body = `<h1>${esc(l.title)} في جدة</h1><p>${esc(l.intro)}</p>${list(l.dresses.map(d => `${link(dressPath(d, data.dresses), 'فستان ' + d.name)} — ${esc(d.desc)}`))}${others.length ? `<h2>تصفّحي أيضًا</h2>${list(others.map(x => link(x.path, x.title)))}` : ''}${contact}`;
      break;
    }
    case 'detail': {
      const d = currentDress(data, url);
      if (!d) return '';
      const designer = data.designers.find(x => String(x.id) === String(d.designer));
      const group = data.collections.find(x => x.id === d.group);
      body = `<h1>فستان ${esc(d.name)}</h1><p>${esc(d.desc)}</p><ul><li>رمز التصميم: ${esc(d.code)}</li>${group ? `<li>المجموعة: ${link('/collections/' + encodeURIComponent(group.id), group.name)}</li>` : ''}${designer ? `<li>المصمم: ${esc(designer.name)}</li>` : ''}${d.sizes?.length ? `<li>المقاسات: ${esc(d.sizes.join('، '))}</li>` : ''}${servicePhrase(d) ? `<li>متاح ${servicePhrase(d)}</li>` : ''}${priceText(d).map(t => `<li>${esc(t)}</li>`).join('')}</ul><img src="${esc(d.image)}" alt="فستان ${esc(d.name)} من ${esc(s.name)}" width="600" height="800">${[['design', 'تفاصيل التصميم'], ['materials', 'المواد والخامات'], ['care', 'العناية بالفستان']].filter(([k]) => String(d[k] || '').trim()).map(([k, t]) => `<h2>${t}</h2>${list(String(d[k]).split('\n').map(x => x.trim()).filter(Boolean).map(esc))}`).join('')}`;
      break;
    }
    default: return '';
  }
  return `<main id="main" class="container section">${body}${nav}</main>`;
}

// صفحات الأقسام: لكل قصّة ولكل مجموعة صفحة تستهدف بحثًا خاصًا بها. تُنشأ فقط إذا كان فيها فستان واحد على الأقل.
export const STYLES = {
  'ball-gown': {title: 'فساتين زفاف منفوشة', intro: 'قصّة الأميرة الواسعة بتنورة منفوشة وحضور ملكي، الأقرب لحلم ليلة العمر.', match: d => d.cut === 'ball'},
  'mermaid': {title: 'فساتين زفاف حورية (ميرميد)', intro: 'قصّة تحتضن القوام حتى الركبة ثم تنساب بذيل واسع، لإطلالة أنثوية لافتة.', match: d => d.cut === 'mermaid'},
  'a-line': {title: 'فساتين زفاف A-line', intro: 'قصّة تتّسع تدريجيًا من الخصر على شكل حرف A، مريحة وتناسب أغلب القوامات.', match: d => d.cut === 'aline'},
  'straight': {title: 'فساتين زفاف مستقيمة', intro: 'قصّة انسيابية بخطوط هادئة، لعروس تحب البساطة الراقية.', match: d => d.cut === 'straight'},
  'long-sleeves': {title: 'فساتين زفاف بأكمام طويلة', intro: 'أكمام طويلة من الدانتيل والتطريز، لإطلالة محتشمة تجمع الفخامة والوقار.', match: d => d.sleeve === 'long'},
  'off-shoulder': {title: 'فساتين زفاف بكتف مكشوف', intro: 'أكتاف مكشوفة تُبرز العنق والكتفين بإطلالة رومانسية ناعمة.', match: d => d.sleeve === 'off'}
};
export function listingOf(data, url) {
  const m = url.pathname.match(/^\/(styles|collections)\/([^/]+)$/);
  if (!m) return null;
  let key; try { key = decodeURIComponent(m[2]); } catch { return null; }
  if (m[1] === 'styles') {
    const st = Object.hasOwn(STYLES, key) ? STYLES[key] : null;
    if (!st) return null;
    return {kind: 'styles', key, path: `/styles/${key}`, title: st.title, intro: st.intro, image: '/images/hero-bride.jpg', dresses: data.dresses.filter(st.match)};
  }
  const c = data.collections.find(x => x.id === key);
  if (!c) return null;
  return {kind: 'collections', key, path: `/collections/${encodeURIComponent(key)}`, title: `${c.name}: فساتين زفاف`, intro: `${c.description}. تصفّحي فساتين ${c.name} في معرض ${data.settings.name} بجدة.`, image: c.image, dresses: data.dresses.filter(d => d.group === c.id)};
}
export const listings = data => [...Object.keys(STYLES).map(k => `/styles/${k}`), ...data.collections.map(c => `/collections/${encodeURIComponent(c.id)}`)].map(p => listingOf(data, new URL('https://x' + p))).filter(l => l && l.dresses.length);

// صورة الواجهة الأولى في كل صفحة، نطلب تحميلها مبكرًا قبل أن يعمل الجافاسكربت.
const HERO = {home:'hero-bride', dresses:'hero-bride', sale:'showroom', rental:'showroom', custom:'embroidery', collections:'collection-1', designers:'embroidery', about:'hero-bride', booking:'showroom', contact:'entrance'};
export function heroImage(page, data, url) {
  if (page === 'detail') { const d = currentDress(data, url); return d ? (d.frames?.[0]?.src || d.image) : ''; }
  if (page === 'listing') return listingOf(data, url)?.image || '';
  if (page === 'blog') return postOf(url)?.image || '';
  if (STATIC_PAGES[page]) return STATIC_PAGES[page].image;
  const name = HERO[page];
  return name ? (data.imageOverrides?.['/images/' + name + '.jpg'] || '/images/' + name + '.jpg') : '';
}

const pageOf = html => (html.match(/<body[^>]*\bdata-page="([a-z]+)"/) || [])[1] || null;

// يحوّل ملف HTML العام إلى نسخة جاهزة لمحركات البحث. يُرجع الملف كما هو إن لم يكن صفحة معروفة.
export function renderPage(html, data, url, origin = DEFAULT_ORIGIN) {
  const page = pageOf(html);
  const meta = page && pageMeta(page, data, url, origin);
  if (!meta) return html;
  const s = data.settings;
  const hero = heroImage(page, data, url);
  // بيانات الكتالوج داخل الصفحة نفسها، فلا تنتظر الواجهة طلبًا إضافيًا قبل عرض الفساتين.
  const catalog = `<script id="catalog-data" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  const noscript = `فعّلي JavaScript لعرض الكتالوج كاملاً. العنوان: ${esc(addressOf(s))}. واتساب: +${esc(phoneOf(s))}.${s.email ? ' البريد: ' + esc(s.email) + '.' : ''}`;
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(meta.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${esc(meta.description)}">`)
    .replace('</head>', () => (hero ? `<link rel="preload" as="image" href="${esc(hero)}" fetchpriority="high">` : '') + headTags(meta, data, origin, pageSchema(page, data, url, origin)) + '</head>')
    .replace('<div id="app"></div>', () => `<div id="app">${prerender(page, data, url)}</div>`)
    .replace(/<noscript>[\s\S]*?<\/noscript>/, () => `<noscript>${noscript}</noscript>`)
    .replace('</body>', () => catalog + (page === 'blog' ? `<script id="blog-data" type="application/json">${JSON.stringify(POSTS).replace(/</g, '\\u003c')}</script>` : '') + (STATIC_PAGES[page] ? `<script id="doc-data" type="application/json">${JSON.stringify(STATIC_PAGES[page]).replace(/</g, '\\u003c')}</script>` : '') + '</body>');
}

export function robotsTxt(origin = DEFAULT_ORIGIN) {
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
}

export function sitemapXml(data, origin = DEFAULT_ORIGIN) {
  const paths = ['/', '/dresses.html', '/sale.html', '/rental.html', '/custom.html', '/collections.html', '/designers.html', '/about.html', '/booking.html', '/contact.html', '/branches.html', '/terms', '/privacy', '/blog', ...POSTS.map(postPath), ...listings(data).map(l => l.path), ...data.dresses.map(d => dressPath(d, data.dresses))];
  const urls = [...new Set(paths)].map(p => `<url><loc>${esc(origin + p)}</loc></url>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
}
