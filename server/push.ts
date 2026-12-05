import type {SupabaseClient} from '@supabase/supabase-js';
import {getFirebaseMessaging} from './firebaseAdmin.ts';
import {
  dispatchPushDevices,
  getAcceptedFamilyRecipientIds,
  type AcceptedFamilyLinkRow,
  type PushDeviceRow,
  type PushDeliveryResult,
} from './pushUtils.ts';
import {loadFamilyProfileNames} from './profileLookup.ts';

type PushAlert = {
  id: string;
  emergency_type: string;
  emergency_details: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
};

type FirebasePushMessage = Parameters<
  NonNullable<ReturnType<typeof getFirebaseMessaging>>['send']
>[0];

export async function sendSosPushNotifications(
  client: SupabaseClient,
  senderId: string,
  alert: PushAlert,
  senderName: string,
  sendPushMessage?: (message: FirebasePushMessage) => Promise<string>,
): Promise<PushDeliveryResult[]> {
  const {data: links, error: linksError} = await client
    .from('family_link_requests')
    .select('inviter_id, invitee_id, status')
    .eq('status', 'accepted')
    .or(`inviter_id.eq.${senderId},invitee_id.eq.${senderId}`);
  if (linksError) throw new Error(`Could not load accepted family links: ${linksError.message}`);

  const recipientIds = getAcceptedFamilyRecipientIds(
    senderId,
    (links ?? []) as AcceptedFamilyLinkRow[],
  );
  if (recipientIds.length === 0) return [];

  const {data: devices, error: devicesError} = await client
    .from('push_devices')
    .select('id, user_id, fcm_token, device_name')
    .in('user_id', recipientIds)
    .eq('enabled', true);
  if (devicesError) throw new Error(`Could not load push devices: ${devicesError.message}`);
  if (!devices?.length) return [];

  const recipientNames = await loadFamilyProfileNames(client, recipientIds);
  let messaging: ReturnType<typeof getFirebaseMessaging> = null;
  let firebaseConfigurationError: string | null = null;
  if (!sendPushMessage) {
    try {
      messaging = getFirebaseMessaging();
    } catch {
      firebaseConfigurationError =
        'Firebase Admin configuration could not be initialized. Verify FIREBASE_SERVICE_ACCOUNT_JSON.';
    }
  }
  const coordinates =
    alert.latitude !== null && alert.longitude !== null
      ? `${alert.latitude},${alert.longitude}`
      : null;
  const mapLink = coordinates
    ? `https://maps.google.com/?q=${coordinates}`
    : '';
  const message = {
    data: {
      alertId: alert.id,
      notificationKind: 'family',
      senderName,
      title: 'FAMILY SOS ALERT',
      body: `${senderName} needs help: ${alert.emergency_type}. ${alert.emergency_details}`.slice(
        0,
        500,
      ),
      emergencyType: alert.emergency_type,
      details: alert.emergency_details.slice(0, 1000),
      createdAt: alert.created_at,
      actionUrl: `/?tab=sos&alertId=${encodeURIComponent(alert.id)}`,
      ...(coordinates ? {latitude: String(alert.latitude), longitude: String(alert.longitude), mapsUrl: mapLink} : {}),
    },
  };

  return dispatchPushDevices(
    devices as PushDeviceRow[],
    recipientNames,
    async (device) => {
      const {error} = await client.from('sos_push_notification_deliveries').insert({
        alert_id: alert.id,
        sender_user_id: senderId,
        recipient_user_id: device.user_id,
        device_id: device.id,
        recipient_name: recipientNames.get(device.user_id) || 'Family member',
        device_name: device.device_name || 'Browser',
        status: 'sending',
      });
      if (error?.code === '23505') return false;
      if (error) throw new Error(`Could not reserve push delivery: ${error.message}`);
      return true;
    },
    (token) => {
      if (sendPushMessage) {
        return sendPushMessage({...message, token});
      }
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
        .eq('device_id', device.id);
      if (updateError) {
        throw new Error(`Could not save push result: ${updateError.message}`);
      }
      if (
        status === 'failed' &&
        /registration-token-not-registered|invalid-registration-token/i.test(error || '')
      ) {
        const {error: disableError} = await client
          .from('push_devices')
          .update({enabled: false, updated_at: new Date().toISOString()})
          .eq('id', device.id);
        if (disableError) {
          throw new Error(`Could not disable expired push device: ${disableError.message}`);
        }
      }
    },
  );
}
