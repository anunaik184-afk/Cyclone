import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizePhoneNumber} from './phoneNumber.ts';

test('normalizes Indian numbers with common local and country-code formatting', () => {
  const expected = '+919876543210';
  assert.equal(normalizePhoneNumber('98765 43210'), expected);
  assert.equal(normalizePhoneNumber('098765-43210'), expected);
  assert.equal(normalizePhoneNumber('+91 (0) 98765 43210'), expected);
  assert.equal(normalizePhoneNumber('0091.98765.43210'), expected);
  assert.equal(normalizePhoneNumber('91 98765 43210'), expected);
});

test('preserves valid international numbers and rejects malformed values', () => {
  assert.equal(normalizePhoneNumber('+1 (202) 555-0123'), '+12025550123');
  assert.equal(normalizePhoneNumber('not a phone number'), null);
  assert.equal(normalizePhoneNumber('12345'), null);
  assert.equal(normalizePhoneNumber(''), null);
});
