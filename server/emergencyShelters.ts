import type {Request, Response} from 'express';
import {haversineDistanceKm} from '../src/lib/location.ts';
import type {NearbyPlace} from '../src/lib/googlePlaces.ts';

const OVERPASS_ENDPOINTS = [
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const OVERPASS_USER_AGENT =
  'CycloneSafe/1.0 (+https://github.com/anunaik184-afk/Cyclone)';
const MAX_ATTEMPTS = 2;
const REQUEST_TIMEOUT_MS = 6_000;
const RETRY_BACKOFF_MS = 300;

const SHELTER_TYPE_PATTERN =
  '^(emergency([_-]shelter)?|cyclone([_-]shelter)?|floods?([_-]shelter)?|evacuation([_-](shelter|centre|center))?)$';

interface MapCoordinates {
  lat: number;
  lng: number;
}

type OverpassElement =
  | {
      type: 'node';
      id: number;
      lat: number;
      lon: number;
      tags: Record<string, string>;
    }
  | {
      type: 'way' | 'relation';
      id: number;
      center: {lat: number; lon: number};
      tags: Record<string, string>;
    };

type ShelterErrorCode =
  | 'INVALID_REQUEST'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UPSTREAM_TIMEOUT'
  | 'RATE_LIMITED'
  | 'QUERY_REJECTED'
  | 'INVALID_RESPONSE';

interface ProviderDiagnostic {
  provider: string;
  status: number | null;
  contentType: string | null;
  preview: string;
}

type ProviderLogger = (diagnostic: ProviderDiagnostic) => void;

export class ShelterSearchError extends Error {
  constructor(
    readonly code: ShelterErrorCode,
    message: string,
    readonly statusCode: number,
    readonly diagnostic?: ProviderDiagnostic,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateInput(body: unknown): {
  center: MapCoordinates;
  radiusKm: number;
} {
  if (!isRecord(body)) {
    throw new ShelterSearchError(
      'INVALID_REQUEST',
      'A valid GPS location and search radius are required.',
      400,
    );
  }

  const {latitude, longitude, radiusKm} = body;
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    typeof radiusKm !== 'number' ||
    ![5, 10, 20, 50].includes(radiusKm)
  ) {
    throw new ShelterSearchError(
      'INVALID_REQUEST',
      'A valid GPS location and supported search radius are required.',
      400,
    );
  }

  return {center: {lat: latitude, lng: longitude}, radiusKm};
}

function buildOverpassQuery(
  center: MapCoordinates,
  radiusKm: number,
): string {
  const radiusMeters = Math.round(radiusKm * 1000);
  const latitude = center.lat.toFixed(6);
  const longitude = center.lng.toFixed(6);
  return `[out:json][timeout:12];(
    nwr(around:${radiusMeters},${latitude},${longitude})["emergency"~"^(shelter|evacuation_centre|evacuation_center)$"];
    nwr(around:${radiusMeters},${latitude},${longitude})["shelter_type"~"${SHELTER_TYPE_PATTERN}",i];
    nwr(around:${radiusMeters},${latitude},${longitude})["amenity"="shelter"];
    nwr(around:${radiusMeters},${latitude},${longitude})["social_facility"="shelter"];
    way(around:${radiusMeters},${latitude},${longitude})["building"]["emergency"="shelter"];
  );out center tags;`;
}

function isOverpassElement(value: unknown): value is OverpassElement {
  if (!isRecord(value)) return false;
  const {type, id, lat, lon, center, tags} = value;
  if (
    (type !== 'node' && type !== 'way' && type !== 'relation') ||
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id < 0 ||
    !isRecord(tags) ||
    !Object.values(tags).every((tag) => typeof tag === 'string')
  ) {
    return false;
  }

  if (type === 'node') {
    return (
      typeof lat === 'number' &&
      Number.isFinite(lat) &&
      lat >= -90 &&
      lat <= 90 &&
      typeof lon === 'number' &&
      Number.isFinite(lon) &&
      lon >= -180 &&
      lon <= 180
    );
  }

  return (
    isRecord(center) &&
    typeof center.lat === 'number' &&
    Number.isFinite(center.lat) &&
    center.lat >= -90 &&
    center.lat <= 90 &&
    typeof center.lon === 'number' &&
    Number.isFinite(center.lon) &&
    center.lon >= -180 &&
    center.lon <= 180
  );
}

function isEmergencyShelter(tags: Record<string, string>): boolean {
  const emergency = tags.emergency?.toLowerCase();
  const amenity = tags.amenity?.toLowerCase();
  const socialFacility = tags.social_facility?.toLowerCase();
  const shelterTypes = [
    tags.shelter_type,
    tags['emergency:shelter_type'],
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase().replace(/[_-]+/g, ' '));
  const hasRecognizedShelterType = shelterTypes.some((shelterType) =>
    /^(emergency( shelter)?|cyclone( shelter)?|floods?( shelter)?|evacuation( shelter| centre| center)?)$/.test(
      shelterType,
    ),
  );

  return (
    amenity === 'shelter' ||
    socialFacility === 'shelter' ||
    emergency === 'shelter' ||
    emergency === 'evacuation_centre' ||
    emergency === 'evacuation_center' ||
    hasRecognizedShelterType
  );
}

function shelterKind(tags: Record<string, string>): string {
  const descriptor = [
    tags.shelter_type,
    tags['emergency:shelter_type'],
    tags.name,
    tags['name:en'],
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
  if (descriptor.includes('cyclone')) return 'Cyclone shelter';
  if (descriptor.includes('flood')) return 'Flood evacuation shelter';
  if (
    descriptor.includes('evacuation') ||
    tags.emergency === 'evacuation_centre' ||
    tags.emergency === 'evacuation_center'
  ) {
    return 'Emergency evacuation centre';
  }
  return 'Emergency shelter';
}

function addressFromTags(tags: Record<string, string>): string {
  if (tags['addr:full']) return tags['addr:full'];
  return [
    [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    tags['addr:place'],
    tags['addr:suburb'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
    tags['addr:district'],
    tags['addr:state'],
  ]
    .filter(Boolean)
    .filter((part, index, parts) => parts.indexOf(part) === index)
    .join(', ');
}

function parseOverpassResponse(
  text: string,
  center: MapCoordinates,
  radiusKm: number,
): NearbyPlace[] {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ShelterSearchError(
      'INVALID_RESPONSE',
      'The shelter data provider returned an invalid response.',
      502,
    );
  }

  if (isRecord(payload) && typeof payload.remark === 'string') {
    if (/timed?\s*out|timeout/i.test(payload.remark)) {
      throw new ShelterSearchError(
        'UPSTREAM_TIMEOUT',
        'The emergency shelter search timed out. Please try again.',
        504,
      );
    }
    throw new ShelterSearchError(
      'UPSTREAM_UNAVAILABLE',
      'Emergency shelter data is temporarily unavailable. Please try again.',
      503,
    );
  }

  if (!isRecord(payload) || !Array.isArray(payload.elements)) {
    throw new ShelterSearchError(
      'INVALID_RESPONSE',
      'The shelter data provider returned an invalid response.',
      502,
    );
  }
  if (!payload.elements.every(isOverpassElement)) {
    throw new ShelterSearchError(
      'INVALID_RESPONSE',
      'The shelter data provider returned malformed map data.',
      502,
    );
  }

  const placesById = new Map<string, NearbyPlace>();
  for (const element of payload.elements) {
    const tags = element.tags;
    if (!isEmergencyShelter(tags)) continue;
    const latitude = element.type === 'node' ? element.lat : element.center.lat;
    const longitude = element.type === 'node' ? element.lon : element.center.lon;
    const distanceKm = haversineDistanceKm(
      center.lat,
      center.lng,
      latitude,
      longitude,
    );
    if (distanceKm > radiusKm) continue;

    const id = `osm-${element.type}-${element.id}`;
    if (placesById.has(id)) continue;
    placesById.set(id, {
      id,
      name: tags['name:en'] || tags.name || '',
      address: addressFromTags(tags),
      phone: tags['contact:phone'] || tags.phone || tags['emergency:phone'] || null,
      lat: latitude,
      lng: longitude,
      distanceKm,
      categories: ['emergency_shelter'],
      source: 'openstreetmap',
      shelterKind: shelterKind(tags),
      operator: tags.operator || null,
    });
  }
  return [...placesById.values()].sort((a, b) => a.distanceKm - b.distanceKm);
}

function safeResponsePreview(
  text: string,
  center: MapCoordinates,
): string {
  return text
    .replaceAll(center.lat.toFixed(6), '[latitude]')
    .replaceAll(center.lng.toFixed(6), '[longitude]')
    .replace(/-?\d{1,3}\.\d{4,}/g, '[coordinate]')
    .replace(
      /("(?:\\.|[^"\\])*"\s*:\s*)"(?:\\.|[^"\\])*"/g,
      (match, prefix: string) => {
        const key = prefix.slice(1, prefix.indexOf('"', 1));
        return /^(name(?::|$)|addr:|phone$|contact:|email$|operator$|description$)/i.test(
          key,
        )
          ? `${prefix}"[redacted]"`
          : match;
      },
    )
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function providerDiagnostic(
  endpoint: string,
  status: number | null,
  contentType: string | null,
  body: string,
  center: MapCoordinates,
  logger?: ProviderLogger,
): ProviderDiagnostic {
  const diagnostic = {
    provider: new URL(endpoint).host,
    status,
    contentType,
    preview: safeResponsePreview(body, center),
  };
  logger?.(diagnostic);
  return diagnostic;
}

function withProviderDiagnostic(
  error: ShelterSearchError,
  diagnostic: ProviderDiagnostic,
): ShelterSearchError {
  return new ShelterSearchError(
    error.code,
    error.message,
    error.statusCode,
    diagnostic,
  );
}

function waitForRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new Error('Shelter search aborted.'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Shelter search aborted.'));
    };
    signal?.addEventListener('abort', onAbort, {once: true});
    if (signal?.aborted) onAbort();
  });
}

async function fetchFromOverpass(
  endpoint: string,
  query: string,
  center: MapCoordinates,
  radiusKm: number,
  signal: AbortSignal | undefined,
  fetcher: typeof fetch,
  timeoutMs: number,
  logger?: ProviderLogger,
): Promise<NearbyPlace[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) {
    abortFromCaller();
  } else {
    signal?.addEventListener('abort', abortFromCaller, {once: true});
  }

  try {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': OVERPASS_USER_AGENT,
      },
      body: new URLSearchParams({data: query}).toString(),
      signal: controller.signal,
    });
    const responseContentType = response.headers.get('content-type');
    const mediaType = responseContentType
      ?.split(';')[0]
      .trim()
      .toLowerCase();
    const isJson =
      mediaType === 'application/json' || Boolean(mediaType?.endsWith('+json'));

    if (!response.ok || !isJson) {
      const body = await response.text();
      const normalizedBody = body.slice(0, 2048).toLowerCase();
      let failure: ShelterSearchError;

      if (
        response.status === 429 ||
        /rate.?limit|too many requests|quota exceeded/.test(normalizedBody)
      ) {
        failure = new ShelterSearchError(
          'RATE_LIMITED',
          'Emergency shelter searches are temporarily rate-limited. Please try again shortly.',
          429,
        );
      } else if (response.status === 408 || response.status === 504) {
        failure = new ShelterSearchError(
          'UPSTREAM_TIMEOUT',
          'The emergency shelter search timed out. Please try again.',
          504,
        );
      } else if (response.status === 400) {
        failure = new ShelterSearchError(
          'QUERY_REJECTED',
          'The shelter search query was rejected by the data provider.',
          502,
        );
      } else if (
        /currently at capacity|queue is full|query workers are busy|runtime error|open64|unix_socket|temporarily unavailable|server error/.test(
          normalizedBody,
        )
      ) {
        failure = new ShelterSearchError(
          'UPSTREAM_UNAVAILABLE',
          'Emergency shelter data is temporarily unavailable. Please try again.',
          503,
        );
      } else if (/timed?\s*out|timeout|gateway timeout/.test(normalizedBody)) {
        failure = new ShelterSearchError(
          'UPSTREAM_TIMEOUT',
          'The emergency shelter search timed out. Please try again.',
          504,
        );
      } else if (/gateway/.test(normalizedBody)) {
        failure = new ShelterSearchError(
          'UPSTREAM_UNAVAILABLE',
          'Emergency shelter data is temporarily unavailable. Please try again.',
          503,
        );
      } else if (response.status >= 500 || !response.ok) {
        failure = new ShelterSearchError(
          'UPSTREAM_UNAVAILABLE',
          'Emergency shelter data is temporarily unavailable. Please try again.',
          503,
        );
      } else {
        failure = new ShelterSearchError(
          'INVALID_RESPONSE',
          'The shelter data provider returned an invalid response.',
          502,
        );
      }

      const diagnostic = providerDiagnostic(
        endpoint,
        response.status,
        responseContentType,
        body,
        center,
        logger,
      );
      throw withProviderDiagnostic(failure, diagnostic);
    }

    const text = await response.text();
    try {
      return parseOverpassResponse(text, center, radiusKm);
    } catch (error) {
      if (!(error instanceof ShelterSearchError)) throw error;
      const diagnostic = providerDiagnostic(
        endpoint,
        response.status,
        responseContentType,
        text,
        center,
        logger,
      );
      throw withProviderDiagnostic(error, diagnostic);
    }
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    if (controller.signal.aborted) {
      const diagnostic = providerDiagnostic(
        endpoint,
        null,
        null,
        'request timed out',
        center,
        logger,
      );
      throw new ShelterSearchError(
        'UPSTREAM_TIMEOUT',
        'The emergency shelter search timed out. Please try again.',
        504,
        diagnostic,
      );
    }
    if (error instanceof ShelterSearchError) throw error;
    const diagnostic = providerDiagnostic(
      endpoint,
      null,
      null,
      error instanceof Error ? error.message : 'network request failed',
      center,
      logger,
    );
    throw new ShelterSearchError(
      'UPSTREAM_UNAVAILABLE',
      'Emergency shelter data is temporarily unavailable. Please try again.',
      503,
      diagnostic,
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

export async function searchEmergencyShelters(
  center: MapCoordinates,
  radiusKm: number,
  options: {
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    wait?: (delayMs: number, signal?: AbortSignal) => Promise<void>;
    timeoutMs?: number;
    logger?: ProviderLogger;
  } = {},
): Promise<NearbyPlace[]> {
  const {
    signal,
    fetcher = fetch,
    wait = waitForRetry,
    timeoutMs = REQUEST_TIMEOUT_MS,
    logger,
  } = options;
  const query = buildOverpassQuery(center, radiusKm);
  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    if (signal?.aborted) {
      throw signal.reason ?? new Error('Shelter search aborted.');
    }
    if (attempt > 0) {
      await wait(RETRY_BACKOFF_MS * 2 ** (attempt - 1), signal);
    }
    const endpoint = OVERPASS_ENDPOINTS[attempt % OVERPASS_ENDPOINTS.length];
    try {
      return await fetchFromOverpass(
        endpoint,
        query,
        center,
        radiusKm,
        signal,
        fetcher,
        timeoutMs,
        logger,
      );
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      const previousError = lastError;
      lastError = error;
      if (
        !(error instanceof ShelterSearchError) ||
        !['UPSTREAM_UNAVAILABLE', 'UPSTREAM_TIMEOUT', 'RATE_LIMITED'].includes(
          error.code,
        )
      ) {
        throw error;
      }
      if (
        error instanceof ShelterSearchError &&
        previousError instanceof ShelterSearchError &&
        error.code === previousError.code &&
        (error.code === 'UPSTREAM_TIMEOUT' || error.code === 'RATE_LIMITED')
      ) {
        break;
      }
    }
  }

  if (lastError instanceof ShelterSearchError) throw lastError;
  throw new ShelterSearchError(
    'UPSTREAM_UNAVAILABLE',
    'Emergency shelter data is temporarily unavailable. Please try again shortly.',
    503,
  );
}

export async function handleEmergencySheltersRequest(
  req: Request,
  res: Response,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({code: 'INVALID_REQUEST', error: 'Method not allowed.'});
    return;
  }

  let input: ReturnType<typeof validateInput>;
  try {
    input = validateInput(req.body);
  } catch (error) {
    if (error instanceof ShelterSearchError) {
      res.status(error.statusCode).json({code: error.code, error: error.message});
      return;
    }
    throw error;
  }

  const controller = new AbortController();
  const abortOnDisconnect = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', abortOnDisconnect);
  try {
    const shelters = await searchEmergencyShelters(
      input.center,
      input.radiusKm,
      {
        signal: controller.signal,
        logger: (diagnostic) =>
          console.warn('[shelter-search] upstream provider response', diagnostic),
      },
    );
    if (!controller.signal.aborted) res.status(200).json({shelters});
  } catch (error) {
    if (controller.signal.aborted && !res.writableEnded) return;
    const failure =
      error instanceof ShelterSearchError
        ? error
        : new ShelterSearchError(
            'UPSTREAM_UNAVAILABLE',
            'Emergency shelter data is temporarily unavailable. Please try again shortly.',
            503,
          );
    res
      .status(failure.statusCode)
      .json({
        code: failure.code,
        error: failure.message,
        diagnostic: failure.diagnostic,
      });
  } finally {
    res.off('close', abortOnDisconnect);
  }
}
