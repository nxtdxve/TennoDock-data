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

const deps = (files, fetch, extra = {}) => ({ fetchText: fetch.fetchText, files, now: NOW, log: () => undefined, sleep: async () => undefined, minBosses: 1, minModifiers: 1, ...extra });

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
      assert.ok(logs.some((text) => /German file not read/.test(text)));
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

describe('neuer Versuch, wenn die Quelle gerade nicht antwortet', () => {
  /** Erst die Antworten aus `first` (eine Zahl ist ein Status, ein Text ein Netzfehler), danach alles wie in `fakeFetch`. */
  function flakyFetch(first) {
    const fetch = fakeFetch();
    const queue = [...first];
    const urls = [];
    const fetchText = async (url) => {
      urls.push(url);
      const next = queue.shift();
      if (typeof next === 'string') throw new Error(next);
      return next === undefined ? fetch.fetchText(url) : { status: next, text: '' };
    };
    return { fetchText, urls };
  }

  it('503, 429 und Netzfehler: nach 10 s und 20 s noch einmal, dann schreibt der Lauf wie sonst', async () => {
    for (const first of [[503, 503], [429, 500], ['fetch failed', 503]]) {
      const files = memoryFiles();
      const fetch = flakyFetch(first);
      const waits = [];
      const logs = [];
      const result = await run(deps(files, fetch, { sleep: async (ms) => void waits.push(ms), log: (text) => logs.push(text) }));
      assert.equal(result.written, true);
      assert.deepEqual(waits, [10_000, 20_000]);
      assert.deepEqual(fetch.urls, [EN_URL, EN_URL, EN_URL, DE_URL]);
      assert.match(logs[0], /trying again in 10 s/);
    }
  });

  it('nach drei Versuchen scheitert der Lauf und schreibt nichts', async () => {
    for (const [first, message] of [[[503, 503, 503], /HTTP 503 for/], [['fetch failed', 'fetch failed', 'fetch failed'], /fetch failed/]]) {
      const files = memoryFiles();
      const fetch = flakyFetch(first);
      await assert.rejects(run(deps(files, fetch)), message);
      assert.equal(fetch.urls.length, 3);
      assert.equal(files.files.size, 0);
    }
  });

  it('404 gilt sofort', async () => {
    const fetch = flakyFetch([404]);
    const waits = [];
    await assert.rejects(run(deps(memoryFiles(), fetch, { sleep: async (ms) => void waits.push(ms) })), /HTTP 404 for/);
    assert.deepEqual(fetch.urls, [EN_URL]);
    assert.deepEqual(waits, []);
  });
});

describe('outputLines', () => {
  it('nur Datum und Zahlen, sonst Abbruch', () => {
    assert.equal(outputLines({ written: true, asOf: '2026-12-04', bosses: 20, modifiers: 30 }), 'asOf=2026-12-04\nbosses=20\nmodifiers=30\n');
    assert.throws(() => outputLines({ written: true, asOf: '2026-12-04\nx=1', bosses: 1, modifiers: 1 }));
  });
});
