import type {SupabaseClient} from '@supabase/supabase-js';

export interface AcceptedFamilyLinkRow {
  inviter_id: string;
  invitee_id: string;
  status: string;
}

export interface PushDeviceRow {
  id: string;
  user_id: string;
  fcm_token: string;
  device_name: string | null;
}

export interface PushDeliveryResult {
  recipientUserId: string;
  recipientName: string;
  deviceId: string;
  deviceName: string;
  status: 'sent' | 'failed' | 'duplicate';
  error: string | null;
}

export function buildPushDeviceRegistration(
  authenticatedUserId: string,
  token: string,
  deviceName: string | undefined,
  now: string,
) {
  if (!authenticatedUserId || token.length < 20 || token.length > 4096) {
    throw new Error('Authenticated user and valid push token are required.');
  }
  return {
    user_id: authenticatedUserId,
    fcm_token: token,
    device_name: deviceName?.slice(0, 160) || 'Browser',
    enabled: true,
    updated_at: now,
    last_seen_at: now,
  };
}

export async function savePushDeviceRegistration(
  client: SupabaseClient,
  authenticatedUserId: string,
  token: string,
  deviceName: string | undefined,
  now: string,
): Promise<string> {
  const registration = buildPushDeviceRegistration(
    authenticatedUserId,
    token,
    deviceName,
    now,
  );
  const {data, error} = await client
    .from('push_devices')
    .upsert(registration, {onConflict: 'fcm_token'})
    .select('id')
    .single();
  if (error || !data) {
    throw new Error(
      `Could not register push device: ${error?.message || 'No device ID returned.'}`,
    );
  }
  return data.id;
}

export async function recordAlertThenDispatchPush<T>(
  recordAlert: () => Promise<T>,
  dispatchPush: (alert: T) => Promise<PushDeliveryResult[]>,
): Promise<{
  alert: T;
  deliveries: PushDeliveryResult[];
  notificationError?: string;
}> {
  const alert = await recordAlert();
  try {
    return {alert, deliveries: await dispatchPush(alert)};
  } catch (error) {
    return {
      alert,
      deliveries: [],
      notificationError:
        error instanceof Error ? error.message : 'Push notification delivery failed.',
    };
  }
}

export function getAcceptedFamilyRecipientIds(
  senderId: string,
  links: AcceptedFamilyLinkRow[],
): string[] {
  return Array.from(
    new Set(
      links.flatMap((link) => {
        if (link.status !== 'accepted') return [];
        if (link.inviter_id === senderId) return [link.invitee_id];
        if (link.invitee_id === senderId) return [link.inviter_id];
        return [];
      }),
    ),
  ).filter((userId) => userId !== senderId);
}

export async function dispatchPushDevices(
  devices: PushDeviceRow[],
  recipientNames: Map<string, string>,
  claimDelivery: (device: PushDeviceRow) => Promise<boolean>,
  send: (token: string) => Promise<string>,
  saveResult: (
    device: PushDeviceRow,
    status: 'sent' | 'failed',
    error: string | null,
    messageId: string | null,
  ) => Promise<void>,
): Promise<PushDeliveryResult[]> {
  return Promise.all(
    devices.map(async (device) => {
      const base = {
        recipientUserId: device.user_id,
        recipientName: recipientNames.get(device.user_id) || 'Family member',
        deviceId: device.id,
        deviceName: device.device_name || 'Browser',
      };
      let claimed: boolean;
      try {
        claimed = await claimDelivery(device);
      } catch (error) {
        return {
          ...base,
          status: 'failed' as const,
          error: error instanceof Error ? error.message : 'Could not reserve delivery.',
        };
      }
      if (!claimed) return {...base, status: 'duplicate' as const, error: null};

      try {
        const messageId = await send(device.fcm_token);
        await saveResult(device, 'sent', null, messageId);
        return {...base, status: 'sent' as const, error: null};
      } catch (error) {
        const providerError =
          error instanceof Error ? error.message : 'Push delivery failed.';
        const reason = providerError.split(device.fcm_token).join('[redacted token]');
        try {
          await saveResult(device, 'failed', reason, null);
        } catch (saveError) {
          return {
            ...base,
            status: 'failed' as const,
            error: `${reason}; delivery status could not be saved: ${
              saveError instanceof Error ? saveError.message : 'database error'
            }`,
          };
        }
        return {...base, status: 'failed' as const, error: reason};
      }
    }),
  );
}
