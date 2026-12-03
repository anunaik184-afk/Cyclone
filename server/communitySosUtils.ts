export interface CommunityLocation {
  userId: string;
  enabled: boolean;
  latitude: number | null;
  longitude: number | null;
  locationUpdatedAt: string | null;
}

export interface CommunityCoordinates {
  latitude: number;
  longitude: number;
}

export function isValidCommunityCoordinates(
  latitude: unknown,
  longitude: unknown,
): latitude is number {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export function distanceBetweenKm(
  first: CommunityCoordinates,
  second: CommunityCoordinates,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function approximateDistanceKm(distanceKm: number): number {
  return Math.max(1, Math.round(distanceKm));
}

export function findNearbyCommunityRecipients(
  reporterId: string,
  alertLocation: CommunityCoordinates,
  locations: CommunityLocation[],
  radiusKm: number,
  now = Date.now(),
  maxLocationAgeMinutes = 30,
): Map<string, number> {
  const recipients = new Map<string, number>();
  const maxAgeMs = maxLocationAgeMinutes * 60 * 1000;

  for (const location of locations) {
    if (
      location.userId === reporterId ||
      !location.enabled ||
      typeof location.latitude !== 'number' ||
      typeof location.longitude !== 'number' ||
      !isValidCommunityCoordinates(location.latitude, location.longitude) ||
      !location.locationUpdatedAt
    ) {
      continue;
    }

    const updatedAt = Date.parse(location.locationUpdatedAt);
    const ageMs = now - updatedAt;
    if (!Number.isFinite(updatedAt) || ageMs < -5 * 60 * 1000 || ageMs > maxAgeMs) {
      continue;
    }

    const distanceKm = distanceBetweenKm(alertLocation, {
      latitude: location.latitude,
      longitude: location.longitude,
    });
    if (distanceKm <= radiusKm) recipients.set(location.userId, distanceKm);
  }

  return recipients;
}

export function sanitizeCommunityDetails(details: string): string {
  return details
    .slice(0, 1500)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email redacted]')
    .replace(
      /(?<!\w)\+?\d[\d\s().-]{8,}\d(?!\w)/g,
      '[phone number redacted]',
    )
    .replace(
      /(?<!\d)-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}(?!\d)/g,
      '[coordinates redacted]',
    )
    .trim();
}

export function communityAlertExpiryCutoff(
  retentionHours: number,
  now = Date.now(),
): string {
  return new Date(now - retentionHours * 60 * 60 * 1000).toISOString();
}
