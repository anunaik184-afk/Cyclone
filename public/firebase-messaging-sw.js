importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js');

const config = new URL(self.location.href).searchParams;
firebase.initializeApp({
  apiKey: config.get('apiKey'),
  authDomain: config.get('authDomain'),
  projectId: config.get('projectId'),
  messagingSenderId: config.get('messagingSenderId'),
  appId: config.get('appId'),
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = payload.data?.title || 'CycloneSafe SOS';
  self.registration.showNotification(title, {
    body: payload.data?.body || 'A family member has an SOS alert.',
    tag: `cyclonesafe-sos-${payload.data?.alertId || 'alert'}`,
    data: {url: payload.data?.actionUrl || payload.data?.mapsUrl || '/'},
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requestedUrl = event.notification.data?.url || '/';
  let destination = new URL('/', self.location.origin);
  try {
    const url = new URL(requestedUrl, self.location.origin);
    if (
      url.origin === self.location.origin ||
      (url.protocol === 'https:' && url.hostname === 'maps.google.com')
    ) {
      destination = url;
    }
  } catch {
    destination = new URL('/', self.location.origin);
  }
  event.waitUntil(self.clients.openWindow(destination.toString()));
});
