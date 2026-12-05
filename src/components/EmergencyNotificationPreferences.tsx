import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
  DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES,
  loadEmergencyNotificationPreferences,
  playEmergencyAlertSound,
  saveEmergencyNotificationPreferences,
  unlockEmergencyAlertSound,
  type EmergencyNotificationPreferences as Preferences,
} from '../lib/emergencyNotificationPreferences';

export function EmergencyNotificationPreferences() {
  const {t} = useTranslation();
  const [preferences, setPreferences] = useState<Preferences>(
    DEFAULT_EMERGENCY_NOTIFICATION_PREFERENCES,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void loadEmergencyNotificationPreferences()
      .then((saved) => {
        if (active) setPreferences(saved);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : t('Could not load emergency notification preferences.'),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  const updatePreference = async (
    key: keyof Preferences,
    enabled: boolean,
  ) => {
    if (key === 'soundEnabled' && enabled) {
      void unlockEmergencyAlertSound();
    }
    const updated = {...preferences, [key]: enabled};
    setSaving(true);
    setError('');
    try {
      await saveEmergencyNotificationPreferences(updated);
      setPreferences(updated);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : t('Could not save emergency notification preferences.'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 p-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">
          {t('Emergency notification preferences')}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          {t('These preferences are saved on this device and apply to Family SOS and Community SOS.')}
        </p>
      </div>
      <label className="flex items-start gap-2.5 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={preferences.soundEnabled}
          disabled={loading || saving}
          onChange={(event) =>
            void updatePreference('soundEnabled', event.target.checked)
          }
          className="mt-0.5"
        />
        <span>
          <span className="block font-medium">{t('Emergency notification sound')}</span>
          <span className="mt-0.5 block text-xs text-slate-600">
            {t('A short synthesized alert is attempted while the app is open. Background sound follows browser and device notification settings.')}
          </span>
        </span>
      </label>
      {preferences.soundEnabled && (
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void playEmergencyAlertSound()}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          {t('Test emergency sound')}
        </button>
      )}
      <label className="flex items-start gap-2.5 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={preferences.vibrationEnabled}
          disabled={loading || saving}
          onChange={(event) =>
            void updatePreference('vibrationEnabled', event.target.checked)
          }
          className="mt-0.5"
        />
        <span>
          <span className="block font-medium">{t('Emergency notification vibration')}</span>
          <span className="mt-0.5 block text-xs text-slate-600">
            {t('Uses a brief vibration pattern when supported by the browser and device.')}
          </span>
        </span>
      </label>
      <p className="text-xs text-slate-500">
        {t('Background browser notifications follow operating-system behavior; some browsers couple silent mode and vibration.')}
      </p>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {t(error)}
        </p>
      )}
    </section>
  );
}
