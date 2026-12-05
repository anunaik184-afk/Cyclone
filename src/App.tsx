import React, {useCallback, useEffect, useRef, useState} from 'react';
import {APIProvider} from '@vis.gl/react-google-maps';
import {useTranslation} from 'react-i18next';
import {
  AlertTriangle,
  BookOpen,
  CloudSun,
  FileWarning,
  HandHeart,
  Home,
  Hospital,
  LogOut,
  MapPin,
  PhoneCall,
  RefreshCw,
  Settings,
  ShieldAlert,
  Tent,
  Users,
  Wind,
} from 'lucide-react';
import {AuthGate} from './components/AuthGate';
import {CommunitySosView} from './components/CommunitySosView';
import {CycloneHistoryView} from './components/CycloneHistoryView';
import {EmergencyNotificationPreferences} from './components/EmergencyNotificationPreferences';
import {FamilySafetyView} from './components/FamilySafetyView';
import {GuidelinesServicesView} from './components/GuidelinesServicesView';
import {LanguageSelector} from './components/LanguageSelector';
import {type EmergencyCategory, LiveMapView} from './components/LiveMapView';
import {ReportDisasterView} from './components/ReportDisasterView';
import {SosView} from './components/SosView';
import {WeatherView} from './components/WeatherView';
import {
  isInsideIndia,
  saveLastKnownLocation,
  type GpsLocationState,
} from './lib/location';
import {
  formatSupabaseAuthError,
  parseConfirmationCallbackFromUrl,
} from './lib/authConfirmation';
import {normalizePhoneNumber} from './lib/phoneNumber';
import {listenForForegroundPush} from './lib/pushRegistration';
import {
  formatSupabaseDbError,
  requireAuthenticatedUserId,
  supabase,
  type UserProfile,
  type UserSettings,
} from './lib/supabase';
import {fetchOpenMeteoWeather, type LiveWeatherData} from './lib/weather';

type NavTab =
  | 'dashboard'
  | 'map'
  | 'weather'
  | 'cyclone-history'
  | 'sos'
  | 'community-sos'
  | 'report'
  | 'family'
  | 'guidelines'
  | 'services'
  | 'settings';

type TranslationMessage = {
  key: string;
  values?: Record<string, string | number>;
};

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function getInitialActiveTab(): NavTab {
  if (typeof window !== 'undefined') {
    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    if (requestedTab === 'community-sos' || requestedTab === 'sos') {
      return requestedTab;
    }
  }
  return 'dashboard';
}

export default function App() {
  const {t, i18n} = useTranslation();
  const [mapsLoadFailed, setMapsLoadFailed] = useState(false);

  const handleMapsLoadError = useCallback(() => {
    setMapsLoadFailed(true);
  }, []);

  const handleMapsLoaded = useCallback(() => {
    setMapsLoadFailed(false);
  }, []);

  useEffect(() => {
    const handleAuthorizationFailure = () => setMapsLoadFailed(true);
    window.addEventListener('gmp-auth-failure', handleAuthorizationFailure);
    return () =>
      window.removeEventListener('gmp-auth-failure', handleAuthorizationFailure);
  }, []);

  // Auth & Profile state
  const [authReady, setAuthReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authCallbackError, setAuthCallbackError] = useState<{
    message: string;
    source: 'oauth' | 'email';
  } | null>(null);
  const manualLogoutRef = useRef(false);
  const wasSignedInRef = useRef(false);
  const [publicTab, setPublicTab] = useState<
    'auth' | 'map' | 'weather' | 'services' | 'guidelines'
  >('auth');

  // Navigation state
  const [activeTab, setActiveTab] = useState<NavTab>(getInitialActiveTab);
  const [mapCategory, setMapCategory] =
    useState<EmergencyCategory>('emergency_shelter');

  useEffect(() => {
    if (!userId) return;
    let disposed = false;
    let stopListening: () => void = () => {};
    void listenForForegroundPush(() => undefined)
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch((error: unknown) => {
        if (!disposed) {
          console.error('[CycloneSafe] Foreground push listener could not start.', error);
        }
      });
    return () => {
      disposed = true;
      stopListening();
    };
  }, [userId]);

  // Real GPS state
  const [gps, setGps] = useState<GpsLocationState>({
    status: 'idle',
    lat: null,
    lng: null,
    accuracyMeters: null,
    insideIndia: true,
    errorMessage: null,
    updatedAt: null,
  });

  // Live Open-Meteo Weather state
  const [weather, setWeather] = useState<LiveWeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const lastWeatherCoordsRef = useRef<{lat: number; lng: number} | null>(null);

  // User settings state (Supabase user_settings)
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<
    TranslationMessage | string | null
  >(null);
  const [profilePhone, setProfilePhone] = useState('');
  const [profilePhoneSaving, setProfilePhoneSaving] = useState(false);
  const [profilePhoneError, setProfilePhoneError] = useState<string | null>(null);
  const [profilePhoneNotice, setProfilePhoneNotice] = useState<string | null>(null);

  useEffect(() => {
    setProfilePhone(profile?.phone ?? '');
  }, [profile?.id, profile?.phone]);

  // Load authenticated Supabase session & profile (Email-verified or Google OAuth)
  const syncSession = useCallback(async () => {
    const isVerifiedOrGoogleUser = (user: {
      email_confirmed_at?: string | null;
      app_metadata?: Record<string, unknown>;
      identities?: Array<{provider?: string}>;
    }): boolean => {
      if (user.email_confirmed_at) return true;
      if (user.app_metadata?.provider === 'google') return true;
      const providers = user.app_metadata?.providers;
      if (Array.isArray(providers) && providers.includes('google')) return true;
      if (
        Array.isArray(user.identities) &&
        user.identities.some((id) => id.provider === 'google')
      ) {
        return true;
      }
      return false;
    };

    if (!supabase) {
      if (typeof window !== 'undefined') {
        const parsed = parseConfirmationCallbackFromUrl(window.location.href);
        if (parsed.kind === 'error') {
          setAuthCallbackError({message: parsed.message, source: parsed.source});
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
      setAuthReady(true);
      return;
    }

    try {
      let callbackKind: ReturnType<typeof parseConfirmationCallbackFromUrl> = {
        kind: 'none',
      };
      if (typeof window !== 'undefined') {
        callbackKind = parseConfirmationCallbackFromUrl(window.location.href);
        if (callbackKind.kind === 'error') {
          setAuthCallbackError({
            message: callbackKind.message,
            source: callbackKind.source,
          });
          window.history.replaceState({}, document.title, window.location.pathname);
        } else if (callbackKind.kind === 'token_hash') {
          const {error: verifyErr} = await supabase.auth.verifyOtp({
            token_hash: callbackKind.tokenHash,
            type: callbackKind.type,
          });
          window.history.replaceState({}, document.title, window.location.pathname);
          if (verifyErr) {
            setAuthCallbackError({
              message: formatSupabaseAuthError(verifyErr),
              source: 'email',
            });
          }
        }
      }

      const {data, error: sessionErr} = await supabase.auth.getSession();
      if (sessionErr) {
        setAuthCallbackError({
          message: formatSupabaseAuthError(sessionErr),
          source: 'oauth',
        });
      }
      const session = data.session;
      if (session?.user && isVerifiedOrGoogleUser(session.user)) {
        if (
          typeof window !== 'undefined' &&
          (window.location.search || window.location.hash)
        ) {
          if (callbackKind.kind === 'code' || callbackKind.kind === 'implicit') {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }
        wasSignedInRef.current = true;
        manualLogoutRef.current = false;
        setAuthCallbackError(null);
        setUserId(session.user.id);
        setActiveTab(getInitialActiveTab());
        setPublicTab('auth');

        const [profRes, setRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, email, phone:phone_number, created_at, updated_at')
            .eq('id', session.user.id)
            .maybeSingle(),
          supabase
            .from('user_settings')
            .select('*')
            .eq('user_id', session.user.id)
            .maybeSingle(),
        ]);

        let resolvedProfile = profRes.data as UserProfile | null;
        if (!resolvedProfile) {
          const displayName =
            (session.user.user_metadata?.full_name as string) ||
            (session.user.user_metadata?.name as string) ||
            session.user.email ||
            'Verified User';
          const initialProfile: UserProfile = {
            id: session.user.id,
            full_name: displayName,
            email: session.user.email || '',
            phone:
              normalizePhoneNumber(
                (session.user.user_metadata?.phone as string) ||
                  session.user.phone ||
                  '',
              ),
            updated_at: new Date().toISOString(),
          };
          const {data: insertedProf} = await supabase
            .from('profiles')
            .upsert(
              {
                id: initialProfile.id,
                full_name: initialProfile.full_name,
                email: initialProfile.email,
                phone_number: initialProfile.phone,
                updated_at: initialProfile.updated_at,
              },
              {onConflict: 'id', ignoreDuplicates: true},
            )
            .select('id, full_name, email, phone:phone_number, created_at, updated_at')
            .maybeSingle();
          resolvedProfile = (insertedProf as UserProfile | null) ?? initialProfile;
        }
        setProfile(resolvedProfile);
        setUserSettings(
          (setRes.data as UserSettings) ?? {
            user_id: session.user.id,
            region_mode: 'IN',
            weather_unit: 'celsius',
            sos_auto_share_location: true,
            alert_notifications_enabled: true,
          },
        );
      } else {
        if (callbackKind.kind === 'code' || callbackKind.kind === 'implicit') {
          window.history.replaceState({}, document.title, window.location.pathname);
          if (!sessionErr) {
            setAuthCallbackError({
              message:
                'Google authentication could not establish a session. Please try Continue with Google again.',
              source: 'oauth',
            });
          }
        }
        if (session?.user && !isVerifiedOrGoogleUser(session.user)) {
          await supabase.auth.signOut();
        }
        setUserId(null);
        setProfile(null);
      }
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    syncSession();
    if (!supabase) return;
    const {data: sub} = supabase.auth.onAuthStateChange((event, session) => {
      const isGoogle =
        session?.user?.app_metadata?.provider === 'google' ||
        (Array.isArray(session?.user?.identities) &&
          session.user.identities.some((id) => id.provider === 'google'));

      if (session?.user && (session.user.email_confirmed_at || isGoogle)) {
        syncSession();
      } else {
        if (session?.user && !session.user.email_confirmed_at && !isGoogle) {
          void supabase?.auth.signOut();
        }
        if (
          event === 'SIGNED_OUT' &&
          wasSignedInRef.current &&
          !manualLogoutRef.current
        ) {
          setAuthCallbackError({
            message: 'Session expired. Please sign in again.',
            source: 'oauth',
          });
        }
        wasSignedInRef.current = false;
        manualLogoutRef.current = false;
        setUserId(null);
        setProfile(null);
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [syncSession]);

  // Real GPS acquisition & watch
  const requestGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGps({
        status: 'unsupported',
        lat: null,
        lng: null,
        accuracyMeters: null,
        insideIndia: true,
        errorMessage: 'Browser geolocation is not supported on this device.',
        updatedAt: null,
      });
      return;
    }

    setGps((prev) => ({...prev, status: 'loading', errorMessage: null}));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const updatedAt = new Date(pos.timestamp).toISOString();
        if (userId) {
          saveLastKnownLocation(userId, {
            lat,
            lng,
            accuracyMeters: pos.coords.accuracy,
            updatedAt,
          });
        }
        setGps({
          status: 'ready',
          lat,
          lng,
          accuracyMeters: pos.coords.accuracy,
          insideIndia: isInsideIndia(lat, lng),
          errorMessage: null,
          updatedAt,
        });
      },
      (err) => {
        const denied = err.code === err.PERMISSION_DENIED;
        setGps({
          status: denied ? 'denied' : 'unavailable',
          lat: null,
          lng: null,
          accuracyMeters: null,
          insideIndia: true,
          errorMessage: denied
            ? 'Location permission denied. Grant GPS access in browser settings to load local weather and emergency services.'
            : err.code === err.TIMEOUT
              ? 'GPS location request timed out. Check your device location settings and try again.'
            : 'GPS signal unavailable. Ensure device Location Services are enabled and retry.',
          updatedAt: null,
        });
      },
      {enableHighAccuracy: true, timeout: 15000, maximumAge: 10000},
    );
  }, [userId]);

  useEffect(() => {
    requestGps();
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const updatedAt = new Date(pos.timestamp).toISOString();
        if (userId) {
          saveLastKnownLocation(userId, {
            lat,
            lng,
            accuracyMeters: pos.coords.accuracy,
            updatedAt,
          });
        }
        setGps({
          status: 'ready',
          lat,
          lng,
          accuracyMeters: pos.coords.accuracy,
          insideIndia: isInsideIndia(lat, lng),
          errorMessage: null,
          updatedAt,
        });
      },
      () => {
        // Keep current state on transient watch failures
      },
      {enableHighAccuracy: true, maximumAge: 30000, timeout: 20000},
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [requestGps]);

  const loadWeatherForCoords = useCallback(async (lat: number, lng: number) => {
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const data = await fetchOpenMeteoWeather(lat, lng);
      setWeather(data);
      lastWeatherCoordsRef.current = {lat, lng};
    } catch (err) {
      setWeatherError(
        err instanceof Error ? err.message : 'Unable to fetch weather.',
      );
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  useEffect(() => {
    if (gps.status !== 'ready' || gps.lat === null || gps.lng === null) return;
    const prev = lastWeatherCoordsRef.current;
    if (
      !prev ||
      Math.abs(prev.lat - gps.lat) > 0.01 ||
      Math.abs(prev.lng - gps.lng) > 0.01
    ) {
      loadWeatherForCoords(gps.lat, gps.lng);
    }
  }, [gps.status, gps.lat, gps.lng, loadWeatherForCoords]);

  const handleRetryWeather = () => {
    if (gps.status === 'ready' && gps.lat !== null && gps.lng !== null) {
      loadWeatherForCoords(gps.lat, gps.lng);
    } else {
      requestGps();
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !userId || !userSettings) return;
    setSettingsSaving(true);
    setSettingsNotice(null);
    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      const {error} = await supabase.from('user_settings').upsert(
        {
          ...userSettings,
          user_id: verifiedUserId,
          updated_at: new Date().toISOString(),
        },
        {onConflict: 'user_id'},
      );
      setSettingsNotice(
        error
          ? {
              key: 'Settings save failed: {{reason}}',
              values: {reason: formatSupabaseDbError(error.message)},
            }
          : 'Settings saved to Supabase.',
      );
    } catch (err) {
      setSettingsNotice(
        err instanceof Error
          ? {
              key: 'Settings save failed: {{reason}}',
              values: {reason: formatSupabaseDbError(err.message)},
            }
          : 'Unable to save settings.',
      );
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleSaveProfilePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !userId || !profile) return;

    const normalizedPhone = normalizePhoneNumber(profilePhone);
    if (!normalizedPhone) {
      setProfilePhoneNotice(null);
      setProfilePhoneError(
        'Enter a valid phone number. Use a 10-digit Indian number or include the country code.',
      );
      return;
    }

    setProfilePhoneSaving(true);
    setProfilePhoneError(null);
    setProfilePhoneNotice(null);
    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      const {data, error} = await supabase
        .from('profiles')
        .update({
          phone_number: normalizedPhone,
          updated_at: new Date().toISOString(),
        })
        .eq('id', verifiedUserId)
        .select('id, full_name, email, phone:phone_number, created_at, updated_at')
        .single();

      if (error) throw new Error(formatSupabaseDbError(error.message));
      setProfile(data as UserProfile);
      setProfilePhone(normalizedPhone);
      setProfilePhoneNotice('Phone number saved to your profile.');
    } catch (error) {
      setProfilePhoneError(
        error instanceof Error
          ? `Could not save your phone number: ${formatSupabaseDbError(error.message)}`
          : 'Could not save your phone number.',
      );
    } finally {
      setProfilePhoneSaving(false);
    }
  };

  const handleLogout = async () => {
    manualLogoutRef.current = true;
    wasSignedInRef.current = false;
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUserId(null);
    setProfile(null);
    setActiveTab('dashboard');
    setPublicTab('auth');
  };

  const openMapWithCategory = (cat: EmergencyCategory) => {
    setMapCategory(cat);
    setActiveTab('map');
  };

  const renderMapWrapper = (cat: EmergencyCategory) => {
    if (!GOOGLE_MAPS_API_KEY) {
      return (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"
        >
          {t('Google Maps API key is missing. Set VITE_GOOGLE_MAPS_API_KEY in your environment to load the map.')}
        </div>
      );
    }

    if (mapsLoadFailed) {
      return (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"
        >
          {t('Google Maps failed to load. Verify the API key, enable the Maps JavaScript API, and check billing and allowed website origins.')}
        </div>
      );
    }

    return (
      <APIProvider
        apiKey={GOOGLE_MAPS_API_KEY}
        language={i18n.resolvedLanguage || 'en'}
        region="IN"
        onError={handleMapsLoadError}
        onLoad={handleMapsLoaded}
      >
        <LiveMapView
          userId={userId}
          gps={gps}
          onRefreshGps={requestGps}
          initialCategory={cat}
        />
      </APIProvider>
    );
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="flex justify-end p-3 sm:p-4">
          <LanguageSelector />
        </header>
        <div className="flex-1 flex items-center justify-center text-sm text-slate-600">
          {t('Restoring verified CycloneSafe session...')}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {!userId ? (
        publicTab === 'auth' ? (
          <AuthGate
            initialCallbackError={authCallbackError}
            onClearCallbackError={() => setAuthCallbackError(null)}
            onAuthenticated={(uid, prof) => {
              wasSignedInRef.current = true;
              manualLogoutRef.current = false;
              setAuthCallbackError(null);
              setUserId(uid);
              setProfile(prof);
              setActiveTab(getInitialActiveTab());
            }}
            onOpenPublicTab={(tab) => setPublicTab(tab)}
          />
        ) : (
          <div className="min-h-screen flex flex-col">
            <header className="bg-white border-b border-slate-200 px-3 sm:px-6 py-4 flex items-center justify-between gap-2 sm:gap-6">
              <button
                type="button"
                onClick={() => setPublicTab('auth')}
                className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
              >
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-13_at_9.51.49_PM-removebg-preview_1b7152e3.png"
                  alt="CycloneSafe Logo"
                  className="w-9 h-9 object-contain shrink-0"
                />
                <span className="font-display text-lg font-bold text-slate-900 whitespace-nowrap">
                  CycloneSafe
                </span>
              </button>

              <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600">
                <button
                  type="button"
                  onClick={() => setPublicTab('map')}
                  className={`whitespace-nowrap cursor-pointer ${
                    publicTab === 'map' ? 'text-slate-900 font-semibold' : ''
                  }`}
                >
                  {t('Live Map')}
                </button>
                <button
                  type="button"
                  onClick={() => setPublicTab('weather')}
                  className={`whitespace-nowrap cursor-pointer ${
                    publicTab === 'weather' ? 'text-slate-900 font-semibold' : ''
                  }`}
                >
                  {t('Weather')}
                </button>
                <button
                  type="button"
                  onClick={() => setPublicTab('services')}
                  className={`whitespace-nowrap cursor-pointer ${
                    publicTab === 'services' ? 'text-slate-900 font-semibold' : ''
                  }`}
                >
                  {t('India Helplines')}
                </button>
                <button
                  type="button"
                  onClick={() => setPublicTab('guidelines')}
                  className={`whitespace-nowrap cursor-pointer ${
                    publicTab === 'guidelines' ? 'text-slate-900 font-semibold' : ''
                  }`}
                >
                  {t('Safety Guidelines')}
                </button>
              </nav>

              <LanguageSelector />
              <button
                type="button"
                onClick={() => setPublicTab('auth')}
                className="px-2 sm:px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="sm:hidden">{t('Sign In')}</span>
                <span className="hidden sm:inline">{t('Sign In / Verify OTP')}</span>
              </button>
            </header>

            <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-20">
              {publicTab === 'map' && renderMapWrapper('emergency_shelter')}
              {publicTab === 'weather' && (
                <WeatherView
                  gps={gps}
                  weather={weather}
                  loading={weatherLoading}
                  error={weatherError}
                  onRetry={handleRetryWeather}
                  onRefreshGps={requestGps}
                />
              )}
              {publicTab === 'services' && <GuidelinesServicesView mode="services" />}
              {publicTab === 'guidelines' && (
                <GuidelinesServicesView mode="guidelines" />
              )}
            </main>
          </div>
        )
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 p-4 justify-between shrink-0">
            <div className="space-y-6">
              <div className="flex items-center gap-2.5 px-2 pt-1">
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-13_at_9.51.49_PM-removebg-preview_1b7152e3.png"
                  alt="CycloneSafe Logo"
                  className="w-10 h-10 object-contain shrink-0"
                />
                <span className="font-display text-lg font-bold text-slate-900 tracking-tight">
                  CycloneSafe
                </span>
              </div>

              <nav className="space-y-1">
                {(
                  [
                    {id: 'dashboard', label: t('Dashboard'), icon: Home},
                    {id: 'sos', label: t('SOS Emergency'), icon: ShieldAlert},
                    {id: 'community-sos', label: t('Community SOS Alerts'), icon: HandHeart},
                    {id: 'map', label: t('Live Map & Places'), icon: MapPin},
                    {id: 'weather', label: t('Weather Forecast'), icon: CloudSun},
                    {id: 'cyclone-history', label: t('Cyclone History of India'), icon: Wind},
                    {id: 'report', label: t('Disaster Reports'), icon: FileWarning},
                    {id: 'family', label: t('Family Safety'), icon: Users},
                    {id: 'guidelines', label: t('Safety Guidelines'), icon: BookOpen},
                    {id: 'services', label: t('Emergency Helplines'), icon: PhoneCall},
                    {id: 'settings', label: t('Settings'), icon: Settings},
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? item.id === 'sos'
                            ? 'bg-red-600 text-white'
                            : 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2">
              <div className="px-2">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {profile?.full_name || t('Verified User')}
                </p>
                <p className="text-[11px] text-slate-500 truncate">{profile?.email}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('Sign Out')}</span>
              </button>
            </div>
          </aside>

          {/* Main Content Viewport */}
          <div className="flex-1 flex flex-col min-w-0 lg:pb-0 mobile-nav-spacer">
            <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
                <img
                  src="/assets/aistudio/WhatsApp_Image_2026-11-13_at_9.51.49_PM-removebg-preview_1b7152e3.png"
                  alt="CycloneSafe Logo"
                  className="w-7 h-7 object-contain shrink-0 lg:hidden"
                />
                <span className="font-semibold text-slate-900 lg:hidden">
                  CycloneSafe
                </span>
                <span className="hidden lg:inline font-medium text-slate-500">
                  CycloneSafe /
                </span>
                <span className="font-semibold text-slate-900 truncate">
                  {t(
                    ({
                      dashboard: 'Dashboard',
                      map: 'Map',
                      weather: 'Weather',
                      'cyclone-history': 'Cyclone History of India',
                      sos: 'SOS Emergency',
                      'community-sos': 'Community SOS Alerts',
                      report: 'Disaster Reports',
                      family: 'Family Safety',
                      guidelines: 'Safety Guidelines',
                      services: 'Emergency Helplines',
                      settings: 'Settings',
                    } as const)[activeTab],
                  )}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <LanguageSelector />
                <button
                  type="button"
                  onClick={() => setActiveTab('sos')}
                  className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <span className="hidden sm:inline">{t('SOS Alert')}</span>
                  <span className="sm:hidden">SOS</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="lg:hidden px-3 py-2 border border-slate-300 text-xs font-semibold rounded-lg text-slate-700 cursor-pointer"
                >
                  {t('Exit')}
                </button>
              </div>
            </header>

            <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
              {activeTab === 'dashboard' && (
                <div className="space-y-5 sm:space-y-6">
                  {/* Hero Welcome + Primary SOS Action */}
                  <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-slate-500">
                        {t('Verified Session · India Emergency Preparedness')}
                      </p>
                      <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 break-words">
                        {t('Welcome')}, {profile?.full_name || t('Responder')}
                      </h1>
                      <p className="text-xs font-mono text-slate-600 tabular-nums break-all">
                        {gps.status === 'ready' && gps.lat !== null && gps.lng !== null
                          ? `${t('Live GPS')}: ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${Math.round(gps.accuracyMeters ?? 0)}m)`
                          : gps.errorMessage
                            ? t(gps.errorMessage)
                            : t('Acquiring live GPS fix...')}
                      </p>
                    </div>

                    <div className="flex w-full flex-col sm:w-auto sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={requestGps}
                        className="inline-flex justify-center items-center gap-1.5 px-4 py-3 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-xl cursor-pointer sm:whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>{t('Refresh GPS')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('sos')}
                        className="inline-flex justify-center items-center gap-2 px-4 sm:px-6 py-3 bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs cursor-pointer sm:whitespace-nowrap"
                      >
                        <ShieldAlert className="w-5 h-5" />
                        <span>{t('TRIGGER SOS EMERGENCY')}</span>
                      </button>
                    </div>
                  </div>

                  {gps.status === 'ready' && !gps.insideIndia && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          {t('Location Outside India Detected')}
                        </p>
                        <p className="mt-0.5">
                          {t('Your device GPS is currently outside India. CycloneSafe is')}
                          {t('configured for Indian emergency services (112, 108, 1078) and will never display fabricated local coordinates.')}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Weather & Alert Threshold Row */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center justify-between">
                          <h2 className="font-display text-sm font-semibold text-slate-900">
                            {t('Live Weather Summary (Open-Meteo)')}
                          </h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('weather')}
                            className="text-xs font-semibold text-slate-900 underline cursor-pointer"
                          >
                            {t('Full Forecast')}
                          </button>
                        </div>
                        {weather ? (
                          <div className="mt-3">
                            <p className="font-display text-xl sm:text-2xl font-bold text-slate-900 tabular-nums break-words">
                              {weather.temperatureC.toFixed(1)}°C ·{' '}
                              {t(weather.conditionLabel)}
                            </p>
                            <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums break-words">
                              {t('Feels')} {weather.feelsLikeC.toFixed(1)}°C · {t('Humidity')}{' '}
                              {weather.humidityPercent}% · {t('Wind')}{' '}
                              {weather.windSpeedKmh.toFixed(1)} km/h · {t('Rain')}{' '}
                              {weather.rainfallMm.toFixed(1)} mm
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 mt-3">
                            {weatherLoading
                              ? t('Loading live weather for GPS coordinates...')
                              : weatherError
                                ? t(weatherError)
                                : t('Enable GPS to view live weather.')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-slate-900">
                          {t('Disaster Weather Threshold Monitor')}
                        </h2>
                        {weather ? (
                          weather.weatherCode >= 95 ||
                          weather.rainfallMm >= 15 ||
                          weather.windSpeedKmh >= 50 ? (
                            <p className="text-xs text-red-700 font-medium mt-3 leading-relaxed">
                              {t('Elevated rainfall, wind, or thunderstorm conditions observed in live Open-Meteo data. Verify official warnings on IMD and NDMA channels.')}
                            </p>
                          ) : (
                            <p className="text-xs text-emerald-800 mt-3 leading-relaxed">
                              {t('No severe local rain or wind spike detected in current Open-Meteo telemetry. Always cross-check official IMD/NDMA bulletins during monsoon or cyclone seasons.')}
                            </p>
                          )
                        ) : (
                          <p className="text-xs text-slate-500 mt-3">
                            {t('Waiting for live meteorological readings from GPS location.')}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Quick Navigation Grid (Every item opens its real screen) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={() => openMapWithCategory('emergency_shelter')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <MapPin className="w-5 h-5 text-slate-900 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Live Emergency Map')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Interactive map centered on India with GPS & routes')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => openMapWithCategory('hospital')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <Hospital className="w-5 h-5 text-red-600 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Nearby Hospitals')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Real hospitals & clinics via Google Places API')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => openMapWithCategory('emergency_shelter')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <Tent className="w-5 h-5 text-amber-600 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Nearby Shelters')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Emergency, cyclone shelters & relief centres')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('family')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <Users className="w-5 h-5 text-slate-900 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Family Safety & Contacts')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Manage family members & emergency contacts')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('report')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <FileWarning className="w-5 h-5 text-slate-900 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Disaster Reports')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Submit GPS incident reports with photo upload')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('guidelines')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-5 h-5 text-slate-900 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Safety Guidelines')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('NDMA action protocols for flood, cyclone & fire')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('services')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <PhoneCall className="w-5 h-5 text-red-600 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Emergency Services')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Direct India helplines: 112, 108, 1078, 100, 101')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('weather')}
                      className="min-h-32 bg-white border border-slate-200 hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded-xl p-4 text-left transition-colors cursor-pointer"
                    >
                      <CloudSun className="w-5 h-5 text-sky-600 mb-2" />
                      <p className="font-display text-sm font-semibold text-slate-900">
                        {t('Live Weather Forecast')}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {t('Hourly & 7-day Open-Meteo conditions for your GPS')}
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'map' && renderMapWrapper(mapCategory)}
              {activeTab === 'weather' && (
                <WeatherView
                  gps={gps}
                  weather={weather}
                  loading={weatherLoading}
                  error={weatherError}
                  onRetry={handleRetryWeather}
                  onRefreshGps={requestGps}
                />
              )}
              {activeTab === 'cyclone-history' && <CycloneHistoryView />}
              {activeTab === 'sos' && (
                <SosView userId={userId} gps={gps} onRefreshGps={requestGps} />
              )}
              {activeTab === 'community-sos' && (
                <CommunitySosView userId={userId} />
              )}
              {activeTab === 'report' && (
                <ReportDisasterView
                  userId={userId}
                  gps={gps}
                  onRefreshGps={requestGps}
                />
              )}
              {activeTab === 'family' && (
                <FamilySafetyView
                  userId={userId}
                  currentPhone={profile?.phone ?? null}
                />
              )}
              {activeTab === 'guidelines' && (
                <GuidelinesServicesView mode="guidelines" />
              )}
              {activeTab === 'services' && <GuidelinesServicesView mode="services" />}

              {activeTab === 'settings' && userSettings && (
                <div className="max-w-xl bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <div>
                    <h1 className="font-display text-xl font-bold text-slate-900">
                      {t('Profile and User Settings')}
                    </h1>
                    <p className="text-xs text-slate-600 mt-1">
                      {t('Update your profile phone number and application preferences.')}
                    </p>
                  </div>

                  <section className="space-y-3 border-b border-slate-200 pb-5">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        {t('Profile Phone Number')}
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        {t(
                          'Family members use this number to find your CycloneSafe account. Only accepted links share safety status.',
                        )}
                      </p>
                    </div>
                    {profilePhoneError && (
                      <p role="alert" className="text-xs text-red-700">
                        {t(profilePhoneError)}
                      </p>
                    )}
                    {profilePhoneNotice && (
                      <p role="status" className="text-xs text-emerald-700">
                        {t(profilePhoneNotice)}
                      </p>
                    )}
                    <form
                      onSubmit={handleSaveProfilePhone}
                      className="flex flex-col sm:flex-row gap-2"
                    >
                      <label className="sr-only" htmlFor="profile-phone-number">
                        {t('Phone Number')}
                      </label>
                      <input
                        id="profile-phone-number"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        required
                        value={profilePhone}
                        onChange={(event) => {
                          setProfilePhone(event.target.value);
                          setProfilePhoneError(null);
                          setProfilePhoneNotice(null);
                        }}
                        placeholder={t('+91 98765 43210')}
                        className="h-10 flex-1 px-3 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={profilePhoneSaving}
                        className="px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50"
                      >
                        {profilePhoneSaving
                          ? t('Saving...')
                          : t('Save Phone Number')}
                      </button>
                    </form>
                  </section>

                  <h2 className="text-sm font-semibold text-slate-900">
                    {t('Application Preferences')}
                  </h2>
                  <EmergencyNotificationPreferences />
                  {settingsNotice && (
                    <div className="p-3 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-800">
                      {typeof settingsNotice === 'string'
                        ? t(settingsNotice)
                        : settingsNotice.values
                          ? t(settingsNotice.key, settingsNotice.values)
                          : t(settingsNotice.key)}
                    </div>
                  )}

                  <form onSubmit={handleSaveSettings} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t('Emergency Region Mode')}
                      </label>
                      <select
                        value={userSettings.region_mode}
                        onChange={(e) =>
                          setUserSettings({
                            ...userSettings,
                            region_mode: e.target.value,
                          })
                        }
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="IN">{t('India (Default Emergency Network)')}</option>
                      </select>
                    </div>

                    <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={userSettings.sos_auto_share_location}
                        onChange={(e) =>
                          setUserSettings({
                            ...userSettings,
                            sos_auto_share_location: e.target.checked,
                          })
                        }
                      />
                      <span>{t('Attach live GPS coordinates to SOS alerts')}</span>
                    </label>

                    <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={userSettings.alert_notifications_enabled}
                        onChange={(e) =>
                          setUserSettings({
                            ...userSettings,
                            alert_notifications_enabled: e.target.checked,
                          })
                        }
                      />
                      <span>{t('Monitor Open-Meteo weather threshold advisories')}</span>
                    </label>

                    <button
                      type="submit"
                      disabled={settingsSaving}
                      className="px-5 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      {settingsSaving ? t('Saving...') : t('Save Settings')}
                    </button>
                  </form>
                </div>
              )}
            </main>
          </div>

          {/* Mobile and tablet navigation */}
          <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 flex overflow-x-auto mobile-bottom-nav">
            {(
              [
                {id: 'dashboard', label: t('Home'), icon: Home},
                {id: 'map', label: t('Map'), icon: MapPin},
                {id: 'sos', label: 'SOS', icon: ShieldAlert},
                {id: 'community-sos', label: t('Community SOS Alerts'), icon: HandHeart},
                {id: 'weather', label: t('Weather'), icon: CloudSun},
                {id: 'cyclone-history', label: t('Cyclone History of India'), icon: Wind},
                {id: 'family', label: t('Family Safety'), icon: Users},
                {id: 'report', label: t('Disaster Reports'), icon: FileWarning},
                {id: 'guidelines', label: t('Safety Guidelines'), icon: BookOpen},
                {id: 'services', label: t('Emergency Helplines'), icon: PhoneCall},
                {id: 'settings', label: t('Settings'), icon: Settings},
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-w-[4.5rem] flex-1 flex-col items-center justify-center px-1 text-[10px] font-semibold cursor-pointer ${
                    active
                      ? item.id === 'sos'
                        ? 'text-red-600'
                        : 'text-slate-900'
                      : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  <span className="max-w-[4.5rem] truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}

    </div>
  );
}
