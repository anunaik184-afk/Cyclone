import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {
  buildPushDeviceRegistration,
  dispatchPushDevices,
  getAcceptedFamilyRecipientIds,
  recordAlertThenDispatchPush,
  savePushDeviceRegistration,
  type PushDeviceRow,
} from './pushUtils.ts';

test('push device registration always uses the authenticated owner id', () => {
  const registration = buildPushDeviceRegistration(
    'authenticated-user',
    'f'.repeat(40),
    'browser name',
    '2026-12-03T00:00:00.000Z',
  );
  assert.equal(registration.user_id, 'authenticated-user');
  assert.equal(registration.fcm_token.length, 40);
  assert.equal(registration.enabled, true);
  assert.throws(() =>
    buildPushDeviceRegistration('', 'f'.repeat(40), undefined, 'now'),
  );
});

test('push registration persists only against the verified user and returns no token', async () => {
  const inserted: Array<Record<string, unknown>> = [];
  const client = createClient('https://mock.supabase.co', 'test-key', {
    global: {
      fetch: async (_input, init) => {
        inserted.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({id: 'device-id'}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      },
    },
  });
  const token = 'private-fcm-token-'.padEnd(40, 'x');
  const deviceId = await savePushDeviceRegistration(
    client,
    'verified-user-id',
    token,
    'Browser',
    '2026-12-03T00:00:00.000Z',
  );
  assert.equal(deviceId, 'device-id');
  assert.equal(inserted[0].user_id, 'verified-user-id');
  assert.equal(inserted[0].fcm_token, token);
  assert.equal(JSON.stringify({deviceId}).includes(token), false);
});

test('push registration database errors are returned as failures', async () => {
  const client = createClient('https://mock.supabase.co', 'test-key', {
    global: {
      fetch: async () =>
        new Response(
          JSON.stringify({code: '42501', message: 'permission denied'}),
          {status: 403, headers: {'Content-Type': 'application/json'}},
        ),
    },
  });
  await assert.rejects(
    savePushDeviceRegistration(
      client,
      'verified-user-id',
      'f'.repeat(40),
      undefined,
      '2026-12-03T00:00:00.000Z',
    ),
    /Could not register push device: permission denied/,
  );
});

test('push device table policies are owner-scoped and delivery rows are server-only', () => {
  const migration = readFileSync(
    new URL('../supabase/migrations/20261203150000_firebase_push_notifications.sql', import.meta.url),
    'utf8',
  );
  assert.match(migration, /to authenticated\s+using \(auth\.uid\(\) = user_id\)/);
  assert.match(migration, /to authenticated\s+with check \(auth\.uid\(\) = user_id\)/);
  assert.match(
    migration,
    /revoke all on public\.sos_push_notification_deliveries from public, anon, authenticated/,
  );
  assert.match(migration, /grant all on public\.sos_push_notification_deliveries to service_role/);
});

test('accepted family recipients exclude pending, rejected, unrelated users and the sender', () => {
  assert.deepEqual(
    getAcceptedFamilyRecipientIds('sender', [
      {inviter_id: 'sender', invitee_id: 'family-a', status: 'accepted'},
      {inviter_id: 'family-b', invitee_id: 'sender', status: 'accepted'},
      {inviter_id: 'sender', invitee_id: 'pending', status: 'pending'},
      {inviter_id: 'sender', invitee_id: 'rejected', status: 'rejected'},
      {inviter_id: 'other-a', invitee_id: 'other-b', status: 'accepted'},
      {inviter_id: 'sender', invitee_id: 'family-a', status: 'accepted'},
    ]),
    ['family-a', 'family-b'],
  );
});

test('dispatch sends to multiple eligible devices once and skips a duplicate claim', async () => {
  const devices: PushDeviceRow[] = [
    {id: 'device-a', user_id: 'family-a', fcm_token: 'token-a', device_name: 'Phone'},
    {id: 'device-b', user_id: 'family-a', fcm_token: 'token-b', device_name: 'Tablet'},
  ];
  const claimed = new Set<string>();
  const sentTokens: string[] = [];
  const saved: string[] = [];
  const claim = async (device: PushDeviceRow) => {
    if (claimed.has(device.id)) return false;
    claimed.add(device.id);
    return true;
  };
  const send = async (token: string) => {
    sentTokens.push(token);
    return `message-${token}`;
  };
  const save = async (device: PushDeviceRow) => {
    saved.push(device.id);
  };
  const names = new Map([['family-a', 'Family A']]);

  const first = await dispatchPushDevices(devices, names, claim, send, save);
  const second = await dispatchPushDevices(devices, names, claim, send, save);

  assert.deepEqual(sentTokens, ['token-a', 'token-b']);
  assert.deepEqual(saved, ['device-a', 'device-b']);
  assert.deepEqual(first.map((result) => result.status), ['sent', 'sent']);
  assert.deepEqual(second.map((result) => result.status), ['duplicate', 'duplicate']);
});

test('push failure is saved per device and never returns its FCM token', async () => {
  const token = 'private-fcm-token-'.padEnd(40, 'x');
  const device: PushDeviceRow = {
    id: 'device-a',
    user_id: 'family-a',
    fcm_token: token,
    device_name: 'Browser',
  };
  let savedFailure = false;
  const [result] = await dispatchPushDevices(
    [device],
    new Map([['family-a', 'Family A']]),
    async () => true,
    async () => {
      throw new Error('Firebase push is not configured.');
    },
    async (_device, status, error) => {
      savedFailure = status === 'failed' && error === 'Firebase push is not configured.';
    },
  );
  assert.equal(savedFailure, true);
  assert.equal(result.status, 'failed');
  assert.equal(JSON.stringify(result).includes(token), false);
});

test('SOS recording is preserved when push delivery fails', async () => {
  let recorded = false;
  const outcome = await recordAlertThenDispatchPush(
    async () => {
      recorded = true;
      return {id: 'alert-id'};
    },
    async () => {
      throw new Error('Firebase is unavailable.');
    },
  );
  assert.equal(recorded, true);
  assert.equal(outcome.alert.id, 'alert-id');
  assert.deepEqual(outcome.deliveries, []);
  assert.equal(outcome.notificationError, 'Firebase is unavailable.');
});

test('Firebase missing configuration is represented without sending', async () => {
  const {getFirebaseMessaging} = await import('./firebaseAdmin.ts');
  const previous = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  try {
    assert.equal(getFirebaseMessaging(), null);
  } finally {
    if (previous !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = previous;
  }
});
