
importScripts(
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js'
);

importScripts(
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js'
);

// Read Firebase configuration from the service worker URL
const params = new URL(self.location.href).searchParams;

const firebaseConfig = {
  apiKey: params.get('apiKey'),
  authDomain: params.get('authDomain'),
  projectId: params.get('projectId'),
  messagingSenderId: params.get('messagingSenderId'),
  appId: params.get('appId'),
};

// Initialize Firebase only when all required values exist
if (Object.values(firebaseConfig).every(Boolean)) {
  firebase.initializeApp(firebaseConfig);

  const messaging = firebase.messaging();

  // Handle background push notifications
  messaging.onBackgroundMessage((payload) => {
    const title =
      payload.data?.title ||
      payload.notification?.title ||
      'CycloneSafe SOS';

    const options = {
      body:
        payload.data?.body ||
        payload.notification?.body ||
        'An emergency alert needs your attention.',

      icon: '/favicon.ico',

      data: payload.data || {},
    };

    return self.registration.showNotification(title, options);
  });
}

// Handle notification clicks
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  let destination = new URL('/', self.location.origin);
  try {
    const requestedUrl = new URL(
      event.notification.data?.actionUrl || '/',
      self.location.origin
    );
    if (requestedUrl.origin === self.location.origin) {
      destination = requestedUrl;
    }
  } catch {
    destination = new URL('/', self.location.origin);
  }

  event.waitUntil(self.clients.openWindow(destination.toString()));
});
