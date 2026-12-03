import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {fetchCommunityDisasterReports} from './communityDisasterReports.ts';

function createMockClient(
  reporterNameError: string | null = null,
  requests: Array<{url: URL; method: string}> = [],
) {
  return createClient('https://mock.supabase.co', 'test-anon-key', {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method || 'GET';
        requests.push({url, method});
        if (url.pathname.endsWith('/disaster_reports')) {
          return new Response(
            JSON.stringify([
              {
                id: 'report-a',
                user_id: 'user-a',
                disaster_category: 'Flood',
                locality: 'Ward 14',
                description: 'Flood water is rising.',
                latitude: 12.97,
                longitude: 77.59,
                incident_photo_url: '',
                incident_photo_path: '',
                status: 'SUBMITTED',
                created_at: '2026-12-03T10:00:00.000Z',
                updated_at: '2026-12-03T10:00:00.000Z',
              },
            ]),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        if (url.pathname.endsWith('/rpc/get_disaster_reporter_names')) {
          return reporterNameError
            ? new Response(
                JSON.stringify({code: 'PGRST202', message: reporterNameError}),
                {status: 404, headers: {'Content-Type': 'application/json'}},
              )
            : new Response(
                JSON.stringify([
                  {user_id: 'user-a', full_name: 'Flood Reporter'},
                ]),
                {status: 200, headers: {'Content-Type': 'application/json'}},
              );
        }
        throw new Error(`Unexpected mocked request: ${method} ${url.pathname}`);
      },
    },
  });
}

test('community query fetches every authenticated-visible report and only reporter names', async () => {
  const requests: Array<{url: URL; method: string}> = [];
  const client = createMockClient(null, requests);
  const result = await fetchCommunityDisasterReports(client);

  const reportQuery = requests.find(({url}) =>
    url.pathname.endsWith('/disaster_reports'),
  );
  assert.ok(reportQuery);
  assert.equal(reportQuery.url.searchParams.has('user_id'), false);
  assert.equal(result.reports[0].reporter_name, 'Flood Reporter');
  assert.equal('email' in result.reports[0], false);
  assert.equal('phone' in result.reports[0], false);
  assert.equal(result.reporterNamesError, null);
});

test('report feed remains available when display-name lookup fails', async () => {
  const result = await fetchCommunityDisasterReports(
    createMockClient('Reporter lookup is temporarily unavailable.'),
  );
  assert.equal(result.reports.length, 1);
  assert.equal(result.reports[0].reporter_name, null);
  assert.equal(
    result.reporterNamesError,
    'Reporter lookup is temporarily unavailable.',
  );
});

test('community report migration keeps RLS and owner-only writes while enabling authenticated Realtime', () => {
  const migration = readFileSync(
    new URL(
      '../../supabase/migrations/20261203170000_community_disaster_reports.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const schema = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');

  assert.match(migration, /alter table public\.disaster_reports enable row level security/i);
  assert.match(
    migration,
    /for select\s+to authenticated\s+using \(true\)/i,
  );
  assert.match(migration, /grant select, insert on table public\.disaster_reports to authenticated/i);
  assert.match(migration, /alter publication supabase_realtime add table public\.disaster_reports/i);
  assert.match(
    migration,
    /for insert\s+to authenticated\s+with check \(auth\.uid\(\) = user_id\)/i,
  );
  assert.match(
    migration,
    /for update\s+to authenticated\s+using \(auth\.uid\(\) = user_id\)\s+with check \(auth\.uid\(\) = user_id\)/i,
  );
  assert.match(
    migration,
    /for delete\s+to authenticated\s+using \(auth\.uid\(\) = user_id\)/i,
  );
  assert.match(
    migration,
    /for select\s+to authenticated\s+using\s*\(\s*bucket_id = 'disaster-reports'/i,
  );
  assert.doesNotMatch(migration, /drop table|delete from public\.disaster_reports/i);
  assert.match(schema, /id uuid primary key default gen_random_uuid\(\)/i);
  assert.match(
    migration,
    /returns table \(user_id uuid, full_name text\)[\s\S]*security definer/i,
  );
  assert.doesNotMatch(migration, /returns table[^;]*(email|phone)/i);
});
