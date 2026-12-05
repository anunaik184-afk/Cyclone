import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {useTranslation} from 'react-i18next';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  Navigation,
  Phone,
  RefreshCw,
  Route as RouteIcon,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type EmergencyCategory,
  type NearbyPlace,
  fetchGoogleNearbyPlaces,
} from '../lib/googlePlaces';
import {fetchNearbyEmergencyShelters} from '../lib/emergencyShelters';
import {type MapCoordinates, fetchDrivingRoute} from '../lib/mapRouting';
import {
  INDIA_DEFAULT_CENTER,
  INDIA_DEFAULT_ZOOM,
  haversineDistanceKm,
  type GpsLocationState,
} from '../lib/location';
import {
  fetchCommunityDisasterReports,
  type CommunityDisasterReport,
} from '../lib/communityDisasterReports';
import {
  formatSupabaseDbError,
  requireAuthenticatedUserId,
  supabase,
} from '../lib/supabase';

export type {EmergencyCategory} from '../lib/googlePlaces';

interface CategoryConfig {
  id: EmergencyCategory;
  label: string;
  pinColor: string;
}

const CATEGORIES: CategoryConfig[] = [
  {id: 'hospital', label: 'Hospitals', pinColor: '#DC2626'},
  {id: 'clinic', label: 'Clinics', pinColor: '#E11D48'},
  {id: 'emergency_shelter', label: 'Emergency Shelters', pinColor: '#D97706'},
  {id: 'cyclone_shelter', label: 'Cyclone Shelters', pinColor: '#EA580C'},
  {id: 'police', label: 'Police Stations', pinColor: '#1D4ED8'},
  {id: 'fire_station', label: 'Fire Stations', pinColor: '#B91C1C'},
  {id: 'relief_centre', label: 'Disaster Relief Centres', pinColor: '#0F766E'},
];
const FILTER_CATEGORIES = CATEGORIES.filter(
  ({id}) => id !== 'cyclone_shelter' && id !== 'relief_centre',
);

const SEARCH_RADII_KM = [5, 10, 20, 50] as const;

interface RouteSummary {
  placeName: string;
  distanceKm: number;
  durationMinutes: number;
}

interface LiveMapViewProps {
  userId: string | null;
  gps: GpsLocationState;
  onRefreshGps: () => void;
  initialCategory?: EmergencyCategory;
}

interface LastPlacesSearch {
  center: MapCoordinates;
  categories: string;
  radiusKm: number;
}

export function LiveMapView({
  userId,
  gps,
  onRefreshGps,
  initialCategory = 'hospital',
}: LiveMapViewProps) {
  const {t, i18n} = useTranslation();
  const map = useMap();
  const mapsLibrary = useMapsLibrary('maps');
  const placesLibrary = useMapsLibrary('places');
  const [selectedCategories, setSelectedCategories] = useState<
    EmergencyCategory[]
  >([initialCategory]);
  const [radiusKm, setRadiusKm] = useState<number>(10);
  const [places, setPlaces] = useState<NearbyPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<NearbyPlace | null>(null);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [disasterReports, setDisasterReports] = useState<
    CommunityDisasterReport[]
  >([]);
  const [selectedDisasterReport, setSelectedDisasterReport] =
    useState<CommunityDisasterReport | null>(null);
  const [loadingDisasterReports, setLoadingDisasterReports] = useState(false);
  const [disasterReportsError, setDisasterReportsError] = useState<string | null>(
    null,
  );
  const [reporterNamesError, setReporterNamesError] = useState<string | null>(
    null,
  );
  const [disasterReportsRealtimeError, setDisasterReportsRealtimeError] =
    useState<string | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routePath, setRoutePath] = useState<[number, number][]>([]);
  const [zoom, setZoom] = useState(INDIA_DEFAULT_ZOOM);
  const [center, setCenter] = useState<MapCoordinates>(INDIA_DEFAULT_CENTER);
  const placesRequestIdRef = useRef(0);
  const lastPlacesSearchRef = useRef<LastPlacesSearch | null>(null);
  const inFlightPlacesSearchRef = useRef<LastPlacesSearch | null>(null);
  const previousInitialCategoryRef = useRef(initialCategory);
  const routeAbortRef = useRef<AbortController | null>(null);
  const shelterSearchAbortRef = useRef<AbortController | null>(null);

  const loadCommunityReports = useCallback(async () => {
    const client = supabase;
    if (!client || !userId) {
      setDisasterReports([]);
      setLoadingDisasterReports(false);
      return;
    }

    setLoadingDisasterReports(true);
    setDisasterReportsError(null);
    try {
      await requireAuthenticatedUserId(userId);
      const result = await fetchCommunityDisasterReports(client);
      setDisasterReports(result.reports);
      setReporterNamesError(
        result.reporterNamesError
          ? formatSupabaseDbError(result.reporterNamesError)
          : null,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to load disaster reports.';
      setDisasterReportsError(formatSupabaseDbError(message));
    } finally {
      setLoadingDisasterReports(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadCommunityReports();
  }, [loadCommunityReports]);

  useEffect(() => {
    const client = supabase;
    if (!client || !userId) return;
    let disposed = false;
    const channel = client
      .channel(`community-disaster-reports-map-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'disaster_reports',
        },
        () => {
          if (!disposed) void loadCommunityReports();
        },
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          setDisasterReportsRealtimeError(null);
          void loadCommunityReports();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setDisasterReportsRealtimeError(
            t('Could not connect to live report updates.'),
          );
        }
      });

    return () => {
      disposed = true;
      void client.removeChannel(channel);
    };
  }, [loadCommunityReports, t, userId]);

  useEffect(() => {
    if (previousInitialCategoryRef.current === initialCategory) return;
    previousInitialCategoryRef.current = initialCategory;
    setSelectedCategories([initialCategory]);
  }, [initialCategory]);

  const searchEmergencyPlaces = useCallback(
    async (force = false) => {
      if (gps.status !== 'ready' || gps.lat === null || gps.lng === null) {
        placesRequestIdRef.current += 1;
        shelterSearchAbortRef.current?.abort();
        shelterSearchAbortRef.current = null;
        inFlightPlacesSearchRef.current = null;
        lastPlacesSearchRef.current = null;
        setPlaces([]);
        setSelectedPlace(null);
        setPlacesError(null);
        setLoadingPlaces(false);
        return;
      }

      if (
        !placesLibrary &&
        selectedCategories.some((category) => category !== 'emergency_shelter')
      ) {
        setLoadingPlaces(true);
        return;
      }

      const searchCenter = {lat: gps.lat, lng: gps.lng};
      const categorySignature = [...selectedCategories].sort().join(',');
      const lastSearch =
        inFlightPlacesSearchRef.current ?? lastPlacesSearchRef.current;
      const movedKm = lastSearch
        ? haversineDistanceKm(
            lastSearch.center.lat,
            lastSearch.center.lng,
            searchCenter.lat,
            searchCenter.lng,
          )
        : Number.POSITIVE_INFINITY;
      if (
        !force &&
        lastSearch &&
        lastSearch.categories === categorySignature &&
        lastSearch.radiusKm === radiusKm &&
        movedKm < 0.1
      ) {
        return;
      }

      const requestId = ++placesRequestIdRef.current;
      const searchSnapshot = {
        center: searchCenter,
        categories: categorySignature,
        radiusKm,
      };
      inFlightPlacesSearchRef.current = searchSnapshot;
      setLoadingPlaces(true);
      setPlacesError(null);
      setSelectedPlace(null);
      setRouteSummary(null);
      setRouteError(null);
      setRoutePath([]);
      setRouteLoading(false);
      routeAbortRef.current?.abort();
      shelterSearchAbortRef.current?.abort();
      const shelterSearchController = new AbortController();
      shelterSearchAbortRef.current = shelterSearchController;

      try {
        const results = await Promise.allSettled(
          selectedCategories.map((category) => {
            if (category === 'emergency_shelter') {
              return fetchNearbyEmergencyShelters(
                searchCenter,
                radiusKm,
                shelterSearchController.signal,
              );
            }
            if (!placesLibrary) {
              return Promise.reject(
                new Error('Google Places is not ready to search this category.'),
              );
            }
            return fetchGoogleNearbyPlaces(
              placesLibrary,
              category,
              searchCenter,
              radiusKm,
              i18n.resolvedLanguage || 'en',
            );
          }),
        );
        if (requestId !== placesRequestIdRef.current) return;

        const placesById = new Map<string, NearbyPlace>();
        const errors: string[] = [];
        results.forEach((result, index) => {
          const category = selectedCategories[index];
          if (result.status === 'rejected') {
            const reason =
              result.reason instanceof Error
                ? result.reason.message
                : String(result.reason);
            const label = CATEGORIES.find(
              (item) => item.id === category,
            )?.label;
            errors.push(
              shelterOnly ? reason : `${t(label ?? category)}: ${reason}`,
            );
            return;
          }

          for (const place of result.value) {
            const existingPlace = placesById.get(place.id);
            if (existingPlace) {
              if (!existingPlace.categories.includes(category)) {
                existingPlace.categories.push(category);
              }
            } else {
              placesById.set(place.id, place);
            }
          }
        });

        const foundPlaces = [...placesById.values()].sort(
          (a, b) => a.distanceKm - b.distanceKm,
        );
        setPlaces(foundPlaces);
        setPlacesError(
          errors.length > 0
            ? shelterOnly
              ? errors[0]
              : errors.join(' · ')
            : null,
        );
        setSelectedPlace(foundPlaces[0] ?? null);
      } finally {
        if (shelterSearchAbortRef.current === shelterSearchController) {
          shelterSearchAbortRef.current = null;
        }
        if (requestId === placesRequestIdRef.current) {
          inFlightPlacesSearchRef.current = null;
          lastPlacesSearchRef.current = searchSnapshot;
          setLoadingPlaces(false);
        }
      }
    },
    [
      gps.lat,
      gps.lng,
      gps.status,
      i18n.resolvedLanguage,
      placesLibrary,
      radiusKm,
      selectedCategories,
      t,
    ],
  );

  useEffect(() => {
    void searchEmergencyPlaces();
  }, [searchEmergencyPlaces]);

  useEffect(
    () => () => {
      placesRequestIdRef.current += 1;
      inFlightPlacesSearchRef.current = null;
      routeAbortRef.current?.abort();
      shelterSearchAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (gps.status === 'ready' && gps.lat !== null && gps.lng !== null) {
      const gpsCenter = {lat: gps.lat, lng: gps.lng};
      setCenter(gpsCenter);
      setZoom(13);
      map?.setCenter(gpsCenter);
      map?.setZoom(13);
    }
  }, [gps.status, gps.lat, gps.lng, map]);

  const handleComputeDirections = async (destination: NearbyPlace) => {
    if (gps.status !== 'ready' || gps.lat === null || gps.lng === null) {
      onRefreshGps();
      return;
    }

    routeAbortRef.current?.abort();
    const controller = new AbortController();
    routeAbortRef.current = controller;
    setRouteError(null);
    setRouteSummary(null);
    setRoutePath([]);
    setRouteLoading(true);

    try {
      const route = await fetchDrivingRoute(
        {lat: gps.lat, lng: gps.lng},
        {lat: destination.lat, lng: destination.lng},
        controller.signal,
      );
      if (controller.signal.aborted) return;

      const googlePath = route.coordinates.map(
        ([lng, lat]) => [lat, lng] as [number, number],
      );
      setRoutePath(googlePath);
      setRouteSummary({
        placeName: destination.name || t('Unnamed mapped place'),
        distanceKm: route.distanceMeters / 1000,
        durationMinutes: Math.round(route.durationSeconds / 60),
      });
      const bounds = route.coordinates.reduce(
        (result, [lng, lat]) => ({
          north: Math.max(result.north, lat),
          south: Math.min(result.south, lat),
          east: Math.max(result.east, lng),
          west: Math.min(result.west, lng),
        }),
        {north: -90, south: 90, east: -180, west: 180},
      );
      map?.fitBounds(bounds, 32);
    } catch (error) {
      if (!controller.signal.aborted) {
        const reason =
          error instanceof Error ? error.message : 'Unexpected routing error.';
        setRouteError(reason);
      }
    } finally {
      if (!controller.signal.aborted) {
        setRouteLoading(false);
      }
    }
  };

  const handleRefreshGps = () => {
    if (gps.status === 'ready' && gps.lat !== null && gps.lng !== null) {
      const gpsCenter = {lat: gps.lat, lng: gps.lng};
      setCenter(gpsCenter);
      setZoom(14);
      map?.setCenter(gpsCenter);
      map?.setZoom(14);
    }
    onRefreshGps();
  };

  const handleCenterIndia = () => {
    setCenter(INDIA_DEFAULT_CENTER);
    setZoom(INDIA_DEFAULT_ZOOM);
    map?.setCenter(INDIA_DEFAULT_CENTER);
    map?.setZoom(INDIA_DEFAULT_ZOOM);
  };

  const handleSelectPlace = (place: NearbyPlace) => {
    setSelectedDisasterReport(null);
    setSelectedPlace(place);
    setCenter({lat: place.lat, lng: place.lng});
    setZoom(15);
    map?.setCenter({lat: place.lat, lng: place.lng});
    map?.setZoom(15);
  };

  const handleSelectDisasterReport = (report: CommunityDisasterReport) => {
    setSelectedPlace(null);
    setSelectedDisasterReport(report);
    setCenter({lat: report.latitude, lng: report.longitude});
    setZoom(15);
    map?.setCenter({lat: report.latitude, lng: report.longitude});
    map?.setZoom(15);
  };

  const toggleCategory = (category: EmergencyCategory) => {
    setSelectedCategories((current) => {
      if (current.includes(category)) {
        return current.length > 1
          ? current.filter((item) => item !== category)
          : current;
      }
      return [...current, category];
    });
  };

  const getGoogleDirectionsUrl = (place: NearbyPlace) => {
    const params = new URLSearchParams({
      api: '1',
      destination: `${place.lat},${place.lng}`,
      travelmode: 'driving',
    });
    if (place.source === 'google_places') {
      params.set('destination_place_id', place.id);
    }
    if (gps.status === 'ready' && gps.lat !== null && gps.lng !== null) {
      params.set('origin', `${gps.lat},${gps.lng}`);
    }
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  };

  const activeCategoryConfig =
    CATEGORIES.find((item) => selectedCategories.includes(item.id)) ??
    CATEGORIES[0];
  const hasGps =
    gps.status === 'ready' && gps.lat !== null && gps.lng !== null;
  const shelterOnly =
    selectedCategories.length === 1 &&
    selectedCategories[0] === 'emergency_shelter';
  const nextSearchRadius = SEARCH_RADII_KM.find((radius) => radius > radiusKm);

  useEffect(() => {
    if (!map || !mapsLibrary || routePath.length === 0) return;

    const routeLine = new mapsLibrary.Polyline({
      path: routePath.map(([lat, lng]) => ({lat, lng})),
      strokeColor: '#DC2626',
      strokeWeight: 5,
      strokeOpacity: 0.9,
    });
    routeLine.setMap(map);
    return () => routeLine.setMap(null);
  }, [map, mapsLibrary, routePath]);

  useEffect(() => {
    if (
      !map ||
      !mapsLibrary ||
      !hasGps ||
      gps.lat === null ||
      gps.lng === null ||
      !gps.accuracyMeters
    ) {
      return;
    }

    const accuracyCircle = new mapsLibrary.Circle({
      center: {lat: gps.lat, lng: gps.lng},
      radius: gps.accuracyMeters,
      strokeColor: '#2563EB',
      strokeOpacity: 0.8,
      strokeWeight: 1,
      fillColor: '#2563EB',
      fillOpacity: 0.1,
    });
    accuracyCircle.setMap(map);
    return () => accuracyCircle.setMap(null);
  }, [gps.accuracyMeters, gps.lat, gps.lng, hasGps, map, mapsLibrary]);

  return (
    <div className="space-y-4">
      {gps.status === 'ready' && !gps.insideIndia && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {t('Device GPS is outside India')} ({gps.lat?.toFixed(4)},{' '}
                {gps.lng?.toFixed(4)})
              </p>
              <p className="text-amber-900 mt-0.5">
                {t('CycloneSafe is optimized for Indian emergency services. Nearby Google Places results are still searched around your GPS location.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCenterIndia}
            className="px-3 py-1.5 bg-amber-900 text-white rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('Focus India Map')}
          </button>
        </div>
      )}

      {gps.errorMessage && (
        <div
          role={gps.status === 'denied' ? 'alert' : 'status'}
          className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p>{t(gps.errorMessage)}</p>
          <button
            type="button"
            onClick={onRefreshGps}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-amber-300 rounded-lg font-semibold whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('Refresh GPS')}
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 max-w-full">
          {FILTER_CATEGORIES.map((item) => {
            const isSelected = selectedCategories.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleCategory(item.id)}
                aria-pressed={isSelected}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full"
                  style={{backgroundColor: item.pinColor}}
                />
                {t(item.label)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            {t('Search radius')}
            <select
              value={radiusKm}
              onChange={(event) => setRadiusKm(Number(event.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              {SEARCH_RADII_KM.map((radius) => (
                <option key={radius} value={radius}>
                  {radius} km
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void searchEmergencyPlaces(true)}
            disabled={loadingPlaces || !hasGps}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('Search Nearby Places')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden relative z-0 isolate min-h-[460px] h-[560px]">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            center={center}
            zoom={zoom}
            onCameraChanged={(event) => {
              setCenter(event.detail.center);
              setZoom(event.detail.zoom);
            }}
            gestureHandling="greedy"
            zoomControl={false}
            style={{width: '100%', height: '100%'}}
          >
            {hasGps && gps.lat !== null && gps.lng !== null && (
              <AdvancedMarker
                position={{lat: gps.lat, lng: gps.lng}}
                title={t('Your Live GPS Location')}
              >
                <Pin
                  background="#2563EB"
                  borderColor="#1E3A8A"
                  glyphColor="#FFFFFF"
                />
              </AdvancedMarker>
            )}

            {places.map((place) => {
              const placeCategory =
                CATEGORIES.find((item) =>
                  place.categories.includes(item.id),
                ) ?? activeCategoryConfig;
              return (
                <AdvancedMarker
                  key={place.id}
                  position={{lat: place.lat, lng: place.lng}}
                  title={place.name || t('Unnamed mapped place')}
                  onClick={() => {
                    setSelectedDisasterReport(null);
                    setSelectedPlace(place);
                  }}
                >
                  <Pin
                    background={placeCategory.pinColor}
                    borderColor="#0F172A"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              );
            })}

            {disasterReports
              .filter(
                (report) =>
                  Number.isFinite(report.latitude) &&
                  Number.isFinite(report.longitude),
              )
              .map((report) => (
                <AdvancedMarker
                  key={`disaster-report-${report.id}`}
                  position={{lat: report.latitude, lng: report.longitude}}
                  title={`${t(report.disaster_category)} · ${report.locality || t('Community Disaster Reports')}`}
                  onClick={() => handleSelectDisasterReport(report)}
                >
                  <Pin
                    background="#7C3AED"
                    borderColor="#4C1D95"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              ))}

            {selectedPlace && (
              <InfoWindow
                position={{lat: selectedPlace.lat, lng: selectedPlace.lng}}
                onCloseClick={() => setSelectedPlace(null)}
              >
                <div className="max-w-[260px] text-slate-900">
                  <p className="font-semibold text-sm">
                    {selectedPlace.name || t('Unnamed mapped place')}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {selectedPlace.address || t('Address unavailable')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {selectedPlace.shelterKind
                      ? t(selectedPlace.shelterKind)
                      : selectedPlace.categories
                        .map((category) => {
                          const categoryConfig = CATEGORIES.find(
                            (item) => item.id === category,
                          );
                          return t(categoryConfig?.label ?? category);
                        })
                        .join(', ')}
                    {' · '}
                    {selectedPlace.distanceKm.toFixed(2)} km
                  </p>
                  {selectedPlace.source === 'openstreetmap' && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t('Coordinates')}: {selectedPlace.lat.toFixed(5)},{' '}
                      {selectedPlace.lng.toFixed(5)}
                    </p>
                  )}
                  {selectedPlace.operator && (
                    <p className="text-xs text-slate-600 mt-0.5">
                      {t('Operator')}: {selectedPlace.operator}
                    </p>
                  )}
                  {selectedPlace.source === 'openstreetmap' && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t('OpenStreetMap community-mapped; not independently official-verified')}
                    </p>
                  )}
                  {selectedPlace.phone && (
                    <a
                      href={`tel:${selectedPlace.phone}`}
                      className="mt-1 inline-block text-xs font-medium text-blue-700 underline"
                    >
                      {selectedPlace.phone}
                    </a>
                  )}
                  <a
                    href={getGoogleDirectionsUrl(selectedPlace)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 underline"
                  >
                    {t('Directions in Google Maps')}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </InfoWindow>
            )}

            {selectedDisasterReport && (
              <InfoWindow
                position={{
                  lat: selectedDisasterReport.latitude,
                  lng: selectedDisasterReport.longitude,
                }}
                onCloseClick={() => setSelectedDisasterReport(null)}
              >
                <div className="max-w-[280px] space-y-1 text-slate-900">
                  <p className="font-semibold text-sm">
                    {t(selectedDisasterReport.disaster_category)}
                  </p>
                  {selectedDisasterReport.locality && (
                    <p className="text-xs text-slate-700">
                      {selectedDisasterReport.locality}
                    </p>
                  )}
                  <p className="text-xs text-slate-700">
                    {selectedDisasterReport.description}
                  </p>
                  <p className="text-xs text-slate-500">
                    {t('Reported by {{name}}', {
                      name:
                        selectedDisasterReport.reporter_name ||
                        t('Community member'),
                    })}
                    {' · '}
                    {new Date(selectedDisasterReport.created_at).toLocaleString()}
                  </p>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${selectedDisasterReport.latitude},${selectedDisasterReport.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 underline"
                  >
                    {t('Open location in Google Maps')}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>

          <div className="absolute right-3 top-3 z-20 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleRefreshGps}
              title={t('Refresh GPS location')}
              aria-label={t('Refresh GPS location')}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 shadow-sm hover:bg-slate-50 cursor-pointer"
            >
              <Crosshair className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const nextZoom = Math.min(20, zoom + 1);
                setZoom(nextZoom);
                map?.setZoom(nextZoom);
              }}
              title={t('Zoom In')}
              aria-label={t('Zoom In')}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 shadow-sm hover:bg-slate-50 cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const nextZoom = Math.max(3, zoom - 1);
                setZoom(nextZoom);
                map?.setZoom(nextZoom);
              }}
              title={t('Zoom Out')}
              aria-label={t('Zoom Out')}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 shadow-sm hover:bg-slate-50 cursor-pointer"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col h-[560px]">
          <div className="p-4 border-b border-slate-200">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              {t('Nearby emergency places')}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {hasGps
                ? t('Within {{radius}} km of your GPS location', {
                    radius: radiusKm,
                  })
                : t('Current GPS location is required to search nearby places.')}
              {' · '}
              <a
                href="https://maps.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                {t('Google Maps')}
              </a>
            </p>
            {selectedCategories.includes('emergency_shelter') && (
              <p className="mt-1 text-[11px] text-slate-500">
                {t('Emergency shelters are community-mapped in OpenStreetMap; coverage may be incomplete and entries are not independently official-verified.')}{' '}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  {t('© OpenStreetMap contributors')}
                </a>
              </p>
            )}
          </div>

          {routeSummary && (
            <div className="mx-4 mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950">
              <div className="flex items-center gap-1.5 font-semibold">
                <RouteIcon className="w-3.5 h-3.5" />
                <span>
                  {t('Route to {{place}}', {place: routeSummary.placeName})}
                </span>
              </div>
              <p className="font-mono tabular-nums mt-1">
                {routeSummary.distanceKm.toFixed(2)} km · {t('approx.')} {routeSummary.durationMinutes} {t('min drive')}
              </p>
            </div>
          )}

          {routeError && (
            <div
              role="alert"
              className="mx-4 mt-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              {t('Route computation error: {{reason}}', {reason: routeError})}
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
            {userId && (
              <section className="mb-2 rounded-lg border border-violet-100 bg-violet-50/60">
                <div className="flex items-center justify-between gap-2 p-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      {t('Community Disaster Reports')} ({disasterReports.length})
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {t('Select a community report to view it on the map.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadCommunityReports()}
                    disabled={loadingDisasterReports}
                    aria-label={t('Refresh reports')}
                    className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loadingDisasterReports ? 'animate-spin' : ''}`}
                    />
                    {loadingDisasterReports ? t('Loading...') : t('Refresh')}
                  </button>
                </div>

                {loadingDisasterReports && (
                  <p className="px-3 pb-3 text-xs text-slate-600">
                    {t('Loading community reports...')}
                  </p>
                )}
                {disasterReportsError && (
                  <p role="alert" className="mx-3 mb-3 rounded bg-red-50 p-2 text-xs text-red-800">
                    {t('Failed to load disaster reports.')}: {disasterReportsError}
                  </p>
                )}
                {reporterNamesError && (
                  <p role="status" className="mx-3 mb-3 rounded bg-amber-50 p-2 text-xs text-amber-900">
                    {t('Could not load reporter names: {{error}}', {
                      error: reporterNamesError,
                    })}
                  </p>
                )}
                {disasterReportsRealtimeError && (
                  <p role="status" className="mx-3 mb-3 rounded bg-amber-50 p-2 text-xs text-amber-900">
                    {disasterReportsRealtimeError}
                  </p>
                )}
                {!loadingDisasterReports &&
                  !disasterReportsError &&
                  disasterReports.length === 0 && (
                    <p className="px-3 pb-3 text-xs text-slate-600">
                      {t('No community disaster reports yet.')}
                    </p>
                  )}
                {disasterReports.map((report) => (
                  <button
                    key={report.id}
                    type="button"
                    onClick={() => handleSelectDisasterReport(report)}
                    className={`w-full border-t border-violet-100 p-3 text-left transition-colors ${
                      selectedDisasterReport?.id === report.id
                        ? 'bg-violet-100'
                        : 'hover:bg-violet-50'
                    }`}
                  >
                    <span className="block text-xs font-semibold text-slate-900">
                      {t(report.disaster_category)}
                      {report.locality ? ` · ${report.locality}` : ''}
                    </span>
                    <span className="mt-0.5 block line-clamp-2 text-xs text-slate-700">
                      {report.description}
                    </span>
                    <span className="mt-1 block text-[11px] text-slate-500">
                      {new Date(report.created_at).toLocaleString()}
                    </span>
                  </button>
                ))}
              </section>
            )}

            {loadingPlaces && (
              <div className="p-6 text-center text-xs text-slate-500">
                {t('Searching for nearby places...')}
              </div>
            )}

            {!loadingPlaces && gps.status !== 'ready' && (
              <div
                role={gps.status === 'denied' ? 'alert' : 'status'}
                className="p-4 text-xs text-amber-900 bg-amber-50 rounded-lg m-2"
              >
                {gps.status === 'denied'
                  ? t('Location permission denied. Allow browser location access to search for nearby emergency places.')
                  : gps.errorMessage
                    ? t(gps.errorMessage)
                    : t('Waiting for your current GPS location to search nearby places.')}
              </div>
            )}

            {!loadingPlaces && placesError && (
              <div
                role="alert"
                className="p-4 text-xs text-red-700 bg-red-50 rounded-lg m-2"
              >
                {shelterOnly
                  ? placesError
                  : t('Some nearby-place searches failed: {{reason}}', {
                      reason: placesError,
                    })}
                {selectedCategories.includes('emergency_shelter') && hasGps && (
                  <button
                    type="button"
                    onClick={() => void searchEmergencyPlaces(true)}
                    disabled={loadingPlaces}
                    className="mt-3 rounded-md border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                  >
                    {t('Retry')}
                  </button>
                )}
              </div>
            )}

            {!loadingPlaces &&
              shelterOnly &&
              hasGps &&
              !placesError &&
              places.length === 0 && (
                <div className="m-2 rounded-lg bg-amber-50 p-4 text-center text-xs text-amber-950">
                  <p className="font-semibold">
                    {t('No mapped emergency shelters found within this radius.')}
                  </p>
                  <p className="mt-1">
                    {t('OpenStreetMap shelter data may be incomplete in this area. No unverified buildings are shown as shelters.')}
                  </p>
                  {nextSearchRadius && (
                    <button
                      type="button"
                      onClick={() => setRadiusKm(nextSearchRadius)}
                      className="mt-3 rounded-md border border-amber-300 bg-white px-3 py-1.5 font-semibold hover:bg-amber-100"
                    >
                      {t('Search within {{radius}} km', {
                        radius: nextSearchRadius,
                      })}
                    </button>
                  )}
                </div>
              )}

            {!loadingPlaces &&
              !shelterOnly &&
              gps.status === 'ready' &&
              !placesError &&
              places.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  {t('No real places were returned within {{radius}} km. Try a larger search radius or another category.', {
                    radius: radiusKm,
                  })}
                </div>
              )}

            {!loadingPlaces &&
              places.map((place) => (
                <div
                  key={place.id}
                  className={`p-3 rounded-lg transition-colors ${
                    selectedPlace?.id === place.id
                      ? 'bg-slate-100'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectPlace(place)}
                    className="w-full text-left cursor-pointer"
                  >
                    <p className="text-sm font-semibold text-slate-900">
                      {place.name || t('Unnamed mapped place')}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {place.address || t('Address unavailable')}
                    </p>
                    <p className="text-xs text-slate-500 mt-1.5">
                      {place.shelterKind
                        ? t(place.shelterKind)
                        : place.categories
                            .map((category) => {
                              const categoryConfig = CATEGORIES.find(
                                (item) => item.id === category,
                              );
                              return t(categoryConfig?.label ?? category);
                            })
                            .join(', ')}
                      {' · '}
                      {place.distanceKm.toFixed(2)} km
                      {' · '}
                      {place.source === 'openstreetmap'
                        ? t('OpenStreetMap community-mapped; not independently official-verified')
                        : t('Google Places')}
                    </p>
                    {place.source === 'openstreetmap' && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t('Coordinates')}: {place.lat.toFixed(5)},{' '}
                        {place.lng.toFixed(5)}
                      </p>
                    )}
                    {place.operator && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {t('Operator')}: {place.operator}
                      </p>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-2 mt-2.5">
                    {place.phone && (
                      <a
                        href={`tel:${place.phone}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{place.phone}</span>
                      </a>
                    )}

                    <button
                      type="button"
                      disabled={routeLoading}
                      onClick={() => void handleComputeDirections(place)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <RouteIcon className="w-3 h-3" />
                      <span>
                        {routeLoading ? t('Routing...') : t('Route')}
                      </span>
                    </button>

                    <a
                      href={getGoogleDirectionsUrl(place)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
                    >
                      <span>{t('Directions in Google Maps')}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
