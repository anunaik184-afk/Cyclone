import assert from 'node:assert/strict';
import test from 'node:test';
import {
  searchEmergencyShelters,
  ShelterSearchError,
} from './emergencyShelters.ts';

function overpassResponse(
  elements: unknown[],
  options: {status?: number; contentType?: string} = {},
): Response {
  return new Response(JSON.stringify({elements}), {
    status: options.status ?? 200,
    headers: {'Content-Type': options.contentType ?? 'application/json'},
  });
}

function shelterElement() {
  return {
    type: 'node',
    id: 19,
    lat: 12.76,
    lon: 75.2,
    tags: {
      emergency: 'shelter',
      shelter_type: 'cyclone_shelter',
      name: 'Mapped cyclone shelter',
      'addr:place': 'Puttur',
    },
  };
}

test('queries Overpass with the requested Puttur coordinates, radius, and identifying headers', async () => {
  let requestUrl = '';
  let requestBody = '';
  let requestHeaders: Headers | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = String(init?.body);
    requestHeaders = new Headers(init?.headers);
    return overpassResponse([shelterElement()]);
  };

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
    {fetcher, wait: async () => {}},
  );

  assert.equal(
    requestUrl,
    'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  );
  assert.match(
    new URLSearchParams(requestBody).get('data') ?? '',
    /around:5000,12\.759400,75\.201700/,
  );
  const query = new URLSearchParams(requestBody).get('data') ?? '';
  assert.match(
    query,
    /\["emergency"~"\^\(shelter\|evacuation_centre\|evacuation_center\)\$"\]/,
  );
  assert.match(query, /\["amenity"="shelter"\]/);
  assert.match(query, /\["social_facility"="shelter"\]/);
  assert.match(query, /\["building"\]\["emergency"="shelter"\]/);
  assert.doesNotMatch(query, /assembly_point/);
  assert.match(query, /\[timeout:12\]/);
  assert.equal(requestHeaders?.get('accept'), 'application/json');
  assert.match(requestHeaders?.get('user-agent') ?? '', /^CycloneSafe\//);
  assert.equal(shelters.length, 1);
  assert.equal(shelters[0].shelterKind, 'Cyclone shelter');
  assert.equal(shelters[0].source, 'openstreetmap');
});

test('supports the 10 km radius and accepts an empty Overpass elements list', async () => {
  let requestBody = '';
  const fetcher: typeof fetch = async (_input, init) => {
    requestBody = String(init?.body);
    return overpassResponse([]);
  };

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    10,
    {fetcher, wait: async () => {}},
  );

  assert.match(
    new URLSearchParams(requestBody).get('data') ?? '',
    /around:10000,12\.759400,75\.201700/,
  );
  assert.deepEqual(shelters, []);
});

test('uses the selected 20 km radius rather than a fixed regional area', async () => {
  let requestBody = '';
  const fetcher: typeof fetch = async (_input, init) => {
    requestBody = String(init?.body);
    return overpassResponse([]);
  };

  await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    20,
    {fetcher, wait: async () => {}},
  );

  assert.match(
    new URLSearchParams(requestBody).get('data') ?? '',
    /around:20000,12\.759400,75\.201700/,
  );
});

test('does not classify an ordinary school as a shelter', async () => {
  const fetcher: typeof fetch = async () =>
    overpassResponse([
      {
        type: 'node',
        id: 20,
        lat: 12.76,
        lon: 75.2,
        tags: {amenity: 'school', name: 'Ordinary school'},
      },
    ]);

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
    {fetcher, wait: async () => {}},
  );

  assert.deepEqual(shelters, []);
});

test('does not classify an assembly point as a shelter', async () => {
  const fetcher: typeof fetch = async () =>
    overpassResponse([
      {
        type: 'node',
        id: 25,
        lat: 12.76,
        lon: 75.2,
        tags: {emergency: 'assembly_point', name: 'Evacuation assembly point'},
      },
    ]);

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
    {fetcher, wait: async () => {}},
  );

  assert.deepEqual(shelters, []);
});

test('accepts explicit shelter tags and ignores unverified building tags', async () => {
  const fetcher: typeof fetch = async () =>
    overpassResponse([
      {
        type: 'node',
        id: 31,
        lat: 12.76,
        lon: 75.2,
        tags: {amenity: 'shelter', name: 'Amenity-tagged shelter'},
      },
      {
        type: 'way',
        id: 32,
        center: {lat: 12.761, lon: 75.201},
        tags: {
          social_facility: 'shelter',
          name: 'Social-facility shelter',
        },
      },
      {
        type: 'way',
        id: 33,
        center: {lat: 12.762, lon: 75.202},
        tags: {building: 'yes', emergency: 'shelter', name: 'Verified shelter'},
      },
      {
        type: 'way',
        id: 34,
        center: {lat: 12.763, lon: 75.203},
        tags: {building: 'yes', name: 'Ordinary building'},
      },
    ]);

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
    {fetcher, wait: async () => {}},
  );

  assert.deepEqual(
    shelters.map((shelter) => shelter.name).sort(),
    [
      'Amenity-tagged shelter',
      'Social-facility shelter',
      'Verified shelter',
    ],
  );
});

test('tries the second Overpass endpoint after a temporary server failure', async () => {
  const endpoints: string[] = [];
  const backoffDelays: number[] = [];
  const fetcher: typeof fetch = async (input) => {
    endpoints.push(String(input));
    if (endpoints.length === 1) return new Response('', {status: 502});
    return overpassResponse([shelterElement()]);
  };

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    10,
    {
      fetcher,
      wait: async (delayMs) => {
        backoffDelays.push(delayMs);
      },
    },
  );

  assert.deepEqual(endpoints, [
    'https://maps.vk.com/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
  ]);
  assert.deepEqual(backoffDelays, [300]);
  assert.equal(shelters.length, 1);
});

test('reports temporary unavailability when every Overpass endpoint fails', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls += 1;
    return new Response('<html>Gateway error</html>', {
      status: 503,
      headers: {'Content-Type': 'text/html'},
    });
  };

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_UNAVAILABLE',
  );
  assert.equal(calls, 2);
});

test('classifies gateway timeout error pages separately from provider outages', async () => {
  const fetcher: typeof fetch = async () =>
    new Response('# 502 Gateway Timeout', {
      status: 502,
      headers: {'Content-Type': 'text/plain'},
    });

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_TIMEOUT',
  );
});

test('classifies the live Overpass capacity 502 as provider unavailability', async () => {
  const fetcher: typeof fetch = async () =>
    new Response(
      '# 502 Gateway Timeout This Overpass API server is currently at capacity. All query workers are busy and the request queue is full.',
      {
        status: 502,
        headers: {'Content-Type': 'text/plain'},
      },
    );

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_UNAVAILABLE',
  );
});

test('classifies HTTP 504 as a timeout instead of an invalid response', async () => {
  const fetcher: typeof fetch = async () =>
    new Response('upstream timed out', {
      status: 504,
      headers: {'Content-Type': 'text/plain'},
    });

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_TIMEOUT',
  );
});

test('limits temporary-failure retries to one alternate endpoint', async () => {
  const endpoints: string[] = [];
  const backoffDelays: number[] = [];
  const fetcher: typeof fetch = async (input) => {
    endpoints.push(String(input));
    if (endpoints.length < 2) return new Response('', {status: 503});
    return overpassResponse([shelterElement()]);
  };

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    10,
    {
      fetcher,
      wait: async (delayMs) => {
        backoffDelays.push(delayMs);
      },
    },
  );

  assert.deepEqual(backoffDelays, [300]);
  assert.deepEqual(endpoints, [
    'https://maps.vk.com/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
  ]);
  assert.equal(shelters.length, 1);
});

test('reports rate limits without treating them as empty results', async () => {
  const fetcher: typeof fetch = async () => new Response('rate limited', {status: 429});

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError && error.code === 'RATE_LIMITED',
  );
});

test('retries timeouts and reports a specific timeout error', async () => {
  const fetcher: typeof fetch = async (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener(
        'abort',
        () => reject(new DOMException('Aborted', 'AbortError')),
        {once: true},
      );
    });

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, timeoutMs: 1, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError && error.code === 'UPSTREAM_TIMEOUT',
  );
});

test('does not retry an unexpected HTML page as if it were a temporary failure', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls += 1;
    return new Response('<html>Unavailable</html>', {
      headers: {'Content-Type': 'text/html'},
    });
  };

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'INVALID_RESPONSE',
  );
  assert.equal(calls, 1);
});

test('reports malformed JSON as an invalid response', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () =>
    {
      calls += 1;
      return new Response('{"elements":', {
        headers: {'Content-Type': 'application/json'},
      });
    };

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'INVALID_RESPONSE',
  );
  assert.equal(calls, 1);
});

test('classifies the OSM3S HTML backend error as provider unavailability', async () => {
  const diagnostics: unknown[] = [];
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(
        '<html><title>OSM3S Response</title><p>Error: runtime error: open64: 2 No such file or directory /opt/osm/db/osm3s_osm_base Unix_Socket::7</p></html>',
        {headers: {'Content-Type': 'text/html; charset=utf-8'}},
      );
    }
    return overpassResponse([]);
  };

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
    {
      fetcher,
      wait: async () => {},
      logger: (diagnostic) => diagnostics.push(diagnostic),
    },
  );

  assert.deepEqual(shelters, []);
  assert.equal(calls, 2);
  assert.equal(diagnostics.length, 1);
  assert.match(JSON.stringify(diagnostics[0]), /"status":200/);
  assert.match(
    JSON.stringify(diagnostics[0]),
    /"contentType":"text\/html; charset=utf-8"/,
  );
  assert.match(JSON.stringify(diagnostics[0]), /open64/);
  assert.doesNotMatch(JSON.stringify(diagnostics[0]), /12\.759400|75\.201700/);
});

test('rejects HTTP 400 as a query error without retrying', async () => {
  let calls = 0;
  const diagnostics: unknown[] = [];
  const fetcher: typeof fetch = async () => {
    calls += 1;
    return new Response('parse error near 12.759400,75.201700', {
      status: 400,
      headers: {'Content-Type': 'text/plain'},
    });
  };

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {
          fetcher,
          wait: async () => {},
          logger: (diagnostic) => diagnostics.push(diagnostic),
        },
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError && error.code === 'QUERY_REJECTED',
  );
  assert.equal(calls, 1);
  assert.equal(diagnostics.length, 1);
  assert.doesNotMatch(JSON.stringify(diagnostics[0]), /12\.759400|75\.201700/);
});

test('classifies HTTP 500, 502, and 503 as temporary provider failures', async () => {
  for (const status of [500, 502, 503]) {
    const fetcher: typeof fetch = async () =>
      new Response('provider unavailable', {
        status,
        headers: {'Content-Type': 'text/plain'},
      });

    await assert.rejects(
      () =>
        searchEmergencyShelters(
          {lat: 12.7594, lng: 75.2017},
          5,
          {fetcher, wait: async () => {}},
        ),
      (error: unknown) =>
        error instanceof ShelterSearchError &&
        error.code === 'UPSTREAM_UNAVAILABLE',
    );
  }
});

test('classifies network connection failures as provider unavailability', async () => {
  const fetcher: typeof fetch = async () => {
    throw new TypeError('fetch failed');
  };

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_UNAVAILABLE',
  );
});

test('rejects unexpected JSON structures without retrying', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({items: []}), {
      headers: {'Content-Type': 'application/json'},
    });
  };

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'INVALID_RESPONSE',
  );
  assert.equal(calls, 1);
});

test('classifies timeout pages returned with a successful HTTP status', async () => {
  const fetcher: typeof fetch = async () =>
    new Response('<html>502 Gateway Timeout</html>', {
      headers: {'Content-Type': 'text/html'},
    });

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_TIMEOUT',
  );
});

test('rejects malformed JSON-shaped Overpass elements', async () => {
  const fetcher: typeof fetch = async () =>
    new Response(JSON.stringify({elements: [null]}), {
      headers: {'Content-Type': 'application/json'},
    });

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'INVALID_RESPONSE',
  );
});

test('recognizes emergency evacuation centres and the shelter_type=emergency tag', async () => {
  const fetcher: typeof fetch = async () =>
    overpassResponse([
      {
        type: 'node',
        id: 21,
        lat: 12.76,
        lon: 75.2,
        tags: {emergency: 'evacuation_centre', name: 'Evacuation centre'},
      },
      {
        type: 'way',
        id: 22,
        center: {lat: 12.761, lon: 75.201},
        tags: {shelter_type: 'emergency', name: 'Emergency shelter'},
      },
      {
        type: 'node',
        id: 23,
        lat: 12.762,
        lon: 75.202,
        tags: {emergency: 'shelter', 'emergency:shelter_type': 'floods'},
      },
      {
        type: 'node',
        id: 24,
        lat: 12.763,
        lon: 75.203,
        tags: {shelter_type: 'flood_shelter', name: 'Flood shelter'},
      },
    ]);

  const shelters = await searchEmergencyShelters(
    {lat: 12.7594, lng: 75.2017},
    5,
    {fetcher, wait: async () => {}},
  );

  assert.equal(shelters.length, 4);
  assert.ok(shelters.some((shelter) => shelter.name === 'Evacuation centre'));
  assert.ok(shelters.some((shelter) => shelter.name === 'Emergency shelter'));
  assert.ok(
    shelters.some(
      (shelter) =>
        shelter.name === 'Evacuation centre' &&
        shelter.shelterKind === 'Emergency evacuation centre',
    ),
  );
});

test('treats an Overpass JSON remark timeout as a timeout, not an empty result', async () => {
  const fetcher: typeof fetch = async () =>
    new Response(JSON.stringify({remark: 'runtime error: Query timed out'}), {
      headers: {'Content-Type': 'application/json'},
    });

  await assert.rejects(
    () =>
      searchEmergencyShelters(
        {lat: 12.7594, lng: 75.2017},
        5,
        {fetcher, wait: async () => {}},
      ),
    (error: unknown) =>
      error instanceof ShelterSearchError &&
      error.code === 'UPSTREAM_TIMEOUT',
  );
});
