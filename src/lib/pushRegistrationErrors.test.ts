import test from 'node:test';
import assert from 'node:assert/strict';
import {formatPushRegistrationError} from './pushRegistrationErrors.ts';

test('push-service subscription errors identify the failing stage and checks', () => {
  assert.match(
    formatPushRegistrationError(
      new Error('Registration failed - push service error'),
    ),
    /push subscription failed: Registration failed - push service error/,
  );
});

test('other browser registration errors retain their original detail', () => {
  assert.equal(
    formatPushRegistrationError(new Error('permission denied'), 'service-worker'),
    'Firebase service worker registration failed: permission denied',
  );
});

test('service worker errors are not mislabeled as push subscription errors', () => {
  assert.equal(
    formatPushRegistrationError(
      new Error('Registration failed - push service error'),
      'service-worker',
    ),
    'Firebase service worker registration failed: Registration failed - push service error',
  );
});

test('invalid VAPID errors identify the Firebase Cloud Messaging setting', () => {
  assert.match(
    formatPushRegistrationError(
      new Error('messaging/invalid-vapid-key'),
      'push-subscription',
    ),
    /Verify it in the Firebase project's Cloud Messaging settings/,
  );
});
