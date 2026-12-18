// 안전점검 알림 (웹 푸시) 받기 전용 — 화면·파일 저장(캐시)은 하지 않음
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
    let d = {};
    try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
    e.waitUntil(self.registration.showNotification(d.title || '안전점검', {
        body: d.body || '',
        icon: 'icon-192.png',
        badge: 'badge-96.png',
        tag: d.tag || undefined,
        data: { url: d.url || './' }
    }));
});

self.addEventListener('notificationclick', e => {
    e.notification.close();
    const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
    e.waitUntil((async () => {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of list) {
            if (c.url.startsWith(self.registration.scope) && 'navigate' in c) {
                try { await c.navigate(url); } catch (_) {}
                return c.focus();
            }
        }
        return self.clients.openWindow(url);
    })());
});
