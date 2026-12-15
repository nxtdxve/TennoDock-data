// @ts-check
// #349: Ort eines Pfads aus dem Verlauf der Spieldaten. Erfundene Stände nach dem Muster von WFCD und public-export-plus.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BURST, compareVersions, dateSnapshots, place, plusVersion, slotOfVersion, slotsOf, SourceHistory, upperBound, versionParts, wikiSlot, withWiki } from '../lib/history.mjs';

const majors = [
  { n: 45, date: '2026-12-09', parts: [] },
  { n: 44, date: '2026-09-23', parts: [{ v: '44.1', date: '2026-10-07' }] },
  { n: 43, date: '2026-06-17', parts: [{ v: '43.5', date: '2026-08-12' }] },
  { n: 23, date: '2018-06-15', parts: [] },
  { n: 22, date: '2017-10-12', parts: [] },
];
const slots = slotsOf(majors);
const index = (/** @type {string} */ key) => slots.findIndex((slot) => slot.key === key);
/** @param {Record<string, string[]>} files */
const snapshot = (files) => new Map(Object.entries(files).map(([file, paths]) => [file, new Set(paths)]));

describe('Versionen und Slots (#349)', () => {
  it('Slots in zeitlicher Reihenfolge, Teil-Updates nach ihrem Update', () => {
    assert.deepEqual(
      slots.map((slot) => slot.key),
      ['22', '23', '43', '43.5', '44', '44.1', '45'],
    );
  });

  it('Version → Slot: das Update oder sein letztes Teil-Update davor', () => {
    assert.deepEqual(versionParts('43.5.4'), [43, 5, 4]);
    assert.equal(versionParts('43.5.x'), undefined);
    assert.ok(compareVersions([44, 1], [44, 1, 4, 1]) < 0);
    assert.equal(slots[/** @type {number} */ (slotOfVersion('43.0.6', slots))]?.key, '43');
    assert.equal(slots[/** @type {number} */ (slotOfVersion('43.5.0', slots))]?.key, '43.5');
    assert.equal(slots[/** @type {number} */ (slotOfVersion('44.1.4.1', slots))]?.key, '44.1');
    assert.equal(slots[/** @type {number} */ (slotOfVersion('45.0.2', slots))]?.key, '45');
    assert.equal(slotOfVersion('46.0.0', slots), undefined);
  });

  it('Commit-Meldungen von plus: Spielversionen, keine Paketversionen', () => {
    assert.deepEqual(plusVersion('43.5.4'), { start: '43.5.4', end: '43.5.4' });
    assert.deepEqual(plusVersion('44.0.0-44.1.4.1'), { start: '44.0.0', end: '44.1.4.1' });
    assert.deepEqual(plusVersion('43.0.1-43.0.5'), { start: '43.0.1', end: '43.0.5' });
    assert.equal(plusVersion('0.6.10'), undefined);
    assert.equal(plusVersion('Bump version'), undefined);
    assert.equal(plusVersion('ExportUpgrades: add 43.5 data'), undefined);
    assert.equal(plusVersion('44.1.0-44.0.0'), undefined);
  });

  it('WFCD-Stände: vor jedem Slot ab Beginn des Verlaufs, dazu der neueste; Zukunft zählt nicht', () => {
    assert.deepEqual(dateSnapshots(slots, '2018-05-25', '2026-12-13'), [
      { before: '2018-06-15', end: index('22') },
      { before: '2026-06-17', end: index('23') },
      { before: '2026-08-12', end: index('43') },
      { before: '2026-09-23', end: index('43.5') },
      { before: '2026-10-07', end: index('44') },
      { before: '2026-12-09', end: index('44.1') },
      { end: index('45') },
    ]);
    assert.deepEqual(dateSnapshots(slots, '2018-05-25', '2026-12-01').at(-1), { end: index('44.1') });
    assert.deepEqual(dateSnapshots(slots, '2030-01-01', '2030-01-02'), []);
  });
});

describe('Verlauf einer Quelle (#349)', () => {
  const categoryOf = () => 'mod';

  it('Vereinigung aller Dateien: ein Pfad, der die Datei wechselt, ist nicht neu; das erste Auftauchen bleibt', () => {
    const source = new SourceHistory('test');
    source.add({ lo: index('22'), hi: index('22') }, snapshot({ 'Arch-Gun.json': ['/Lotus/A'], 'Mods.json': ['/Lotus/M'] }));
    source.add({ lo: index('23'), hi: index('23') }, snapshot({ 'Primary.json': ['/Lotus/A'], 'Mods.json': ['/Lotus/N'] }));
    // /Lotus/M fehlt einen Stand lang und kommt zurück: kein neues Datum.
    source.add({ lo: index('43'), hi: index('43') }, snapshot({ 'Primary.json': ['/Lotus/A'], 'Mods.json': ['/Lotus/N', '/Lotus/M', '/Lotus/O'] }));
    const { intervals } = source.evidence(categoryOf);
    assert.deepEqual(Object.fromEntries(intervals), {
      '/Lotus/A': { lo: -1, hi: index('22') },
      '/Lotus/M': { lo: -1, hi: index('22') },
      '/Lotus/N': { lo: index('23'), hi: index('23') },
      '/Lotus/O': { lo: index('43'), hi: index('43') },
    });
  });

  it('eine Datei, die die Quelle neu führt, gibt nur „spätestens hier“', () => {
    const source = new SourceHistory('test');
    source.add({ lo: index('22'), hi: index('22') }, snapshot({ 'Mods.json': ['/Lotus/M'] }));
    source.add({ lo: index('23'), hi: index('23') }, snapshot({ 'Mods.json': ['/Lotus/M', '/Lotus/N'], 'Railjack.json': ['/Lotus/R', '/Lotus/N'] }));
    const { intervals } = source.evidence(categoryOf);
    assert.deepEqual(intervals.get('/Lotus/N'), { lo: index('23'), hi: index('23') });
    assert.deepEqual(intervals.get('/Lotus/R'), { lo: -1, hi: index('23') });
    assert.equal(source.steps[1]?.fresh.filter((fresh) => fresh.coverage).length, 1);
  });

  it('ein Schub weit über dem Üblichen gibt nur „spätestens hier“', () => {
    const source = new SourceHistory('test');
    const many = (/** @type {string} */ prefix, /** @type {number} */ count) => Array.from({ length: count }, (_, i) => `/Lotus/${prefix}${i}`);
    source.add({ lo: index('22'), hi: index('22') }, snapshot({ 'Skins.json': many('Old', 50) }));
    source.add({ lo: index('23'), hi: index('23') }, snapshot({ 'Skins.json': [...many('Old', 50), ...many('A', 20)] }));
    source.add({ lo: index('43'), hi: index('43') }, snapshot({ 'Skins.json': [...many('Old', 50), ...many('A', 20), ...many('B', 25)] }));
    source.add({ lo: index('43.5'), hi: index('43.5') }, snapshot({ 'Skins.json': [...many('Old', 50), ...many('A', 20), ...many('B', 25), ...many('C', BURST.min + 1)] }));
    source.add({ lo: index('44'), hi: index('44') }, snapshot({ 'Skins.json': [...many('Old', 50), ...many('A', 20), ...many('B', 25), ...many('C', BURST.min + 1), ...many('D', 30)] }));
    const { intervals, bursts } = source.evidence(() => 'cosmetic');
    assert.deepEqual(bursts, [{ step: 3, category: 'cosmetic', count: BURST.min + 1 }]);
    assert.deepEqual(intervals.get('/Lotus/C0'), { lo: -1, hi: index('43.5') });
    assert.deepEqual(intervals.get('/Lotus/D0'), { lo: index('44'), hi: index('44') });
    // Ohne Schub-Test (public-export-plus): der Schub zählt wie jeder Stand.
    const plus = new SourceHistory('plus', { bursts: false });
    for (const step of source.steps) plus.add({ lo: step.lo, hi: step.hi }, snapshot({ 'Skins.json': source.steps.slice(0, source.steps.indexOf(step) + 1).flatMap((entry) => entry.fresh.map((fresh) => fresh.path)) }));
    assert.deepEqual(plus.evidence(() => 'cosmetic').bursts, []);
    assert.deepEqual(plus.evidence(() => 'cosmetic').intervals.get('/Lotus/C0'), { lo: index('43.5'), hi: index('43.5') });
  });
});

describe('Ort aus allen Quellen (#349)', () => {
  const older = index('22');
  const at = (/** @type {string} */ key) => ({ lo: index(key), hi: index(key) });

  it('Schnitt der Intervalle; leer: die Quelle mit dem frühesten Stand', () => {
    assert.deepEqual(place([at('43.5')], slots, older), { slot: '43.5' });
    // plus „44.0.0-44.1.4.1“ und WFCD nach Datum 44.1: das Teil-Update.
    assert.deepEqual(place([{ lo: index('44'), hi: index('44.1') }, at('44.1')], slots, older), { slot: '44.1' });
    // plus allein mit dem Bereich: das grosse Update ohne Teil.
    assert.deepEqual(place([{ lo: index('44'), hi: index('44.1') }], slots, older), { slot: '44' });
    // WFCD hatte den Pfad schon in 44.1, plus erst bei 45: WFCD.
    assert.deepEqual(place([at('44.1'), at('45')], slots, older), { slot: '44.1' });
    // Über zwei grosse Updates offen: ohne Datum.
    assert.deepEqual(place([{ lo: index('43.5'), hi: index('44') }], slots, older), { undated: 'ambiguous' });
  });

  it('nur „spätestens“: vor dem Verlauf oder ohne Datum', () => {
    assert.deepEqual(place([{ lo: -1, hi: older }], slots, older), { older: true });
    assert.deepEqual(place([{ lo: -1, hi: older }, { lo: -1, hi: index('43') }], slots, older), { older: true });
    assert.deepEqual(place([{ lo: -1, hi: index('43') }], slots, older), { undated: 'coverage' });
    // WFCD sagt 44, plus hatte den Pfad schon im ersten Stand (43): WFCD führte die Art erst später.
    assert.deepEqual(place([at('44'), { lo: -1, hi: index('43') }], slots, older), { undated: 'conflict' });
    assert.deepEqual(place([], slots, older), { undated: 'unseen' });
  });

  it('Wiki-Werte als Slot: Version von WFCD oder Tag von plus', () => {
    const all = slotsOf([...majors, { n: 0, date: '2012-10-25', parts: [] }, { n: 7, date: '2013-03-18', parts: [] }]);
    assert.equal(wikiSlot({ parent: '0.0' }, all), '0');
    assert.equal(wikiSlot({ parent: '43.4' }, all), '43');
    assert.equal(wikiSlot({ parent: '43.10' }, all), '43.5');
    assert.equal(wikiSlot({ parent: '43.8' }, all), '43.5');
    assert.equal(wikiSlot({ parent: '46.0' }, all), undefined);
    assert.equal(wikiSlot({ parent: 'TBA' }, all), undefined);
    assert.equal(wikiSlot({ day: '2012-10-25' }, all), '0');
    assert.equal(wikiSlot({ day: '2026-08-20' }, all), '43.5');
    assert.equal(wikiSlot({ day: '2001-01-01' }, all), undefined);
    assert.equal(upperBound([{ lo: -1, hi: 5 }, { lo: 2, hi: 3 }]), 3);
    assert.equal(upperBound([]), undefined);
  });

  it('Wiki-Werte: vor dem Verlauf immer, danach wenn sie nicht nach der Obergrenze liegen', () => {
    const known = new Set([0, 7, 22, 23, 43, 44, 45]);
    const options = { firstHistory: 23, known, slots };
    // Vor dem Verlauf.
    assert.deepEqual(withWiki({ older: true }, '7', options), { placement: { slot: '7' } });
    assert.deepEqual(withWiki({ older: true }, undefined, options), { placement: { undated: 'older' } });
    assert.deepEqual(withWiki({ older: true }, '44', { ...options, hi: index('22') }), { placement: { undated: 'conflict' } });
    assert.deepEqual(withWiki({ slot: '43.5' }, '7', { ...options, hi: index('43.5') }), { placement: { slot: '7' }, by: 'before' });
    assert.deepEqual(withWiki({ undated: 'coverage' }, '0', { ...options, hi: index('43') }), { placement: { slot: '0' } });
    assert.deepEqual(withWiki({ undated: 'coverage' }, '3', { ...options, hi: index('43') }), { placement: { undated: 'coverage' } });
    // Danach: früher als der Verlauf (WFCD hinkte nach) oder das Teil-Update genauer.
    assert.deepEqual(withWiki({ slot: '44' }, '43.5', { ...options, hi: index('44') }), { placement: { slot: '43.5' }, by: 'earlier' });
    assert.deepEqual(withWiki({ slot: '44' }, '44.1', { ...options, hi: index('44.1') }), { placement: { slot: '44.1' }, by: 'part' });
    assert.deepEqual(withWiki({ slot: '43.5' }, '43.5', { ...options, hi: index('43.5') }), { placement: { slot: '43.5' } });
    // Später als der Verlauf: Eine Quelle hatte den Pfad schon vorher.
    assert.deepEqual(withWiki({ slot: '43' }, '44', { ...options, hi: index('43') }), { placement: { slot: '43' } });
    // Ohne Datum: das Wiki, wenn es bis zur Obergrenze passt.
    assert.deepEqual(withWiki({ undated: 'coverage' }, '43', { ...options, hi: index('44') }), { placement: { slot: '43' }, by: 'undated' });
    assert.deepEqual(withWiki({ undated: 'coverage' }, '45', { ...options, hi: index('44') }), { placement: { undated: 'coverage' } });
    assert.deepEqual(withWiki({ undated: 'unseen' }, '45', options), { placement: { undated: 'unseen' } });
  });
});
