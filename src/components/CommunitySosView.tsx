import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  Bell,
  BellOff,
  CheckCircle2,
  HandHeart,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {
  type CommunitySosAlert,
  type CommunitySosFilter,
  requestCommunitySos,
  getCurrentBrowserLocation,
} from '../lib/communitySos';
import {listenForForegroundPush, registerCommunityPushDevice} from '../lib/pushRegistration';
import {supabase} from '../lib/supabase';

interface CommunitySosViewProps {
  userId: string;
}

interface CommunitySosSettings {
  enabled: boolean;
  locationUpdatedAt: string | null;
  locationFresh: boolean;
  radiusKm: number;
  devices: Array<{
    deviceName: string;
    communityEnabled: boolean;
    lastSeenAt: string;
  }>;
}

interface AlertsResponse {
  alerts: CommunitySosAlert[];
  error?: string;
}

const INITIAL_SETTINGS: CommunitySosSettings = {
  enabled: false,
  locationUpdatedAt: null,
  locationFresh: false,
  radiusKm: 5,
  devices: [],
};
const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

export function CommunitySosView({userId}: CommunitySosViewProps) {
  const {t} = useTranslation();
  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [filter, setFilter] = useState<CommunitySosFilter>('active');
  const [viewerLocation, setViewerLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [alerts, setAlerts] = useState<CommunitySosAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedAlert, setSelectedAlert] = useState<CommunitySosAlert | null>(
    null,
  );
  const selectedAlertRef = useRef<CommunitySosAlert | null>(null);
  const [responseBusy, setResponseBusy] = useState<string | null>(null);
  const deepLinkAlertId = useMemo(
    () =>
      typeof window === 'undefined'
        ? null
        : new URLSearchParams(window.location.search).get('alertId'),
    [],
  );

  useEffect(() => {
    selectedAlertRef.current = selectedAlert;
  }, [selectedAlert]);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    try {
      const result = await requestCommunitySos<CommunitySosSettings>(
        '/api/community-sos?view=settings',
      );
      setSettings(result);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t('Could not load community SOS settings.'),
      );
    } finally {
      setSettingsLoading(false);
    }
  }, [t]);

  const loadAlerts = useCallback(
    async (showRefresh = false) => {
      if (showRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const query = new URLSearchParams({
          view: 'alerts',
          filter,
        });
        if (viewerLocation) {
          query.set('latitude', String(viewerLocation.latitude));
          query.set('longitude', String(viewerLocation.longitude));
        }
        const result = await requestCommunitySos<AlertsResponse>(
          `/api/community-sos?${query.toString()}`,
        );
        setAlerts(result.alerts);
      } catch (requestError) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : t('Could not load community SOS alerts.'),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filter, t, viewerLocation],
  );

  const loadAlertDetails = useCallback(
    async (alertId: string) => {
      try {
        const query = new URLSearchParams({
          view: 'details',
          filter: 'active',
          alertId,
        });
        if (viewerLocation) {
          query.set('latitude', String(viewerLocation.latitude));
          query.set('longitude', String(viewerLocation.longitude));
        }
        const result = await requestCommunitySos<AlertsResponse>(
          `/api/community-sos?${query.toString()}`,
        );
        setSelectedAlert(result.alerts[0] ?? null);
      } catch (requestError) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : t('Could not load community SOS alert details.'),
        );
      }
    },
    [t, viewerLocation],
  );

  useEffect(() => {
    void loadSettings();
  }, [loadSettings, userId]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  useEffect(() => {
    if (deepLinkAlertId) void loadAlertDetails(deepLinkAlertId);
  }, [deepLinkAlertId, loadAlertDetails]);

  useEffect(() => {
    if (!settings.enabled) return;
    let disposed = false;
    let stopListening: () => void = () => undefined;
    void listenForForegroundPush((title, body, data) => {
      if (disposed) return;
      setNotice(`${title}: ${body}`);
      if (data?.alertId) {
        void loadAlertDetails(data.alertId);
      }
    })
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch((listenerError: unknown) => {
        if (!disposed) {
          setError(
            listenerError instanceof Error
              ? listenerError.message
              : t('Foreground push notifications could not be started.'),
          );
        }
      });
    return () => {
      disposed = true;
      stopListening();
    };
  }, [loadAlertDetails, settings.enabled, t]);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const channel = client
      .channel(`community-sos-${userId}`)
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'community_sos_alerts'},
        () => {
          void loadAlerts(true);
          if (selectedAlertRef.current) {
            void loadAlertDetails(selectedAlertRef.current.alertId);
          }
        },
      )
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'community_sos_responses'},
        () => {
          void loadAlerts(true);
          if (selectedAlertRef.current) {
            void loadAlertDetails(selectedAlertRef.current.alertId);
          }
        },
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError(t('Could not connect to live community SOS updates.'));
        }
      });
    return () => {
      void client.removeChannel(channel);
    };
  }, [loadAlerts, loadAlertDetails, t, userId]);

  const toggleNotifications = async () => {
    setSettingsBusy(true);
    setError('');
    setNotice('');
    try {
      if (settings.enabled) {
        await requestCommunitySos<{enabled: boolean}>('/api/community-sos', {
          method: 'POST',
          body: JSON.stringify({action: 'disable-notifications'}),
        });
        await loadSettings();
        setNotice(t('Nearby community SOS notifications are disabled.'));
      } else {
        const location = await getCurrentBrowserLocation();
        const result = await registerCommunityPushDevice(location, true);
        if (!result.token) {
          setNotice(t(result.message));
        } else {
          await loadSettings();
          setNotice(t('Nearby community SOS notifications are enabled.'));
        }
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t('Could not update community SOS notification settings.'),
      );
    } finally {
      setSettingsBusy(false);
    }
  };

  const refreshLocation = async () => {
    setSettingsBusy(true);
    setError('');
    try {
      const location = await getCurrentBrowserLocation();
      const updated = await requestCommunitySos<CommunitySosSettings>(
        '/api/community-sos',
        {
          method: 'POST',
          body: JSON.stringify({action: 'refresh-location', ...location}),
        },
      );
      setSettings(updated);
      setNotice(t('Nearby notification location refreshed.'));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t('Current location is unavailable. Nearby notifications cannot be targeted accurately.'),
      );
    } finally {
      setSettingsBusy(false);
    }
  };

  const selectNearbyFilter = async () => {
    setError('');
    try {
      const location = await getCurrentBrowserLocation();
      setViewerLocation({
        latitude: location.latitude,
        longitude: location.longitude,
      });
      setFilter('nearby');
    } catch (locationError) {
      setFilter('active');
      setError(
        locationError instanceof Error
          ? locationError.message
          : t('Current location is unavailable. Nearby notifications cannot be targeted accurately.'),
      );
    }
  };

  const respond = async (
    alert: CommunitySosAlert,
    action: 'offer-help' | 'withdraw-help' | 'resolve-alert' | 'cancel-alert',
  ) => {
    setResponseBusy(alert.alertId);
    setError('');
    setNotice('');
    try {
      await requestCommunitySos<{status: string}>('/api/community-sos', {
        method: 'POST',
        body: JSON.stringify({action, alertId: alert.alertId}),
      });
      await loadAlerts(true);
      if (selectedAlert?.alertId === alert.alertId) {
        await loadAlertDetails(alert.alertId);
      }
      const message = {
        'offer-help': 'Your offer to help was recorded.',
        'withdraw-help': 'Your offer to help was withdrawn.',
        'resolve-alert': 'Community SOS alert marked as resolved.',
        'cancel-alert': 'Community SOS alert cancelled.',
      }[action];
      setNotice(t(message));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t('Could not update your community SOS response.'),
      );
    } finally {
      setResponseBusy(null);
    }
  };

  const formatDate = (value: string) =>
    new Date(value).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  const statusLabel = (status: CommunitySosAlert['status']) =>
    ({
      ACTIVE: 'Community SOS Active',
      HELP_OFFERED: 'Community SOS Help Offered',
      RESOLVED: 'Community SOS Resolved',
      CANCELLED: 'Community SOS Cancelled',
      EXPIRED: 'Community SOS Expired',
    })[status];

  const filterButton = (
    value: CommunitySosFilter,
    label: string,
    onClick?: () => void,
  ) => (
    <button
      type="button"
      onClick={onClick || (() => setFilter(value))}
      aria-pressed={filter === value}
      className={`rounded-lg px-3 py-2 text-xs font-semibold ${
        filter === value
          ? 'bg-slate-900 text-white'
          : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      {t(label)}
    </button>
  );

  const alertActions = (alert: CommunitySosAlert, expanded = false) => {
    const busy = responseBusy === alert.alertId;
    return (
      <div className="flex flex-wrap gap-2">
        {alert.userResponseStatus === 'offered' ? (
            <button
              type="button"
              onClick={() => void respond(alert, 'withdraw-help')}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50"
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
              {t('Withdraw offer')}
            </button>
          ) : alert.acceptingResponses ? (
            <button
              type="button"
              onClick={() => void respond(alert, 'offer-help')}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <HandHeart className="h-4 w-4" />
              )}
              {t('Offer Help / Mark as responding')}
            </button>
          ) : null}
        {alert.isReporter &&
          ['ACTIVE', 'HELP_OFFERED'].includes(alert.status) && (
            <>
              <button
                type="button"
                onClick={() => void respond(alert, 'resolve-alert')}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {t('Resolve SOS')}
              </button>
              <button
                type="button"
                onClick={() => void respond(alert, 'cancel-alert')}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50"
              >
                {t('Cancel community SOS')}
              </button>
            </>
          )}
        {expanded && alert.userResponseStatus === 'offered' && (
          <span className="self-center text-xs text-emerald-800">
            {t('You offered help')}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {t('Community SOS Alerts')}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            {t('View community emergencies and offer help. Exact coordinates and private contact details are not shown here.')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAlerts(true)}
          disabled={refreshing || loading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {t('Refresh community alerts')}
        </button>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            {settings.enabled ? (
              <Bell className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            ) : (
              <BellOff className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Receive Nearby Community SOS Notifications')}
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
                {t('When enabled, CycloneSafe stores your location privately for nearby matching. Only fresh locations within the configured radius receive alerts; coordinates are included only in targeted push data and protected details.')}
              </p>
              {settings.enabled && (
                <p className="mt-1 text-xs text-slate-600">
                  {settings.locationFresh
                    ? t('Location last refreshed at {{time}}', {
                        time: settings.locationUpdatedAt
                          ? formatDate(settings.locationUpdatedAt)
                          : '',
                      })
                    : t('Your saved notification location is stale. Refresh it to receive nearby alerts.')}
                </p>
              )}
              {settings.devices.length > 0 && (
                <>
                  <p className="mt-2 text-xs font-semibold text-slate-700">
                    {t('Registered devices')}
                  </p>
                  <ul className="mt-1 space-y-1 text-xs text-slate-600">
                    {settings.devices.map((device, index) => (
                      <li key={`${device.deviceName}-${device.lastSeenAt}-${index}`}>
                        {device.deviceName}: {device.communityEnabled
                          ? t('Community notifications enabled')
                          : t('Community notifications disabled')}
                        {' · '}
                        {t('Last active {{time}}', {
                          time: formatDate(device.lastSeenAt),
                        })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {settings.enabled && (
              <button
                type="button"
                onClick={() => void refreshLocation()}
                disabled={settingsBusy || settingsLoading}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50"
              >
                {t('Refresh notification location')}
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleNotifications()}
              disabled={settingsBusy || settingsLoading}
              aria-pressed={settings.enabled}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                settings.enabled
                  ? 'bg-slate-700 hover:bg-slate-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              {settingsBusy ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : settings.enabled ? (
                <BellOff className="h-4 w-4" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
              {settings.enabled ? t('Disable community notifications') : t('Enable community notifications')}
            </button>
          </div>
        </div>
        <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
          {t('Default nearby notification radius: {{radius}} km. You can disable this at any time.', {radius: settings.radiusKm})}
        </p>
      </section>

      {(error || notice) && (
        <div
          role={error ? 'alert' : 'status'}
          className={`rounded-lg border p-3 text-xs ${
            error
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {error ? t(error) : t(notice)}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {filterButton('active', 'All active alerts')}
          {filterButton('nearby', 'Nearby alerts', () => void selectNearbyFilter())}
          {filterButton('resolved', 'Resolved alerts')}
        </div>
        <p className="text-xs text-slate-500">
          {t('Nearby alerts use your browser location only after permission is granted.')}
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 text-sm text-slate-600">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          {t('Loading community SOS alerts...')}
        </div>
      ) : alerts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-semibold text-slate-800">
            {t('No community SOS alerts in this view.')}
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {alerts.map((alert) => (
            <article
              key={alert.alertId}
              className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      {t(alert.emergencyType)}
                    </h2>
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                      {t(statusLabel(alert.status))}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {t('Reported by {{name}}', {name: alert.reporterName})} ·{' '}
                    {formatDate(alert.createdAt)}
                    {alert.distanceKm !== null
                      ? ` · ${t('{{distance}} km away', {distance: alert.distanceKm.toFixed(1)})}`
                      : ''}
                  </p>
                </div>
                <p className="shrink-0 text-xs font-medium text-slate-700">
                  {t('{{count}} people offered help', {count: alert.helperCount})}
                </p>
              </div>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-700">
                {alert.details || t('The reporter has not shared emergency details.')}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => void loadAlertDetails(alert.alertId)}
                  className="text-xs font-semibold text-slate-900 underline underline-offset-2"
                >
                  {t('View community SOS details')}
                </button>
                {alertActions(alert)}
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedAlert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedAlert(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="community-sos-dialog-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="community-sos-dialog-title"
                  className="font-display text-xl font-bold text-slate-900"
                >
                  {t(selectedAlert.emergencyType)}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {t(statusLabel(selectedAlert.status))} · {formatDate(selectedAlert.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedAlert(null);
                  const url = new URL(window.location.href);
                  url.searchParams.delete('alertId');
                  window.history.replaceState({}, '', url);
                }}
                aria-label={t('Close details')}
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm">
              <p>
                <span className="font-semibold">{t('Reporter')}: </span>
                {selectedAlert.reporterName}
              </p>
              <p>
                <span className="font-semibold">{t('Reported')}: </span>
                {formatDate(selectedAlert.createdAt)}
              </p>
              {selectedAlert.distanceKm !== null && (
                <p>
                  <span className="font-semibold">{t('Approximate distance')}: </span>
                  {t('{{distance}} km away', {
                    distance: selectedAlert.distanceKm.toFixed(1),
                  })}
                </p>
              )}
              <p>
                <span className="font-semibold">{t('Emergency description')}: </span>
                {selectedAlert.details ||
                  t('The reporter has not shared emergency details.')}
              </p>
              <p className="text-xs text-slate-500">
                {t('Exact location is shown only to the reporter and opted-in nearby users. Private contact information is not shared.')}
              </p>
            </div>
            {selectedAlert.latitude !== null &&
              selectedAlert.longitude !== null && (
                <section className="mt-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900">
                    {t('Emergency location')}
                  </h3>
                  {GOOGLE_MAPS_API_KEY ? (
                    <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
                      <GoogleMap
                        className="h-64 w-full overflow-hidden rounded-lg"
                        mapId="DEMO_MAP_ID"
                        defaultCenter={{
                          lat: selectedAlert.latitude,
                          lng: selectedAlert.longitude,
                        }}
                        defaultZoom={15}
                        gestureHandling="cooperative"
                        mapTypeControl={false}
                      >
                        <AdvancedMarker
                          position={{
                            lat: selectedAlert.latitude,
                            lng: selectedAlert.longitude,
                          }}
                        >
                          <Pin background="#dc2626" borderColor="#991b1b" />
                        </AdvancedMarker>
                      </GoogleMap>
                    </APIProvider>
                  ) : (
                    <p className="text-xs text-amber-800">
                      {t('Map unavailable. Configure VITE_GOOGLE_MAPS_API_KEY to view the map.')}
                    </p>
                  )}
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${selectedAlert.latitude},${selectedAlert.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {t('View directions')}
                  </a>
                </section>
              )}
            {selectedAlert.isReporter && (
              <section className="mt-5">
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('People who offered help')}
                </h3>
                {selectedAlert.responses.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-600">
                    {t('No one has offered help yet.')}
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {selectedAlert.responses.map((response, index) => (
                      <li
                        key={`${response.name}-${response.respondedAt}-${index}`}
                        className="flex flex-col gap-0.5 px-3 py-2 text-xs sm:flex-row sm:justify-between"
                      >
                        <span className="font-medium text-slate-800">
                          {response.name}
                        </span>
                        <time className="text-slate-500">
                          {formatDate(response.respondedAt)}
                        </time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {selectedAlert.status === 'EXPIRED' && (
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                {t('This alert has expired from the active community feed and no longer accepts responses.')}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                {t('{{count}} people offered help', {
                  count: selectedAlert.helperCount,
                })}
              </p>
              {alertActions(selectedAlert, true)}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
