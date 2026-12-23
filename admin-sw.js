// تنبيهات لوحة الإدارة. مفيش تخزين صفحات هنا، فأي تحديث بيوصل على طول.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const pages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => cs.filter(c => new URL(c.url).pathname.startsWith('/admin')));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch { /* تنبيه من غير محتوى */ }
  const tab = /^[a-z:]+$/.test(d.tab || '') ? d.tab : 'orders';
  e.waitUntil((async () => {
    const open = (await pages()).some(c => c.visibilityState === 'visible');
    await self.registration.showNotification(d.title || 'طلب جديد', {
      body: d.body || 'افتح اللوحة عشان تشوفه',
      tag: d.tag || 'order', renotify: true,
      icon: '/assets/icon-192.png', badge: '/assets/app-badge.png',
      dir: 'rtl', lang: 'ar', data: { tab },
      // اللوحة مفتوحة قدامك = هي اللي بتعمل الصوت
      ...(open && tab === 'orders' ? { silent: true } : { vibrate: [120, 60, 120, 60, 240] }),
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const tab = e.notification.data?.tab || 'orders';
  e.waitUntil((async () => {
    const [c] = await pages();
    if (!c) return self.clients.openWindow('/admin#' + tab);
    c.postMessage({ type: 'open', tab });
    return c.focus();
  })());
});
