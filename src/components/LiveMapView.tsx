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
import {type MapCoordinates, fetchDrivingRoute} from '../lib/mapRouting';
import {
  INDIA_DEFAULT_CENTER,
  INDIA_DEFAULT_ZOOM,
  haversineDistanceKm,
  type GpsLocationState,
} from '../lib/location';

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

const SEARCH_RADII_KM = [5, 10, 25] as const;

interface RouteSummary {
  placeName: string;
  distanceKm: number;
  durationMinutes: number;
}

interface LiveMapViewProps {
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
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routePath, setRoutePath] = useState<[number, number][]>([]);
  const [zoom, setZoom] = useState(INDIA_DEFAULT_ZOOM);
  const [center, setCenter] = useState<MapCoordinates>(INDIA_DEFAULT_CENTER);
  const placesRequestIdRef = useRef(0);
  const lastPlacesSearchRef = useRef<LastPlacesSearch | null>(null);
  const previousInitialCategoryRef = useRef(initialCategory);
  const routeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (previousInitialCategoryRef.current === initialCategory) return;
    previousInitialCategoryRef.current = initialCategory;
    setSelectedCategories([initialCategory]);
  }, [initialCategory]);

  const searchEmergencyPlaces = useCallback(
    async (force = false) => {
      if (gps.status !== 'ready' || gps.lat === null || gps.lng === null) {
        placesRequestIdRef.current += 1;
        lastPlacesSearchRef.current = null;
        setPlaces([]);
        setSelectedPlace(null);
        setPlacesError(null);
        setLoadingPlaces(false);
        return;
      }

      if (!placesLibrary) {
        setLoadingPlaces(true);
        return;
      }

      const searchCenter = {lat: gps.lat, lng: gps.lng};
      const categorySignature = [...selectedCategories].sort().join(',');
      const lastSearch = lastPlacesSearchRef.current;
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
      lastPlacesSearchRef.current = {
        center: searchCenter,
        categories: categorySignature,
        radiusKm,
      };
      setLoadingPlaces(true);
      setPlacesError(null);
      setSelectedPlace(null);
      setRouteSummary(null);
      setRouteError(null);
      setRoutePath([]);
      setRouteLoading(false);
      routeAbortRef.current?.abort();

      try {
        const results = await Promise.allSettled(
          selectedCategories.map((category) =>
            fetchGoogleNearbyPlaces(
              placesLibrary,
              category,
              searchCenter,
              radiusKm,
              i18n.resolvedLanguage || 'en',
            ),
          ),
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
            errors.push(`${t(label ?? category)}: ${reason}`);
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
        setPlacesError(errors.length > 0 ? errors.join(' · ') : null);
        setSelectedPlace(foundPlaces[0] ?? null);
      } finally {
        if (requestId === placesRequestIdRef.current) {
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
      routeAbortRef.current?.abort();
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

  const handleRecenterOnUser = () => {
    if (gps.status === 'ready' && gps.lat !== null && gps.lng !== null) {
      const gpsCenter = {lat: gps.lat, lng: gps.lng};
      setCenter(gpsCenter);
      setZoom(14);
      map?.setCenter(gpsCenter);
      map?.setZoom(14);
      return;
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
    setSelectedPlace(place);
    setCenter({lat: place.lat, lng: place.lng});
    setZoom(15);
    map?.setCenter({lat: place.lat, lng: place.lng});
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
      destination_place_id: place.id,
      travelmode: 'driving',
    });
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
          {CATEGORIES.map((item) => {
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
                  onClick={() => setSelectedPlace(place)}
                >
                  <Pin
                    background={placeCategory.pinColor}
                    borderColor="#0F172A"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              );
            })}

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
          </GoogleMap>

          <div className="absolute right-3 top-3 z-20 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleRecenterOnUser}
              title={t('Center on Current GPS Location')}
              aria-label={t('Center on Current GPS Location')}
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
            {loadingPlaces && (
              <div className="p-6 text-center text-xs text-slate-500">
                {t('Searching Google Places...')}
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
                {t('Some Google Places searches failed: {{reason}}', {
                  reason: placesError,
                })}
              </div>
            )}

            {!loadingPlaces &&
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
                      {place.categories
                        .map((category) => {
                          const categoryConfig = CATEGORIES.find(
                            (item) => item.id === category,
                          );
                          return t(categoryConfig?.label ?? category);
                        })
                        .join(', ')}
                      {' · '}
                      {place.distanceKm.toFixed(2)} km
                    </p>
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
