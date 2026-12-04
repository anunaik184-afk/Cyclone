import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approximateDistanceKm,
  communityAlertExpiryCutoff,
  distanceBetweenKm,
  findNearbyCommunityRecipients,
  isValidCommunityCoordinates,
  sanitizeCommunityDetails,
} from './communitySosUtils.ts';

test('nearby selection excludes reporter, disabled, stale and out-of-radius users', () => {
  const now = Date.parse('2026-12-04T12:00:00.000Z');
  const locations = [
    {
      userId: 'reporter',
      enabled: true,
      latitude: 12.9716,
      longitude: 77.5946,
      locationUpdatedAt: '2026-12-04T11:59:00.000Z',
    },
    {
      userId: 'nearby',
      enabled: true,
      latitude: 12.98,
      longitude: 77.6,
      locationUpdatedAt: '2026-12-04T11:59:00.000Z',
    },
    {
      userId: 'far',
      enabled: true,
      latitude: 13.1,
      longitude: 77.6,
      locationUpdatedAt: '2026-12-04T11:59:00.000Z',
    },
    {
      userId: 'disabled',
      enabled: false,
      latitude: 12.9716,
      longitude: 77.5946,
      locationUpdatedAt: '2026-12-04T11:59:00.000Z',
    },
    {
      userId: 'stale',
      enabled: true,
      latitude: 12.9716,
      longitude: 77.5946,
      locationUpdatedAt: '2026-12-04T10:00:00.000Z',
    },
  ];

  const recipients = findNearbyCommunityRecipients(
    'reporter',
    {latitude: 12.9716, longitude: 77.5946},
    locations,
    5,
    now,
  );

  assert.deepEqual([...recipients.keys()], ['nearby']);
  assert.ok(recipients.get('nearby')! > 0);
});

test('a recipient about 2 km away qualifies while one about 8 km away does not', () => {
  const now = Date.parse('2026-12-04T12:00:00.000Z');
  const recipients = findNearbyCommunityRecipients(
    'reporter',
    {latitude: 12.9716, longitude: 77.5946},
    [
      {
        userId: 'two-km',
        enabled: true,
        latitude: 12.9896,
        longitude: 77.5946,
        locationUpdatedAt: '2026-12-04T11:59:00.000Z',
      },
      {
        userId: 'eight-km',
        enabled: true,
        latitude: 13.0436,
        longitude: 77.5946,
        locationUpdatedAt: '2026-12-04T11:59:00.000Z',
      },
    ],
    5,
    now,
  );

  assert.deepEqual([...recipients.keys()], ['two-km']);
  assert.ok(Math.abs((recipients.get('two-km') ?? 0) - 2) < 0.1);
});

test('coordinate validation and distance rounding are bounded', () => {
  assert.equal(isValidCommunityCoordinates(91, 77), false);
  assert.equal(isValidCommunityCoordinates(12, 77), true);
  assert.equal(
    approximateDistanceKm(
      distanceBetweenKm(
        {latitude: 12.9716, longitude: 77.5946},
        {latitude: 12.98, longitude: 77.6},
      ),
    ) > 0,
    true,
  );
});

test('shared details redact common private contact and coordinate values', () => {
  const safe = sanitizeCommunityDetails(
    'Call +91 98765 43210 or email helper@example.in. Coordinates 12.971600, 77.594600',
  );
  assert.equal(safe.includes('98765'), false);
  assert.equal(safe.includes('helper@example.in'), false);
  assert.equal(safe.includes('12.971600'), false);
  assert.match(safe, /\[phone number redacted\]/);
  assert.match(safe, /\[email redacted\]/);
  assert.match(safe, /\[coordinates redacted\]/);
});

test('community alert cutoff uses configured retention duration', () => {
  const now = Date.parse('2026-12-04T12:00:00.000Z');
  assert.equal(
    communityAlertExpiryCutoff(24, now),
    '2026-12-03T12:00:00.000Z',
  );
});
