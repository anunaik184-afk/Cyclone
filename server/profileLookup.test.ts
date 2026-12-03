import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {loadFamilyProfileNames, loadUserName} from './profileLookup.ts';

function createMockClient(
  status: number,
  body: unknown,
  requests: string[],
) {
  return createClient('https://mock.supabase.co', 'test-anon-key', {
    global: {
      fetch: async (input) => {
        requests.push(String(input));
        return new Response(JSON.stringify(body), {
          status,
          headers: {'Content-Type': 'application/json'},
        });
      },
    },
  });
}

test('profile permission failures are surfaced and sender lookup remains user-scoped', async () => {
  const requests: string[] = [];
  const client = createMockClient(
    403,
    {code: '42501', message: 'permission denied for table profiles'},
    requests,
  );
  await assert.rejects(
    loadUserName(client, 'sender-id', {email: 'sender@example.test'}),
    /Could not load user profile: permission denied for table profiles/,
  );
  const profileUrl = new URL(requests[0]);
  assert.equal(profileUrl.pathname, '/rest/v1/profiles');
  assert.equal(profileUrl.searchParams.get('id'), 'eq.sender-id');
});

test('family profile lookup is limited to accepted-recipient IDs', async () => {
  const requests: string[] = [];
  const client = createMockClient(
    200,
    [{id: 'family-id', full_name: 'Family Member'}],
    requests,
  );
  const names = await loadFamilyProfileNames(client, ['family-id']);
  const profileUrl = new URL(requests[0]);
  assert.equal(profileUrl.searchParams.get('id'), 'in.(family-id)');
  assert.equal(names.get('family-id'), 'Family Member');
  assert.deepEqual(await loadFamilyProfileNames(client, []), new Map());
});

test('service-role profile grant does not add a public RLS policy', () => {
  const migration = readFileSync(
    new URL(
      '../supabase/migrations/20261203160000_service_role_profile_select.sql',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(migration, /grant select on table public\.profiles to service_role/i);
  assert.doesNotMatch(migration, /create policy/i);

  const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  assert.match(schema, /id uuid primary key references auth\.users\(id\)/i);
  assert.match(schema, /using \(auth\.uid\(\) = id\)/i);
});
