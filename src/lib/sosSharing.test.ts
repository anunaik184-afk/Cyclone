import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultiContactShareLinks,
  buildSosShareMessage,
  selectShareContacts,
  type ShareContact,
} from './sosSharing.ts';

const contacts: ShareContact[] = [
  {id: 'a', contact_name: 'Asha', phone: '+91 98765 43210'},
  {id: 'b', contact_name: 'Ravi', phone: '+91 98765 43211'},
];

test('SOS share message includes name, emergency details, date, and coordinates/map link', () => {
  const message = buildSosShareMessage({
    userName: 'Anu',
    emergencyType: 'Flood',
    details: 'Trapped on the second floor',
    createdAt: '2026-12-03T12:30:00.000Z',
    latitude: 12.9716,
    longitude: 77.5946,
    labels: {
      title: 'SOS',
      name: 'Name',
      emergency: 'Emergency',
      details: 'Details',
      dateTime: 'Date and time',
      location: 'Location',
      maps: 'Map',
      unavailable: 'Unavailable',
    },
  });
  assert.match(message, /Anu/);
  assert.match(message, /Trapped on the second floor/);
  assert.match(message, /12\.9716, 77\.5946/);
  assert.match(message, /https:\/\/maps\.google\.com\/\?q=12\.9716,77\.5946/);
  assert.match(message, /Date and time:/);
});

test('sharing can target multiple saved emergency contacts without sending', () => {
  const selected = selectShareContacts(contacts, ['a', 'b']);
  assert.deepEqual(selected.map((contact) => contact.id), ['a', 'b']);
  const links = buildMultiContactShareLinks(selected, 'Please help');
  assert.match(decodeURIComponent(links.smsUrl), /sms:\+919876543210,\+919876543211/);
  assert.match(links.whatsappUrl, /^https:\/\/wa\.me\/\?text=/);
  assert.match(decodeURIComponent(links.whatsappUrl), /Please help/);
});

test('emergency helpline 112 is excluded from manual SMS and WhatsApp sharing', () => {
  const selected = selectShareContacts(
    [...contacts, {id: '112', contact_name: 'Helpline', phone: '112'}],
    ['112'],
  );
  assert.deepEqual(selected, []);
});

test('missing location is stated without creating a map link', () => {
  const message = buildSosShareMessage({
    userName: 'Anu',
    emergencyType: 'Fire',
    details: 'Need help',
    createdAt: '2026-12-03T12:30:00.000Z',
    latitude: null,
    longitude: null,
    labels: {
      title: 'SOS',
      name: 'Name',
      emergency: 'Emergency',
      details: 'Details',
      dateTime: 'Date and time',
      location: 'Location',
      maps: 'Map',
      unavailable: 'Unavailable',
    },
  });
  assert.match(message, /Location: Unavailable/);
  assert.doesNotMatch(message, /maps\.google\.com/);
});
