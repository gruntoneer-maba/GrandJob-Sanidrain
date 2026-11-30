import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRADES, LOCKED_TRADES, UNITS, LIBRARY, libraryFor, matchesTrades, searchMatch, tradeName } from '../www/js/trades.js';

test('the app is locked to drainage and pest control', () => {
  assert.deepEqual(TRADES.map((t) => t.id), ['drainage', 'pest']);
  assert.deepEqual(LOCKED_TRADES, ['drainage', 'pest']);
  assert.equal(tradeName('pest'), 'Pest Control');
});

test('every library item has a known trade and unit', () => {
  const ids = new Set([...TRADES.map((t) => t.id), 'general']);
  assert.ok(LIBRARY.length > 90, `library has ${LIBRARY.length} items`);
  for (const i of LIBRARY) {
    assert.ok(ids.has(i.trade), `unknown trade ${i.trade}`);
    assert.ok(UNITS.includes(i.unit), `unit "${i.unit}" for ${i.name} is not in the units list`);
    assert.ok(i.name.length > 1);
  }
});

test('drainage and pest control items, with general items and no duplicates', () => {
  const all = libraryFor(LOCKED_TRADES).map((i) => i.name);
  for (const n of ['CCTV drain survey', 'High-pressure jetting', 'Saniflo macerator pump', 'RatStop non-return valve 100mm', 'Tamper-resistant bait station (rat)', 'Rat flap (one-way, 150mm)', 'Labour']) {
    assert.ok(all.includes(n), n);
  }
  assert.equal(new Set(all.map((n) => n.toLowerCase())).size, all.length, 'no duplicates');
  assert.ok(!all.includes('Monobloc kitchen tap'), 'no plumbing items');
});

test('stock items match the locked trades', () => {
  assert.equal(matchesTrades({ trades: ['pest'] }, LOCKED_TRADES), true);
  assert.equal(matchesTrades({ trades: ['electrical'] }, LOCKED_TRADES), false, 'items from other trades (old data) are hidden');
  assert.equal(matchesTrades({}, LOCKED_TRADES), true, 'items added by hand always show');
});

test('search matches every word, any order', () => {
  assert.equal(searchMatch('RatStop non-return valve 150mm', '150 ratstop'), true);
  assert.equal(searchMatch('RatStop non-return valve 150mm', 'trap'), false);
  assert.equal(searchMatch('anything', ''), true);
});
