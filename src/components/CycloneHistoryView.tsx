import React, {useEffect, useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
  AlertTriangle,
  CalendarDays,
  ExternalLink,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import {
  cycloneHistoryRecords,
  filterCycloneHistory,
  type CycloneBasin,
  type CycloneHistoryLanguage,
  type CycloneHistoryRecord,
} from '../lib/cycloneHistory';

const coastalStates = [
  'Odisha',
  'West Bengal',
  'Andhra Pradesh',
  'Tamil Nadu',
  'Kerala',
  'Karnataka',
  'Goa',
  'Maharashtra',
  'Gujarat',
];

const languageCodes: CycloneHistoryLanguage[] = [
  'en',
  'hi',
  'kn',
  'ml',
  'ta',
  'te',
];

function getLanguage(value: string | undefined): CycloneHistoryLanguage {
  const baseLanguage = value?.split('-')[0];
  return languageCodes.find((language) => language === baseLanguage) ?? 'en';
}

function formatDateRange(startDate: string, endDate: string, locale: string) {
  const formatter = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `${formatter.format(new Date(`${startDate}T00:00:00Z`))} - ${formatter.format(
    new Date(`${endDate}T00:00:00Z`),
  )}`;
}

function CycloneRecordDetails({
  record,
  onClose,
}: {
  record: CycloneHistoryRecord;
  onClose: () => void;
}) {
  const {t, i18n} = useTranslation();
  const language = getLanguage(i18n.resolvedLanguage);
  const locale = i18n.resolvedLanguage ?? 'en';

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="cyclone-details-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
              {record.year} · {t(record.basin)}
            </p>
            <h2
              id="cyclone-details-title"
              className="mt-1 font-display text-2xl font-bold text-slate-900"
            >
              {record.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close details')}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <DetailItem
            label={t('Dates')}
            value={formatDateRange(record.startDate, record.endDate, locale)}
          />
          <DetailItem
            label={t('Category')}
            value={t(record.category)}
          />
          <DetailItem
            label={t('Landfall')}
            value={`${record.landfall}, ${t(record.landfallState)}`}
          />
          <DetailItem
            label={t('Maximum wind speed')}
            value={record.maxWindSpeed ?? t('Not available in source')}
          />
        </div>

        <div className="mt-5 space-y-4">
          <section>
            <h3 className="text-sm font-bold text-slate-900">{t('Description')}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">
              {record.summary[language]}
            </p>
          </section>
          <section>
            <h3 className="text-sm font-bold text-slate-900">{t('Impacts')}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-700">
              {record.impacts[language]}
            </p>
          </section>
          <section>
            <h3 className="text-sm font-bold text-slate-900">{t('Affected states')}</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {record.states.map((state) => (
                <span
                  key={state}
                  className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
                >
                  {t(state)}
                </span>
              ))}
            </div>
          </section>
        </div>

        <a
          href={record.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
        >
          <ExternalLink className="h-4 w-4" />
          {t('Open official IMD report')}
        </a>
      </section>
    </div>
  );
}

function DetailItem({label, value}: {label: string; value: string}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold text-slate-900">{value}</p>
    </div>
  );
}

export function CycloneHistoryView() {
  const {t, i18n} = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en';
  const [search, setSearch] = useState('');
  const [year, setYear] = useState('');
  const [state, setState] = useState('');
  const [basin, setBasin] = useState('');
  const [selectedRecord, setSelectedRecord] =
    useState<CycloneHistoryRecord | null>(null);

  const years = useMemo(
    () =>
      [...new Set(cycloneHistoryRecords.map((record) => record.year))].sort(
        (a, b) => b - a,
      ),
    [],
  );

  const filteredRecords = useMemo(
    () =>
      filterCycloneHistory(cycloneHistoryRecords, {
        search,
        year,
        state,
        basin,
      }),
    [search, year, state, basin],
  );

  const clearFilters = () => {
    setSearch('');
    setYear('');
    setState('');
    setBasin('');
  };

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">
          {t('Verified historical archive')}
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-slate-900 sm:text-3xl">
          {t('Cyclone History of India')}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          {t(
            'Explore selected historical cyclones using official IMD and RSMC New Delhi reports. Records are informational and are not live warnings.',
          )}
        </p>
      </header>

      <section
        aria-labelledby="current-updates-heading"
        className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1">
            <h2
              id="current-updates-heading"
              className="font-display text-base font-bold text-amber-950"
            >
              {t('Current cyclone updates')}
            </h2>
            <p className="mt-1 text-sm leading-5 text-amber-900">
              {t(
                'Current advisories can change quickly. Check the latest official bulletins directly; this page does not mirror live warning data.',
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <OfficialLink
                href="https://mausam.imd.gov.in/imd_latest/contents/cyclone.php"
                label={t('Open IMD cyclone advisories')}
              />
              <OfficialLink
                href="https://rsmcnewdelhi.imd.gov.in/report.php?internal_menu=MzQ="
                label={t('Open RSMC bulletins')}
              />
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label={t('Search and filter cyclone records')}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="sm:col-span-2 xl:col-span-1">
            <span className="sr-only">{t('Search cyclones')}</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('Search by name, year, or location')}
                className="h-11 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </span>
          </label>

          <label>
            <span className="sr-only">{t('Filter by year')}</span>
            <select
              value={year}
              onChange={(event) => setYear(event.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100"
            >
              <option value="">{t('All years')}</option>
              {years.map((recordYear) => (
                <option key={recordYear} value={recordYear}>
                  {recordYear}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span className="sr-only">{t('Filter by state')}</span>
            <select
              value={state}
              onChange={(event) => setState(event.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100"
            >
              <option value="">{t('All states')}</option>
              {coastalStates.map((coastalState) => (
                <option key={coastalState} value={coastalState}>
                  {t(coastalState)}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span className="sr-only">{t('Filter by basin')}</span>
            <select
              value={basin}
              onChange={(event) => setBasin(event.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-100"
            >
              <option value="">{t('All basins')}</option>
              {(['Bay of Bengal', 'Arabian Sea'] as CycloneBasin[]).map(
                (cycloneBasin) => (
                  <option key={cycloneBasin} value={cycloneBasin}>
                    {t(cycloneBasin)}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <p aria-live="polite" className="text-xs font-medium text-slate-600">
            {t('{{count}} records', {count: filteredRecords.length})}
          </p>
          <button
            type="button"
            onClick={clearFilters}
            disabled={!search && !year && !state && !basin}
            className="text-xs font-semibold text-sky-800 underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
          >
            {t('Clear filters')}
          </button>
        </div>
      </section>

      {filteredRecords.length ? (
        <section
          aria-label={t('Historical cyclone records')}
          className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3"
        >
          {filteredRecords.map((record) => (
            <CycloneHistoryCard
              key={record.id}
              record={record}
              locale={locale}
              onOpen={() => setSelectedRecord(record)}
            />
          ))}
        </section>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {t('No records match these filters')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {t('Try another search, year, state, or basin.')}
          </p>
        </div>
      )}

      <p className="text-xs leading-5 text-slate-500">
        {t(
          'Wind values and event details are transcribed from the linked official reports. Use the source report where details are unavailable or differ by measurement time.',
        )}
      </p>

      {selectedRecord && (
        <CycloneRecordDetails
          record={selectedRecord}
          onClose={() => setSelectedRecord(null)}
        />
      )}
    </div>
  );
}

function CycloneHistoryCard({
  record,
  locale,
  onOpen,
}: {
  record: CycloneHistoryRecord;
  locale: string;
  onOpen: () => void;
}) {
  const {t, i18n} = useTranslation();
  const language = getLanguage(i18n.resolvedLanguage);

  return (
    <article className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-sky-300 hover:shadow-md sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-sky-700">
            {record.year} · {t(record.basin)}
          </p>
          <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
            {record.name}
          </h2>
        </div>
        <span className="max-w-44 rounded-full bg-sky-50 px-2.5 py-1 text-right text-[11px] font-semibold leading-4 text-sky-900">
          {t(record.category)}
        </span>
      </div>

      <p className="mt-3 text-xs leading-5 text-slate-600">
        <CalendarDays className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
        {formatDateRange(record.startDate, record.endDate, locale)}
      </p>
      <p className="mt-2 text-xs leading-5 text-slate-600">
        <MapPin className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
        <span className="font-semibold text-slate-800">{t('Landfall')}:</span>{' '}
        {record.landfall}, {t(record.landfallState)}
      </p>

      <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-700">
        {record.summary[language]}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {record.states.map((affectedState) => (
          <span
            key={affectedState}
            className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600"
          >
            {t(affectedState)}
          </span>
        ))}
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="text-[11px] leading-4 text-slate-600">
          <span className="font-semibold text-slate-800">
            {t('Maximum wind speed')}:
          </span>{' '}
          {record.maxWindSpeed ?? t('Not available in source')}
        </p>
        <button
          type="button"
          onClick={onOpen}
          className="shrink-0 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          {t('View details')}
        </button>
      </div>
    </article>
  );
}

function OfficialLink({href, label}: {href: string; label: string}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100"
    >
      {label}
      <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}
