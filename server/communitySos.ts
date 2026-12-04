import type {SupabaseClient} from '@supabase/supabase-js';
import type {Request, Response} from 'express';
import {
  authenticateRequest,
  errorText,
  isResponseSent,
  requireAdminClient,
} from './apiAuth.ts';
import {
  communityAlertExpiryCutoff,
  distanceBetweenKm,
  isValidCommunityCoordinates,
  sanitizeCommunityDetails,
} from './communitySosUtils.ts';
import {sendNearbyCommunitySosPushNotifications} from './communitySosPush.ts';

type CommunityStatus = 'ACTIVE' | 'HELP_OFFERED' | 'RESOLVED' | 'CANCELLED';
type CommunityFilter = 'active' | 'nearby' | 'resolved';

interface CommunityAlertRow {
  alert_id: string;
  emergency_type: string;
  share_details: boolean;
  status: CommunityStatus;
  helper_count: number;
  created_at: string;
  updated_at: string;
}

interface RequestBody {
  action?: string;
  alertId?: string;
  filter?: CommunityFilter;
  latitude?: number;
  longitude?: number;
  locationUpdatedAt?: string;
  fcmToken?: string;
  deviceName?: string;
}

const COMMUNITY_ALERT_FIELDS =
  'alert_id, emergency_type, share_details, status, helper_count, created_at, updated_at';

function configNumber(name: string, fallback: number, maximum: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.min(parsed, maximum)
    : fallback;
}

function maxLocationAgeMinutes(): number {
  return configNumber('COMMUNITY_SOS_LOCATION_MAX_AGE_MINUTES', 30, 1440);
}

function alertRetentionHours(): number {
  return configNumber('COMMUNITY_SOS_ALERT_RETENTION_HOURS', 24, 720);
}

function nearbyRadiusKm(): number {
  return configNumber('COMMUNITY_SOS_RADIUS_KM', 5, 50);
}

function createHttpError(message: string, statusCode: number): Error & {
  statusCode: number;
} {
  return Object.assign(new Error(message), {statusCode});
}

async function loadCommunityDisplayNames(
  client: SupabaseClient,
  userIds: string[],
): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const {data, error} = await client
    .from('profiles')
    .select('id, full_name')
    .in('id', userIds);
  if (error) {
    throw new Error(`Could not load community display names: ${error.message}`);
  }
  return new Map(
    (data ?? []).map((profile) => [
      profile.id,
      String(profile.full_name || 'Community member').trim().slice(0, 120),
    ]),
  );
}

function assertCoordinates(body: RequestBody): {
  latitude: number;
  longitude: number;
} {
  if (
    typeof body.latitude !== 'number' ||
    typeof body.longitude !== 'number' ||
    !isValidCommunityCoordinates(body.latitude, body.longitude)
  ) {
    throw createHttpError(
      'A valid browser location is required for nearby alerts.',
      400,
    );
  }
  return {latitude: body.latitude, longitude: body.longitude};
}

function assertFreshLocationTimestamp(locationUpdatedAt: unknown): string {
  if (
    typeof locationUpdatedAt !== 'string' ||
    !Number.isFinite(Date.parse(locationUpdatedAt))
  ) {
    throw createHttpError('A valid location timestamp is required.', 400);
  }
  const ageMs = Date.now() - Date.parse(locationUpdatedAt);
  if (ageMs < -5 * 60 * 1000 || ageMs > maxLocationAgeMinutes() * 60 * 1000) {
    throw createHttpError(
      'Your location is too old for nearby notification targeting. Refresh your location and try again.',
      400,
    );
  }
  return new Date(locationUpdatedAt).toISOString();
}

async function loadCommunityAlert(
  client: SupabaseClient,
  alertId: string,
): Promise<CommunityAlertRow | null> {
  const {data, error} = await client
    .from('community_sos_alerts')
    .select(COMMUNITY_ALERT_FIELDS)
    .eq('alert_id', alertId)
    .maybeSingle();
  if (error) {
    throw new Error(`Could not load community SOS alert: ${error.message}`);
  }
  return (data as CommunityAlertRow | null) ?? null;
}

async function loadCommunityAlerts(
  client: SupabaseClient,
  userId: string,
  filter: CommunityFilter,
  coordinates?: {latitude: number; longitude: number},
  alertId?: string,
  includeExactLocation = false,
) {
  const cutoff = communityAlertExpiryCutoff(alertRetentionHours());
  let query = client
    .from('community_sos_alerts')
    .select(COMMUNITY_ALERT_FIELDS)
    .order('created_at', {ascending: false})
    .limit(100);

  if (alertId) {
    query = query.eq('alert_id', alertId);
  } else if (filter === 'resolved') {
    query = query.in('status', ['RESOLVED', 'CANCELLED']);
  } else {
    query = query
      .in('status', ['ACTIVE', 'HELP_OFFERED'])
      .gte('created_at', cutoff);
  }

  const {data, error} = await query;
  if (error) {
    throw new Error(`Could not load community SOS alerts: ${error.message}`);
  }

  const rows = (data ?? []) as CommunityAlertRow[];
  if (rows.length === 0) return [];
  const alertIds = rows.map((row) => row.alert_id);
  const sharedAlertIds = rows
    .filter((row) => row.share_details)
    .map((row) => row.alert_id);
  const [locationResult, responseResult, sharedDetailsResult] = await Promise.all([
    client
      .from('sos_alerts')
      .select('id, user_id, latitude, longitude')
      .in('id', alertIds),
    client
      .from('community_sos_responses')
      .select('alert_id, status')
      .eq('helper_user_id', userId)
      .in('alert_id', alertIds),
    sharedAlertIds.length > 0
      ? client
          .from('sos_alerts')
          .select('id, emergency_details')
          .in('id', sharedAlertIds)
      : Promise.resolve({data: [], error: null}),
  ]);
  if (locationResult.error) {
    throw new Error(`Could not load community alert locations: ${locationResult.error.message}`);
  }
  if (responseResult.error) {
    throw new Error(`Could not load your community SOS responses: ${responseResult.error.message}`);
  }
  if (sharedDetailsResult.error) {
    throw new Error(`Could not load shared community SOS details: ${sharedDetailsResult.error.message}`);
  }

  const locations = new Map(
    (locationResult.data ?? []).map((row) => [
      row.id,
      isValidCommunityCoordinates(row.latitude, row.longitude)
        ? {latitude: row.latitude, longitude: row.longitude}
        : null,
    ]),
  );
  const owners = new Map(
    (locationResult.data ?? []).map((row) => [row.id, row.user_id]),
  );
  let viewerLocation: {latitude: number; longitude: number} | null = null;
  if (
    includeExactLocation &&
    (locationResult.data ?? []).some((row) => row.user_id !== userId)
  ) {
    const {data: preference, error: preferenceError} = await client
      .from('community_sos_preferences')
      .select('enabled, latitude, longitude, location_updated_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (preferenceError) {
      throw new Error(
        `Could not verify nearby SOS location access: ${preferenceError.message}`,
      );
    }
    const locationAge = preference?.location_updated_at
      ? Date.now() - Date.parse(preference.location_updated_at)
      : Number.POSITIVE_INFINITY;
    if (
      preference?.enabled &&
      isValidCommunityCoordinates(preference.latitude, preference.longitude) &&
      Number.isFinite(locationAge) &&
      locationAge >= -5 * 60 * 1000 &&
      locationAge <= maxLocationAgeMinutes() * 60 * 1000
    ) {
      viewerLocation = {
        latitude: preference.latitude,
        longitude: preference.longitude,
      };
    }
  }
  const reporterIds = [
    ...new Set((locationResult.data ?? []).map((row) => row.user_id)),
  ];
  const responses = new Map(
    (responseResult.data ?? []).map((row) => [row.alert_id, row.status]),
  );
  const sharedDetails = new Map(
    (sharedDetailsResult.data ?? []).map((row) => [
      row.id,
      sanitizeCommunityDetails(row.emergency_details || ''),
    ]),
  );
  const reporterNames = await loadCommunityDisplayNames(client, reporterIds);
  const responseNames = new Map<
    string,
    Array<{name: string; respondedAt: string}>
  >();

  const reporterRows = rows.filter(
    (row) => owners.get(row.alert_id) === userId,
  );
  if (reporterRows.length > 0) {
    const reporterAlertIds = reporterRows.map((row) => row.alert_id);
    const {data: offeredResponses, error: offeredResponsesError} = await client
      .from('community_sos_responses')
      .select('alert_id, helper_user_id, responded_at')
      .eq('status', 'offered')
      .in('alert_id', reporterAlertIds);
    if (offeredResponsesError) {
      throw new Error(
        `Could not load people offering help: ${offeredResponsesError.message}`,
      );
    }
    const helperIds = [
      ...new Set((offeredResponses ?? []).map((row) => row.helper_user_id)),
    ];
    const helperNames = await loadCommunityDisplayNames(client, helperIds);
    for (const response of offeredResponses ?? []) {
      const byAlert = responseNames.get(response.alert_id) ?? [];
      byAlert.push({
        name: helperNames.get(response.helper_user_id) || 'Community member',
        respondedAt: response.responded_at,
      });
      responseNames.set(response.alert_id, byAlert);
    }
  }

  const output = rows.map((row) => {
    const isReporter = owners.get(row.alert_id) === userId;
    const location = locations.get(row.alert_id);
    const canViewExactLocation =
      includeExactLocation &&
      location !== null &&
      location !== undefined &&
      (isReporter ||
        (viewerLocation !== null &&
          distanceBetweenKm(viewerLocation, location) <= nearbyRadiusKm()));
    const distanceCoordinates =
      coordinates || (includeExactLocation ? viewerLocation ?? undefined : undefined);
    const distance =
      distanceCoordinates && location
        ? distanceBetweenKm(distanceCoordinates, location)
        : null;
    const expired =
      ['ACTIVE', 'HELP_OFFERED'].includes(row.status) &&
      row.created_at < cutoff;
    const status = expired ? 'EXPIRED' : row.status;
    const details =
      row.share_details && sharedDetails.get(row.alert_id)
        ? sharedDetails.get(row.alert_id)
        : null;

    return {
      alertId: row.alert_id,
      reporterName:
        reporterNames.get(owners.get(row.alert_id) || '') || 'Community member',
      emergencyType: row.emergency_type,
      details,
      status,
      helperCount: row.helper_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      latitude: canViewExactLocation ? location?.latitude ?? null : null,
      longitude: canViewExactLocation ? location?.longitude ?? null : null,
      distanceKm:
        distance === null || !Number.isFinite(distance)
          ? null
          : Math.max(0.1, Math.round(distance * 10) / 10),
      isReporter,
      userResponseStatus: responses.get(row.alert_id) ?? null,
      acceptingResponses:
        !isReporter && !expired && ['ACTIVE', 'HELP_OFFERED'].includes(row.status),
      responses: isReporter
        ? responseNames.get(row.alert_id) ?? []
        : [],
      sharedDetails: row.share_details,
    };
  });

  return filter === 'nearby' && coordinates
    ? output.filter(
        (alert) =>
          alert.distanceKm !== null && alert.distanceKm <= nearbyRadiusKm(),
      )
    : output;
}

async function getNotificationSettings(
  client: SupabaseClient,
  userId: string,
) {
  const [preferenceResult, devicesResult] = await Promise.all([
    client
      .from('community_sos_preferences')
      .select('enabled, location_updated_at')
      .eq('user_id', userId)
      .maybeSingle(),
    client
      .from('push_devices')
      .select('device_name, community_enabled, last_seen_at')
      .eq('user_id', userId)
      .order('last_seen_at', {ascending: false}),
  ]);
  if (preferenceResult.error) {
    throw new Error(
      `Could not load notification preferences: ${preferenceResult.error.message}`,
    );
  }
  if (devicesResult.error) {
    throw new Error(
      `Could not load registered community devices: ${devicesResult.error.message}`,
    );
  }
  const locationAge = preferenceResult.data?.location_updated_at
    ? Date.now() - Date.parse(preferenceResult.data.location_updated_at)
    : Number.POSITIVE_INFINITY;
  return {
    enabled: Boolean(preferenceResult.data?.enabled),
    locationUpdatedAt: preferenceResult.data?.location_updated_at ?? null,
    locationFresh:
      Number.isFinite(locationAge) &&
      locationAge >= -5 * 60 * 1000 &&
      locationAge <= maxLocationAgeMinutes() * 60 * 1000,
    radiusKm: nearbyRadiusKm(),
    devices: (devicesResult.data ?? []).map((device) => ({
      deviceName: device.device_name || 'Browser',
      communityEnabled: device.community_enabled,
      lastSeenAt: device.last_seen_at,
    })),
  };
}

async function updateCommunityDevice(
  client: SupabaseClient,
  userId: string,
  token: string,
  deviceName: string | undefined,
  enabled: boolean,
) {
  const now = new Date().toISOString();
  const {data: existing, error: existingError} = await client
    .from('push_devices')
    .select('id, user_id')
    .eq('fcm_token', token)
    .maybeSingle();
  if (existingError) {
    throw new Error(`Could not check browser push device: ${existingError.message}`);
  }

  if (existing) {
    const {error} = await client
      .from('push_devices')
      .update({
        user_id: userId,
        community_enabled: enabled,
        device_name: deviceName?.slice(0, 160) || 'Browser',
        updated_at: now,
        last_seen_at: now,
      })
      .eq('id', existing.id);
    if (error) throw new Error(`Could not update browser push device: ${error.message}`);
    return;
  }

  const {error} = await client.from('push_devices').insert({
    user_id: userId,
    fcm_token: token,
    enabled: false,
    community_enabled: enabled,
    device_name: deviceName?.slice(0, 160) || 'Browser',
    updated_at: now,
    last_seen_at: now,
  });
  if (error) throw new Error(`Could not register community push device: ${error.message}`);
}

async function enableNotifications(
  client: SupabaseClient,
  userId: string,
  body: RequestBody,
) {
  if (
    typeof body.fcmToken !== 'string' ||
    body.fcmToken.length < 20 ||
    body.fcmToken.length > 4096
  ) {
    throw createHttpError('A valid browser push registration is required.', 400);
  }
  const {latitude, longitude} = assertCoordinates(body);
  const locationUpdatedAt = assertFreshLocationTimestamp(body.locationUpdatedAt);
  await updateCommunityDevice(
    client,
    userId,
    body.fcmToken,
    body.deviceName,
    true,
  );
  const {error} = await client.from('community_sos_preferences').upsert(
    {
      user_id: userId,
      enabled: true,
      latitude,
      longitude,
      location_updated_at: locationUpdatedAt,
      updated_at: new Date().toISOString(),
    },
    {onConflict: 'user_id'},
  );
  if (error) {
    await client
      .from('push_devices')
      .update({community_enabled: false, updated_at: new Date().toISOString()})
      .eq('user_id', userId);
    throw new Error(`Could not enable nearby notifications: ${error.message}`);
  }
  return getNotificationSettings(client, userId);
}

async function disableNotifications(
  client: SupabaseClient,
  userId: string,
) {
  const now = new Date().toISOString();
  const {error: preferenceError} = await client
    .from('community_sos_preferences')
    .upsert(
      {
        user_id: userId,
        enabled: false,
        latitude: null,
        longitude: null,
        location_updated_at: null,
        updated_at: now,
      },
      {onConflict: 'user_id'},
    );
  if (preferenceError) {
    throw new Error(`Could not disable nearby notifications: ${preferenceError.message}`);
  }
  const {error: deviceError} = await client
    .from('push_devices')
    .update({community_enabled: false, updated_at: now})
    .eq('user_id', userId);
  if (deviceError) {
    throw new Error(`Could not disable community push devices: ${deviceError.message}`);
  }
  return {enabled: false};
}

async function refreshStoredLocation(
  client: SupabaseClient,
  userId: string,
  body: RequestBody,
) {
  const {latitude, longitude} = assertCoordinates(body);
  const locationUpdatedAt = assertFreshLocationTimestamp(body.locationUpdatedAt);
  const {error} = await client
    .from('community_sos_preferences')
    .update({latitude, longitude, location_updated_at: locationUpdatedAt, updated_at: new Date().toISOString()})
    .eq('user_id', userId)
    .eq('enabled', true);
  if (error) {
    throw new Error(`Could not refresh notification location: ${error.message}`);
  }
  return getNotificationSettings(client, userId);
}

async function ensureAlertAcceptsResponses(
  client: SupabaseClient,
  alertId: string,
  userId: string,
): Promise<CommunityAlertRow> {
  const alert = await loadCommunityAlert(client, alertId);
  if (!alert) throw createHttpError('Community SOS alert was not found.', 404);
  const ownerId = await loadAlertOwnerId(client, alertId);
  if (ownerId === userId) {
    throw createHttpError('You cannot respond to your own SOS alert.', 403);
  }
  const cutoff = communityAlertExpiryCutoff(alertRetentionHours());
  if (
    !['ACTIVE', 'HELP_OFFERED'].includes(alert.status) ||
    alert.created_at < cutoff
  ) {
    throw createHttpError(
      'This SOS alert is no longer accepting responses.',
      409,
    );
  }
  return alert;
}

async function loadAlertOwnerId(
  client: SupabaseClient,
  alertId: string,
): Promise<string | null> {
  const {data, error} = await client
    .from('sos_alerts')
    .select('user_id')
    .eq('id', alertId)
    .maybeSingle();
  if (error) {
    throw new Error(`Could not verify the SOS reporter: ${error.message}`);
  }
  return data?.user_id ?? null;
}

async function offerHelp(
  client: SupabaseClient,
  alertId: string,
  userId: string,
) {
  await ensureAlertAcceptsResponses(client, alertId, userId);
  const {data: existing, error: existingError} = await client
    .from('community_sos_responses')
    .select('status')
    .eq('alert_id', alertId)
    .eq('helper_user_id', userId)
    .maybeSingle();
  if (existingError) {
    throw new Error(`Could not check your previous response: ${existingError.message}`);
  }
  if (existing?.status === 'offered') return {status: 'offered'};

  const now = new Date().toISOString();
  const {error} = await client.from('community_sos_responses').upsert(
    {
      alert_id: alertId,
      helper_user_id: userId,
      status: 'offered',
      responded_at: now,
      updated_at: now,
    },
    {onConflict: 'alert_id,helper_user_id'},
  );
  if (error) throw new Error(`Could not offer help: ${error.message}`);
  return {status: 'offered'};
}

async function withdrawHelp(
  client: SupabaseClient,
  alertId: string,
  userId: string,
) {
  const {data, error} = await client
    .from('community_sos_responses')
    .update({status: 'withdrawn', updated_at: new Date().toISOString()})
    .eq('alert_id', alertId)
    .eq('helper_user_id', userId)
    .eq('status', 'offered')
    .select('id')
    .maybeSingle();
  if (error) throw new Error(`Could not withdraw your response: ${error.message}`);
  if (!data) {
    throw createHttpError('You have not offered help for this SOS alert.', 409);
  }
  return {status: 'withdrawn'};
}

async function updateAlertStatus(
  client: SupabaseClient,
  alertId: string,
  userId: string,
  status: 'RESOLVED' | 'CANCELLED',
) {
  const alert = await loadCommunityAlert(client, alertId);
  if (!alert) throw createHttpError('Community SOS alert was not found.', 404);
  if ((await loadAlertOwnerId(client, alertId)) !== userId) {
    throw createHttpError('Only the SOS reporter can update this alert.', 403);
  }
  if (!['ACTIVE', 'HELP_OFFERED'].includes(alert.status)) {
    throw createHttpError('This SOS alert is already closed.', 409);
  }
  const {error} = await client
    .from('sos_alerts')
    .update({status, updated_at: new Date().toISOString()})
    .eq('id', alertId)
    .eq('user_id', userId);
  if (error) throw new Error(`Could not update SOS status: ${error.message}`);
  return {status};
}

export async function handleCommunitySosRequest(
  req: Request,
  res: Response,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({error: 'Method not allowed.'});
    return;
  }

  try {
    const client = requireAdminClient(res);
    if (!client) return;
    const user = await authenticateRequest(req, res);
    if (isResponseSent(res)) return;

    if (req.method === 'GET') {
      const view = typeof req.query.view === 'string' ? req.query.view : 'alerts';
      if (view === 'settings') {
        res.status(200).json(await getNotificationSettings(client, user.id));
        return;
      }
      if (view !== 'alerts' && view !== 'details') {
        res.status(400).json({error: 'Unsupported community SOS view.'});
        return;
      }
      const filterValue =
        typeof req.query.filter === 'string' ? req.query.filter : 'active';
      if (!['active', 'nearby', 'resolved'].includes(filterValue)) {
        res.status(400).json({error: 'Unsupported community SOS filter.'});
        return;
      }
      const filter = filterValue as CommunityFilter;
      let coordinates: {latitude: number; longitude: number} | undefined;
      if (filter === 'nearby') {
        coordinates = assertCoordinates({
          latitude:
            typeof req.query.latitude === 'string'
              ? Number(req.query.latitude)
              : undefined,
          longitude:
            typeof req.query.longitude === 'string'
              ? Number(req.query.longitude)
              : undefined,
        });
      } else if (
        req.query.latitude !== undefined &&
        req.query.longitude !== undefined
      ) {
        coordinates = assertCoordinates({
          latitude: Number(req.query.latitude),
          longitude: Number(req.query.longitude),
        });
      }
      const alertId =
        typeof req.query.alertId === 'string' ? req.query.alertId : undefined;
      if (view === 'details' && !alertId) {
        res.status(400).json({error: 'An SOS alert ID is required.'});
        return;
      }
      const alerts = await loadCommunityAlerts(
        client,
        user.id,
        filter,
        coordinates,
        alertId,
        view === 'details',
      );
      if (view === 'details' && alerts.length === 0) {
        res.status(404).json({error: 'Community SOS alert was not found.'});
        return;
      }
      res.status(200).json({alerts});
      return;
    }

    const body = (req.body ?? {}) as RequestBody;
    if (body.action === 'enable-notifications') {
      res.status(200).json(
        await enableNotifications(client, user.id, body),
      );
      return;
    }
    if (body.action === 'disable-notifications') {
      res.status(200).json(await disableNotifications(client, user.id));
      return;
    }
    if (body.action === 'refresh-location') {
      res.status(200).json(
        await refreshStoredLocation(client, user.id, body),
      );
      return;
    }
    if (
      typeof body.alertId !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(body.alertId)
    ) {
      res.status(400).json({error: 'A valid SOS alert ID is required.'});
      return;
    }
    if (body.action === 'offer-help') {
      res.status(200).json(
        await offerHelp(client, body.alertId, user.id),
      );
      return;
    }
    if (body.action === 'withdraw-help') {
      res.status(200).json(
        await withdrawHelp(client, body.alertId, user.id),
      );
      return;
    }
    if (body.action === 'resolve-alert' || body.action === 'cancel-alert') {
      res.status(200).json(
        await updateAlertStatus(
          client,
          body.alertId,
          user.id,
          body.action === 'resolve-alert' ? 'RESOLVED' : 'CANCELLED',
        ),
      );
      return;
    }
    res.status(400).json({error: 'Unsupported community SOS action.'});
  } catch (error) {
    if (!isResponseSent(res)) {
      const statusCode =
        typeof error === 'object' &&
        error !== null &&
        'statusCode' in error &&
        typeof error.statusCode === 'number'
          ? error.statusCode
          : 500;
      if (statusCode === 500) {
        console.error('Community SOS endpoint failed:', errorText(error));
      }
      res.status(statusCode).json({error: errorText(error)});
    }
  }
}

export async function dispatchCommunityPushForSos(
  client: SupabaseClient,
  reporterId: string,
  alert: {
    id: string;
    emergency_type: string;
    latitude: number | null;
    longitude: number | null;
    created_at: string;
  },
) {
  return sendNearbyCommunitySosPushNotifications(
    client,
    reporterId,
    alert,
    nearbyRadiusKm(),
    maxLocationAgeMinutes(),
  );
}
