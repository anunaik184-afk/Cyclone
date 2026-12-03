import type {GpsLocationState, LastKnownLocation} from './location';

export type SosLocationSource = 'fresh' | 'last_known' | 'unavailable';

export type SosLocation = {
  lat: number | null;
  lng: number | null;
  source: SosLocationSource;
  updatedAt: string | null;
};

type GeolocationError = Pick<GeolocationPositionError, 'code'>;
type PositionRequest = (options: PositionOptions) => Promise<GeolocationPosition>;

function isValidLocation(location: LastKnownLocation): boolean {
  return (
    Number.isFinite(location.lat) &&
    location.lat >= -90 &&
    location.lat <= 90 &&
    Number.isFinite(location.lng) &&
    location.lng >= -180 &&
    location.lng <= 180 &&
    Number.isFinite(Date.parse(location.updatedAt))
  );
}

export function getGpsFallbackLocation(
  gps: GpsLocationState,
): LastKnownLocation | null {
  if (
    gps.lat === null ||
    gps.lng === null ||
    !gps.updatedAt ||
    !isValidLocation({
      lat: gps.lat,
      lng: gps.lng,
      accuracyMeters: gps.accuracyMeters,
      updatedAt: gps.updatedAt,
    })
  ) {
    return null;
  }
  return {
    lat: gps.lat,
    lng: gps.lng,
    accuracyMeters: gps.accuracyMeters,
    updatedAt: gps.updatedAt,
  };
}

function describeGeolocationError(error: GeolocationError): string {
  if (error.code === 1) {
    return 'Location permission was denied. Allow location access in your browser settings.';
  }
  if (error.code === 2) {
    return 'Your position is unavailable. Check device location services and GPS signal.';
  }
  return 'Getting your location timed out.';
}

function positionToLastKnown(position: GeolocationPosition): LastKnownLocation {
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracyMeters: position.coords.accuracy,
    updatedAt: new Date(position.timestamp).toISOString(),
  };
}

export function requestPositionWithTimeout(
  requestPosition: PositionRequest,
  options: PositionOptions,
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject({code: 3}),
      options.timeout ?? 10000,
    );
    Promise.resolve()
      .then(() => requestPosition(options))
      .then(
        (position) => {
          clearTimeout(timeout);
          resolve(position);
        },
        (error: unknown) => {
          clearTimeout(timeout);
          reject(error);
        },
      );
  });
}

export async function resolveSosLocation(
  requestPosition: PositionRequest | null,
  getLastKnown: () => LastKnownLocation | null,
  saveLastKnown: (location: LastKnownLocation) => boolean,
  onStatus: (message: string) => void,
): Promise<{location: SosLocation; message: string}> {
  const errors: GeolocationError[] = [];
  if (requestPosition) {
    const attempts: Array<{message: string; options: PositionOptions}> = [
      {
        message: 'Getting a high-accuracy GPS fix (10-second timeout)...',
        options: {enableHighAccuracy: true, timeout: 10000, maximumAge: 0},
      },
      {
        message: 'Retrying GPS with lower accuracy (20-second timeout)...',
        options: {enableHighAccuracy: false, timeout: 20000, maximumAge: 0},
      },
    ];
    for (const [index, attempt] of attempts.entries()) {
      onStatus(
        index === 0
          ? attempt.message
          : `${describeGeolocationError(errors[0])} ${attempt.message}`,
      );
      try {
        const location = positionToLastKnown(
          await requestPositionWithTimeout(requestPosition, attempt.options),
        );
        if (!isValidLocation(location)) {
          throw new Error('GPS returned invalid coordinates.');
        }
        return {
          location: {
            lat: location.lat,
            lng: location.lng,
            source: 'fresh',
            updatedAt: location.updatedAt,
          },
          message: saveLastKnown(location)
            ? ''
            : 'A fresh GPS fix was obtained, but the browser could not save it for future fallback.',
        };
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          typeof error.code === 'number'
        ) {
          errors.push({code: error.code});
        } else {
          errors.push({code: 2});
        }
      }
    }
  }

  const lastKnown = getLastKnown();
  const gpsError =
    errors.length > 0
      ? [...new Set(errors.map(describeGeolocationError))].join(' ')
      : 'This browser does not support GPS location.';
  if (lastKnown && isValidLocation(lastKnown)) {
    return {
      location: {
        lat: lastKnown.lat,
        lng: lastKnown.lng,
        source: 'last_known',
        updatedAt: lastKnown.updatedAt,
      },
      message: `${gpsError} Using last known location from ${new Date(lastKnown.updatedAt).toLocaleString()}.`,
    };
  }
  return {
    location: {
      lat: null,
      lng: null,
      source: 'unavailable',
      updatedAt: null,
    },
    message: `${gpsError} Location is unavailable; the SOS alert will still be sent.`,
  };
}
