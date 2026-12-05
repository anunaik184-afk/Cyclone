import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES,
  normalizeEmergencyNotificationPreferences,
} from './emergencyNotificationPreferences.ts';

test('emergency notification preferences default sound and vibration on', () => {
  assert.deepEqual(normalizeEmergencyNotificationPreferences(undefined), {
    soundEnabled: true,
    vibrationEnabled: true,
  });
});

test('emergency notification preferences preserve explicit disabled options', () => {
  assert.deepEqual(
    normalizeEmergencyNotificationPreferences({
      soundEnabled: false,
      vibrationEnabled: false,
    }),
    {soundEnabled: false, vibrationEnabled: false},
  );
  assert.deepEqual(DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES, {
    soundEnabled: true,
    vibrationEnabled: true,
  });
});
