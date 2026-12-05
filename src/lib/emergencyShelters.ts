import {haversineDistanceKm} from './location';
import type {NearbyPlace} from './googlePlaces';
import type {MapCoordinates} from './mapRouting';

const API_URL = '/api/emergency-shelters';
const CACHE_DURATION_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 40;
const SEARCH_RADII_KM = [5, 10, 20, 50];
const shelterCache = new Map<
  string,
  {expiresAt: number; shelters: NearbyPlace[]}
>();
interface InFlightShelterRequest {
  controller: AbortController;
  promise: Promise<NearbyPlace[]>;
  consumers: number;
}
const inFlightShelterRequests = new Map<string, InFlightShelterRequest>();

interface ApiResponse {
  shelters?: unknown;
}

interface ProviderDiagnostic {
  provider: string;
  status: number | null;
  contentType: string | null;
  preview: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isProviderDiagnostic(value: unknown): value is ProviderDiagnostic {
  return (
    isRecord(value) &&
    typeof value.provider === 'string' &&
    (typeof value.status === 'number' || value.status === null) &&
    (typeof value.contentType === 'string' || value.contentType === null) &&
    typeof value.preview === 'string' &&
    value.preview.length <= 240
  );
}

function logApiFailure(
  response: Response,
  errorBody?: unknown,
): void {
  const body = isRecord(errorBody) ? errorBody : null;
  const diagnostic =
    body && isProviderDiagnostic(body.diagnostic) ? body.diagnostic : undefined;
  console.warn('[shelter-search] API request failed', {
    apiStatus: response.status,
    apiContentType: response.headers.get('content-type'),
    errorCode: body && typeof body.code === 'string' ? body.code : undefined,
    provider: diagnostic?.provider,
    providerStatus: diagnostic?.status,
    providerContentType: diagnostic?.contentType,
    preview: diagnostic?.preview,
  });
}

function isValidCoordinates(center: MapCoordinates): boolean {
  return (
    Number.isFinite(center.lat) &&
    center.lat >= -90 &&
    center.lat <= 90 &&
    Number.isFinite(center.lng) &&
    center.lng >= -180 &&
    center.lng <= 180
  );
}

function cacheKey(center: MapCoordinates, radiusKm: number): string {
  return `${center.lat.toFixed(5)}:${center.lng.toFixed(5)}:${radiusKm}`;
}

function isNearbyPlace(value: unknown): value is NearbyPlace {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const place = value as Record<string, unknown>;
  return (
    typeof place.id === 'string' &&
    typeof place.name === 'string' &&
    typeof place.address === 'string' &&
    (typeof place.phone === 'string' || place.phone === null) &&
    typeof place.lat === 'number' &&
    Number.isFinite(place.lat) &&
    place.lat >= -90 &&
    place.lat <= 90 &&
    typeof place.lng === 'number' &&
    Number.isFinite(place.lng) &&
    place.lng >= -180 &&
    place.lng <= 180 &&
    typeof place.distanceKm === 'number' &&
    Number.isFinite(place.distanceKm) &&
    place.distanceKm >= 0 &&
    Array.isArray(place.categories) &&
    place.categories.includes('emergency_shelter') &&
    place.source === 'openstreetmap' &&
    (place.shelterKind === undefined || typeof place.shelterKind === 'string') &&
    (place.operator === undefined ||
      place.operator === null ||
      typeof place.operator === 'string')
  );
}

function isJsonContentType(response: Response): boolean {
  const contentType = response.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase();
  return (
    contentType === 'application/json' || Boolean(contentType?.endsWith('+json'))
  );
}

function messageForHttpStatus(status: number): string {
  if (status === 429) {
    return 'Emergency shelter searches are temporarily rate-limited. Please try again shortly.';
  }
  if (status === 504) {
    return 'The emergency shelter search timed out. Please try again.';
  }
  if (status >= 500) {
    return 'Emergency shelter data is temporarily unavailable. Please try again shortly.';
  }
  return 'The emergency shelter API returned an invalid response.';
}

function cachedShelters(
  shelters: NearbyPlace[],
  center: MapCoordinates,
  radiusKm: number,
): NearbyPlace[] {
  return shelters
    .map((place) => ({
      ...place,
      distanceKm: haversineDistanceKm(
        center.lat,
        center.lng,
        place.lat,
        place.lng,
      ),
    }))
    .filter((place) => place.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

function pruneCache(now: number): void {
  for (const [key, entry] of shelterCache) {
    if (entry.expiresAt <= now) shelterCache.delete(key);
  }
  while (shelterCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = shelterCache.keys().next().value;
    if (!oldestKey) break;
    shelterCache.delete(oldestKey);
  }
}

function waitForResult<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new Error('Shelter search aborted.'));
  }

  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const onAbort = () => {
      cleanup();
      reject(signal.reason ?? new Error('Shelter search aborted.'));
    };
    signal.addEventListener('abort', onAbort, {once: true});
    promise.then(
      (result) => {
        cleanup();
        resolve(result);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      },
    );
    if (signal.aborted) onAbort();
  });
}

function createShelterRequest(
  key: string,
  center: MapCoordinates,
  radiusKm: number,
): InFlightShelterRequest {
  const controller = new AbortController();
  const promise = (async () => {
    let response: Response;
    try {
      response = await fetch(API_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          latitude: center.lat,
          longitude: center.lng,
          radiusKm,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw error;
      console.warn('[shelter-search] API network request failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      throw new Error(
        'Emergency shelter data is temporarily unavailable. Please try again.',
      );
    }

    if (!response.ok) {
      if (!isJsonContentType(response)) {
        logApiFailure(response);
        throw new Error(messageForHttpStatus(response.status));
      }
      let errorBody: unknown;
      try {
        errorBody = await response.json();
      } catch {
        logApiFailure(response);
        throw new Error('The emergency shelter API returned an invalid response.');
      }
      logApiFailure(response, errorBody);
      throw new Error(
        isRecord(errorBody) && typeof errorBody.error === 'string'
          ? errorBody.error
          : messageForHttpStatus(response.status),
      );
    }

    if (!isJsonContentType(response)) {
      logApiFailure(response);
      throw new Error('The emergency shelter API returned an invalid response.');
    }

    let result: ApiResponse;
    try {
      result = (await response.json()) as ApiResponse;
    } catch {
      logApiFailure(response);
      throw new Error('The emergency shelter API returned an unreadable response.');
    }
    if (
      !result ||
      !Array.isArray(result.shelters) ||
      !result.shelters.every(isNearbyPlace)
    ) {
      logApiFailure(response, result);
      throw new Error('The emergency shelter API returned malformed shelter data.');
    }

    shelterCache.set(key, {
      expiresAt: Date.now() + CACHE_DURATION_MS,
      shelters: result.shelters,
    });
    pruneCache(Date.now());
    return result.shelters;
  })();
  const request = {controller, promise, consumers: 0};
  inFlightShelterRequests.set(key, request);
  void promise.then(
    () => {
      if (inFlightShelterRequests.get(key) === request) {
        inFlightShelterRequests.delete(key);
      }
    },
    () => {
      if (inFlightShelterRequests.get(key) === request) {
        inFlightShelterRequests.delete(key);
      }
    },
  );
  return request;
}

export async function fetchNearbyEmergencyShelters(
  center: MapCoordinates,
  radiusKm: number,
  signal?: AbortSignal,
): Promise<NearbyPlace[]> {
  if (!isValidCoordinates(center)) {
    throw new Error('A valid GPS location is required to search for shelters.');
  }
  if (!SEARCH_RADII_KM.includes(radiusKm)) {
    throw new Error('Choose a supported shelter search radius.');
  }
  if (signal?.aborted) {
    throw signal.reason ?? new Error('Shelter search aborted.');
  }

  const now = Date.now();
  pruneCache(now);
  const key = cacheKey(center, radiusKm);
  const cached = shelterCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cachedShelters(cached.shelters, center, radiusKm);
  }

  const request =
    inFlightShelterRequests.get(key) ??
    createShelterRequest(key, center, radiusKm);
  request.consumers += 1;
  try {
    const shelters = await waitForResult(request.promise, signal);
    return cachedShelters(shelters, center, radiusKm);
  } finally {
    request.consumers -= 1;
    if (
      request.consumers === 0 &&
      inFlightShelterRequests.get(key) === request
    ) {
      request.controller.abort();
    }
  }
}
