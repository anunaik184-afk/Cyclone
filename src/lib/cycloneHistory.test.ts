import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cycloneHistoryRecords,
  filterCycloneHistory,
} from './cycloneHistory';

test('cyclone history search matches names, years, and landfall locations', () => {
  assert.deepEqual(
    filterCycloneHistory(cycloneHistoryRecords, {
      search: 'Gopalpur',
      year: '',
      state: '',
      basin: '',
    }).map((record) => record.id),
    ['phailin-2013'],
  );
  assert.deepEqual(
    filterCycloneHistory(cycloneHistoryRecords, {
      search: '2014',
      year: '',
      state: '',
      basin: '',
    }).map((record) => record.id),
    ['hudhud-2014'],
  );
});

test('cyclone history filters combine year, state, and basin', () => {
  assert.deepEqual(
    filterCycloneHistory(cycloneHistoryRecords, {
      search: '',
      year: '2021',
      state: 'Kerala',
      basin: 'Arabian Sea',
    }).map((record) => record.id),
    ['tauktae-2021'],
  );
  assert.deepEqual(
    filterCycloneHistory(cycloneHistoryRecords, {
      search: '',
      year: '2021',
      state: 'Odisha',
      basin: 'Arabian Sea',
    }),
    [],
  );
});

test('records cover all requested Indian coastal states', () => {
  const coveredStates = new Set(
    cycloneHistoryRecords.flatMap((record) => record.states),
  );
  for (const state of [
    'Odisha',
    'West Bengal',
    'Andhra Pradesh',
    'Tamil Nadu',
    'Kerala',
    'Karnataka',
    'Goa',
    'Maharashtra',
    'Gujarat',
  ]) {
    assert.ok(coveredStates.has(state), `${state} is not represented`);
  }
});
