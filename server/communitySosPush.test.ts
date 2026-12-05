import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {sendNearbyCommunitySosPushNotifications} from './communitySosPush.ts';
import {recordAlertThenDispatchPush} from './pushUtils.ts';

const now = Date.parse('2026-12-04T12:00:00.000Z');
const alert = {
  id: '00000000-0000-4000-8000-000000000001',
  emergency_type: 'Medical Emergency',
  latitude: 12.9716,
  longitude: 77.5946,
  created_at: '2026-12-04T11:59:30.000Z',
};

function createMockClient(initialDeliveries: Array<Record<string, string>> = []) {
  const deliveries = [...initialDeliveries];
  const requests: Array<{url: URL; method: string; body: string}> = [];
  const preferences = [
    {
      user_id: 'reporter',
      enabled: true,
      latitude: 12.9716,
      longitude: 77.5946,
      location_updated_at: '2026-12-04T11:59:00.000Z',
    },
    {
      user_id: 'nearby',
      enabled: true,
      latitude: 12.98,
      longitude: 77.6,
      location_updated_at: '2026-12-04T11:59:00.000Z',
    },
    {
      user_id: 'far',
      enabled: true,
      latitude: 13.1,
      longitude: 77.6,
      location_updated_at: '2026-12-04T11:59:00.000Z',
    },
    {
      user_id: 'disabled',
      enabled: false,
      latitude: 12.9716,
      longitude: 77.5946,
      location_updated_at: '2026-12-04T11:59:00.000Z',
    },
    {
      user_id: 'stale',
      enabled: true,
      latitude: 12.9716,
      longitude: 77.5946,
      location_updated_at: '2026-12-04T10:00:00.000Z',
    },
  ];
  const devices = [
    {id: 'device-near-1', user_id: 'nearby', fcm_token: 'mock-token-near-1', device_name: 'Phone'},
    {id: 'device-near-2', user_id: 'nearby', fcm_token: 'mock-token-near-2', device_name: 'Tablet'},
    {id: 'device-far', user_id: 'far', fcm_token: 'mock-token-far', device_name: 'Desktop'},
    {id: 'device-disabled', user_id: 'disabled', fcm_token: 'mock-token-disabled', device_name: 'Phone'},
    {id: 'device-stale', user_id: 'stale', fcm_token: 'mock-token-stale', device_name: 'Phone'},
  ];
  const client = createClient('https://mock.supabase.co', 'test-service-key', {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method || 'GET';
        const body = typeof init?.body === 'string' ? init.body : '';
        requests.push({url, method, body});

        if (url.pathname.endsWith('/community_sos_preferences')) {
          return new Response(JSON.stringify(preferences.filter((item) => item.enabled)), {
            status: 200,
            headers: {'Content-Type': 'application/json'},
          });
        }
        if (url.pathname.endsWith('/push_devices')) {
          const userFilter = url.searchParams.get('user_id') || '';
          if (method === 'PATCH') {
            return new Response(null, {status: 204});
          }
          return new Response(
            JSON.stringify(
              devices.filter(
                (device) =>
                  userFilter.includes(device.user_id) &&
                  device.user_id !== 'far' &&
                  device.user_id !== 'disabled' &&
                  device.user_id !== 'stale',
              ),
            ),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        if (url.pathname.endsWith('/sos_push_notification_deliveries')) {
          if (method === 'GET') {
            const alertId = url.searchParams.get('alert_id') || '';
            const deviceId = url.searchParams.get('device_id') || '';
            const found = deliveries.filter(
              (delivery) =>
                alertId.includes(delivery.alert_id) &&
                deviceId.includes(delivery.device_id),
            );
            return new Response(JSON.stringify(found), {
              status: 200,
              headers: {'Content-Type': 'application/json'},
            });
          }
          if (method === 'POST') {
            const row = JSON.parse(body) as Record<string, string>;
            const duplicate = deliveries.some(
              (delivery) =>
                delivery.alert_id === row.alert_id &&
                delivery.device_id === row.device_id,
            );
            if (duplicate) {
              return new Response(
                JSON.stringify({code: '23505', message: 'duplicate delivery'}),
                {status: 409, headers: {'Content-Type': 'application/json'}},
              );
            }
            deliveries.push(row);
            return new Response(JSON.stringify({id: `delivery-${row.device_id}`}), {
              status: 201,
              headers: {'Content-Type': 'application/json'},
            });
          }
          if (method === 'PATCH') {
            return new Response(null, {status: 204});
          }
        }
        throw new Error(`Unexpected mock request: ${method} ${url.pathname}`);
      },
    },
  });
  return {client, deliveries, requests};
}

test('community pushes target fresh opted-in nearby devices with privacy-safe payloads', async () => {
  const {client, deliveries, requests} = createMockClient();
  const sentMessages: unknown[] = [];
  const results = await sendNearbyCommunitySosPushNotifications(
    client,
    'reporter',
    alert,
    5,
    30,
    async (message) => {
      sentMessages.push(message);
      return 'mock-fcm-message-id';
    },
    now,
  );

  assert.equal(results.length, 2);
  assert.deepEqual(results.map((result) => result.status), ['sent', 'sent']);
  assert.equal(sentMessages.length, 2);
  assert.deepEqual(
    sentMessages.map((message) =>
      'token' in (message as object)
        ? (message as {token: string}).token
        : '',
    ),
    ['mock-token-near-1', 'mock-token-near-2'],
  );
  assert.equal(deliveries.length, 2);
  assert.equal(
    requests.some(
      ({url, method}) =>
        method === 'POST' &&
        url.pathname.endsWith('/sos_push_notification_deliveries'),
    ),
    true,
  );
  const payloads = sentMessages.map((message) => {
    assert.ok(message && typeof message === 'object' && 'data' in message);
    return message.data as Record<string, string>;
  });
  for (const payload of payloads) {
    assert.equal(payload.alertId, alert.id);
    assert.equal(payload.senderId, 'reporter');
    assert.equal(payload.latitude, String(alert.latitude));
    assert.equal(payload.longitude, String(alert.longitude));
    assert.equal(payload.emergencyType, alert.emergency_type);
    assert.equal(payload.timestamp, alert.created_at);
    assert.equal(payload.notificationKind, 'community');
    assert.equal(payload.title, 'COMMUNITY SOS ALERT');
    assert.match(payload.body, /Medical Emergency emergency SOS was reported/);
    assert.ok(payload.approximateDistance);
    assert.match(payload.actionUrl, /tab=community-sos/);
    assert.equal('details' in payload, false);
    assert.equal('phone' in payload, false);
  }
  assert.equal(JSON.stringify(results).includes('mock-token'), false);
});

test('expired FCM tokens are disabled for both community and family push', async () => {
  const {client, requests} = createMockClient();
  const results = await sendNearbyCommunitySosPushNotifications(
    client,
    'reporter',
    alert,
    5,
    30,
    async () => {
      throw new Error('registration-token-not-registered');
    },
    now,
  );

  assert.deepEqual(results.map((result) => result.status), ['failed', 'failed']);
  const disableRequests = requests.filter(
    ({url, method}) =>
      method === 'PATCH' && url.pathname.endsWith('/push_devices'),
  );
  assert.equal(disableRequests.length, 2);
  for (const request of disableRequests) {
    assert.equal(JSON.parse(request.body).enabled, false);
    assert.equal(JSON.parse(request.body).community_enabled, false);
  }
});

test('community delivery skips a device already notified through family SOS', async () => {
  const {client} = createMockClient([
    {
      alert_id: alert.id,
      device_id: 'device-near-1',
      notification_type: 'family',
      status: 'sent',
    },
  ]);
  const sentTokens: string[] = [];
  const results = await sendNearbyCommunitySosPushNotifications(
    client,
    'reporter',
    alert,
    5,
    30,
    async (message) => {
      if ('token' in message && typeof message.token === 'string') {
        sentTokens.push(message.token);
      }
      return 'mock-fcm-message-id';
    },
    now,
  );

  assert.deepEqual(sentTokens, ['mock-token-near-2']);
  assert.equal(results.filter((result) => result.status === 'duplicate').length, 1);
  assert.equal(results.filter((result) => result.status === 'sent').length, 1);
});

test('repeated community dispatch does not deliver a second notification to a device', async () => {
  const {client} = createMockClient();
  let sendCount = 0;
  const send = async () => {
    sendCount += 1;
    return 'mock-fcm-message-id';
  };
  await sendNearbyCommunitySosPushNotifications(
    client,
    'reporter',
    alert,
    5,
    30,
    send,
    now,
  );
  await sendNearbyCommunitySosPushNotifications(
    client,
    'reporter',
    alert,
    5,
    30,
    send,
    now,
  );
  assert.equal(sendCount, 2);
});

test('missing Firebase configuration reports failures without blocking the recorded alert', async () => {
  const {client} = createMockClient();
  let recorded = false;
  const outcome = await recordAlertThenDispatchPush(
    async () => {
      recorded = true;
      return alert;
    },
    (savedAlert) =>
      sendNearbyCommunitySosPushNotifications(
        client,
        'reporter',
        savedAlert,
        5,
        30,
        undefined,
        now,
        () => null,
      ),
  );

  assert.equal(recorded, true);
  assert.equal(outcome.alert.id, alert.id);
  assert.equal(outcome.deliveries.length, 2);
  assert.deepEqual(
    outcome.deliveries.map((delivery) => delivery.status),
    ['failed', 'failed'],
  );
});
