import type {FirebaseApp} from '@firebase/app';
import {supabase} from './supabase';
import {formatPushRegistrationError} from './pushRegistrationErrors';
import {
  DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES,
  loadEmergencyNotificationPreferences,
  playEmergencyAlertSound,
  vibrateForEmergencyAlert,
} from './emergencyNotificationPreferences';

const DISABLED_KEY = 'cyclonesafe-push-disabled';
const DEVICE_ID_KEY = 'cyclonesafe-push-device-id';
const FIREBASE_APP_NAME = 'cyclonesafe-web-push';
const MESSAGING_SERVICE_WORKER_PATH = '/firebase-messaging-sw.js';
const MESSAGING_SERVICE_WORKER_VERSION = '3';
const SERVICE_WORKER_ACTIVATION_TIMEOUT_MS = 15000;

interface FirebaseWebPushConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
}

let firebaseAppPromise: Promise<FirebaseApp> | null = null;
let serviceWorkerRegistrationPromise: {
  scriptUrl: string;
  promise: Promise<ServiceWorkerRegistration>;
} | null = null;
type ForegroundPushHandler = (
  title: string,
  body: string,
  data?: Record<string, string>,
) => void;
const foregroundPushHandlers = new Set<ForegroundPushHandler>();
const handledForegroundAlerts = new Map<string, number>();
let foregroundMessageUnsubscribe: (() => void) | null = null;
let foregroundMessageSetup: Promise<void> | null = null;

export type PushSupport =
  | 'supported'
  | 'unsupported'
  | 'permission-denied'
  | 'not-configured';

export interface PushRegistrationResult {
  support: PushSupport;
  token?: string;
  message: string;
}

function firebaseConfig(): FirebaseWebPushConfig | null {
  const env = import.meta.env;
  const config: FirebaseWebPushConfig = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
  };
  return Object.values(config).every(Boolean) ? config : null;
}

function reportPushError(stage: string, error: unknown): void {
  const detail =
    error instanceof Error
      ? {
          name: error.name,
          message: error.message,
          ...('code' in error ? {code: error.code} : {}),
        }
      : {message: String(error)};
  console.error(`[CycloneSafe] Firebase ${stage} failed`, detail, error);
}

async function getFirebaseWebApp(
  config: FirebaseWebPushConfig,
): Promise<FirebaseApp> {
  if (!firebaseAppPromise) {
    firebaseAppPromise = import('@firebase/app').then(
      ({getApps, initializeApp}) => {
        const existing = getApps().find(
          (app) => app.name === FIREBASE_APP_NAME,
        );
        if (existing) {
          const matchesConfig =
            existing.options.apiKey === config.apiKey &&
            existing.options.authDomain === config.authDomain &&
            existing.options.projectId === config.projectId &&
            existing.options.messagingSenderId === config.messagingSenderId &&
            existing.options.appId === config.appId;
          if (!matchesConfig) {
            throw new Error(
              'Firebase is already initialized with different web configuration. Reload after correcting the Firebase environment.',
            );
          }
          return existing;
        }
        return initializeApp(
          {
            apiKey: config.apiKey,
            authDomain: config.authDomain,
            projectId: config.projectId,
            messagingSenderId: config.messagingSenderId,
            appId: config.appId,
          },
          FIREBASE_APP_NAME,
        );
      },
    );
  }
  try {
    return await firebaseAppPromise;
  } catch (error) {
    firebaseAppPromise = null;
    throw error;
  }
}

function isExpectedActiveWorker(
  registration: ServiceWorkerRegistration,
  scriptUrl: string,
): boolean {
  return (
    registration.active?.state === 'activated' &&
    registration.active.scriptURL === scriptUrl
  );
}

function waitForMessagingWorkerActivation(
  registration: ServiceWorkerRegistration,
  scriptUrl: string,
): Promise<ServiceWorkerRegistration> {
  if (isExpectedActiveWorker(registration, scriptUrl)) {
    return Promise.resolve(registration);
  }

  return new Promise((resolve, reject) => {
    let timeoutId = 0;
    let observedWorker: ServiceWorker | null = null;
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      registration.removeEventListener('updatefound', observeWorker);
      observedWorker?.removeEventListener('statechange', observeWorker);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(registration);
    };
    const observeWorker = () => {
      const candidate = registration.installing || registration.waiting;
      if (candidate && candidate !== observedWorker) {
        observedWorker?.removeEventListener('statechange', observeWorker);
        observedWorker = candidate;
        observedWorker.addEventListener('statechange', observeWorker);
      }
      if (isExpectedActiveWorker(registration, scriptUrl)) {
        finish();
      } else if (observedWorker?.state === 'redundant') {
        finish(new Error('Firebase messaging service worker became redundant.'));
      }
    };

    registration.addEventListener('updatefound', observeWorker);
    timeoutId = window.setTimeout(
      () =>
        finish(
          new Error(
            'Firebase messaging service worker did not activate at the application root scope.',
          ),
        ),
      SERVICE_WORKER_ACTIVATION_TIMEOUT_MS,
    );
    observeWorker();
    void navigator.serviceWorker.ready.then(
      (readyRegistration) => {
        if (readyRegistration.scope !== new URL('/', window.location.origin).href) {
          finish(new Error('Firebase messaging service worker has an unexpected scope.'));
          return;
        }
        if (isExpectedActiveWorker(readyRegistration, scriptUrl)) {
          finish();
        }
      },
      (error: unknown) =>
        finish(
          error instanceof Error
            ? error
            : new Error('Firebase messaging service worker did not become ready.'),
        ),
    );
  });
}

async function getMessagingServiceWorker(
  config: FirebaseWebPushConfig,
): Promise<ServiceWorkerRegistration> {
  const params = new URLSearchParams({
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
    messagingSenderId: config.messagingSenderId,
    appId: config.appId,
    swVersion: MESSAGING_SERVICE_WORKER_VERSION,
  });
  const scriptUrl = new URL(
    `${MESSAGING_SERVICE_WORKER_PATH}?${params.toString()}`,
    window.location.origin,
  ).toString();
  if (serviceWorkerRegistrationPromise?.scriptUrl === scriptUrl) {
    return serviceWorkerRegistrationPromise.promise;
  }

  const promise = (async () => {
    const expectedScope = new URL('/', window.location.origin).href;
    const existing = await navigator.serviceWorker.getRegistration(expectedScope);
    if (
      existing?.active &&
      new URL(existing.active.scriptURL).pathname !== MESSAGING_SERVICE_WORKER_PATH
    ) {
      throw new Error(
        'A different service worker already controls the application root scope.',
      );
    }
    const registration = await navigator.serviceWorker.register(scriptUrl, {
      scope: '/',
      updateViaCache: 'none',
    });
    if (registration.scope !== expectedScope) {
      throw new Error('Firebase messaging service worker has an unexpected scope.');
    }
    return waitForMessagingWorkerActivation(registration, scriptUrl);
  })();
  serviceWorkerRegistrationPromise = {scriptUrl, promise};
  try {
    return await promise;
  } catch (error) {
    if (serviceWorkerRegistrationPromise?.promise === promise) {
      serviceWorkerRegistrationPromise = null;
    }
    throw error;
  }
}

export function pushDisabledByUser(): boolean {
  return typeof localStorage !== 'undefined' && localStorage.getItem(DISABLED_KEY) === 'true';
}

export async function registerPushDevice(
  askPermission: boolean,
): Promise<PushRegistrationResult> {
  if (!supabase) {
    return {support: 'not-configured', message: 'Supabase is not configured.'};
  }
  const result = await getBrowserPushToken(askPermission);
  if (!result.token) return result;
  const {data: sessionData, error: sessionError} = await supabase.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) {
    throw new Error(sessionError?.message || 'Sign in before enabling push notifications.');
  }
  const response = await fetch('/api/sos', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'register-device',
      fcmToken: result.token,
      deviceName: navigator.userAgent.slice(0, 160),
    }),
  });
  const registrationResponse = (await response.json()) as {error?: string; deviceId?: string};
  if (!response.ok) {
    throw new Error(registrationResponse.error || 'Could not save push registration.');
  }
  if (registrationResponse.deviceId) {
    localStorage.setItem(DEVICE_ID_KEY, registrationResponse.deviceId);
  }
  localStorage.removeItem(DISABLED_KEY);
  return {
    ...result,
    message: 'Push notifications are enabled on this device.',
  };
}

export async function registerCommunityPushDevice(
  location: {
    latitude: number;
    longitude: number;
    locationUpdatedAt: string;
  },
  askPermission: boolean,
): Promise<PushRegistrationResult> {
  if (!supabase) {
    return {support: 'not-configured', message: 'Supabase is not configured.'};
  }
  const result = await getBrowserPushToken(askPermission);
  if (!result.token) return result;
  const {data: sessionData, error: sessionError} = await supabase.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) {
    throw new Error(
      sessionError?.message || 'Sign in before enabling push notifications.',
    );
  }
  const response = await fetch('/api/community-sos', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'enable-notifications',
      fcmToken: result.token,
      deviceName: navigator.userAgent.slice(0, 160),
      ...location,
    }),
  });
  const registrationResponse = (await response.json()) as {error?: string};
  if (!response.ok) {
    throw new Error(
      registrationResponse.error || 'Could not enable nearby notifications.',
    );
  }
  return {
    ...result,
    message: 'Nearby community SOS notifications are enabled on this device.',
  };
}

export async function disablePushDevice(): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const deviceId =
    typeof localStorage !== 'undefined' ? localStorage.getItem(DEVICE_ID_KEY) : null;
  const result = deviceId ? null : await getBrowserPushToken(false);
  if (!deviceId && !result?.token) {
    localStorage.setItem(DISABLED_KEY, 'true');
    return;
  }
  const {data: sessionData, error: sessionError} = await supabase.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) {
    throw new Error(sessionError?.message || 'Sign in before disabling push notifications.');
  }
  const response = await fetch('/api/sos', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'disable-device',
      ...(deviceId ? {deviceId} : {fcmToken: result?.token}),
    }),
  });
  const responseBody = (await response.json()) as {error?: string};
  if (!response.ok) throw new Error(responseBody.error || 'Could not disable this push device.');
  localStorage.setItem(DISABLED_KEY, 'true');
}

async function getBrowserPushToken(
  askPermission: boolean,
): Promise<{support: PushSupport; token?: string; message: string}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return {support: 'unsupported', message: 'This browser does not support web push notifications.'};
  }
  const config = firebaseConfig();
  if (!config) {
    return {support: 'not-configured', message: 'Firebase web configuration is incomplete.'};
  }
  let permission = Notification.permission;
  if (permission === 'default' && askPermission) {
    permission = await Notification.requestPermission();
  }
  if (permission === 'denied') {
    return {support: 'permission-denied', message: 'Notification permission is denied. Change it in browser settings to enable push.'};
  }
  if (permission !== 'granted') {
    return {support: 'supported', message: 'Notification permission has not been granted.'};
  }
  const [{getMessaging, getToken, isSupported}, app] = await Promise.all([
    import('@firebase/messaging'),
    getFirebaseWebApp(config),
  ]).catch((error: unknown) => {
    reportPushError('web SDK initialization', error);
    throw error;
  });
  if (!(await isSupported())) {
    return {support: 'unsupported', message: 'This browser does not support Firebase web push.'};
  }
  let registration: ServiceWorkerRegistration;
  try {
    registration = await getMessagingServiceWorker(config);
  } catch (error) {
    reportPushError('service worker activation', error);
    throw new Error(formatPushRegistrationError(error, 'service-worker'));
  }
  let token: string;
  try {
    token = await getToken(getMessaging(app), {
      vapidKey: config.vapidKey,
      serviceWorkerRegistration: registration,
    });
  } catch (error) {
    reportPushError('push subscription', error);
    throw new Error(formatPushRegistrationError(error, 'push-subscription'));
  }
  return token
    ? {support: 'supported', token, message: 'Push notifications are available.'}
    : {support: 'supported', message: 'Firebase did not return a browser registration token.'};
}

function claimForegroundAlert(alertKey: string): boolean {
  const now = Date.now();
  for (const [key, handledAt] of handledForegroundAlerts) {
    if (now - handledAt > 10 * 60 * 1000) handledForegroundAlerts.delete(key);
  }
  if (handledForegroundAlerts.has(alertKey)) return false;

  handledForegroundAlerts.set(alertKey, now);
  try {
    const storageKey = 'cyclonesafe-handled-emergency-alerts';
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}') as Record<
      string,
      number
    >;
    for (const [key, handledAt] of Object.entries(stored)) {
      if (now - handledAt > 10 * 60 * 1000) delete stored[key];
    }
    if (stored[alertKey]) return false;
    stored[alertKey] = now;
    localStorage.setItem(storageKey, JSON.stringify(stored));
  } catch {
    // The in-memory guard still prevents duplicates in this page.
  }
  return true;
}

async function showForegroundEmergencyNotification(
  title: string,
  body: string,
  data: Record<string, string> | undefined,
): Promise<void> {
  const kind = data?.notificationKind;
  const alertId = data?.alertId || data?.sosId;
  if (
    (kind !== 'family' && kind !== 'community') ||
    !alertId ||
    Notification.permission !== 'granted'
  ) {
    return;
  }
  if (!claimForegroundAlert(`${kind}:${alertId}`)) return;

  let preferences = DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES;
  try {
    preferences = await loadEmergencyNotificationPreferences();
  } catch (error) {
    console.warn('[CycloneSafe] Could not load emergency notification preferences.', error);
  }
  const customSoundPlayed = preferences.soundEnabled
    ? await playEmergencyAlertSound()
    : false;
  if (preferences.vibrationEnabled) vibrateForEmergencyAlert();

  const options: NotificationOptions = {
    body,
    icon: '/favicon.ico',
    tag: `cyclonesafe-${kind}-${alertId}`,
    data: data || {},
    silent: !preferences.soundEnabled || customSoundPlayed,
  };
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (registration?.active) {
    await registration.showNotification(title, options);
    return;
  }

  const notification = new Notification(title, options);
  notification.onclick = () => {
    notification.close();
    const actionUrl = data?.actionUrl;
    if (!actionUrl) return;
    try {
      const destination = new URL(actionUrl, window.location.origin);
      if (destination.origin === window.location.origin) {
        window.location.assign(destination.toString());
      }
    } catch (error) {
      console.error('[CycloneSafe] Invalid emergency notification destination.', error);
    }
  };
}

async function ensureForegroundPushListener(): Promise<void> {
  if (foregroundMessageUnsubscribe) return;
  if (!foregroundMessageSetup) {
    foregroundMessageSetup = (async () => {
      const config = firebaseConfig();
      if (!config || typeof window === 'undefined' || !('Notification' in window)) {
        return;
      }
      const [{getMessaging, isSupported, onMessage}, app] = await Promise.all([
        import('@firebase/messaging'),
        getFirebaseWebApp(config),
      ]);
      if (!(await isSupported())) return;
      foregroundMessageUnsubscribe = onMessage(getMessaging(app), (payload) => {
        const data = payload.data;
        const title = data?.title || 'CycloneSafe SOS';
        const body = data?.body || 'An emergency alert needs your attention.';
        void showForegroundEmergencyNotification(title, body, data).catch(
          (error: unknown) => {
            console.error('[CycloneSafe] Could not display foreground emergency notification.', error);
          },
        );
        for (const handler of foregroundPushHandlers) {
          try {
            handler(title, body, data);
          } catch (error) {
            console.error('[CycloneSafe] Foreground push handler failed.', error);
          }
        }
      });
    })();
  }
  try {
    await foregroundMessageSetup;
  } catch (error) {
    foregroundMessageSetup = null;
    throw error;
  }
}

export async function listenForForegroundPush(
  handleMessage: ForegroundPushHandler,
): Promise<() => void> {
  const config = firebaseConfig();
  if (!config || typeof window === 'undefined' || !('Notification' in window)) {
    return () => undefined;
  }
  foregroundPushHandlers.add(handleMessage);
  try {
    await ensureForegroundPushListener();
  } catch (error) {
    foregroundPushHandlers.delete(handleMessage);
    throw error;
  }
  return () => foregroundPushHandlers.delete(handleMessage);
}
