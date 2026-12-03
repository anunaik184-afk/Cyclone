export const FAMILY_SAFETY_STATUSES = [
  'SAFE',
  'NEED_ASSISTANCE',
  'EMERGENCY',
  'NOT_UPDATED',
] as const;

export type FamilySafetyStatus = (typeof FAMILY_SAFETY_STATUSES)[number];

export interface FamilySafetyMember {
  user_id: string;
  name: string;
  relationship: string;
  phone: string;
  blood_group: string;
  status: FamilySafetyStatus;
  updated_at: string | null;
}

export interface FamilySafetyStatusChange {
  user_id?: unknown;
  status?: unknown;
  updated_at?: unknown;
}

export function isFamilySafetyStatus(value: unknown): value is FamilySafetyStatus {
  return (
    typeof value === 'string' &&
    FAMILY_SAFETY_STATUSES.includes(value as FamilySafetyStatus)
  );
}

export function isFamilySafetyTimestampOlder(
  candidate: string | null,
  current: string | null,
): boolean {
  if (!current) return false;
  const currentTimestamp = Date.parse(current);
  if (!Number.isFinite(currentTimestamp)) return false;
  const candidateTimestamp = candidate ? Date.parse(candidate) : Number.NaN;
  return (
    !Number.isFinite(candidateTimestamp) || candidateTimestamp < currentTimestamp
  );
}

export function mergeFamilySafetyMembers(
  snapshot: FamilySafetyMember[],
  current: FamilySafetyMember[],
): FamilySafetyMember[] {
  const currentByUserId = new Map(current.map((member) => [member.user_id, member]));
  return snapshot.map((member) => {
    const currentMember = currentByUserId.get(member.user_id);
    return currentMember &&
      isFamilySafetyTimestampOlder(member.updated_at, currentMember.updated_at)
      ? currentMember
      : member;
  });
}

export function applyFamilySafetyStatusChange(
  members: FamilySafetyMember[],
  change: FamilySafetyStatusChange,
): FamilySafetyMember[] {
  if (
    typeof change.user_id !== 'string' ||
    !isFamilySafetyStatus(change.status)
  ) {
    return members;
  }

  const updatedAt =
    typeof change.updated_at === 'string' ? change.updated_at : null;
  const status = change.status;
  let changed = false;
  const updatedMembers = members.map((member) => {
    if (member.user_id !== change.user_id) return member;
    if (isFamilySafetyTimestampOlder(updatedAt, member.updated_at)) {
      return member;
    }
    changed = true;
    return {...member, status, updated_at: updatedAt};
  });
  return changed ? updatedMembers : members;
}
