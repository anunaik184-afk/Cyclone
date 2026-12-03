import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getGpsFallbackLocation,
  requestPositionWithTimeout,
  resolveSosLocation,
} from './sosLocation.ts';
import type {LastKnownLocation} from './location.ts';

function makePosition(): GeolocationPosition {
  return {
    coords: {
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 18,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
    },
    timestamp: Date.parse('2026-12-01T10:00:00.000Z'),
  } as GeolocationPosition;
}

function makeError(code: number): GeolocationPositionError {
  return {code} as GeolocationPositionError;
}

const LAST_KNOWN: LastKnownLocation = {
  lat: 13.0827,
  lng: 80.2707,
  accuracyMeters: 80,
  updatedAt: '2026-12-01T09:00:00.000Z',
};

test('uses a fresh high-accuracy fix with the requested timeout', async () => {
  const options: PositionOptions[] = [];
  const result = await resolveSosLocation(
    async (attempt) => {
      options.push(attempt);
      return makePosition();
    },
    () => null,
    () => true,
    () => undefined,
  );

  assert.equal(options.length, 1);
  assert.deepEqual(options[0], {
    enableHighAccuracy: true,
    timeout: 10000,
    maximumAge: 0,
  });
  assert.equal(result.location.source, 'fresh');
  assert.equal(result.location.lat, 12.9716);
});

test('retries failed high-accuracy GPS using low accuracy and the longer timeout', async () => {
  const options: PositionOptions[] = [];
  const result = await resolveSosLocation(
    async (attempt) => {
      options.push(attempt);
      if (options.length === 1) throw makeError(3);
      return makePosition();
    },
    () => null,
    () => true,
    () => undefined,
  );

  assert.equal(options.length, 2);
  assert.deepEqual(options[1], {
    enableHighAccuracy: false,
    timeout: 20000,
    maximumAge: 0,
  });
  assert.equal(result.location.source, 'fresh');
});

test('falls back to timestamped browser location after both GPS attempts fail', async () => {
  let attempts = 0;
  const result = await resolveSosLocation(
    async () => {
      attempts += 1;
      throw makeError(attempts === 1 ? 1 : 2);
    },
    () => LAST_KNOWN,
    () => false,
    () => undefined,
  );

  assert.equal(attempts, 2);
  assert.equal(result.location.source, 'last_known');
  assert.equal(result.location.updatedAt, LAST_KNOWN.updatedAt);
  assert.match(result.message, /permission was denied/i);
  assert.match(result.message, /position is unavailable/i);
  assert.match(result.message, /12\/1\/2026|2026/);
});

test('prefers valid coordinates already held in GPS state over stored coordinates', async () => {
  const gps = {
    status: 'loading',
    lat: 14.5995,
    lng: 120.9842,
    accuracyMeters: 25,
    insideIndia: false,
    errorMessage: null,
    updatedAt: '2026-12-01T09:30:00.000Z',
  } as const;
  const result = await resolveSosLocation(
    async () => {
      throw makeError(3);
    },
    () => getGpsFallbackLocation(gps) ?? LAST_KNOWN,
    () => true,
    () => undefined,
  );

  assert.equal(result.location.source, 'last_known');
  assert.equal(result.location.lat, gps.lat);
  assert.equal(result.location.lng, gps.lng);
});

test('enforces a hard timeout when the browser GPS request never settles', async () => {
  await assert.rejects(
    requestPositionWithTimeout(
      () => new Promise<GeolocationPosition>(() => undefined),
      {timeout: 5},
    ),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 3,
  );
});

test('continues without coordinates and reports timeout when no saved location exists', async () => {
  const result = await resolveSosLocation(
    async () => {
      throw makeError(3);
    },
    () => null,
    () => false,
    () => undefined,
  );

  assert.equal(result.location.source, 'unavailable');
  assert.equal(result.location.lat, null);
  assert.equal(result.location.lng, null);
  assert.match(result.message, /timed out/i);
  assert.match(result.message, /alert will still be sent/i);
});
