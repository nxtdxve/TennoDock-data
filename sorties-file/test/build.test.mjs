// Ablauf der Action (#333) ohne Netz: Antworten erfunden, Dateien im Speicher.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildFile, DE_URL, EN_URL, FILE, outputLines, readNamesFile, run } from '../build.mjs';

const NOW = Date.parse('2026-12-04T03:19:00Z');
const EN = {
  bosses: { SORTIE_BOSS_HEK: { name: 'Councilor Vay Hek', faction: 'Grineer' }, SORTIE_BOSS_VOR: { name: 'Corrupted Vor', faction: 'Corrupted' } },
  modifierTypes: { SORTIE_MODIFIER_LOW_ENERGY: 'Energy Reduction' },
};
const DE = {
  bosses: { SORTIE_BOSS_HEK: { name: 'Councilor Vay Hek', faction: 'Grineer' }, SORTIE_BOSS_VOR: { name: 'Verderbter Vor', faction: 'Korrumpierte' } },
  modifierTypes: { SORTIE_MODIFIER_LOW_ENERGY: 'reduzierte Energie' },
};

function memoryFiles(initial = {}) {
  const files = new Map(Object.entries(initial));
  return { files, read: async (path) => files.get(path), write: async (path, text) => void files.set(path, text) };
}

/** Antworten pro Adresse; `de: false` lässt den Abruf scheitern, `de: 'kaputt'` liefert Text, der kein JSON ist. */
function fakeFetch({ en = EN, de = DE } = {}) {
  const urls = [];
  const fetchText = async (url) => {
    urls.push(url);
    if (url === EN_URL) return { status: 200, text: JSON.stringify(en) };
    if (url === DE_URL) return de === false ? { status: 503, text: '' } : { status: 200, text: de === 'kaputt' ? '<html>' : JSON.stringify(de) };
    return { status: 404, text: '' };
  };
  return { fetchText, urls };
}

const deps = (files, fetch, extra = {}) => ({ fetchText: fetch.fetchText, files, now: NOW, log: () => undefined, minBosses: 1, minModifiers: 1, ...extra });

describe('run', () => {
  it('schreibt Bosse und Modifier aus WFCD, zwei Abrufe', async () => {
    const files = memoryFiles();
    const fetch = fakeFetch();
    const result = await run(deps(files, fetch));
    assert.deepEqual(result, { written: true, asOf: '2026-12-04', bosses: 2, modifiers: 1 });
    assert.deepEqual(fetch.urls, [EN_URL, DE_URL]);
    const file = JSON.parse(files.files.get(FILE));
    assert.equal(file.format, 'tennodock-sortie-names');
    assert.equal(file.license, 'MIT');
    assert.deepEqual(file.bosses['SORTIE_BOSS_HEK'], { en: 'Councilor Vay Hek', faction: 'FC_GRINEER' });
    assert.deepEqual(file.bosses['SORTIE_BOSS_VOR'], { en: 'Corrupted Vor', de: 'Verderbter Vor', faction: 'FC_OROKIN' });
    assert.deepEqual(file.modifiers['SORTIE_MODIFIER_LOW_ENERGY'], { en: 'Energy Reduction', de: 'reduzierte Energie' });
  });

  it('ohne Änderung bleibt die Datei, auch an einem anderen Tag', async () => {
    const files = memoryFiles();
    await run(deps(files, fakeFetch()));
    const before = files.files.get(FILE);
    const result = await run(deps(files, fakeFetch(), { now: NOW + 3 * 86_400_000 }));
    assert.equal(result.written, false);
    assert.equal(result.asOf, '2026-12-04');
    assert.equal(files.files.get(FILE), before);
  });

  it('eine deutsche Datei, die fehlt oder kaputt ist, behält das bisherige Deutsch', async () => {
    for (const de of [false, 'kaputt']) {
      const files = memoryFiles();
      await run(deps(files, fakeFetch()));
      const logs = [];
      const result = await run(deps(files, fakeFetch({ de }), { log: (text) => logs.push(text) }));
      assert.equal(result.written, false);
      assert.match(logs[0], /German file not read/);
      assert.equal(readNamesFile(files.files.get(FILE))?.modifiers['SORTIE_MODIFIER_LOW_ENERGY']?.de, 'reduzierte Energie');
    }
  });

  it('ohne deutsche Datei und ohne bisherigen Stand gibt es nur Englisch', async () => {
    const files = memoryFiles();
    await run(deps(files, fakeFetch({ de: false })));
    assert.deepEqual(JSON.parse(files.files.get(FILE)).bosses['SORTIE_BOSS_VOR'], { en: 'Corrupted Vor', faction: 'FC_OROKIN' });
  });

  it('eine unbekannte Fraktion wird gemeldet', async () => {
    const files = memoryFiles();
    const logs = [];
    const en = { ...EN, bosses: { ...EN.bosses, SORTIE_BOSS_NEW: { name: 'New', faction: 'Sentient' } } };
    await run(deps(files, fakeFetch({ en }), { log: (text) => logs.push(text) }));
    assert.ok(logs.some((text) => /Unknown faction, left out: SORTIE_BOSS_NEW: Sentient/.test(text)));
    assert.deepEqual(JSON.parse(files.files.get(FILE)).bosses['SORTIE_BOSS_NEW'], { en: 'New' });
  });

  it('eine kaputte oder viel zu kleine Quelle schreibt nichts', async () => {
    const files = memoryFiles();
    await assert.rejects(run(deps(files, fakeFetch(), { minBosses: 15, minModifiers: 1 })), /Only 2 bosses and 1 modifiers/);
    await assert.rejects(run(deps(files, fakeFetch(), { minBosses: 1, minModifiers: 20 })), /Only 2 bosses and 1 modifiers/);
    await assert.rejects(run(deps(files, fakeFetch({ en: { unexpected: true } }))), /Only 0 bosses/);
    assert.equal(files.files.size, 0);
  });

  it('ein Eintrag, den die Quelle nicht mehr führt, bleibt', async () => {
    const files = memoryFiles({ [FILE]: JSON.stringify(buildFile({ bosses: { SORTIE_BOSS_OLD: { en: 'Old', faction: 'FC_CORPUS' } }, modifiers: {} }, NOW)) });
    await run(deps(files, fakeFetch()));
    assert.deepEqual(readNamesFile(files.files.get(FILE))?.bosses['SORTIE_BOSS_OLD'], { en: 'Old', faction: 'FC_CORPUS' });
  });
});

describe('outputLines', () => {
  it('nur Datum und Zahlen, sonst Abbruch', () => {
    assert.equal(outputLines({ written: true, asOf: '2026-12-04', bosses: 20, modifiers: 30 }), 'asOf=2026-12-04\nbosses=20\nmodifiers=30\n');
    assert.throws(() => outputLines({ written: true, asOf: '2026-12-04\nx=1', bosses: 1, modifiers: 1 }));
  });
});
