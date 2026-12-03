import assert from 'node:assert/strict';
import test from 'node:test';
import {createClient} from '@supabase/supabase-js';
import {createAlert} from './sos.ts';
import {normalizeIndianPhone} from './sosUtils.ts';

test('normalizes Indian national phone formats to +91', () => {
  assert.equal(normalizeIndianPhone('9876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('09876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('91 98765 43210'), '+919876543210');
  assert.equal(normalizeIndianPhone('+91 (987) 654-3210'), '+919876543210');
});

test('preserves valid international E.164 numbers and rejects invalid numbers', () => {
  assert.equal(normalizeIndianPhone('+14155552671'), '+14155552671');
  assert.throws(() => normalizeIndianPhone('12345'), /valid Indian or E.164/);
});

test('records an SOS through Supabase even when location is unavailable', async () => {
  const alert = {
    id: 'alert-id',
    user_id: 'user-id',
    emergency_type: 'Flood Trapped',
    emergency_details: 'Water is entering the room.',
    latitude: null,
    longitude: null,
    location: 'Location unavailable',
    location_source: 'unavailable',
    location_updated_at: null,
    created_at: '2026-12-03T12:00:00.000Z',
  };
  let requestUrl = '';
  let requestBody = '';
  const client = createClient('https://mock.supabase.co', 'mock-key', {
    global: {
      fetch: async (input, init) => {
        requestUrl = String(input);
        requestBody = String(init?.body);
        return new Response(JSON.stringify([alert]), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      },
    },
  });

  const result = await createAlert(client, 'user-id', {
    emergencyType: 'Flood Trapped',
    details: 'Water is entering the room.',
    latitude: null,
    longitude: null,
    locationSource: 'unavailable',
    locationUpdatedAt: null,
  });

  assert.equal(result.id, 'alert-id');
  assert.match(requestUrl, /\/rpc\/create_sos_alert_with_cooldown$/);
  assert.deepEqual(JSON.parse(requestBody), {
    p_user_id: 'user-id',
    p_emergency_type: 'Flood Trapped',
    p_emergency_details: 'Water is entering the room.',
    p_latitude: null,
    p_longitude: null,
    p_location: 'Location unavailable',
    p_location_source: 'unavailable',
    p_location_updated_at: null,
  });
});

test('reports which server key configuration Supabase rejected', async () => {
  const client = createClient('https://mock.supabase.co', 'mock-key', {
    global: {
      fetch: async () =>
        new Response(JSON.stringify({message: 'Invalid API key'}), {
          status: 401,
          headers: {'Content-Type': 'application/json'},
        }),
    },
  });

  await assert.rejects(
    createAlert(client, 'user-id', {
      emergencyType: 'Flood Trapped',
      details: 'Water is entering the room.',
      latitude: null,
      longitude: null,
      locationSource: 'unavailable',
      locationUpdatedAt: null,
    }),
    /Verify SUPABASE_SERVICE_ROLE_KEY is valid for SUPABASE_URL/,
  );
});

