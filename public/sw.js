// Service worker «Гнездо»: офлайн-оболочка приложения и клики по уведомлениям.
const CACHE = 'gnezdo-v1';
const SHELL = ['/', '/styles.css', '/icon.svg', '/manifest.webmanifest', '/js/app.js', '/js/core.js',
  '/js/views/dashboard.js', '/js/views/food.js', '/js/views/home.js', '/js/views/study.js', '/js/views/doctors.js', '/js/views/profile.js', '/js/views/tasks.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Сеть в первую очередь (данные всегда свежие), кэш — если нет связи. API не кэшируем.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || '#/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => {
    for (const c of list) { c.focus(); c.navigate('/' + link); return; }
    return self.clients.openWindow('/' + link);
  }));
});
