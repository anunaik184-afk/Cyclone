/// <reference types="google.maps" />

import assert from 'node:assert/strict';
import test from 'node:test';
import {fetchGoogleNearbyPlaces} from './googlePlaces.ts';
import type {MapCoordinates} from './mapRouting.ts';

function makePlace(
  id: string,
  lat: number,
  lng: number,
  phone: string | null = null,
): google.maps.places.Place {
  return {
    id,
    displayName: `Place ${id}`,
    formattedAddress: `Address ${id}`,
    location: {
      lat: () => lat,
      lng: () => lng,
    },
    nationalPhoneNumber: phone,
    internationalPhoneNumber: null,
  } as unknown as google.maps.places.Place;
}

function makePlacesLibrary(options: {
  nearbyPlaces?: google.maps.places.Place[];
  textPlaces?: google.maps.places.Place[];
  onNearbySearch?: (request: google.maps.places.SearchNearbyRequest) => void;
  onTextSearch?: (request: google.maps.places.SearchByTextRequest) => void;
  error?: Error;
}): google.maps.PlacesLibrary {
  return {
    Place: {
      searchNearby: async (
        request: google.maps.places.SearchNearbyRequest,
      ) => {
        options.onNearbySearch?.(request);
        if (options.error) throw options.error;
        return {places: options.nearbyPlaces ?? []};
      },
      searchByText: async (
        request: google.maps.places.SearchByTextRequest,
      ) => {
        options.onTextSearch?.(request);
        if (options.error) throw options.error;
        return {places: options.textPlaces ?? []};
      },
    },
  } as unknown as google.maps.PlacesLibrary;
}

const GPS_CENTER: MapCoordinates = {lat: 12.9716, lng: 77.5946};

test('nearby place searches use GPS coordinates, API radius, and discard out-of-radius results', async () => {
  let searchRequest: google.maps.places.SearchNearbyRequest | undefined;
  const placesLibrary = makePlacesLibrary({
    nearbyPlaces: [
      makePlace('near', 12.98, 77.59, '+91 12345'),
      makePlace('far', 13.2, 77.59),
    ],
    onNearbySearch: (request) => {
      searchRequest = request;
    },
  });

  const places = await fetchGoogleNearbyPlaces(
    placesLibrary,
    'hospital',
    GPS_CENTER,
    5,
    'en',
  );

  assert.equal(searchRequest?.includedTypes?.[0], 'hospital');
  assert.deepEqual(searchRequest?.locationRestriction, {
    center: GPS_CENTER,
    radius: 5000,
  });
  assert.deepEqual(
    places.map(({id}) => id),
    ['near'],
  );
  assert.equal(places[0].phone, '+91 12345');
  assert.deepEqual(places[0].categories, ['hospital']);
  assert.ok(places[0].distanceKm < 5);
});

test('shelter text searches are GPS-biased and filtered to the selected radius', async () => {
  let searchRequest: google.maps.places.SearchByTextRequest | undefined;
  const placesLibrary = makePlacesLibrary({
    textPlaces: [
      makePlace('near-shelter', 12.98, 77.59),
      makePlace('far-shelter', 13.2, 77.59),
    ],
    onTextSearch: (request) => {
      searchRequest = request;
    },
  });

  const places = await fetchGoogleNearbyPlaces(
    placesLibrary,
    'cyclone_shelter',
    GPS_CENTER,
    10,
    'en',
  );

  assert.equal(searchRequest?.textQuery, 'cyclone shelter');
  assert.deepEqual(searchRequest?.locationBias, {
    center: GPS_CENTER,
    radius: 10000,
  });
  assert.deepEqual(
    places.map(({id}) => id),
    ['near-shelter'],
  );
});

test('emergency shelter searches use mapped OSM records instead of broad Places text queries', async () => {
  const originalFetch = globalThis.fetch;
  let googleTextSearchCalled = false;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        shelters: [
          {
            id: 'osm-node-100',
            name: 'Mapped cyclone shelter',
            address: '',
            phone: null,
            lat: 18.092,
            lng: 83.3,
            distanceKm: 0.02,
            categories: ['emergency_shelter'],
            source: 'openstreetmap',
            shelterKind: 'Cyclone shelter',
            operator: null,
          },
        ],
      }),
      {status: 200, headers: {'Content-Type': 'application/json'}},
    )) as typeof fetch;
  const placesLibrary = makePlacesLibrary({
    onTextSearch: () => {
      googleTextSearchCalled = true;
    },
  });

  try {
    const places = await fetchGoogleNearbyPlaces(
      placesLibrary,
      'emergency_shelter',
      {lat: 18.0918, lng: 83.3},
      5,
      'en',
    );
    assert.equal(googleTextSearchCalled, false);
    assert.equal(places.length, 1);
    assert.equal(places[0].name, 'Mapped cyclone shelter');
    assert.equal(places[0].source, 'openstreetmap');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Google Places API errors are surfaced to the caller', async () => {
  const placesLibrary = makePlacesLibrary({
    error: new Error('Places API is not enabled.'),
  });

  await assert.rejects(
    () =>
      fetchGoogleNearbyPlaces(
        placesLibrary,
        'hospital',
        GPS_CENTER,
        5,
        'en',
      ),
    /Places API is not enabled/,
  );
});
