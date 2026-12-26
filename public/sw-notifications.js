/* Imported into the generated Workbox service worker (see vite.config.ts importScripts). */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = '/library';
  try {
    if (event.notification.data && event.notification.data.url) target = event.notification.data.url;
  } catch (e) {
    target = '/library';
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i += 1) {
        var client = clientList[i];
        if ('focus' in client) {
          return client.focus().then(function () {
            if ('navigate' in client) return client.navigate(target).catch(function () {});
          });
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    }),
  );
});
