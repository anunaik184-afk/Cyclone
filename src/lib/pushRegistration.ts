import {supabase} from './supabase';
import {formatPushRegistrationError} from './pushRegistrationErrors';

const DISABLED_KEY = 'cyclonesafe-push-disabled';
const DEVICE_ID_KEY = 'cyclonesafe-push-device-id';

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

function firebaseConfig() {
  const env = import.meta.env;
  const config = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
  };
  return Object.values(config).every(Boolean) ? config : null;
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
  const [{initializeApp, getApps}, {getMessaging, getToken, isSupported}] = await Promise.all([
    import('@firebase/app'),
    import('@firebase/messaging'),
  ]);
  if (!(await isSupported())) {
    return {support: 'unsupported', message: 'This browser does not support Firebase web push.'};
  }
  const app = getApps().find((existing) => existing.name === 'cyclonesafe-web-push')
    ?? initializeApp(
      {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        messagingSenderId: config.messagingSenderId,
        appId: config.appId,
      },
      'cyclonesafe-web-push',
    );
  const params = new URLSearchParams({
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
    messagingSenderId: config.messagingSenderId,
    appId: config.appId,
  });
  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register(
      `/firebase-messaging-sw.js?${params.toString()}`,
    );
  } catch (error) {
    throw new Error(formatPushRegistrationError(error, 'service-worker'));
  }
  let token: string;
  try {
    token = await getToken(getMessaging(app), {
      vapidKey: config.vapidKey,
      serviceWorkerRegistration: registration,
    });
  } catch (error) {
    throw new Error(formatPushRegistrationError(error, 'push-subscription'));
  }
  return token
    ? {support: 'supported', token, message: 'Push notifications are available.'}
    : {support: 'supported', message: 'Firebase did not return a browser registration token.'};
}

export async function listenForForegroundPush(
  handleMessage: (
    title: string,
    body: string,
    data?: Record<string, string>,
  ) => void,
): Promise<() => void> {
  const config = firebaseConfig();
  if (!config || typeof window === 'undefined' || !('Notification' in window)) {
    return () => undefined;
  }
  const [{initializeApp, getApps}, {getMessaging, isSupported, onMessage}] =
    await Promise.all([import('@firebase/app'), import('@firebase/messaging')]);
  if (!(await isSupported())) return () => undefined;
  const app = getApps().find((existing) => existing.name === 'cyclonesafe-web-push')
    ?? initializeApp(
      {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        messagingSenderId: config.messagingSenderId,
        appId: config.appId,
      },
      'cyclonesafe-web-push',
    );
  return onMessage(getMessaging(app), (payload) => {
    handleMessage(
      payload.data?.title || 'CycloneSafe SOS',
      payload.data?.body || 'A family member has an SOS alert.',
      payload.data,
    );
  });
}
