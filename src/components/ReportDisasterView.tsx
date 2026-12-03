import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import {type GpsLocationState} from '../lib/location';
import {
  deleteDisasterImage,
  resolveReportSignedUrls,
  uploadDisasterImageWithSignedUrl,
  validateDisasterImageFile,
} from '../lib/disasterStorage';
import {
  formatSupabaseDbError,
  requireAuthenticatedUserId,
  supabase,
} from '../lib/supabase';
import {
  fetchCommunityDisasterReports,
  type CommunityDisasterReport,
} from '../lib/communityDisasterReports';

interface ReportDisasterViewProps {
  userId: string;
  gps: GpsLocationState;
  onRefreshGps: () => void;
}

const DISASTER_CATEGORIES = [
  'Flood',
  'Cyclone',
  'Earthquake',
  'Landslide',
  'Fire',
  'Tsunami',
  'Other',
];

export function ReportDisasterView({
  userId,
  gps,
  onRefreshGps,
}: ReportDisasterViewProps) {
  const {t} = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState(DISASTER_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [reports, setReports] = useState<CommunityDisasterReport[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [loadingReports, setLoadingReports] = useState(true);
  const [reportLoadError, setReportLoadError] = useState<string | null>(null);
  const [reporterNamesError, setReporterNamesError] = useState<string | null>(null);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    const client = supabase;
    if (!client) return;
    setLoadingReports(true);
    setReportLoadError(null);
    try {
      await requireAuthenticatedUserId(userId);
      const {reports: rows, reporterNamesError: nameError} =
        await fetchCommunityDisasterReports(client);
      setReports(rows);
      setReporterNamesError(
        nameError ? formatSupabaseDbError(nameError) : null,
      );

      const {signedUrlMap} = await resolveReportSignedUrls(client, rows, 3600);
      setSignedUrls(signedUrlMap);
      setBrokenImages({});
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to load disaster reports.';
      setReportLoadError(formatSupabaseDbError(msg));
    } finally {
      setLoadingReports(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    const client = supabase;
    if (!client || !userId) return;
    let disposed = false;
    const channel = client
      .channel(`community-disaster-reports-feed-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'disaster_reports',
        },
        () => {
          if (!disposed) void loadReports();
        },
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          setRealtimeError(null);
          void loadReports();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeError(t('Could not connect to live report updates.'));
        }
      });

    return () => {
      disposed = true;
      void client.removeChannel(channel);
    };
  }, [loadReports, t, userId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (file) {
      const validationErr = validateDisasterImageFile(file);
      if (validationErr) {
        setErrorMsg(validationErr);
        e.target.value = '';
        return;
      }
    }
    setErrorMsg(null);
    setImageFile(file);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (file) {
      setPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const client = supabase;
    if (!client) {
      setErrorMsg('Supabase is not configured.');
      return;
    }

    if (!description.trim()) {
      setErrorMsg('Enter an incident description.');
      return;
    }

    if (gps.status !== 'ready' || gps.lat === null || gps.lng === null) {
      setErrorMsg(
        t('Real GPS coordinates are required to file a disaster report. Allow location access and retry.'),
      );
      return;
    }

    setSubmitting(true);
    let uploadedPath = '';
    try {
      const verifiedUserId = await requireAuthenticatedUserId(userId);
      let uploadedUrl = '';

      if (imageFile) {
        const uploaded = await uploadDisasterImageWithSignedUrl(
          client,
          verifiedUserId,
          imageFile,
          3600,
        );
        uploadedPath = uploaded.path;
        uploadedUrl = uploaded.signedUrl;
      }

      const nowIso = new Date().toISOString();
      const {data, error} = await client
        .from('disaster_reports')
        .insert({
          user_id: verifiedUserId,
          disaster_category: category,
          locality:
            locationLabel.trim() || `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}`,
          description: description.trim(),
          latitude: gps.lat,
          longitude: gps.lng,
          incident_photo_url: uploadedUrl,
          incident_photo_path: uploadedPath,
          status: 'SUBMITTED',
          updated_at: nowIso,
        })
        .select()
        .single();

      if (error || !data) {
        if (uploadedPath) {
          await deleteDisasterImage(client, uploadedPath);
        }
        throw new Error(error?.message || 'Could not save disaster report.');
      }

      setSuccessMsg('Disaster report saved to Supabase.');
      setDescription('');
      setLocationLabel('');
      setImageFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      await loadReports();
    } catch (err) {
      if (uploadedPath) {
        await deleteDisasterImage(client, uploadedPath);
      }
      const msg = err instanceof Error ? err.message : 'Report submission failed.';
      setErrorMsg(formatSupabaseDbError(msg));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {t('Disaster Reporting')}
          </h1>
          <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {gps.status === 'ready' && gps.lat !== null && gps.lng !== null
              ? `${t('Current GPS')}: ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`
              : t('Waiting for GPS location')}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshGps}
          className="px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
        >
          {t('Refresh GPS')}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            {t('Submit New Report')}
          </h2>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t(errorMsg)}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t(successMsg)}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {t('Disaster Category')}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
            >
              {DISASTER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {t('Landmark / Locality Name (Optional)')}
            </label>
            <input
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder={t('e.g. Ward 14 Bridge, Near Railway Crossing')}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {t('Description')}
            </label>
            <textarea
              rows={4}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('Describe severity, blocked routes, water depth, or damage...')}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {t('Incident Photo (Supabase Storage)')}
            </label>
            <label className="flex items-center justify-center gap-2 h-11 px-4 border border-dashed border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Camera className="w-4 h-4" />
              <span>{imageFile ? imageFile.name : t('Choose Image File')}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {previewUrl && (
              <img
                src={previewUrl}
                alt={t('Incident preview')}
                className="mt-2.5 w-full h-40 object-cover rounded-lg border border-slate-200"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {submitting ? t('Uploading & Saving...') : t('Submit Disaster Report')}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {t('Community Disaster Reports')}
            </h2>
            <button
              type="button"
              onClick={() => void loadReports()}
              disabled={loadingReports}
              aria-label={t('Refresh reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingReports ? 'animate-spin' : ''}`}
              />
              <span>{loadingReports ? t('Loading...') : t('Refresh')}</span>
            </button>
          </div>

          {reportLoadError && (
            <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-xs text-red-800">
              {t('Failed to load disaster reports.')}: {reportLoadError}
            </p>
          )}
          {reporterNamesError && (
            <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              {t('Could not load reporter names: {{error}}', {
                error: reporterNamesError,
              })}
            </p>
          )}
          {realtimeError && (
            <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              {t('Could not connect to live report updates.')}
            </p>
          )}

          {loadingReports ? (
            <p className="text-xs text-slate-500 py-6">{t('Loading disaster reports...')}</p>
          ) : reports.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              {t('No community disaster reports yet.')}
            </p>
          ) : (
            <div className="space-y-4">
              {reports.map((r) => {
                const resolvedPhotoUrl = signedUrls[r.id] || '';
                return (
                  <article
                    key={r.id}
                    className="p-4 border border-slate-200 rounded-lg space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {t(r.disaster_category)}
                      </span>
                      <span className="text-xs font-mono text-slate-600">
                        {t(r.status)} · {new Date(r.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {t('Reported by {{name}}', {
                        name: r.reporter_name || t('Community member'),
                      })}
                    </p>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {r.description}
                    </p>
                    {r.locality && (
                      <p className="text-xs text-slate-600">
                        <MapPin className="mr-1 inline h-3.5 w-3.5" />
                        {r.locality}
                      </p>
                    )}
                    {Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums">
                          {r.latitude.toFixed(5)}, {r.longitude.toFixed(5)}
                        </span>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${r.latitude},${r.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-900"
                        >
                          {t('Open location in Google Maps')}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                    {resolvedPhotoUrl && !brokenImages[r.id] && (
                      <img
                        src={resolvedPhotoUrl}
                        alt={t('{{category}} report', {category: t(r.disaster_category)})}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({...prev, [r.id]: true}))
                        }
                        className="w-full max-h-56 object-cover rounded-lg border border-slate-200 mt-2"
                      />
                    )}
                    {(r.incident_photo_path || r.incident_photo_url) &&
                      (!resolvedPhotoUrl || brokenImages[r.id]) && (
                        <p className="text-xs text-amber-700 mt-1">
                          {t('Private image attached — tap Refresh to renew signed link.')}
                        </p>
                      )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
