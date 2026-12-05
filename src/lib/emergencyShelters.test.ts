import assert from 'node:assert/strict';
import test from 'node:test';
import {fetchNearbyEmergencyShelters} from './emergencyShelters.ts';

function apiResponse(
  body: unknown,
  options: {status?: number; contentType?: string} = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    headers: {'Content-Type': options.contentType ?? 'application/json'},
  });
}

function mappedShelter(
  id: string,
  lat: number,
  lng: number,
  distanceKm: number,
) {
  return {
    id,
    name: `Mapped shelter ${id}`,
    address: 'Puttur',
    phone: null,
    lat,
    lng,
    distanceKm,
    categories: ['emergency_shelter'],
    source: 'openstreetmap',
    shelterKind: 'Emergency shelter',
    operator: null,
  };
}

test('posts the current GPS coordinates and selected radius to the server API', async (context) => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestBody = '';
  globalThis.fetch = (async (input, init) => {
    requestUrl = String(input);
    requestBody = String(init?.body);
    return apiResponse({shelters: []});
  }) as typeof fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const shelters = await fetchNearbyEmergencyShelters(
    {lat: 12.8594, lng: 75.2017},
    5,
  );

  assert.equal(requestUrl, '/api/emergency-shelters');
  assert.deepEqual(JSON.parse(requestBody), {
    latitude: 12.8594,
    longitude: 75.2017,
    radiusKm: 5,
  });
  assert.deepEqual(shelters, []);
});

test('accepts valid shelters and recalculates distance from the user location', async (context) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    apiResponse({
      shelters: [
        mappedShelter('osm-node-2', 12.77, 75.2, 99),
        mappedShelter('osm-node-1', 12.76, 75.2, 99),
      ],
    })) as typeof fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const shelters = await fetchNearbyEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
  );

  assert.deepEqual(
    shelters.map((shelter) => shelter.id),
    ['osm-node-1', 'osm-node-2'],
  );
  assert.ok(shelters[0].distanceKm < shelters[1].distanceKm);
});

test('reports server-side rate limit, timeout, and unavailable errors distinctly', async (context) => {
  const originalFetch = globalThis.fetch;
  const cases = [
    {status: 429, code: 'RATE_LIMITED', message: /rate-limited/},
    {
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
      message: /The emergency shelter search timed out/,
    },
    {
      status: 503,
      code: 'UPSTREAM_UNAVAILABLE',
      message: /temporarily unavailable/,
    },
  ];
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  for (const [index, errorCase] of cases.entries()) {
    globalThis.fetch = (async () =>
      apiResponse(
        {code: errorCase.code, error: errorCase.message.source},
        {status: errorCase.status},
      )) as typeof fetch;
    await assert.rejects(
      () =>
        fetchNearbyEmergencyShelters(
          {lat: 40 + index, lng: 75},
          5,
        ),
      errorCase.message,
    );
  }
});

test('rejects non-JSON and malformed successful API responses', async (context) => {
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = (async () =>
    new Response('<html>Unavailable</html>', {
      headers: {'Content-Type': 'text/html'},
    })) as typeof fetch;
  await assert.rejects(
    () => fetchNearbyEmergencyShelters({lat: 50, lng: 75}, 5),
    /invalid response/,
  );

  globalThis.fetch = (async () =>
    apiResponse({places: []})) as typeof fetch;
  await assert.rejects(
    () => fetchNearbyEmergencyShelters({lat: 51, lng: 75}, 5),
    /malformed shelter data/,
  );
});

test('deduplicates concurrent searches without coupling caller cancellation', async (context) => {
  const originalFetch = globalThis.fetch;
  let resolveResponse: ((response: Response) => void) | undefined;
  let requestSignal: AbortSignal | undefined;
  let calls = 0;
  globalThis.fetch = (async (_input, init) => {
    calls += 1;
    requestSignal = init?.signal as AbortSignal;
    return new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });
  }) as typeof fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });

  const controller = new AbortController();
  const firstSearch = fetchNearbyEmergencyShelters(
    {lat: 37.5, lng: 127},
    20,
    controller.signal,
  );
  const secondSearch = fetchNearbyEmergencyShelters(
    {lat: 37.5, lng: 127},
    20,
  );
  controller.abort();

  await assert.rejects(firstSearch);
  assert.equal(calls, 1);
  assert.equal(requestSignal?.aborted, false);

  resolveResponse?.(apiResponse({shelters: []}));
  assert.deepEqual(await secondSearch, []);
});
