import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Request, Response} from 'express';
import {handleCommunitySosRequest} from './communitySos.ts';

interface MockDatabase {
  alerts: Array<Record<string, unknown>>;
  responses: Array<Record<string, unknown>>;
  devices: Array<Record<string, unknown>>;
  preferences: Array<Record<string, unknown>>;
  failDeviceInsert: boolean;
}

class MockApiResponse {
  statusCode = 200;
  headersSent = false;
  body: unknown;
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  setHeader() {
    return this;
  }
  json(body: unknown) {
    this.body = body;
    this.headersSent = true;
    return this;
  }
}

async function withMockRequest(
  token: string,
  body: Record<string, unknown>,
  database: MockDatabase,
  method = 'POST',
  query: Record<string, string> = {},
) {
  const originalFetch = globalThis.fetch;
  const previousEnvironment = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  process.env.SUPABASE_URL = 'https://mock.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method || 'GET';
    const requestBody =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};

    if (url.pathname === '/auth/v1/user') {
      const userId = token === 'reporter-token' ? 'reporter-id' : 'helper-id';
      return new Response(
        JSON.stringify({id: userId, user_metadata: {full_name: userId}}),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }

    if (url.pathname.endsWith('/community_sos_alerts')) {
      if (method === 'GET') {
        const alertId = url.searchParams.get('alert_id')?.replace('eq.', '');
        const rows = database.alerts.filter(
          (alert) => !alertId || alert.alert_id === alertId,
        );
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
    }

    if (url.pathname.endsWith('/community_sos_responses')) {
      if (method === 'GET') {
        const alertId = url.searchParams.get('alert_id')?.replace('eq.', '');
        const helperId = url.searchParams
          .get('helper_user_id')
          ?.replace('eq.', '');
        const rows = database.responses.filter(
          (response) =>
            (!alertId || response.alert_id === alertId) &&
            (!helperId || response.helper_user_id === helperId),
        );
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (method === 'POST') {
        const existing = database.responses.find(
          (response) =>
            response.alert_id === requestBody.alert_id &&
            response.helper_user_id === requestBody.helper_user_id,
        );
        if (existing) Object.assign(existing, requestBody);
        else database.responses.push(requestBody);
        return new Response(JSON.stringify({}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (method === 'PATCH') {
        const alertId = url.searchParams.get('alert_id')?.replace('eq.', '');
        const helperId = url.searchParams
          .get('helper_user_id')
          ?.replace('eq.', '');
        const response = database.responses.find(
          (row) =>
            row.alert_id === alertId &&
            row.helper_user_id === helperId &&
            row.status === 'offered',
        );
        if (response) Object.assign(response, requestBody);
        return new Response(JSON.stringify(response ? [response] : []), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
    }

    if (url.pathname.endsWith('/sos_alerts') && method === 'GET') {
      const idFilter = url.searchParams.get('id') || '';
      const alertId = idFilter.startsWith('eq.')
        ? idFilter.slice(3)
        : idFilter.startsWith('in.')
          ? idFilter.slice(4).replace(/[()"]/g, '').split(',')
          : null;
      const ids = Array.isArray(alertId) ? alertId : alertId ? [alertId] : [];
      const rows = ids.includes(
        '00000000-0000-4000-8000-000000000001',
      )
        ? [
            {
              id: '00000000-0000-4000-8000-000000000001',
              user_id: 'reporter-id',
              latitude: 12.9716,
              longitude: 77.5946,
              emergency_details: '',
            },
          ]
        : [];
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }

    if (url.pathname.endsWith('/profiles') && method === 'GET') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }

    if (url.pathname.endsWith('/push_devices')) {
      if (method === 'GET') {
        const tokenFilter = url.searchParams.get('fcm_token')?.replace('eq.', '');
        const userFilter = url.searchParams.get('user_id')?.replace('eq.', '');
        const rows = database.devices.filter(
          (device) =>
            (!tokenFilter || device.fcm_token === tokenFilter) &&
            (!userFilter || device.user_id === userFilter),
        );
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (method === 'POST') {
        if (database.failDeviceInsert) {
          return new Response(
            JSON.stringify({message: 'mock device registration denied'}),
            {status: 500, headers: {'Content-Type': 'application/json'}},
          );
        }
        database.devices.push(requestBody);
        return new Response(JSON.stringify({}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }
      if (method === 'PATCH') {
        const userId = url.searchParams.get('user_id')?.replace('eq.', '');
        const deviceId = url.searchParams.get('id')?.replace('eq.', '');
        for (const device of database.devices) {
          if (
            (!userId || device.user_id === userId) &&
            (!deviceId || device.id === deviceId)
          ) {
            Object.assign(device, requestBody);
          }
        }
        return new Response(null, {status: 204});
      }
    }

    if (url.pathname.endsWith('/community_sos_preferences')) {
      if (method === 'GET') {
        const userId = url.searchParams
          .get('user_id')
          ?.replace('eq.', '');
        return new Response(
          JSON.stringify(
            database.preferences.filter(
              (preference) => !userId || preference.user_id === userId,
            ),
          ),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      if (method === 'POST') {
        const index = database.preferences.findIndex(
          (preference) => preference.user_id === requestBody.user_id,
        );
        if (index >= 0) database.preferences[index] = requestBody;
        else database.preferences.push(requestBody);
        return new Response(JSON.stringify({}), {
          status: 201,
          headers: {'Content-Type': 'application/json'},
        });
      }
    }

    throw new Error(`Unexpected mock request: ${method} ${url.pathname}`);
  };

  const req = {
    method,
    headers: {authorization: `Bearer ${token}`},
    body,
    query,
  } as unknown as Request;
  const res = new MockApiResponse();
  try {
    await handleCommunitySosRequest(req, res as unknown as Response);
    return {statusCode: res.statusCode, body: res.body};
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test('notification settings report device status without exposing device tokens', async () => {
  const database = makeDatabase();
  database.devices.push(
    {
      user_id: 'helper-id',
      fcm_token: 'private-fcm-registration-token-one',
      device_name: 'Phone',
      community_enabled: true,
      last_seen_at: '2026-12-04T11:59:00.000Z',
    },
    {
      user_id: 'helper-id',
      fcm_token: 'private-fcm-registration-token-two',
      device_name: 'Tablet',
      community_enabled: false,
      last_seen_at: '2026-12-04T11:58:00.000Z',
    },
  );
  const result = await withMockRequest(
    'helper-token',
    {},
    database,
    'GET',
    {view: 'settings'},
  );

  assert.equal(result.statusCode, 200);
  const settings = result.body as {
    devices: Array<{
      deviceName: string;
      communityEnabled: boolean;
      lastSeenAt: string;
    }>;
  };
  assert.deepEqual(settings.devices, [
    {
      deviceName: 'Phone',
      communityEnabled: true,
      lastSeenAt: '2026-12-04T11:59:00.000Z',
    },
    {
      deviceName: 'Tablet',
      communityEnabled: false,
      lastSeenAt: '2026-12-04T11:58:00.000Z',
    },
  ]);
  assert.equal(JSON.stringify(result.body).includes('private-fcm'), false);
});

test('only the reporter or a fresh opted-in user within range receives exact alert coordinates', async () => {
  const alertId = '00000000-0000-4000-8000-000000000001';
  const nearDatabase = makeDatabase();
  nearDatabase.preferences.push({
    user_id: 'helper-id',
    enabled: true,
    latitude: 12.9716,
    longitude: 77.5946,
    location_updated_at: new Date().toISOString(),
  });
  const nearResult = await withMockRequest(
    'helper-token',
    {},
    nearDatabase,
    'GET',
    {view: 'details', alertId},
  );
  const nearAlert = (nearResult.body as {alerts: Array<Record<string, unknown>>})
    .alerts[0];
  assert.equal(nearAlert.latitude, 12.9716);
  assert.equal(nearAlert.longitude, 77.5946);

  const farDatabase = makeDatabase();
  farDatabase.preferences.push({
    user_id: 'helper-id',
    enabled: true,
    latitude: 13.1,
    longitude: 77.5946,
    location_updated_at: new Date().toISOString(),
  });
  const farResult = await withMockRequest(
    'helper-token',
    {},
    farDatabase,
    'GET',
    {view: 'details', alertId},
  );
  const farAlert = (farResult.body as {alerts: Array<Record<string, unknown>>})
    .alerts[0];
  assert.equal(farAlert.latitude, null);
  assert.equal(farAlert.longitude, null);

  const reporterResult = await withMockRequest(
    'reporter-token',
    {},
    makeDatabase(),
    'GET',
    {view: 'details', alertId},
  );
  const reporterAlert = (
    reporterResult.body as {alerts: Array<Record<string, unknown>>}
  ).alerts[0];
  assert.equal(reporterAlert.latitude, 12.9716);
  assert.equal(reporterAlert.longitude, 77.5946);
});

function makeDatabase(failDeviceInsert = false): MockDatabase {
  return {
    alerts: [
      {
        alert_id: '00000000-0000-4000-8000-000000000001',
        emergency_type: 'Medical Emergency',
        share_details: false,
        status: 'ACTIVE',
        helper_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    responses: [],
    devices: [],
    preferences: [],
    failDeviceInsert,
  };
}

test('authenticated device registration stores the verified owner and keeps family push disabled', async () => {
  const database = makeDatabase();
  const result = await withMockRequest(
    'helper-token',
    {
      action: 'enable-notifications',
      userId: 'attacker-id',
      fcmToken: 'mock-fcm-token-long-enough-for-registration',
      deviceName: 'Test browser',
      latitude: 12.9716,
      longitude: 77.5946,
      locationUpdatedAt: new Date().toISOString(),
    },
    database,
  );

  assert.equal(result.statusCode, 200);
  assert.equal(database.devices.length, 1);
  assert.equal(database.devices[0].user_id, 'helper-id');
  assert.equal(database.devices[0].enabled, false);
  assert.equal(database.devices[0].community_enabled, true);
  assert.equal(database.preferences[0].user_id, 'helper-id');
  assert.equal('latitude' in (result.body as Record<string, unknown>), false);
});

test('community opt-out deactivates every community device without disabling family push', async () => {
  const database = makeDatabase();
  database.preferences.push({
    user_id: 'helper-id',
    enabled: true,
    latitude: 12.9716,
    longitude: 77.5946,
    location_updated_at: new Date().toISOString(),
  });
  database.devices.push(
    {
      user_id: 'helper-id',
      fcm_token: 'mock-device-one-token-that-is-long-enough',
      enabled: true,
      community_enabled: true,
    },
    {
      user_id: 'helper-id',
      fcm_token: 'mock-device-two-token-that-is-long-enough',
      enabled: false,
      community_enabled: true,
    },
  );
  const result = await withMockRequest(
    'helper-token',
    {action: 'disable-notifications'},
    database,
  );

  assert.equal(result.statusCode, 200);
  assert.equal(database.preferences[0].enabled, false);
  assert.equal(database.preferences[0].latitude, null);
  assert.ok(database.devices.every((device) => device.community_enabled === false));
  assert.deepEqual(
    database.devices.map((device) => device.enabled),
    [true, false],
  );
});

test('community device registration failures are surfaced and do not enable preferences', async () => {
  const database = makeDatabase(true);
  const result = await withMockRequest(
    'helper-token',
    {
      action: 'enable-notifications',
      fcmToken: 'mock-fcm-token-long-enough-for-registration',
      latitude: 12.9716,
      longitude: 77.5946,
      locationUpdatedAt: new Date().toISOString(),
    },
    database,
  );

  assert.equal(result.statusCode, 500);
  assert.match(
    (result.body as {error: string}).error,
    /Could not register community push device/,
  );
  assert.equal(database.preferences.length, 0);
});

test('offering help is idempotent and repeated offers create one response row', async () => {
  const database = makeDatabase();
  const body = {
    action: 'offer-help',
    alertId: '00000000-0000-4000-8000-000000000001',
  };
  const first = await withMockRequest('helper-token', body, database);
  const second = await withMockRequest('helper-token', body, database);

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(database.responses.length, 1);
  assert.equal(database.responses[0].helper_user_id, 'helper-id');
  assert.equal(database.responses[0].status, 'offered');
});

test('only the authenticated SOS reporter can cancel an alert', async () => {
  const database = makeDatabase();
  const body = {
    action: 'cancel-alert',
    alertId: '00000000-0000-4000-8000-000000000001',
  };
  const result = await withMockRequest('helper-token', body, database);

  assert.equal(result.statusCode, 403);
  assert.match((result.body as {error: string}).error, /Only the SOS reporter/);
});

test('reporters cannot offer help on their own SOS alert', async () => {
  const database = makeDatabase();
  const result = await withMockRequest(
    'reporter-token',
    {
      action: 'offer-help',
      alertId: '00000000-0000-4000-8000-000000000001',
    },
    database,
  );

  assert.equal(result.statusCode, 403);
  assert.match((result.body as {error: string}).error, /own SOS alert/);
  assert.equal(database.responses.length, 0);
});

test('community SOS migration keeps exact alert coordinates and owner IDs out of the public projection', () => {
  const migration = readFileSync(
    new URL(
      '../supabase/migrations/20261204180000_community_sos_alerts.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const publicProjection =
    migration.match(
      /create table if not exists public\.community_sos_alerts \([\s\S]*?\n\);/,
    )?.[0] ?? '';

  assert.ok(publicProjection);
  assert.equal(/latitude|longitude|reporter_user_id|phone|email/i.test(publicProjection), false);
  assert.match(
    migration,
    /revoke all on public\.community_sos_preferences from public, anon, authenticated/i,
  );
  assert.match(
    migration,
    /or public\.is_community_sos_reporter\(community_sos_responses\.alert_id\)/i,
  );
  assert.match(migration, /unique \(alert_id, helper_user_id\)/i);
  assert.match(migration, /alter publication supabase_realtime add table/i);
});
