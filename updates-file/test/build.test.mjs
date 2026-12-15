// @ts-check
// #349: Ganzer Lauf mit erfundenen Quellen im Speicher: Nachholen, danach täglich. Kein Netz, kein git, kein cwebp.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FILES, outputLines, run } from '../build.mjs';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2012, 9, 26);
/** Datum des erfundenen Updates `n`: alle 70 Tage eins, Update 30 ist das erste nach Beginn des Verlaufs (2018-05-25). */
const dateOf = (/** @type {number} */ n) => new Date(START + n * 70 * DAY).toISOString().slice(0, 10);
const cardDate = (/** @type {string} */ iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const IMAGE = (/** @type {number} */ n) => `https://www-static.warframe.com/uploads/update-${n}.png`;
const PART_DATE = new Date(Date.parse(`${dateOf(44)}T00:00:00Z`) + 20 * DAY).toISOString().slice(0, 10);

/** @param {string} title @param {string} link @param {string} date @param {string} tag @param {string | null} image */
const card = (title, link, date, tag, image) => ({ main: { title, page_link: link, release_date: cardDate(date), image, tag }, notes: [] });
const cards = [
  ...Array.from({ length: 45 }, (_, i) => 45 - i).map((n) => card(`Update ${n}: Name ${n}`, `/patch-notes/pc/${n}-0-0`, dateOf(n), 'mainUpdate', n >= 44 ? IMAGE(n) : null)),
  card('Update 44.1: Name 44: Teil', '/patch-notes/pc/44-1-0', PART_DATE, 'update', null),
  card('Name 45: Hotfix 45.0.1', '/patch-notes/pc/45-0-1', dateOf(45), 'hotfix', null),
];
/** Seite 1 mit den neuesten Karten, Seite 2 mit dem Rest. */
const pages = [{ groupedNotes: cards.slice(0, 20), hasMore: true }, { groupedNotes: cards.slice(20), hasMore: false }];

/** PNG-Kopf 1920 × 1080 mit einem Byte, das das Bild unterscheidet. @param {number} seed */
function png(seed) {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, 1920);
  new DataView(bytes.buffer).setUint32(20, 1080);
  bytes[39] = seed;
  return bytes;
}

// Pfade: 5000 alte Skins (Mindestgrösse des Exports), Excalibur und ein alter Mod mit Wiki-Werten, je ein Mod pro Update ab 30.
const EXCAL = '/Lotus/Powersuits/Excalibur/Excalibur';
const OLD_MOD = '/Lotus/Upgrades/Mods/Old/OldMod';
const WIKI_LESS = '/Lotus/Upgrades/Mods/Old/NoWiki';
const filler = Array.from({ length: 5000 }, (_, i) => `/Lotus/Upgrades/Skins/Filler/Skin${i}`);
const modOf = (/** @type {string} */ key) => `/Lotus/Upgrades/Mods/New/Mod${key.replace('.', '_')}`;
const TAU_FRAME = '/Lotus/Powersuits/Tau/Tau';
const PLUS_ONLY = '/Lotus/Upgrades/Mods/New/PlusOnly';
const NEVER_SEEN = '/Lotus/Upgrades/Mods/New/NeverSeen';
const historyKeys = [...Array.from({ length: 15 }, (_, i) => String(30 + i)), '44.1', '45'];

/** @param {string[]} [extra] */
function exportParts(extra = []) {
  const mods = [OLD_MOD, WIKI_LESS, ...historyKeys.map(modOf), PLUS_ONLY, NEVER_SEEN, ...extra];
  return {
    'catalog/warframes': { items: { [EXCAL]: { category: 'Suits' }, [TAU_FRAME]: { category: 'Suits' } } },
    'names/en/ExportWarframes': { names: { [EXCAL]: 'Excalibur', [TAU_FRAME]: 'Tau' } },
    'names/en/ExportUpgrades': { names: Object.fromEntries(mods.map((path) => [path, path.split('/').at(-1)])) },
    'names/en/ExportCustoms': { names: Object.fromEntries(filler.map((path, i) => [path, `Skin ${i}`])) },
  };
}

/** Dateien im Speicher. */
function memoryFiles() {
  /** @type {Map<string, string | Uint8Array>} */
  const store = new Map();
  return {
    store,
    files: {
      read: async (/** @type {string} */ path) => {
        const value = store.get(path);
        return typeof value === 'string' ? value : undefined;
      },
      write: async (/** @type {string} */ path, /** @type {string | Uint8Array} */ data) => void store.set(path, data),
      list: async (/** @type {string} */ dir) => [...store.keys()].filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1)),
      remove: async (/** @type {string} */ path) => void store.delete(path),
      exists: (/** @type {string} */ path) => store.has(path),
    },
  };
}

/** @param {{ files: import('../build.mjs').Files, backfill: boolean, extra?: string[], log?: string[], calls?: { images: number, pages: number }, wiki?: boolean }} options */
function deps({ files, backfill, extra = [], log = [], calls = { images: 0, pages: 0 }, wiki = true }) {
  return {
    files,
    loadExport: async () => exportParts(extra),
    fetchPage: async (/** @type {number} */ page) => {
      calls.pages++;
      return pages[page - 1];
    },
    fetchImage: async (/** @type {string} */ url) => {
      calls.images++;
      return png(Number(/update-(\d+)/.exec(url)?.[1]));
    },
    convert: async (/** @type {Uint8Array} */ _bytes, /** @type {number} */ width) => new Uint8Array([width >> 8, width & 255]),
    loadWfcd: async (/** @type {{ before?: string }[]} */ points) => ({
      // Stand i enthält alles bis zu seinem Datum; der erste Stand (vor Update 30) die alten Pfade.
      snapshots: points.map((point) => {
        const until = point.before ?? '9999-12-31';
        const fresh = historyKeys.filter((key) => (key === '44.1' ? PART_DATE : dateOf(Number(key))) < until).map(modOf);
        return new Map([
          ['Warframes.json', new Set([EXCAL, ...(until > dateOf(45) ? [TAU_FRAME] : [])])],
          ['Mods.json', new Set([OLD_MOD, WIKI_LESS, ...fresh])],
          ['Skins.json', new Set(filler)],
        ]);
      }),
      introduced: new Map([
        [EXCAL, { parent: '0.0', date: '2012-10-25' }],
        [OLD_MOD, { parent: '7.0', date: dateOf(7) }],
        [modOf('40'), { parent: '40.0', date: dateOf(40) }],
        [modOf('41'), { parent: '40.0', date: dateOf(40) }],
      ]),
    }),
    loadPlus: async (/** @type {unknown} */ _keep, /** @type {(subject: string, files: Map<string, Set<string>>) => void} */ visit) => {
      visit('44.0.0-44.0.3', new Map([['ExportUpgrades.json', new Set([OLD_MOD, modOf('44')])]]));
      visit('0.6.10', new Map());
      visit('45.0.0', new Map([['ExportUpgrades.json', new Set([OLD_MOD, modOf('44'), modOf('44.1'), modOf('45'), PLUS_ONLY])], ['ExportWarframes.json', new Set([TAU_FRAME])]]));
      // Ein alter Pfad ohne Wiki-Wert von WFCD, aber mit Datum von plus am Tag von Vanilla.
      return { introducedAt: new Map([[WIKI_LESS, Date.parse('2012-10-25T15:00:00Z') / 1000]]) };
    },
    manual: { updates: { '44': { parts: [{ v: '44.1', name: 'Teil' }] }, '45': { syndicates: ['HexSyndicate'] } } },
    wiki,
    backfill,
    now: Date.parse('2026-12-13T06:12:00Z'),
    log: (/** @type {string} */ text) => void log.push(text),
    pause: async () => {},
  };
}

const json = (/** @type {Map<string, string | Uint8Array>} */ store, /** @type {string} */ path) => JSON.parse(String(store.get(path)));

describe('Lauf der Timeline (#349)', () => {
  it('Nachholen: Liste, Bilder, Zuordnung aus WFCD und plus, Wiki-Werte vor dem Verlauf', async () => {
    const { store, files } = memoryFiles();
    const log = /** @type {string[]} */ ([]);
    const calls = { images: 0, pages: 0 };
    const result = await run(deps({ files, backfill: true, log, calls }));
    assert.equal(calls.pages, 2);
    assert.equal(calls.images, 2);
    assert.equal(result.mode, 'backfill');
    assert.equal(result.updates, 46);
    assert.equal(result.asOf, '2026-12-13T06:12:00Z');

    const updates = json(store, FILES.updates);
    assert.equal(updates.format, 'tennodock-updates');
    assert.deepEqual(updates.updates.map((/** @type {{ n: number }} */ entry) => entry.n).slice(0, 3), [45, 44, 43]);
    assert.deepEqual(updates.updates.at(-1), { n: 0, name: 'Vanilla', date: '2012-10-25', lead: ['Powersuits/Excalibur/Excalibur'], items: 'archive' });
    const tau = updates.updates[0];
    assert.match(tau.art.card, /^art\/45-[0-9a-f]{8}-640\.webp$/);
    assert.equal(tau.art.hero, tau.art.card.replace('-640.', '-1280.'));
    assert.deepEqual(tau.lead, ['Powersuits/Tau/Tau']);
    assert.deepEqual(tau.syndicates, ['HexSyndicate']);
    assert.deepEqual(updates.updates[1].parts, [{ v: '44.1', name: 'Teil', date: PART_DATE }]);
    assert.equal(updates.updates[2].art, undefined);
    assert.equal(store.get(`v1/${tau.art.hero}`)?.length, 2);

    const recent = json(store, FILES.recent).updates;
    const archive = json(store, FILES.archive).updates;
    assert.deepEqual(Object.keys(recent), ['42', '43', '44', '45']);
    assert.deepEqual(recent['45'].items, ['Powersuits/Tau/Tau', 'Upgrades/Mods/New/Mod45', 'Upgrades/Mods/New/PlusOnly']);
    assert.deepEqual(recent['44'], { items: ['Upgrades/Mods/New/Mod44'], parts: { '44.1': ['Upgrades/Mods/New/Mod44_1'] } });
    assert.deepEqual(archive['30'].items, ['Upgrades/Mods/New/Mod30']);
    // WFCD hatte Mod41 erst vor 42, das Wiki sagt 40: früher als der Verlauf, das Wiki gilt.
    assert.deepEqual(archive['40'].items, ['Upgrades/Mods/New/Mod40', 'Upgrades/Mods/New/Mod41']);
    assert.deepEqual(archive['7'].items, ['Upgrades/Mods/Old/OldMod']);
    assert.deepEqual(archive['0'].items, ['Powersuits/Excalibur/Excalibur', 'Upgrades/Mods/Old/NoWiki']);

    const undated = json(store, FILES.undated).items;
    assert.equal(Object.keys(undated).length, filler.length + 1);
    assert.deepEqual(undated[NEVER_SEEN], { why: 'unseen', name: 'NeverSeen' });
    assert.deepEqual(undated[filler[0] ?? ''], { why: 'older', name: 'Skin 0' });
    assert.equal(json(store, FILES.artSources).images[IMAGE(45)], tau.art.card.slice(7, 15));
    assert.ok(log.includes('History and wiki agree on the major update for 1 of 2 paths (50.0 %)'));
    assert.ok(log.some((line) => line.startsWith('Placed: ') && line.includes('wiki earlier than the history 1')));
    assert.ok(log.includes('Wiki values: 4 from WFCD, 1 more from public-export-plus'));
    assert.equal(outputLines(result), `asOf=2026-12-13T06:12:00Z\nupdates=46\npaths=22\nundated=${filler.length + 1}\nmode=backfill\n`);
  });

  it('täglich: nur Seite 1, keine Bilder doppelt, neue Pfade zum neuesten Update, sonst nichts geschrieben', async () => {
    const { store, files } = memoryFiles();
    await run(deps({ files, backfill: true }));
    const before = new Map(store);
    const calls = { images: 0, pages: 0 };
    const same = await run({ ...deps({ files, backfill: false, calls }), now: Date.parse('2026-12-14T04:49:00Z') });
    assert.deepEqual(same.written, []);
    assert.deepEqual(calls, { images: 0, pages: 1 });
    assert.deepEqual(store, before);

    const NEW = '/Lotus/Upgrades/Mods/New/BrandNew';
    const fresh = await run({ ...deps({ files, backfill: false, extra: [NEW] }), now: Date.parse('2026-12-14T04:49:00Z') });
    assert.deepEqual(fresh.written, [FILES.recent]);
    assert.equal(fresh.asOf, '2026-12-14T04:49:00Z');
    assert.equal(json(store, FILES.recent).asOf, '2026-12-14T04:49:00Z');
    assert.equal(json(store, FILES.updates).asOf, '2026-12-13T06:12:00Z');
    assert.ok(json(store, FILES.recent).updates['45'].items.includes('Upgrades/Mods/New/BrandNew'));
  });

  it('täglich ohne Liste von DE: neue Pfade warten', async () => {
    const { store, files } = memoryFiles();
    await run(deps({ files, backfill: true }));
    const log = /** @type {string[]} */ ([]);
    const NEW = '/Lotus/Upgrades/Mods/New/BrandNew';
    const result = await run({ ...deps({ files, backfill: false, extra: [NEW], log }), fetchPage: async () => ({ error: 'down' }) });
    assert.deepEqual(result.written, []);
    assert.ok(log.some((line) => line.includes('1 new paths wait')));
    assert.equal(json(store, FILES.recent).updates['45'].items.includes('Upgrades/Mods/New/BrandNew'), false);
  });

  it('ohne Wiki-Werte: alles vor dem Verlauf in einem Topf, kein Vanilla', async () => {
    const { store, files } = memoryFiles();
    await run(deps({ files, backfill: true, wiki: false }));
    const updates = json(store, FILES.updates).updates;
    assert.deepEqual(updates.at(-1), { n: 29, older: true, name: '', date: dateOf(29), lead: ['Powersuits/Excalibur/Excalibur'], items: 'archive' });
    assert.equal(updates.length, 17);
    const archive = json(store, FILES.archive).updates;
    assert.equal(archive['29'].items.length, filler.length + 3);
    assert.deepEqual(Object.keys(json(store, FILES.undated).items), [NEVER_SEEN]);
  });

  it('Nachholen bricht ab, wenn die Liste zu kurz ist; nichts wird geschrieben', async () => {
    const { store, files } = memoryFiles();
    await assert.rejects(run({ ...deps({ files, backfill: true }), fetchPage: async () => ({ groupedNotes: cards.slice(0, 5), hasMore: false }) }), /Only \d+ major updates/);
    assert.equal(store.size, 0);
  });
});
