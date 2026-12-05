import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {sendSosPushNotifications} from './push.ts';

test('SOS push dispatch sends only to accepted family devices and records success', async () => {
  const requests: Array<{url: URL; method: string; body: string}> = [];
  const client = createClient('https://mock.supabase.co', 'test-service-key', {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method || 'GET';
        const body = typeof init?.body === 'string' ? init.body : '';
        requests.push({url, method, body});
        if (url.pathname.endsWith('/family_link_requests')) {
          return new Response(
            JSON.stringify([
              {inviter_id: 'sender-id', invitee_id: 'family-id', status: 'accepted'},
              {inviter_id: 'sender-id', invitee_id: 'pending-id', status: 'pending'},
            ]),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        if (url.pathname.endsWith('/push_devices')) {
          return new Response(
            JSON.stringify([
              {
                id: 'device-id',
                user_id: 'family-id',
                fcm_token: 'mock-device-token',
                device_name: 'Family phone',
              },
            ]),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        if (url.pathname.endsWith('/profiles')) {
          return new Response(
            JSON.stringify([{id: 'family-id', full_name: 'Family Member'}]),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        if (url.pathname.endsWith('/sos_push_notification_deliveries')) {
          return new Response(null, {status: method === 'POST' ? 201 : 204});
        }
        throw new Error(`Unexpected mocked Supabase request: ${method} ${url.pathname}`);
      },
    },
  });
  const sentTokens: string[] = [];
  const sentMessages: Array<{data: Record<string, string>}> = [];
  const results = await sendSosPushNotifications(
    client,
    'sender-id',
    {
      id: 'alert-id',
      emergency_type: 'Medical',
      emergency_details: 'Needs assistance',
      latitude: null,
      longitude: null,
      created_at: '2026-12-03T00:00:00.000Z',
    },
    'SOS Sender',
    async (message) => {
      if ('token' in message && typeof message.token === 'string') {
        sentTokens.push(message.token);
      }
      if ('data' in message) {
        sentMessages.push(message as {data: Record<string, string>});
      }
      return 'mock-message-id';
    },
  );

  assert.deepEqual(sentTokens, ['mock-device-token']);
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'sent');
  assert.equal(results[0].recipientUserId, 'family-id');
  assert.equal(results[0].recipientName, 'Family Member');
  assert.equal(results[0].deviceId, 'device-id');
  assert.equal(sentMessages[0].data.notificationKind, 'family');
  assert.equal(sentMessages[0].data.title, 'FAMILY SOS ALERT');
  assert.match(sentMessages[0].data.body, /SOS Sender needs help: Medical/);
  assert.match(sentMessages[0].data.actionUrl, /tab=sos&alertId=alert-id/);
  assert.equal(
    requests.some(
      ({url}) =>
        url.pathname.endsWith('/push_devices') &&
        url.searchParams.get('user_id') === 'in.(family-id)',
    ),
    true,
  );
  const deliveryWrite = requests.find(
    ({url, method}) =>
      url.pathname.endsWith('/sos_push_notification_deliveries') &&
      method === 'POST',
  );
  assert.ok(deliveryWrite);
  assert.match(deliveryWrite.body, /"recipient_user_id":"family-id"/);
  assert.equal(JSON.stringify(results).includes('mock-device-token'), false);
});
