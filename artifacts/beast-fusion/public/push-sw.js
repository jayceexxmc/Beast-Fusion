self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch {}
  const scope = new URL(self.registration.scope);
  const inbox = new URL('inbox', scope).href;
  event.waitUntil(self.registration.showNotification(message.title || 'Beast Fusion', {
    body: message.body || 'You have a new Inbox message.',
    icon: new URL('beast-fusion-pwa-192.png', scope).href,
      badge: new URL('beast-fusion-favicon-latest.png', scope).href,
    tag: 'beast-fusion-inbox',
    data: { url: inbox },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = new URL(self.registration.scope);
  const inbox = new URL('inbox', scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === scope.origin
      && new URL(client.url).pathname.startsWith(scope.pathname));
    if (existing) {
      await existing.focus();
      if ('navigate' in existing) await existing.navigate(inbox);
      return;
    }
    await self.clients.openWindow(inbox);
  }));
});
