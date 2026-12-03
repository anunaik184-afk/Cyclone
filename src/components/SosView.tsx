import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {PushNotificationControl} from './PushNotificationControl';
import {
  getLastKnownLocation,
  saveLastKnownLocation,
  type GpsLocationState,
} from '../lib/location';
import {
  getGpsFallbackLocation,
  resolveSosLocation,
  type SosLocation,
} from '../lib/sosLocation';
import {
  formatSupabaseDbError,
  requireAuthenticatedUserId,
  supabase,
  type EmergencyContact,
  type SosAlert,
} from '../lib/supabase';
import {
  buildMultiContactShareLinks,
  buildSosShareMessage,
  selectShareContacts,
} from '../lib/sosSharing';

interface SosViewProps {
  userId: string;
  gps: GpsLocationState;
  onRefreshGps: () => void;
}

type TranslationMessage = {
  key: string;
  values?: Record<string, string | number>;
};

type PushDeliveryStatus = 'sending' | 'sent' | 'failed' | 'duplicate';

type SosDelivery = {
  recipientUserId: string;
  recipientName: string;
  deviceId: string;
  deviceName: string;
  status: PushDeliveryStatus;
  error: string | null;
};

type SosApiResponse = {
  error?: string;
  alertId?: string;
  createdAt?: string;
  notificationError?: string;
  senderName?: string;
  pushDeliveries?: SosDelivery[];
  communityPushSummary?: {
    sent: number;
    failed: number;
    duplicate: number;
  };
  communityPushDeliveries?: Array<{
    status: PushDeliveryStatus;
    error: string | null;
  }>;
};

const SOS_REQUEST_TIMEOUT_MS = 30000;

async function requestSosApi<T extends SosApiResponse>(
  url: string,
  init: RequestInit = {},
  authenticated = true,
  timeoutMs?: number,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (authenticated) {
    if (!supabase) {
      throw new Error('Supabase is not configured.');
    }
    const {data, error} = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (error || !accessToken) {
      throw new Error(
        error?.message || 'Authenticated Supabase session is missing or expired.',
      );
    }
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (init.body) {
    headers.set('Content-Type', 'application/json');
  }
  const controller = timeoutMs === undefined ? null : new AbortController();
  const timeout =
    controller && timeoutMs !== undefined
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers,
        ...(controller ? {signal: controller.signal} : {}),
      });
    } catch (error) {
      if (controller?.signal.aborted) throw error;
      throw new Error(
        `Backend connection failed. Check that the SOS API is available at ${url} and try again.`,
      );
    }
    let result: T;
    try {
      result = (await response.json()) as T;
    } catch {
      throw new Error(
        `SOS backend returned an invalid response (${response.status}).`,
      );
    }
    if (!response.ok) {
      throw new Error(result.error || `SOS request failed (${response.status}).`);
    }
    return result;
  } catch (error) {
    if (controller?.signal.aborted) {
      throw new Error(
        `SOS request timed out after ${Math.round((timeoutMs ?? SOS_REQUEST_TIMEOUT_MS) / 1000)} seconds. Check SOS history before sending another alert.`,
      );
    }
    throw error;
  } finally {
    if (timeout !== null) window.clearTimeout(timeout);
  }
}

const ALERT_TYPES = [
  'Medical Emergency',
  'Flood Trapped',
  'Fire / Rescue',
  'Earthquake',
  'Cyclone',
  'Personal Safety',
];

export function SosView({userId, gps, onRefreshGps}: SosViewProps) {
  const {t} = useTranslation();
  const [alertType, setAlertType] = useState(ALERT_TYPES[0]);
  const [message, setMessage] = useState('');
  const [shareDetailsWithCommunity, setShareDetailsWithCommunity] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submissionInProgress = useRef(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [deliveryAlertId, setDeliveryAlertId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<SosDelivery[]>([]);
  const [communityPushSummary, setCommunityPushSummary] = useState<
    SosApiResponse['communityPushSummary'] | null
  >(null);
  const [communityPushDeliveries, setCommunityPushDeliveries] = useState<
    NonNullable<SosApiResponse['communityPushDeliveries']>
  >([]);
  const [shareUserName, setShareUserName] = useState('');
  const [selectedShareContactIds, setSelectedShareContactIds] = useState<string[]>([]);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [shareAlert, setShareAlert] = useState<{
    emergencyType: string;
    details: string;
    createdAt: string;
    latitude: number | null;
    longitude: number | null;
  } | null>(null);
  const shareSelectionInitialized = useRef(false);
  const [locationNotice, setLocationNotice] = useState('');
  const [lastLocation, setLastLocation] = useState<SosLocation | null>(null);
  const [statusNotice, setStatusNotice] = useState<
    TranslationMessage | string | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const renderMessage = (message: TranslationMessage | string) =>
    typeof message === 'string'
      ? t(message)
      : message.values
        ? t(message.key, message.values)
        : t(message.key);

  const [history, setHistory] = useState<SosAlert[]>([]);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoadingHistory(true);
    setErrorMsg(null);
    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      const [sosRes, contactsRes, profileRes] = await Promise.all([
        supabase
          .from('sos_alerts')
          .select(
            'id, user_id, emergency_type, emergency_details, latitude, longitude, location, location_source, location_updated_at, status, created_at, updated_at',
          )
          .eq('user_id', verifiedUserId)
          .order('created_at', {ascending: false}),
        supabase
          .from('emergency_contacts')
          .select(
            'id, user_id, contact_name, relationship, phone, email, priority, created_at, updated_at',
          )
          .eq('user_id', verifiedUserId)
          .order('priority', {ascending: true}),
        supabase
          .from('profiles')
          .select('full_name')
          .eq('id', verifiedUserId)
          .maybeSingle(),
      ]);

      if (sosRes.error) {
        throw new Error(formatSupabaseDbError(sosRes.error.message));
      }
      if (contactsRes.error) {
        throw new Error(formatSupabaseDbError(contactsRes.error.message));
      }
      if (profileRes.error) {
        throw new Error(formatSupabaseDbError(profileRes.error.message));
      }
      setHistory((sosRes.data as SosAlert[]) ?? []);
      setContacts((contactsRes.data as EmergencyContact[]) ?? []);
      if (!shareUserName && profileRes.data?.full_name) {
        setShareUserName(profileRes.data.full_name);
      }
      if (!shareSelectionInitialized.current) {
        setSelectedShareContactIds(
          selectShareContacts(
            (contactsRes.data as EmergencyContact[]) ?? [],
            ((contactsRes.data as EmergencyContact[]) ?? []).map((contact) => contact.id),
          ).map((contact) => contact.id),
        );
        shareSelectionInitialized.current = true;
      } else {
        const validContactIds = new Set(
          ((contactsRes.data as EmergencyContact[]) ?? []).map((contact) => contact.id),
        );
        setSelectedShareContactIds((current) =>
          current.filter((contactId) => validContactIds.has(contactId)),
        );
      }
      const latestAlert = (sosRes.data as SosAlert[] | null)?.[0];
      if (latestAlert) {
        setDeliveryAlertId(latestAlert.id);
        setShareAlert({
          emergencyType: latestAlert.emergency_type,
          details: latestAlert.emergency_details,
          createdAt: latestAlert.created_at,
          latitude: latestAlert.latitude,
          longitude: latestAlert.longitude,
        });
        const statusResult = await requestSosApi<SosApiResponse>(
          `/api/sos?alertId=${encodeURIComponent(latestAlert.id)}`,
        );
        setDeliveries(statusResult.pushDeliveries ?? []);
        setLastLocation({
          lat: latestAlert.latitude,
          lng: latestAlert.longitude,
          source: latestAlert.location_source,
          updatedAt: latestAlert.location_updated_at,
        });
        setLocationNotice(
          latestAlert.location_source === 'unavailable'
            ? 'Location was unavailable when this SOS alert was recorded.'
            : latestAlert.location_source === 'last_known' &&
                latestAlert.location_updated_at
              ? `Last known location from ${new Date(latestAlert.location_updated_at).toLocaleString()}.`
              : '',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load SOS history.';
      setErrorMsg(formatSupabaseDbError(msg));
    } finally {
      setLoadingHistory(false);
    }
  }, [shareUserName, userId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const sendConfirmedSos = useCallback(async () => {
    if (submissionInProgress.current) return;
    submissionInProgress.current = true;
    setSubmitting(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      if (!supabase) {
        throw new Error('Supabase is not configured.');
      }
      await requireAuthenticatedUserId(userId);
      setLocationNotice('Getting your location...');
      const requestPosition =
        typeof navigator !== 'undefined' && navigator.geolocation
          ? (options: PositionOptions) =>
              new Promise<GeolocationPosition>((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(resolve, reject, options);
              })
          : null;
      const {location, message: locationMessage} = await resolveSosLocation(
        requestPosition,
        () =>
          getGpsFallbackLocation(gps) ?? getLastKnownLocation(userId),
        (knownLocation) => saveLastKnownLocation(userId, knownLocation),
        setLocationNotice,
      );
      setLastLocation(location);
      setLocationNotice(locationMessage);
      setDeliveries([]);
      const details =
        message.trim() || `Emergency SOS (${alertType}) triggered by user.`;
      const result = await requestSosApi<SosApiResponse>('/api/sos', {
        method: 'POST',
        body: JSON.stringify({
          action: 'create',
          emergencyType: alertType,
          details,
          latitude: location.lat,
          longitude: location.lng,
          locationSource: location.source,
          locationUpdatedAt: location.updatedAt,
          shareDetailsWithCommunity,
        }),
      }, true, SOS_REQUEST_TIMEOUT_MS);
      if (!result.alertId) {
        throw new Error('Server did not confirm the SOS alert.');
      }
      setDeliveryAlertId(result.alertId);
      setShareUserName(result.senderName || shareUserName);
      setShareAlert({
        emergencyType: alertType,
        details,
        createdAt: result.createdAt || new Date().toISOString(),
        latitude: location.lat,
        longitude: location.lng,
      });
      setDeliveries(result.pushDeliveries ?? []);
      setCommunityPushSummary(result.communityPushSummary ?? null);
      setCommunityPushDeliveries(result.communityPushDeliveries ?? []);
      setStatusNotice({
        key: 'SOS alert recorded (ID: {{id}}). Push notification results are shown for accepted family devices.',
        values: {id: result.alertId},
      });
      setMessage('');
      setShareDetailsWithCommunity(false);
      void loadData();
      if (result.notificationError) {
        setErrorMsg(`${t('Push notification failed')}: ${result.notificationError}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SOS alert could not be sent.';
      setErrorMsg(formatSupabaseDbError(msg));
    } finally {
      submissionInProgress.current = false;
      setSubmitting(false);
    }
  }, [
    alertType,
    gps,
    loadData,
    message,
    shareDetailsWithCommunity,
    shareUserName,
    t,
    userId,
  ]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      void sendConfirmedSos();
      return;
    }
    const timeout = window.setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => window.clearTimeout(timeout);
  }, [countdown, sendConfirmedSos]);

  const handleTriggerSos = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || countdown !== null) return;
    setErrorMsg(null);
    setStatusNotice(null);

    if (!supabase) {
      setErrorMsg('Supabase is not configured.');
      return;
    }
    setDeliveryAlertId(null);
    setDeliveries([]);
    setCommunityPushSummary(null);
    setCommunityPushDeliveries([]);
    setShareAlert(null);
    setCountdown(5);
  };

  const cancelCountdown = () => setCountdown(null);

  const handleResolveSos = async (alertId: string) => {
    if (!supabase) return;
    setErrorMsg(null);
    setStatusNotice(null);
    setResolvingId(alertId);
    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      const {data, error} = await supabase
        .from('sos_alerts')
        .update({
          status: 'RESOLVED',
          updated_at: new Date().toISOString(),
        })
        .eq('id', alertId)
        .eq('user_id', verifiedUserId)
        .select()
        .single();

      if (error || !data) {
        throw new Error(error?.message || 'Could not update SOS alert status.');
      }

      setStatusNotice({
        key: 'SOS alert (ID: {{id}}) marked as RESOLVED in Supabase.',
        values: {id: alertId},
      });
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not mark SOS alert resolved.';
      setErrorMsg(formatSupabaseDbError(msg));
    } finally {
      setResolvingId(null);
    }
  };

  const buildMapsLink = () => {
    const position =
      lastLocation?.lat !== null &&
      lastLocation?.lat !== undefined &&
      lastLocation.lng !== null
        ? {lat: lastLocation.lat, lng: lastLocation.lng}
        : gps.lat !== null && gps.lng !== null
          ? {lat: gps.lat, lng: gps.lng}
          : null;
    return position
      ? `https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`
      : 'Location unavailable';
  };

  const buildSmsHref = (phone: string) => {
    const body = encodeURIComponent(
      shareMessage ||
        t('CycloneSafe SOS ({{type}}): {{message}} Location: {{location}}', {
          type: t(alertType),
          message: message.trim() || t('Need immediate assistance.'),
          location: buildMapsLink(),
        }),
    );
    return `sms:${phone}?body=${body}`;
  };

  const buildMailtoHref = (email: string) => {
    const subject = encodeURIComponent(
      t('CycloneSafe SOS Alert: {{type}}', {type: t(alertType)}),
    );
    const body = encodeURIComponent(
      shareMessage ||
        t(
          'Emergency SOS recorded.\nType: {{type}}\nMessage: {{message}}\nGPS Coordinates: {{latitude}}, {{longitude}}\nMap: {{location}}',
          {
            type: t(alertType),
            message: message.trim() || t('Immediate help requested.'),
            latitude: gps.lat ?? 'N/A',
            longitude: gps.lng ?? 'N/A',
            location: buildMapsLink(),
          },
        ),
    );
    return `mailto:${email}?subject=${subject}&body=${body}`;
  };

  const selectedShareContacts = selectShareContacts(
    contacts,
    selectedShareContactIds,
  );
  const shareMessage = shareAlert
    ? buildSosShareMessage({
        userName: shareUserName || t('CycloneSafe user'),
        emergencyType: t(shareAlert.emergencyType),
        details: shareAlert.details,
        createdAt: shareAlert.createdAt,
        latitude: shareAlert.latitude,
        longitude: shareAlert.longitude,
        labels: {
          title: t('CycloneSafe SOS Alert'),
          name: t('Name'),
          emergency: t('Emergency Type'),
          details: t('Emergency Details'),
          dateTime: t('Date and time'),
          location: t('Current location'),
          maps: t('Google Maps'),
          unavailable: t('Unavailable'),
        },
      })
    : '';
  const shareLinks =
    selectedShareContacts.length > 0 && shareMessage
      ? buildMultiContactShareLinks(selectedShareContacts, shareMessage)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {t('SOS Emergency System')}
          </h1>
          <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {lastLocation?.source === 'unavailable'
              ? t('Location unavailable')
              : lastLocation?.source === 'last_known' &&
                  lastLocation.lat !== null &&
                  lastLocation.lng !== null
                ? `${t('Last known GPS Fix')}: ${lastLocation.lat.toFixed(5)}, ${lastLocation.lng.toFixed(5)} · ${lastLocation.updatedAt ? new Date(lastLocation.updatedAt).toLocaleString() : ''}`
                : lastLocation?.lat !== null &&
                    lastLocation?.lat !== undefined &&
                    lastLocation.lng !== null
                  ? `${t('Live GPS Fix')}: ${lastLocation.lat.toFixed(5)}, ${lastLocation.lng.toFixed(5)}`
              : gps.status === 'ready' && gps.lat !== null && gps.lng !== null
                ? `${t('Live GPS Fix')}: ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`
              : t('Location unavailable; SOS can still be sent.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefreshGps}
            className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            {t('Refresh GPS')}
          </button>
          <a
            href="tel:112"
            className="inline-flex items-center gap-2 px-5 py-3 text-lg font-bold bg-red-600 text-white rounded-lg hover:bg-red-700 whitespace-nowrap"
          >
            <Phone className="w-5 h-5" />
            <span>{t('Call 112 Now')}</span>
          </a>
        </div>
      </div>

      <PushNotificationControl userId={userId} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleTriggerSos}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            {t('Record Cloud SOS Alert')}
          </h2>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t(errorMsg)}</span>
            </div>
          )}

          {statusNotice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{renderMessage(statusNotice)}</span>
            </div>
          )}

          {locationNotice && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              {locationNotice}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {t('Emergency Type')}
            </label>
            <select
              disabled={submitting || countdown !== null}
              value={alertType}
              onChange={(e) => setAlertType(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:opacity-60"
            >
              {ALERT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(type)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {t('Emergency Details')}
            </label>
            <textarea
              rows={3}
              disabled={submitting || countdown !== null}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('Describe people trapped, injuries, floor/landmark, or hazards...')}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:opacity-60"
            />
            <label className="mt-3 flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={shareDetailsWithCommunity}
                disabled={submitting || countdown !== null}
                onChange={(event) =>
                  setShareDetailsWithCommunity(event.target.checked)
                }
                className="mt-0.5"
              />
              <span>
                <span className="font-semibold">
                  {t('Share emergency details with community responders')}
                </span>
                <span className="mt-1 block text-slate-600">
                  {t('If selected, these details are visible to authenticated CycloneSafe users. Do not include an exact address or phone number.')}
                </span>
              </span>
            </label>
          </div>

          {countdown !== null ? (
            <div className="space-y-2">
              <p role="status" aria-live="assertive" className="text-center text-sm font-bold text-red-700">
                {t('SOS alert will be sent in {{count}} seconds.', {count: countdown})}
              </p>
              <button
                type="button"
                onClick={cancelCountdown}
                className="w-full h-12 bg-white border-2 border-slate-400 text-slate-900 font-semibold text-sm rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                {t('Cancel SOS')}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>
                {submitting
                  ? t('Sending SOS alerts...')
                  : t('Record SOS Alert')}
              </span>
            </button>
          )}

          <div className="pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setSharingOpen((open) => !open)}
              aria-expanded={sharingOpen}
              className="text-left text-xs font-semibold text-slate-900 underline underline-offset-2"
            >
              {t('Share SOS with Emergency Contacts')}
            </button>
            {sharingOpen && (
              <>
            <p className="mb-3 text-xs text-slate-600">
              {t('Choose one or more of your saved private contacts. Review the prepared message and send it yourself.')}
            </p>
            {contacts.length === 0 ? (
              <p className="text-xs text-slate-500">
                {t('No emergency contacts saved yet. Add contacts in Family Safety.')}
              </p>
            ) : (
              <div className="space-y-2">
                {contacts.map((c) => (
                  <div key={c.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                          <input
                            type="checkbox"
                            disabled={c.phone.replace(/\D/g, '') === '112'}
                            checked={
                              c.phone.replace(/\D/g, '') !== '112' &&
                              selectedShareContactIds.includes(c.id)
                            }
                            onChange={(event) =>
                              setSelectedShareContactIds((current) =>
                                event.target.checked
                                  ? [...new Set([...current, c.id])]
                                  : current.filter((id) => id !== c.id),
                              )
                            }
                          />
                          <span className="truncate">{c.contact_name} · {c.relationship}</span>
                        </label>
                        <p className="ml-6 text-xs font-mono text-slate-600">{c.phone}</p>
                        {c.phone.replace(/\D/g, '') === '112' && (
                          <p className="ml-6 text-[11px] text-amber-800">
                            {t('The emergency helpline cannot be included in message sharing.')}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {c.phone.replace(/\D/g, '') !== '112' && (
                          <a
                            href={buildSmsHref(c.phone)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 hover:bg-slate-100"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>SMS</span>
                          </a>
                        )}
                        {c.email && (
                          <a
                            href={buildMailtoHref(c.email)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 hover:bg-slate-100"
                          >
                            <Mail className="w-3 h-3" />
                            <span>{t('Email')}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {contacts.length > 0 && (
              <div className="mt-3 space-y-2">
                {!shareAlert && (
                  <p className="text-xs text-amber-800">
                    {t('Record an SOS alert first to prepare a message with its saved date and location.')}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <a
                    href={shareLinks?.smsUrl || undefined}
                    aria-disabled={!shareLinks}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${
                      shareLinks
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'pointer-events-none bg-slate-300 text-slate-600'
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" />
                    {t('Share by SMS')}
                  </a>
                  <a
                    href={shareLinks?.whatsappUrl || undefined}
                    target="_blank"
                    rel="noreferrer"
                    aria-disabled={!shareLinks}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${
                      shareLinks
                        ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                        : 'pointer-events-none bg-slate-300 text-slate-600'
                    }`}
                  >
                    {t('Share by WhatsApp')}
                  </a>
                </div>
                <p className="text-[11px] text-slate-600">
                  {selectedShareContacts.length > 1
                    ? t('{{count}} contacts selected. WhatsApp opens its contact picker; choose recipients and send manually.', {count: selectedShareContacts.length})
                    : t('Opening a sharing app does not send or deliver a message. Review and send it yourself.')}
                </p>
              </div>
            )}
              </>
            )}
          </div>

          {deliveryAlertId && (
            <div className="pt-3 border-t border-slate-200">
              {communityPushSummary && (
                <div className="mb-3 space-y-2">
                  <p className="text-xs text-slate-700">
                    {t('Nearby community push results: {{sent}} sent, {{failed}} failed, {{duplicate}} duplicates skipped.', {
                      sent: communityPushSummary.sent,
                      failed: communityPushSummary.failed,
                      duplicate: communityPushSummary.duplicate,
                    })}
                  </p>
                  {lastLocation?.lat === null ||
                  lastLocation?.lng === null ? (
                    <p className="text-xs text-amber-800">
                      {t('Location unavailable; nearby notifications cannot be targeted accurately.')}
                    </p>
                  ) : null}
                  {communityPushDeliveries.length > 0 && (
                    <ul className="space-y-1">
                      {communityPushDeliveries.map((delivery, index) => (
                        <li
                          key={`community-delivery-${index}`}
                          className="text-xs text-slate-600"
                        >
                          {t('Nearby device {{count}}: {{status}}', {
                            count: index + 1,
                            status: t(
                              delivery.status === 'sent'
                                ? 'Nearby push sent'
                                : delivery.status === 'duplicate'
                                  ? 'Nearby push duplicate skipped'
                                  : 'Nearby push failed',
                            ),
                          })}
                          {delivery.error ? ` — ${t(delivery.error)}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  {communityPushDeliveries.length === 0 &&
                    lastLocation?.lat !== null &&
                    lastLocation?.lat !== undefined &&
                    lastLocation?.lng !== null &&
                    lastLocation?.lng !== undefined && (
                      <p className="text-xs text-slate-600">
                        {t('No opted-in nearby devices matched this alert location.')}
                      </p>
                    )}
                </div>
              )}
              <h3 className="mb-2 text-xs font-semibold text-slate-900">
                {t('Family push delivery results')}
              </h3>
              {deliveries.length === 0 ? (
                <p className="text-xs text-slate-600">
                  {t('No accepted family devices were registered for push notifications.')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {deliveries.map((delivery) => (
                    <li key={delivery.deviceId} className="rounded-md bg-slate-50 p-2 text-xs">
                      <p className="font-semibold text-slate-800">
                        {delivery.recipientName} · {delivery.deviceName}
                      </p>
                      <p className={delivery.status === 'sent' ? 'text-emerald-700' : 'text-red-700'}>
                        {delivery.status === 'sent'
                          ? t('Push notification accepted by Firebase')
                          : delivery.status === 'duplicate'
                            ? t('Duplicate push skipped')
                            : delivery.status === 'sending'
                              ? t('Push notification is being sent')
                              : t('Push notification failed')}
                      </p>
                      {delivery.error && <p className="text-red-700">{delivery.error}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {t('SOS Alert History (Supabase)')}
            </h2>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('Refresh')}</span>
            </button>
          </div>

          {loadingHistory ? (
            <p className="text-xs text-slate-500 py-6">{t('Loading SOS history...')}</p>
          ) : history.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              {t('No SOS alerts have been recorded for this account.')}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {history.map((item) => (
                <div key={item.id} className="py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {t(item.emergency_type)}
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          item.status === 'RESOLVED'
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {t(item.status)}
                      </span>
                      {item.status !== 'RESOLVED' && (
                        <button
                          type="button"
                          disabled={resolvingId === item.id}
                          onClick={() => handleResolveSos(item.id)}
                          className="px-2 py-1 text-[11px] font-semibold border border-slate-300 text-slate-800 hover:bg-slate-100 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          {resolvingId === item.id ? t('Updating...') : t('Mark Resolved')}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 mt-1">{item.emergency_details}</p>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {item.location ||
                      (item.latitude !== null && item.longitude !== null
                        ? `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}`
                        : t('Location unavailable'))}{' '}
                    ·{' '}
                    {new Date(item.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
