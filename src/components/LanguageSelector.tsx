import {useTranslation} from 'react-i18next';
import {supportedLanguages} from '../i18n';

export function LanguageSelector() {
  const {i18n, t} = useTranslation();
  const currentLanguage = supportedLanguages.some(
    ({code}) => code === i18n.resolvedLanguage,
  )
    ? i18n.resolvedLanguage
    : 'en';

  return (
    <label className="shrink-0">
      <span className="sr-only">{t('Language')}</span>
      <select
        aria-label={t('Language')}
        value={currentLanguage}
        onChange={(event) => {
          void i18n.changeLanguage(event.target.value);
        }}
        className="h-9 w-20 max-w-[9rem] rounded-lg border border-slate-300 bg-white px-1 text-[10px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 sm:w-auto sm:px-2 sm:text-xs"
      >
        {supportedLanguages.map(({code, nativeName}) => (
          <option key={code} value={code}>
            {nativeName}
          </option>
        ))}
      </select>
    </label>
  );
}
