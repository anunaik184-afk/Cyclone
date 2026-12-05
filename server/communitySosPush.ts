import type {SupabaseClient} from '@supabase/supabase-js';
import {getFirebaseMessaging} from './firebaseAdmin.ts';
import {
  approximateDistanceKm,
  findNearbyCommunityRecipients,
  isValidCommunityCoordinates,
  type CommunityLocation,
} from './communitySosUtils.ts';
import {
  dispatchPushDevices,
  type PushDeliveryResult,
  type PushDeviceRow,
} from './pushUtils.ts';

type FirebasePushMessage = Parameters<
  NonNullable<ReturnType<typeof getFirebaseMessaging>>['send']
>[0];

export interface CommunityPushAlert {
  id: string;
  emergency_type: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
}

function getApplicationUrl(path: string): string {
  const fallback = path.startsWith('/') ? path : `/${path}`;
  const configuredUrl = process.env.APP_URL;
  if (!configuredUrl) return fallback;
  try {
    const appUrl = new URL(configuredUrl);
    if (appUrl.protocol !== 'https:' && appUrl.hostname !== 'localhost') {
      return fallback;
    }
    return new URL(fallback, appUrl).toString();
  } catch {
    return fallback;
  }
}

function formatPushTime(createdAt: string, now: number): string {
  const minutes = Math.max(
    0,
    Math.floor((now - Date.parse(createdAt)) / 60000),
  );
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.floor(hours / 24)} day(s) ago`;
}

export async function sendNearbyCommunitySosPushNotifications(
  client: SupabaseClient,
  reporterId: string,
  alert: CommunityPushAlert,
  radiusKm: number,
  maxLocationAgeMinutes: number,
  sendPushMessage?: (message: FirebasePushMessage) => Promise<string>,
  now = Date.now(),
  messagingProvider: typeof getFirebaseMessaging = getFirebaseMessaging,
): Promise<PushDeliveryResult[]> {
  if (
    typeof alert.latitude !== 'number' ||
    typeof alert.longitude !== 'number' ||
    !isValidCommunityCoordinates(alert.latitude, alert.longitude)
  ) {
    return [];
  }

  const {data: preferences, error: preferenceError} = await client
    .from('community_sos_preferences')
    .select('user_id, enabled, latitude, longitude, location_updated_at')
    .eq('enabled', true);
  if (preferenceError) {
    throw new Error(
      `Could not load nearby notification preferences: ${preferenceError.message}`,
    );
  }

  const locations = (preferences ?? []).map((preference) => ({
    userId: preference.user_id,
    enabled: preference.enabled,
    latitude: preference.latitude,
    longitude: preference.longitude,
    locationUpdatedAt: preference.location_updated_at,
  })) as CommunityLocation[];
  const recipients = findNearbyCommunityRecipients(
    reporterId,
    {latitude: alert.latitude, longitude: alert.longitude},
    locations,
    radiusKm,
    now,
    maxLocationAgeMinutes,
  );
  const recipientIds = [...recipients.keys()];
  if (recipientIds.length === 0) return [];

  const {data: devices, error: devicesError} = await client
    .from('push_devices')
    .select('id, user_id, fcm_token, device_name')
    .in('user_id', recipientIds)
    .eq('community_enabled', true);
  if (devicesError) {
    throw new Error(
      `Could not load community push devices: ${devicesError.message}`,
    );
  }
  if (!devices?.length) return [];
  const distanceByToken = new Map(
    devices.map((device) => [
      device.fcm_token,
      recipients.get(device.user_id),
    ]),
  );

  let messaging: ReturnType<typeof getFirebaseMessaging> = null;
  let firebaseConfigurationError: string | null = null;
  if (!sendPushMessage) {
    try {
      messaging = messagingProvider();
    } catch {
      firebaseConfigurationError =
        'Firebase Admin configuration could not be initialized. Verify FIREBASE_SERVICE_ACCOUNT_JSON.';
    }
  }

  const actionUrl = getApplicationUrl(
    `/?tab=community-sos&alertId=${encodeURIComponent(alert.id)}`,
  );
  const messageBase = {
    data: {
      alertId: alert.id,
      senderId: reporterId,
      latitude: String(alert.latitude),
      longitude: String(alert.longitude),
      timestamp: alert.created_at,
      notificationKind: 'community',
      title: 'COMMUNITY SOS ALERT',
      body: `A ${alert.emergency_type} emergency SOS has been reported near your location.`,
      emergencyType: alert.emergency_type,
      approximateDistance: '',
      reportedAt: formatPushTime(alert.created_at, now),
      actionUrl,
    },
  };
  const recipientNames = new Map(
    recipientIds.map((userId) => [userId, 'Nearby CycloneSafe user']),
  );

  return dispatchPushDevices(
    devices as PushDeviceRow[],
    recipientNames,
    async (device) => {
      const {data: previousDelivery, error: previousDeliveryError} = await client
        .from('sos_push_notification_deliveries')
        .select('id')
        .eq('alert_id', alert.id)
        .eq('device_id', device.id)
        .limit(1)
        .maybeSingle();
      if (previousDeliveryError) {
        throw new Error(
          `Could not check previous push delivery: ${previousDeliveryError.message}`,
        );
      }
      if (previousDelivery) return false;

      const {error} = await client
        .from('sos_push_notification_deliveries')
        .insert({
          alert_id: alert.id,
          sender_user_id: reporterId,
          recipient_user_id: device.user_id,
          device_id: device.id,
          recipient_name: 'Nearby CycloneSafe user',
          device_name: device.device_name || 'Browser',
          notification_type: 'community',
          status: 'sending',
        });
      if (error?.code === '23505') return false;
      if (error) {
        throw new Error(`Could not reserve community push: ${error.message}`);
      }
      return true;
    },
    (token) => {
      const distance = distanceByToken.get(token);
      const reportedAt = formatPushTime(alert.created_at, now);
      const message = {
        ...messageBase,
        data: {
          ...messageBase.data,
          approximateDistance:
            distance === undefined
              ? ''
              : `${approximateDistanceKm(distance)} km away`,
          reportedAt,
          body: `A ${alert.emergency_type} emergency SOS was reported ${
            distance === undefined
              ? 'near your location'
              : `${approximateDistanceKm(distance)} from your location`
          } (${reportedAt}).`,
        },
      };
      if (sendPushMessage) return sendPushMessage({...message, token});
      if (firebaseConfigurationError) {
        return Promise.reject(new Error(firebaseConfigurationError));
      }
      if (!messaging) {
        return Promise.reject(
          new Error('Firebase push is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON.'),
        );
      }
      return messaging.send({...message, token});
    },
    async (device, status, error, messageId) => {
      const {error: updateError} = await client
        .from('sos_push_notification_deliveries')
        .update({
          status,
          error,
          fcm_message_id: messageId,
          updated_at: new Date().toISOString(),
        })
        .eq('alert_id', alert.id)
        .eq('device_id', device.id)
        .eq('notification_type', 'community');
      if (updateError) {
        throw new Error(
          `Could not save community push result: ${updateError.message}`,
        );
      }
      if (
        status === 'failed' &&
        /registration-token-not-registered|invalid-registration-token/i.test(error || '')
      ) {
        const {error: disableError} = await client
          .from('push_devices')
          .update({
            enabled: false,
            community_enabled: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', device.id);
        if (disableError) {
          throw new Error(
            `Could not disable expired community push device: ${disableError.message}`,
          );
        }
      }
    },
  );
}
