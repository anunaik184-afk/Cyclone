import {supabase} from './supabase';

export type CommunitySosFilter = 'active' | 'nearby' | 'resolved';
export type CommunitySosStatus =
  | 'ACTIVE'
  | 'HELP_OFFERED'
  | 'RESOLVED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface CommunitySosResponse {
  name: string;
  respondedAt: string;
}

export interface CommunitySosAlert {
  alertId: string;
  reporterName: string;
  emergencyType: string;
  details: string | null;
  status: CommunitySosStatus;
  helperCount: number;
  createdAt: string;
  updatedAt: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number | null;
  isReporter: boolean;
  userResponseStatus: 'offered' | 'withdrawn' | null;
  acceptingResponses: boolean;
  responses: CommunitySosResponse[];
  sharedDetails: boolean;
}

export async function requestCommunitySos<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const {data, error} = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (error || !accessToken) {
    throw new Error(
      error?.message || 'Authenticated Supabase session is missing or expired.',
    );
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(path, {...init, headers});
  } catch {
    throw new Error(
      'Backend connection failed. Check that the Community SOS API is available and try again.',
    );
  }
  let result: T;
  try {
    result = (await response.json()) as T;
  } catch {
    throw new Error(`Community SOS backend returned an invalid response (${response.status}).`);
  }
  if (!response.ok) {
    const apiError = (result as {error?: string}).error;
    throw new Error(apiError || `Community SOS request failed (${response.status}).`);
  }
  return result;
}

export function getCurrentBrowserLocation(): Promise<{
  latitude: number;
  longitude: number;
  locationUpdatedAt: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(
      new Error('This browser does not support location access.'),
    );
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          locationUpdatedAt: new Date(position.timestamp).toISOString(),
        });
      },
      (error) => {
        reject(
          new Error(
            error.code === error.PERMISSION_DENIED
              ? 'Location permission is needed to target nearby users. Nearby notifications cannot be targeted accurately without it.'
              : 'Current location is unavailable. Nearby notifications cannot be targeted accurately.',
          ),
        );
      },
      {enableHighAccuracy: true, maximumAge: 0, timeout: 15000},
    );
  });
}
