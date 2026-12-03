import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  applyFamilySafetyStatusChange,
  FAMILY_SAFETY_STATUSES,
  isFamilySafetyStatus,
  isFamilySafetyTimestampOlder,
  mergeFamilySafetyMembers,
  type FamilySafetyMember,
  type FamilySafetyStatus,
} from '../lib/familySafety';
import {normalizePhoneNumber} from '../lib/phoneNumber';
import {
  formatSupabaseDbError,
  requireAuthenticatedUserId,
  supabase,
} from '../lib/supabase';

interface FamilyRealtimeStatusPanelProps {
  userId: string;
  currentPhone: string | null;
}

interface FamilyAccountProfile {
  id: string;
  full_name: string;
  phone: string | null;
}

interface AcceptedFamilyLink {
  id: string;
  inviter_id: string;
  invitee_id: string;
  relationship: string;
  blood_group: string;
}

interface SafetyStatusRow {
  user_id: string;
  status: FamilySafetyStatus;
  updated_at: string;
}

interface FamilyLinkRequest {
  id: string;
  inviter_name: string;
  inviter_phone: string;
  relationship: string;
  blood_group: string;
  created_at: string;
}

const STATUS_STYLE: Record<FamilySafetyStatus, string> = {
  SAFE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  NEED_ASSISTANCE: 'bg-amber-50 text-amber-900 border-amber-200',
  EMERGENCY: 'bg-red-50 text-red-800 border-red-200',
  NOT_UPDATED: 'bg-slate-100 text-slate-700 border-slate-200',
};

const STATUS_DOT: Record<FamilySafetyStatus, string> = {
  SAFE: 'bg-emerald-500',
  NEED_ASSISTANCE: 'bg-amber-400',
  EMERGENCY: 'bg-red-600',
  NOT_UPDATED: 'bg-slate-400',
};

const STATUS_LABEL: Record<FamilySafetyStatus, string> = {
  SAFE: 'SAFE',
  NEED_ASSISTANCE: 'NEED ASSISTANCE',
  EMERGENCY: 'EMERGENCY',
  NOT_UPDATED: 'NOT UPDATED',
};

function formatUpdatedAt(value: string | null): string {
  if (!value) return 'Not updated';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not updated';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function FamilyRealtimeStatusPanel({
  userId,
  currentPhone,
}: FamilyRealtimeStatusPanelProps) {
  const {t} = useTranslation();
  const [members, setMembers] = useState<FamilySafetyMember[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FamilyLinkRequest[]>([]);
  const [ownStatus, setOwnStatus] = useState<{
    status: FamilySafetyStatus;
    updated_at: string | null;
  }>({status: 'NOT_UPDATED', updated_at: null});
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  const loadFamily = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      const [linksResult, requestResult] = await Promise.all([
        supabase
          .from('family_link_requests')
          .select('id, inviter_id, invitee_id, relationship, blood_group')
          .eq('status', 'accepted')
          .or(`inviter_id.eq.${verifiedUserId},invitee_id.eq.${verifiedUserId}`),
        supabase
          .from('family_link_requests')
          .select(
            'id, inviter_name, inviter_phone, relationship, blood_group, created_at',
          )
          .eq('invitee_id', verifiedUserId)
          .eq('status', 'pending')
          .order('created_at', {ascending: false}),
      ]);

      if (linksResult.error) throw new Error(linksResult.error.message);
      if (requestResult.error) throw new Error(requestResult.error.message);

      const acceptedLinks =
        (linksResult.data as AcceptedFamilyLink[] | null) ?? [];
      const memberIds = Array.from(
        new Set([
          verifiedUserId,
          ...acceptedLinks.map((link) =>
            link.inviter_id === verifiedUserId
              ? link.invitee_id
              : link.inviter_id,
          ),
        ]),
      );
      const [statusResult, profileResult] = await Promise.all([
        supabase
          .from('family_member_safety_status')
          .select('user_id, status, updated_at')
          .in('user_id', memberIds),
        supabase
          .rpc('get_family_member_profiles', {p_user_ids: memberIds}),
      ]);

      if (statusResult.error) throw new Error(statusResult.error.message);
      if (profileResult.error) throw new Error(profileResult.error.message);

      let statusRows = (statusResult.data as SafetyStatusRow[] | null) ?? [];
      let ownStatus = statusRows.find((row) => row.user_id === verifiedUserId);
      if (!ownStatus) {
        const {data, error: createStatusError} = await supabase
          .from('family_member_safety_status')
          .upsert(
            {user_id: verifiedUserId, status: 'NOT_UPDATED'},
            {onConflict: 'user_id'},
          )
          .select('user_id, status, updated_at')
          .single();
        if (createStatusError) throw new Error(createStatusError.message);
        ownStatus = data as SafetyStatusRow;
        statusRows = [...statusRows, ownStatus];
      }

      const statusesByUserId = new Map(
        statusRows.map((row) => [row.user_id, row]),
      );
      const profilesByUserId = new Map(
        ((profileResult.data as FamilyAccountProfile[] | null) ?? []).map(
          (profile) => [profile.id, profile],
        ),
      );
      const ownSafetyStatus = {
        status: isFamilySafetyStatus(ownStatus.status)
          ? ownStatus.status
          : 'NOT_UPDATED',
        updated_at: ownStatus.updated_at,
      };
      setOwnStatus((current) =>
        isFamilySafetyTimestampOlder(
          ownSafetyStatus.updated_at,
          current.updated_at,
        )
          ? current
          : ownSafetyStatus,
      );
      const linkByMemberId = new Map(
        acceptedLinks.map((link) => [
          link.inviter_id === verifiedUserId ? link.invitee_id : link.inviter_id,
          link,
        ]),
      );
      const familySnapshot =
        acceptedLinks.length === 0
          ? []
          : memberIds.map((memberId) => {
              const profile = profilesByUserId.get(memberId);
              const link = linkByMemberId.get(memberId);
              const status = statusesByUserId.get(memberId);
              return {
                user_id: memberId,
                name: profile?.full_name || t('CycloneSafe member'),
                relationship:
                  memberId === verifiedUserId
                    ? 'Self'
                    : link?.relationship || 'Family',
                phone: profile?.phone || '',
                blood_group: link?.blood_group || '',
                status:
                  status && isFamilySafetyStatus(status.status)
                    ? status.status
                    : 'NOT_UPDATED',
                updated_at: status?.updated_at ?? null,
              };
            });
      setMembers((current) =>
        mergeFamilySafetyMembers(familySnapshot, current),
      );
      setIncomingRequests((requestResult.data as FamilyLinkRequest[] | null) ?? []);
    } catch (loadError) {
      const message =
        loadError instanceof Error
          ? loadError.message
          : 'Could not load real-time family status.';
      setError(formatSupabaseDbError(message));
    } finally {
      setLoading(false);
    }
  }, [t, userId]);

  useEffect(() => {
    if (!supabase) {
      void loadFamily();
      return;
    }
    const client = supabase;

    let disposed = false;
    let channel: ReturnType<typeof client.channel> | null = null;

    const setupRealtime = async () => {
      try {
        const verifiedUserId = await requireAuthenticatedUserId(userId);
        if (disposed) return;

        channel = client
          .channel(`family-safety-${verifiedUserId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'family_member_safety_status',
            },
            (payload) => {
              const row = payload.new as Record<string, unknown>;
              if (row.user_id === verifiedUserId) {
                const status = row.status;
                if (isFamilySafetyStatus(status)) {
                  const updatedAt =
                    typeof row.updated_at === 'string' ? row.updated_at : null;
                  setOwnStatus((current) =>
                    isFamilySafetyTimestampOlder(
                      updatedAt,
                      current.updated_at,
                    )
                      ? current
                      : {status, updated_at: updatedAt},
                  );
                }
              }
              setMembers((current) =>
                applyFamilySafetyStatusChange(current, row),
              );
            },
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'family_link_requests',
            },
            () => void loadFamily(),
          )
          .subscribe((status) => {
            if (disposed) return;
            if (status === 'SUBSCRIBED') {
              setRealtimeConnected(true);
            } else if (
              status === 'CHANNEL_ERROR' ||
              status === 'TIMED_OUT' ||
              status === 'CLOSED'
            ) {
              setRealtimeConnected(false);
              setError(
                t(
                  'Live family updates are unavailable. Check your Supabase Realtime configuration.',
                ),
              );
            }
          });

        await loadFamily();
      } catch (setupError) {
        if (!disposed) {
          setRealtimeConnected(false);
          setError(
            setupError instanceof Error
              ? formatSupabaseDbError(setupError.message)
              : t('Could not connect to Supabase Realtime.'),
          );
        }
      }
    };

    void setupRealtime();
    return () => {
      disposed = true;
      if (channel) void client.removeChannel(channel);
    };
  }, [loadFamily, t, userId]);

  const requestFamilyLink = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setError(null);
    setNotice(null);
    const normalizedPhone = normalizePhoneNumber(phone);
    if (!normalizedPhone) {
      setError(
        'Enter a valid phone number. Use a 10-digit Indian number or include the country code.',
      );
      return;
    }
    const normalizedCurrentPhone = normalizePhoneNumber(currentPhone);
    if (normalizedCurrentPhone && normalizedCurrentPhone === normalizedPhone) {
      setError('You cannot invite your own CycloneSafe account.');
      return;
    }
    setBusy(true);
    try {
      await requireAuthenticatedUserId(userId);
      const {error: requestError} = await supabase.rpc('request_family_link', {
        p_phone: normalizedPhone,
        p_relationship: relationship.trim(),
        p_blood_group: bloodGroup.trim(),
      });
      if (requestError) {
        if (/No CycloneSafe account uses that phone number/i.test(requestError.message)) {
          throw new Error(
            'No CycloneSafe account is registered with this number. Ask them to add or update their phone number in Profile Settings first.',
          );
        }
        throw new Error(requestError.message);
      }
      setPhone('');
      setRelationship('');
      setBloodGroup('');
      setNotice(
        'In-app family request sent. Statuses are shared only after the other member accepts.',
      );
      await loadFamily();
    } catch (requestError) {
      setError(
        formatSupabaseDbError(
          requestError instanceof Error
            ? requestError.message
            : 'Could not send family link request.',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const respondToRequest = async (requestId: string, accept: boolean) => {
    if (!supabase) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await requireAuthenticatedUserId(userId);
      const {error: responseError} = await supabase.rpc(
        'respond_to_family_link_request',
        {p_request_id: requestId, p_accept: accept},
      );
      if (responseError) throw new Error(responseError.message);
      setNotice(
        accept
          ? 'Family request accepted. Real-time status sharing is now active.'
          : 'Family request declined.',
      );
      await loadFamily();
    } catch (responseError) {
      setError(
        formatSupabaseDbError(
          responseError instanceof Error
            ? responseError.message
            : 'Could not respond to family link request.',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const updateOwnStatus = async (status: FamilySafetyStatus) => {
    const client = supabase;
    if (!client) return;
    setError(null);
    setNotice(null);
    setSavingStatus(true);
    const previousStatus = ownStatus;
    setOwnStatus({status, updated_at: previousStatus.updated_at});

    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      const {data, error: statusError} = await client
        .from('family_member_safety_status')
        .upsert(
          {user_id: verifiedUserId, status},
          {onConflict: 'user_id'},
        )
        .select('user_id, status, updated_at')
        .single();
      if (statusError) throw new Error(statusError.message);

      const saved = data as SafetyStatusRow;
      setOwnStatus((current) =>
        isFamilySafetyTimestampOlder(saved.updated_at, current.updated_at)
          ? current
          : {status: saved.status, updated_at: saved.updated_at},
      );
      setMembers((current) =>
        applyFamilySafetyStatusChange(current, saved),
      );
    } catch (statusError) {
      setOwnStatus((current) =>
        current.status === status &&
        current.updated_at === previousStatus.updated_at
          ? previousStatus
          : current,
      );
      setError(
        formatSupabaseDbError(
          statusError instanceof Error
            ? statusError.message
            : 'Could not save your safety status.',
        ),
      );
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            {t('Live Family Safety Status')}
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            {t(
              'Your status is saved to Supabase and shared live with accepted family members only. No SMS, email, or text notifications are sent.',
            )}
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            realtimeConnected
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          {t(realtimeConnected ? 'Realtime connected' : 'Realtime connecting')}
        </span>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{t(notice)}</span>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-800">
              {t('Your current status')}
            </p>
            <p className="text-[11px] text-slate-600 mt-1">
              {t('Last updated')}: {formatUpdatedAt(ownStatus.updated_at)}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_STYLE[ownStatus.status]}`}
          >
            <span className={`h-2 w-2 rounded-full ${STATUS_DOT[ownStatus.status]}`} />
            {t(STATUS_LABEL[ownStatus.status])}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {FAMILY_SAFETY_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => void updateOwnStatus(status)}
              disabled={savingStatus}
              aria-pressed={ownStatus.status === status}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50 ${
                ownStatus.status === status
                  ? STATUS_STYLE[status]
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${STATUS_DOT[status]}`} />
              {t(STATUS_LABEL[status])}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={requestFamilyLink}
        className="rounded-lg border border-slate-200 p-4 space-y-3"
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {t('Invite a registered CycloneSafe member')}
          </h3>
          <p className="text-[11px] text-slate-600 mt-1">
            {t(
              'Enter the phone number on their CycloneSafe profile. They must accept the request in the app before any family status is shared.',
            )}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder={t('Registered phone number')}
            className="h-9 px-3 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            required
            value={relationship}
            onChange={(event) => setRelationship(event.target.value)}
            placeholder={t('Relationship')}
            className="h-9 px-3 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            value={bloodGroup}
            onChange={(event) => setBloodGroup(event.target.value)}
            placeholder={t('Blood group (optional)')}
            className="h-9 px-3 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          {t('Send in-app request')}
        </button>
      </form>

      {incomingRequests.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">
            {t('Family requests awaiting your response')}
          </h3>
          {incomingRequests.map((request) => (
            <div
              key={request.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {request.inviter_name} · {request.relationship}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  {request.inviter_phone}
                  {request.blood_group ? ` · ${t('Blood')} ${request.blood_group}` : ''}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t('Requested')}: {formatUpdatedAt(request.created_at)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void respondToRequest(request.id, false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                  {t('Decline')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void respondToRequest(request.id, true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t('Accept')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold text-slate-900">
          {t('Accepted family members')}
        </h3>
        {loading ? (
          <p className="text-xs text-slate-500 mt-2">
            {t('Loading live family status...')}
          </p>
        ) : members.length === 0 ? (
          <p className="text-xs text-slate-500 mt-2">
            {t(
              'No accepted family accounts yet. Send an in-app request to connect with registered family members.',
            )}
          </p>
        ) : (
          <div className="mt-2 divide-y divide-slate-100">
            {members.map((member) => (
              <div
                key={member.user_id}
                className="flex flex-wrap items-start justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {member.name} · {t(member.relationship)}
                    {member.user_id === userId ? ` (${t('You')})` : ''}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {member.phone || t('Phone number not provided')}
                    {member.blood_group
                      ? ` · ${t('Blood')} ${member.blood_group}`
                      : ''}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {t('Last updated')}: {formatUpdatedAt(member.updated_at)}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_STYLE[member.status]}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${STATUS_DOT[member.status]}`}
                  />
                  {t(STATUS_LABEL[member.status])}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
