export interface MapCoordinates {
  lat: number;
  lng: number;
}

export interface DrivingRoute {
  coordinates: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

const OSRM_API_URL = 'https://router.project-osrm.org/route/v1/driving';

export async function fetchDrivingRoute(
  origin: MapCoordinates,
  destination: MapCoordinates,
  signal: AbortSignal,
): Promise<DrivingRoute> {
  const routeUrl =
    `${OSRM_API_URL}/${origin.lng},${origin.lat};` +
    `${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=false`;
  const response = await fetch(routeUrl, {signal});

  if (!response.ok) {
    throw new Error(`Routing service returned HTTP ${response.status}.`);
  }

  const result = (await response.json()) as {
    code?: string;
    routes?: Array<{
      distance?: number;
      duration?: number;
      geometry?: {coordinates?: number[][]};
    }>;
  };
  const route = result.routes?.[0];
  const coordinates = route?.geometry?.coordinates;

  if (
    result.code !== 'Ok' ||
    !route ||
    !Array.isArray(coordinates) ||
    coordinates.length === 0
  ) {
    throw new Error('No driving route was returned for this destination.');
  }

  const validCoordinates = coordinates.filter(
    (point): point is [number, number] =>
      point.length >= 2 &&
      Number.isFinite(point[0]) &&
      Number.isFinite(point[1]),
  );
  if (validCoordinates.length === 0) {
    throw new Error('The routing service returned invalid route geometry.');
  }

  return {
    coordinates: validCoordinates,
    distanceMeters: route.distance ?? 0,
    durationSeconds: route.duration ?? 0,
  };
}
