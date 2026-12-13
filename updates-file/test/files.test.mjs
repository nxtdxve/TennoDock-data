// @ts-check
// #349: Dateien der Timeline aus einer erfundenen Zuordnung.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { catalogOf } from '../lib/catalog.mjs';
import { groupAssignment, itemFiles, readItems, readUndated, stableText, undatedText, updatesText } from '../lib/files.mjs';

/** @param {number} n @param {string} date @param {{ v: string, name: string, date: string }[]} [parts] @returns {import('../lib/notes.mjs').Major} */
const major = (n, date, parts = []) => ({ n, name: `Update ${n}`, date, parts, syndicates: [] });
/** @type {import('../lib/notes.mjs').Major[]} */
const majors = [
  { ...major(45, '2026-12-09'), image: 'https://www-static.warframe.com/uploads/tau.png', link: 'https://www.warframe.com/en/patch-notes/pc/45-0-0' },
  major(44, '2026-09-23', [{ v: '44.1', name: 'The Icebind', date: '2026-10-07' }]),
  major(43, '2026-06-17', [{ v: '43.5', name: "Amir's Shockwave", date: '2026-08-12' }]),
  { ...major(42, '2026-03-26'), syndicates: ['HexSyndicate', 'HexSyndicate'] },
  { ...major(41, '2025-12-10'), lead: ['Powersuits/Hand/Hand'] },
  { n: 22, name: '', date: '2017-10-12', parts: [], syndicates: [], older: true },
];
const WF = '/Lotus/Powersuits/Example/Example';
const catalog = catalogOf({ 'catalog/warframes': { items: { [WF]: { category: 'Suits' } } }, 'names/en/ExportWarframes': { names: { [WF]: 'Example' } } });

describe('Dateien der Timeline (#349)', () => {
  const assignment = new Map([
    ['/Lotus/Upgrades/Mods/B', '45'],
    [WF, '45'],
    ['/Lotus/Upgrades/Mods/C', '44.1'],
    ['/Lotus/Upgrades/Mods/D', '43.7'],
    ['/Lotus/Upgrades/Mods/E', '7'],
    ['/Lotus/Upgrades/Mods/F', '30'],
    ['/Lotus/Upgrades/Mods/G', '22'],
  ]);

  it('Gruppen: Teil-Update ohne Eintrag zum grossen Update, ohne Wiki alles Alte in den Topf, Unbekanntes abseits', () => {
    const { groups, orphans } = groupAssignment(assignment, majors, { wiki: false, firstHistory: 23 });
    assert.deepEqual(groups.get(45)?.items, [WF, '/Lotus/Upgrades/Mods/B']);
    assert.deepEqual([...(groups.get(44)?.parts ?? [])], [['44.1', ['/Lotus/Upgrades/Mods/C']]]);
    assert.deepEqual(groups.get(43)?.items, ['/Lotus/Upgrades/Mods/D']);
    assert.deepEqual(groups.get(22)?.items, ['/Lotus/Upgrades/Mods/E', '/Lotus/Upgrades/Mods/G']);
    assert.deepEqual(orphans, ['/Lotus/Upgrades/Mods/F']);
    const withWiki = groupAssignment(assignment, majors, { wiki: true, firstHistory: 23 });
    assert.deepEqual(withWiki.orphans, ['/Lotus/Upgrades/Mods/E', '/Lotus/Upgrades/Mods/F']);
  });

  it('recent.json mit den 4 neuesten, archive.json mit dem Rest; jeder Pfad genau einmal und wieder lesbar', () => {
    const { groups } = groupAssignment(assignment, majors, { wiki: false, firstHistory: 23 });
    const files = itemFiles(groups, majors, '2026-12-13T06:12:00Z');
    const recent = JSON.parse(files.recent);
    const archive = JSON.parse(files.archive);
    assert.equal(recent.format, 'tennodock-update-items');
    assert.equal(recent.asOf, '2026-12-13T06:12:00Z');
    assert.deepEqual(Object.keys(recent.updates), ['42', '43', '44', '45']);
    assert.deepEqual(Object.keys(archive.updates), ['22', '41']);
    assert.deepEqual(recent.updates['45'], { items: ['Powersuits/Example/Example', 'Upgrades/Mods/B'] });
    assert.deepEqual(recent.updates['44'], { items: [], parts: { '44.1': ['Upgrades/Mods/C'] } });
    assert.deepEqual(recent.updates['43'], { items: ['Upgrades/Mods/D'], parts: { '43.5': [] } });
    assert.equal(files.which.get(41), 'archive');
    const back = readItems([recent, archive]);
    assert.deepEqual(Object.fromEntries(back), {
      [WF]: '45',
      '/Lotus/Upgrades/Mods/B': '45',
      '/Lotus/Upgrades/Mods/C': '44.1',
      '/Lotus/Upgrades/Mods/D': '43',
      '/Lotus/Upgrades/Mods/E': '22',
      '/Lotus/Upgrades/Mods/G': '22',
    });
  });

  it('updates.json: Felder nach dem Format, Leit-Items von Hand oder automatisch', () => {
    const { groups } = groupAssignment(assignment, majors, { wiki: false, firstHistory: 23 });
    const { which } = itemFiles(groups, majors, 'x');
    const file = JSON.parse(updatesText(majors, groups, which, new Map([[45, '1a2b3c4d']]), catalog, '2026-12-13T06:12:00Z'));
    assert.equal(file.format, 'tennodock-updates');
    assert.equal(file.v, 1);
    assert.deepEqual(file.updates[0], {
      n: 45,
      name: 'Update 45',
      date: '2026-12-09',
      link: 'https://www.warframe.com/en/patch-notes/pc/45-0-0',
      art: { card: 'art/45-1a2b3c4d-640.webp', hero: 'art/45-1a2b3c4d-1280.webp' },
      lead: ['Powersuits/Example/Example'],
      items: 'recent',
    });
    assert.deepEqual(file.updates[1].parts, [{ v: '44.1', name: 'The Icebind', date: '2026-10-07' }]);
    assert.deepEqual(file.updates[3].syndicates, ['HexSyndicate']);
    assert.deepEqual(file.updates[4].lead, ['Powersuits/Hand/Hand']);
    assert.deepEqual(file.updates[5], { n: 22, older: true, name: '', date: '2017-10-12', lead: [], items: 'archive' });
  });

  it('undated.json wieder lesbar; `asOf` bleibt ohne Änderung', () => {
    const undated = new Map([['/Lotus/Upgrades/Skins/Old', { why: 'older', name: 'Old Skin' }]]);
    const text = undatedText(undated, '2026-12-01T00:00:00Z');
    assert.deepEqual(readUndated(JSON.parse(text)), undated);
    assert.equal(stableText(text, (asOf) => undatedText(undated, asOf), '2026-12-13T00:00:00Z'), text);
    const changed = stableText(text, (asOf) => undatedText(new Map(), asOf), '2026-12-13T00:00:00Z');
    assert.equal(JSON.parse(changed).asOf, '2026-12-13T00:00:00Z');
    assert.equal(JSON.parse(stableText(undefined, (asOf) => undatedText(new Map(), asOf), '2026-12-13T00:00:00Z')).asOf, '2026-12-13T00:00:00Z');
  });
});
