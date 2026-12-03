import {createClient, type SupabaseClient} from '@supabase/supabase-js';
import type {Request, Response} from 'express';
import {sendSosPushNotifications} from './push.ts';
import {loadUserName} from './profileLookup.ts';
import {
  recordAlertThenDispatchPush,
  savePushDeviceRegistration,
  type PushDeliveryResult,
} from './pushUtils.ts';

type AlertRecord = {
  id: string;
  user_id: string;
  emergency_type: string;
  emergency_details: string;
  latitude: number | null;
  longitude: number | null;
  location: string;
  location_source: 'fresh' | 'last_known' | 'unavailable';
  location_updated_at: string | null;
  created_at: string;
};

type RequestBody = {
  action?: 'create' | 'register-device' | 'disable-device';
  alertId?: string;
  deviceId?: string;
  fcmToken?: string;
  deviceName?: string;
  emergencyType?: string;
  details?: string;
  latitude?: number | null;
  longitude?: number | null;
  locationSource?: 'fresh' | 'last_known' | 'unavailable';
  locationUpdatedAt?: string | null;
};

function getSupabaseConfig() {
  return {
    url: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    anonKey:
      process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

function requireAdminClient(res: Response): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config.url || !config.anonKey || !config.serviceRoleKey) {
    res.status(503).json({
      error:
        'SOS server configuration is incomplete. Set Supabase URL, anon key, and service-role key.',
    });
    return null;
  }
  return createClient(config.url, config.serviceRoleKey, {
    auth: {persistSession: false, autoRefreshToken: false},
  });
}

async function authenticateRequest(
  req: Request,
  res: Response,
): Promise<{id: string; user: {user_metadata?: Record<string, unknown>; email?: string}}> {
  const config = getSupabaseConfig();
  if (!config.url || !config.anonKey || !config.serviceRoleKey) {
    res.status(503).json({
      error:
        'SOS server configuration is incomplete. Set Supabase URL, anon key, and service-role key.',
    });
    throw new Error('SOS server configuration is incomplete.');
  }

  const authorization = req.headers.authorization;
  const accessToken =
    typeof authorization === 'string'
      ? authorization.match(/^Bearer\s+(.+)$/i)?.[1]
      : undefined;
  if (!accessToken) {
    res.status(401).json({error: 'A valid Supabase access token is required.'});
    throw new Error('Missing Supabase access token.');
  }

  const authClient = createClient(config.url, config.anonKey, {
    auth: {persistSession: false, autoRefreshToken: false},
  });
  const {data, error} = await authClient.auth.getUser(accessToken);
  if (error || !data.user) {
    res.status(401).json({error: 'Supabase access token is invalid or expired.'});
    throw new Error('Supabase token verification failed.');
  }
  return {
    id: data.user.id,
    user: {
      user_metadata: data.user.user_metadata,
      email: data.user.email,
    },
  };
}

function isResponseSent(res: Response): boolean {
  return res.headersSent;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Provider request failed.';
}

async function loadPushDeliveryResults(
  client: SupabaseClient,
  alertId: string,
  senderId: string,
): Promise<PushDeliveryResult[]> {
  const {data, error} = await client
    .from('sos_push_notification_deliveries')
    .select('recipient_user_id, recipient_name, device_id, device_name, status, error')
    .eq('alert_id', alertId)
    .eq('sender_user_id', senderId)
    .order('created_at', {ascending: true});
  if (error) {
    throw new Error(`Could not load push delivery statuses: ${error.message}`);
  }
  return (data ?? []).map((row) => ({
    recipientUserId: row.recipient_user_id,
    recipientName: row.recipient_name,
    deviceId: row.device_id,
    deviceName: row.device_name,
    status: row.status,
    error: row.error,
  }));
}

export async function createAlert(
  client: SupabaseClient,
  userId: string,
  body: RequestBody,
): Promise<AlertRecord> {
  const emergencyType = body.emergencyType?.trim();
  const details = body.details?.trim() || 'Immediate help requested.';
  const latitude = body.latitude;
  const longitude = body.longitude;
  const locationSource = body.locationSource || 'unavailable';
  const hasCoordinates =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;
  const hasTimestamp =
    typeof body.locationUpdatedAt === 'string' &&
    Number.isFinite(Date.parse(body.locationUpdatedAt));
  if (
    !emergencyType ||
    emergencyType.length > 120 ||
    details.length > 1500 ||
    !['fresh', 'last_known', 'unavailable'].includes(locationSource) ||
    (locationSource === 'unavailable'
      ? latitude !== null || longitude !== null
      : !hasCoordinates || !hasTimestamp)
  ) {
    throw new Error('Emergency type, details, or location data are invalid.');
  }
  const coordinateText =
    typeof latitude === 'number' && typeof longitude === 'number'
    ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
    : 'Location unavailable';
  const location =
    locationSource === 'last_known' && body.locationUpdatedAt
      ? `Last known location from ${new Date(body.locationUpdatedAt).toISOString()}: ${coordinateText}`
      : coordinateText;
  const {data, error} = await client.rpc('create_sos_alert_with_cooldown', {
    p_user_id: userId,
    p_emergency_type: emergencyType,
    p_emergency_details: details,
    p_latitude: latitude,
    p_longitude: longitude,
    p_location: location,
    p_location_source: locationSource,
    p_location_updated_at: body.locationUpdatedAt || null,
  });
  if (error) {
    if (error.message.includes('SOS_RATE_LIMIT')) {
      throw Object.assign(new Error('Only one SOS alert is allowed per minute.'), {
        statusCode: 429,
      });
    }
    if (/invalid api key/i.test(error.message)) {
      throw new Error(
        'Could not record SOS alert: Supabase rejected the server API key. Verify SUPABASE_SERVICE_ROLE_KEY is valid for SUPABASE_URL in this environment.',
      );
    }
    throw new Error(`Could not record SOS alert: ${error.message}`);
  }
  const alert = Array.isArray(data) ? data[0] : data;
  if (!alert) {
    throw new Error('Database did not confirm SOS insertion.');
  }
  return alert as AlertRecord;
}

export async function handleSosRequest(
  req: Request,
  res: Response,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    const alertId =
      typeof req.query.alertId === 'string' ? req.query.alertId : undefined;
    if (!alertId) {
      res.status(400).json({error: 'An SOS alert ID is required.'});
      return;
    }
    try {
      const client = requireAdminClient(res);
      if (!client) return;
      const user = await authenticateRequest(req, res);
      if (isResponseSent(res)) return;
      const {data: alert, error} = await client
        .from('sos_alerts')
        .select('id')
        .eq('id', alertId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (error || !alert) {
        res.status(error ? 500 : 404).json({
          error: error?.message || 'SOS alert was not found.',
        });
        return;
      }
      res.status(200).json({
        pushDeliveries: await loadPushDeliveryResults(client, alert.id, user.id),
      });
    } catch (error) {
      if (!isResponseSent(res)) {
        res.status(500).json({error: errorText(error)});
      }
    }
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({error: 'Method not allowed.'});
    return;
  }

  try {
    const client = requireAdminClient(res);
    if (!client) return;
    const user = await authenticateRequest(req, res);
    if (isResponseSent(res)) return;
    const body = (req.body ?? {}) as RequestBody;
    if (body.action === 'register-device' || body.action === 'disable-device') {
      if (body.action === 'register-device') {
        if (
          typeof body.fcmToken !== 'string' ||
          body.fcmToken.length < 20 ||
          body.fcmToken.length > 4096
        ) {
          res.status(400).json({error: 'A valid browser push registration is required.'});
          return;
        }
        const now = new Date().toISOString();
        const deviceId = await savePushDeviceRegistration(
          client,
          user.id,
          body.fcmToken,
          body.deviceName,
          now,
        );
        res.status(200).json({enabled: true, deviceId});
        return;
      }
      if (
        (typeof body.deviceId !== 'string' || body.deviceId.length > 64) &&
        (typeof body.fcmToken !== 'string' ||
          body.fcmToken.length < 20 ||
          body.fcmToken.length > 4096)
      ) {
        res.status(400).json({error: 'A valid registered push device is required.'});
        return;
      }
      const {error} = await client
        .from('push_devices')
        .update({enabled: false, updated_at: new Date().toISOString()})
        .eq('user_id', user.id)
        .eq(
          typeof body.deviceId === 'string' ? 'id' : 'fcm_token',
          body.deviceId || body.fcmToken,
        );
      if (error) throw new Error(`Could not disable push device: ${error.message}`);
      res.status(200).json({enabled: false});
      return;
    }
    if (body.action !== undefined && body.action !== 'create') {
      res.status(400).json({error: 'Unsupported SOS action.'});
      return;
    }

    let senderName = '';
    const outcome = await recordAlertThenDispatchPush(
      () => createAlert(client, user.id, body),
      async (alert) => {
        senderName = await loadUserName(client, user.id, user.user);
        return sendSosPushNotifications(client, user.id, alert, senderName);
      },
    );
    if (outcome.notificationError) {
      const notificationError = outcome.notificationError;
      console.error(
        `SOS alert ${outcome.alert.id} was recorded, but push delivery failed:`,
        notificationError,
      );
    }
    res.status(200).json({
      alertId: outcome.alert.id,
      createdAt: outcome.alert.created_at,
      senderName,
      pushDeliveries: outcome.deliveries,
      ...(outcome.notificationError ? {notificationError: outcome.notificationError} : {}),
    });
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
        console.error('SOS endpoint failed:', error);
      }
      res.status(statusCode).json({error: errorText(error)});
    }
  }
}
