import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFamilySafetyStatusChange,
  mergeFamilySafetyMembers,
  type FamilySafetyMember,
} from './familySafety.ts';

const members: FamilySafetyMember[] = [
  {
    user_id: 'member-a',
    name: 'Anu',
    relationship: 'Self',
    phone: '+91 1111111111',
    blood_group: 'O+',
    status: 'NOT_UPDATED',
    updated_at: null,
  },
  {
    user_id: 'member-b',
    name: 'Deepthi',
    relationship: 'Sister',
    phone: '+91 2222222222',
    blood_group: 'A+',
    status: 'SAFE',
    updated_at: '2026-12-01T10:00:00.000Z',
  },
];

test('a Realtime status update changes only the matching accepted family member', () => {
  const updated = applyFamilySafetyStatusChange(members, {
    user_id: 'member-b',
    status: 'EMERGENCY',
    updated_at: '2026-12-02T10:00:00.000Z',
  });

  assert.equal(updated[0], members[0]);
  assert.deepEqual(updated[1], {
    ...members[1],
    status: 'EMERGENCY',
    updated_at: '2026-12-02T10:00:00.000Z',
  });
});

test('unrelated members and invalid Realtime records do not change family state', () => {
  assert.equal(
    applyFamilySafetyStatusChange(members, {
      user_id: 'unrelated-user',
      status: 'EMERGENCY',
      updated_at: '2026-12-02T10:00:00.000Z',
    }),
    members,
  );
  assert.equal(
    applyFamilySafetyStatusChange(members, {
      user_id: 'member-b',
      status: 'UNKNOWN',
    }),
    members,
  );
});

test('an older Realtime event cannot overwrite a newer family status', () => {
  const updated = applyFamilySafetyStatusChange(members, {
    user_id: 'member-b',
    status: 'EMERGENCY',
    updated_at: '2026-12-01T09:59:59.000Z',
  });

  assert.equal(updated, members);
});

test('a stale family snapshot cannot overwrite a newer Realtime status', () => {
  const snapshot = members.map((member) =>
    member.user_id === 'member-b'
      ? {...member, status: 'NEED_ASSISTANCE' as const, updated_at: '2026-12-01T09:00:00.000Z'}
      : member,
  );

  const merged = mergeFamilySafetyMembers(snapshot, members);

  assert.equal(merged[0], members[0]);
  assert.equal(merged[1], members[1]);
});
