import test from 'node:test';
import assert from 'node:assert/strict';
import {formatPushRegistrationError} from './pushRegistrationErrors.ts';

test('push-service subscription errors explain the Firebase configuration checks', () => {
  assert.match(
    formatPushRegistrationError(
      new Error('Registration failed - push service error'),
    ),
    /VAPID public key matches this Firebase project/,
  );
});

test('other browser registration errors retain their original detail', () => {
  assert.equal(
    formatPushRegistrationError(new Error('permission denied')),
    'Firebase browser registration failed: permission denied',
  );
});
