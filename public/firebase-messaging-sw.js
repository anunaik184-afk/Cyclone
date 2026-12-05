
importScripts(
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js'
);

importScripts(
  'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js'
);

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function getEmergencyNotificationPreferences() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(
      'cyclonesafe-emergency-notifications',
      1,
    );
    request.onupgradeneeded = () => {
      request.result.createObjectStore('preferences');
    };
    request.onerror = () =>
      reject(request.error || new Error('Could not open notification preferences.'));
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('preferences', 'readonly');
      const preferenceRequest = transaction
        .objectStore('preferences')
        .get('emergency-alerts');
      preferenceRequest.onsuccess = () => {
        const saved = preferenceRequest.result;
        database.close();
        resolve({
          soundEnabled:
            typeof saved?.soundEnabled === 'boolean'
              ? saved.soundEnabled
              : true,
          vibrationEnabled:
            typeof saved?.vibrationEnabled === 'boolean'
              ? saved.vibrationEnabled
              : true,
        });
      };
      preferenceRequest.onerror = () => {
        database.close();
        reject(
          preferenceRequest.error ||
            new Error('Could not read notification preferences.'),
        );
      };
    };
  });
}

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
  messaging.onBackgroundMessage(async (payload) => {
    const title =
      payload.data?.title ||
      payload.notification?.title ||
      'CycloneSafe SOS';
    const data = payload.data || {};
    let preferences = {soundEnabled: true, vibrationEnabled: true};
    try {
      preferences = await getEmergencyNotificationPreferences();
    } catch (error) {
      console.warn(
        '[CycloneSafe] Could not load emergency notification preferences.',
        error,
      );
    }
    const alertId = data.alertId || data.sosId;
    const notificationKind = data.notificationKind || 'emergency';

    const options = {
      body:
        data.body ||
        payload.notification?.body ||
        'An emergency alert needs your attention.',
      icon: '/favicon.ico',
      tag: alertId
        ? `cyclonesafe-${notificationKind}-${alertId}`
        : undefined,
      renotify: false,
      silent: !preferences.soundEnabled,
      vibrate: preferences.vibrationEnabled
        ? [300, 150, 300, 150, 500]
        : [],
      data,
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

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const existingClient = clients.find(
        (client) => new URL(client.url).origin === self.location.origin,
      );
      if (existingClient) {
        try {
          const destinationClient = await existingClient.navigate(
            destination.toString(),
          );
          if (destinationClient) {
            await destinationClient.focus();
            return;
          }
        } catch (error) {
          console.warn(
            '[CycloneSafe] Could not navigate the existing app tab.',
            error,
          );
        }
      }
      await self.clients.openWindow(destination.toString());
    })(),
  );
});
