export interface EmergencyNotificationPreferences {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
}

export const DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES: EmergencyNotificationPreferences =
  {
    soundEnabled: true,
    vibrationEnabled: true,
  };

const DATABASE_NAME = 'cyclonesafe-emergency-notifications';
const DATABASE_VERSION = 1;
const OBJECT_STORE_NAME = 'preferences';
const PREFERENCES_KEY = 'emergency-alerts';
const EMERGENCY_VIBRATION_PATTERN = [300, 150, 300, 150, 500];

let audioContext: AudioContext | null = null;

export function normalizeEmergencyNotificationPreferences(
  value: unknown,
): EmergencyNotificationPreferences {
  if (!value || typeof value !== 'object') {
    return {...DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES};
  }
  const preferences = value as Partial<EmergencyNotificationPreferences>;
  return {
    soundEnabled:
      typeof preferences.soundEnabled === 'boolean'
        ? preferences.soundEnabled
        : DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES.soundEnabled,
    vibrationEnabled:
      typeof preferences.vibrationEnabled === 'boolean'
        ? preferences.vibrationEnabled
        : DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES.vibrationEnabled,
  };
}

function openPreferencesDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('This browser does not support saved notification preferences.'),
    );
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(OBJECT_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Could not open notification preferences.'));
    request.onblocked = () =>
      reject(new Error('Notification preferences are blocked by another browser tab.'));
  });
}

export async function loadEmergencyNotificationPreferences(): Promise<EmergencyNotificationPreferences> {
  const database = await openPreferencesDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(OBJECT_STORE_NAME, 'readonly');
    const request = transaction.objectStore(OBJECT_STORE_NAME).get(PREFERENCES_KEY);
    request.onsuccess = () =>
      resolve(normalizeEmergencyNotificationPreferences(request.result));
    request.onerror = () =>
      reject(request.error || new Error('Could not load notification preferences.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not load notification preferences.'));
    };
  });
}

export async function saveEmergencyNotificationPreferences(
  preferences: EmergencyNotificationPreferences,
): Promise<void> {
  const database = await openPreferencesDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(OBJECT_STORE_NAME, 'readwrite');
    transaction.objectStore(OBJECT_STORE_NAME).put(
      normalizeEmergencyNotificationPreferences(preferences),
      PREFERENCES_KEY,
    );
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not save notification preferences.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error('Could not save notification preferences.'));
    };
  });
}

export async function unlockEmergencyAlertSound(): Promise<void> {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended') await audioContext.resume();
  } catch {
    // Audio remains best-effort; notification delivery must not depend on it.
  }
}

export async function playEmergencyAlertSound(): Promise<boolean> {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return false;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended') await audioContext.resume();
    if (audioContext.state !== 'running') return false;

    const now = audioContext.currentTime;
    const tones = [
      {frequency: 880, start: 0, duration: 0.16},
      {frequency: 660, start: 0.22, duration: 0.16},
      {frequency: 880, start: 0.44, duration: 0.22},
    ];
    for (const tone of tones) {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = tone.frequency;
      gain.gain.setValueAtTime(0.0001, now + tone.start);
      gain.gain.exponentialRampToValueAtTime(0.16, now + tone.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + tone.start + tone.duration,
      );
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(now + tone.start);
      oscillator.stop(now + tone.start + tone.duration);
    }
    return true;
  } catch {
    return false;
  }
}

export function vibrateForEmergencyAlert(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  return navigator.vibrate(EMERGENCY_VIBRATION_PATTERN);
}
