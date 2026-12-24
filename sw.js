/* Service Worker: يخلّي التطبيق يتفتح ويشتغل من غير نت.
   مع كل نشر لنسخة جديدة من الكود زوّد رقم VERSION (1.1 ← 1.2 ← 1.3 …) عشان الموبايلات تاخد الملفات الجديدة. */
const VERSION = '3.23';
const CACHE = 'jard-' + VERSION;
const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'js/config.js',
  'js/cloud.js',
  'js/app.js',
  'js/pdf.js',
  'js/erp.js',
  'js/areas.js',
  'js/sign.js',
  'js/photos.js',
  'js/pwa.js',
  'vendor/xlsx.full.min.js',
  'fonts/fonts.css',
  'fonts/ibm-plex-sans-arabic-400-arabic.woff2',
  'fonts/ibm-plex-sans-arabic-400-latin.woff2',
  'fonts/ibm-plex-sans-arabic-500-arabic.woff2',
  'fonts/ibm-plex-sans-arabic-500-latin.woff2',
  'fonts/ibm-plex-sans-arabic-700-arabic.woff2',
  'fonts/ibm-plex-sans-arabic-700-latin.woff2',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'manifest.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('jard-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // طلبات البيانات (المزامنة) مبتتحفظش أبداً
  if (req.cache === 'no-store' || url.pathname.includes('/rest/v1/') || url.pathname.includes('/auth/v1/')) return;

  // رقم النسخة اللي بتشغّل الصفحة دلوقتي (pwa.js بيسأل عليه أول ما الصفحة تفتح)
  if (url.pathname.endsWith('/version.txt')) { e.respondWith(new Response(VERSION)); return; }

  // إعدادات السيرفر (config.js): من النت الأول عشان أي تعديل فيها يوصل على طول، ولو مفيش نت من النسخة المحفوظة
  if (url.pathname.endsWith('/js/config.js')) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(new Request(url.origin + url.pathname), copy)); }
      return res;
    }).catch(() => caches.match(url.origin + url.pathname, { ignoreSearch: true })
      .then(r => r || new Response('', { status: 503 }))));
    return;
  }

  // فتح الصفحة: النسخة المحفوظة على طول (سريع ومن غير نت). النسخة الجديدة بتيجي لما VERSION يتغير.
  // صفحة الطباعة بتتفتح من النت على طول (مش صفحة التطبيق)
  if (req.mode === 'navigate' && /\/(print\.html|p\/?(index\.html)?)$/.test(url.pathname)) return;
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html').then(hit => hit || fetch(req)));
    return;
  }

  // باقي الملفات: من المحفوظ، ولو مش موجودة تتجاب من النت وتتحفظ
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
