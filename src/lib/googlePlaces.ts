/// <reference types="google.maps" />

import {haversineDistanceKm} from './location';
import type {MapCoordinates} from './mapRouting';
import {fetchNearbyEmergencyShelters} from './emergencyShelters';

export type EmergencyCategory =
  | 'hospital'
  | 'clinic'
  | 'emergency_shelter'
  | 'cyclone_shelter'
  | 'police'
  | 'fire_station'
  | 'relief_centre';

export interface NearbyPlace extends MapCoordinates {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  distanceKm: number;
  categories: EmergencyCategory[];
  source: 'google_places' | 'openstreetmap';
  shelterKind?: string;
  operator?: string | null;
}

interface CategorySearch {
  includedTypes?: string[];
  textQuery?: string;
}

const CATEGORY_SEARCH: Record<
  Exclude<EmergencyCategory, 'emergency_shelter'>,
  CategorySearch
> = {
  hospital: {includedTypes: ['hospital']},
  clinic: {includedTypes: ['medical_clinic', 'doctor']},
  cyclone_shelter: {textQuery: 'cyclone shelter'},
  police: {includedTypes: ['police']},
  fire_station: {includedTypes: ['fire_station']},
  relief_centre: {textQuery: 'disaster relief centre'},
};

const PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
];

export async function fetchGoogleNearbyPlaces(
  placesLibrary: google.maps.PlacesLibrary,
  category: EmergencyCategory,
  center: MapCoordinates,
  radiusKm: number,
  language: string,
): Promise<NearbyPlace[]> {
  if (category === 'emergency_shelter') {
    return fetchNearbyEmergencyShelters(center, radiusKm);
  }
  const search = CATEGORY_SEARCH[category];
  const radiusMeters = radiusKm * 1000;
  const {places} = search.includedTypes
    ? await placesLibrary.Place.searchNearby({
        fields: PLACE_FIELDS,
        includedTypes: search.includedTypes,
        locationRestriction: {
          center,
          radius: radiusMeters,
        },
        maxResultCount: 20,
        rankPreference: 'DISTANCE',
        language,
        region: 'IN',
      })
    : await placesLibrary.Place.searchByText({
        fields: PLACE_FIELDS,
        textQuery: search.textQuery ?? '',
        locationBias: {
          center,
          radius: radiusMeters,
        },
        maxResultCount: 20,
        rankPreference: 'DISTANCE',
        language,
        region: 'IN',
      });

  return places
    .flatMap((place) => {
      if (!place.id || !place.location) return [];

      const lat = place.location.lat();
      const lng = place.location.lng();
      const distanceKm = haversineDistanceKm(
        center.lat,
        center.lng,
        lat,
        lng,
      );
      if (distanceKm > radiusKm) return [];

      return [
        {
          id: place.id,
          name: place.displayName?.trim() ?? '',
          address: place.formattedAddress ?? '',
          phone:
            place.nationalPhoneNumber ||
            place.internationalPhoneNumber ||
            null,
          lat,
          lng,
          distanceKm,
          categories: [category],
          source: 'google_places' as const,
        },
      ];
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
