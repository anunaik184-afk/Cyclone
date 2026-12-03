import {useEffect, useState} from 'react';
import {Bell, BellOff} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {
  disablePushDevice,
  listenForForegroundPush,
  pushDisabledByUser,
  registerPushDevice,
} from '../lib/pushRegistration';

interface PushNotificationControlProps {
  userId: string;
}

export function PushNotificationControl({userId}: PushNotificationControlProps) {
  const {t} = useTranslation();
  const [enabled, setEnabled] = useState(
    typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      !pushDisabledByUser(),
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let stopListening: () => void = () => {};
    void registerPushDevice(false)
      .then(async (result) => {
        if (disposed) return;
        if (!result.token) {
          setEnabled(false);
          setNotice(result.message);
          return;
        }
        stopListening = await listenForForegroundPush((title, body) => {
          setNotice(`${title}: ${body}`);
        });
      })
      .catch((error: unknown) => {
        if (!disposed) {
          setEnabled(false);
          setNotice(error instanceof Error ? error.message : t('Could not register this device for push notifications.'));
        }
      });
    return () => {
      disposed = true;
      stopListening();
    };
  }, [enabled, t, userId]);

  const toggle = async () => {
    setBusy(true);
    setNotice('');
    try {
      if (enabled) {
        await disablePushDevice();
        setEnabled(false);
        setNotice(t('Push notifications are disabled on this device.'));
      } else {
        const result = await registerPushDevice(true);
        setNotice(t(result.message));
        if (result.token) setEnabled(true);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t('Push notification settings could not be updated.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {t('Family SOS push notifications')}
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            {t('Enable alerts on this browser for SOS alerts from accepted family accounts.')}
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={enabled}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          {enabled ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          {busy
            ? t('Updating...')
            : enabled
              ? t('Disable push notifications')
              : t('Enable push notifications')}
        </button>
      </div>
      {notice && (
        <p role="status" className="mt-2 text-xs text-slate-700">
          {t(notice)}
        </p>
      )}
      {typeof Notification !== 'undefined' && Notification.permission === 'denied' && (
        <p className="mt-2 text-xs text-amber-800">
          {t('Notifications are blocked by this browser. Allow them in browser settings to enable push.')}
        </p>
      )}
    </section>
  );
}
