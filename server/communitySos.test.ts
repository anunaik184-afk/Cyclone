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
      const alertId = url.searchParams.get('id')?.replace('eq.', '');
      const rows = alertId
        ? [{id: alertId, user_id: 'reporter-id'}]
        : [];
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }

    if (url.pathname.endsWith('/push_devices')) {
      if (method === 'GET') {
        const tokenFilter = url.searchParams.get('fcm_token')?.replace('eq.', '');
        const rows = database.devices.filter(
          (device) => !tokenFilter || device.fcm_token === tokenFilter,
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
    method: 'POST',
    headers: {authorization: `Bearer ${token}`},
    body,
    query: {},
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
