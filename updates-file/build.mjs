// @ts-check
// Baut die Timeline für TennoDock (#349): was mit welchem grossen Update kam, im öffentlichen Daten-Repo:
//
//   updates/v1/updates.json     die grossen Updates mit Name, Datum, Link, Bild, Leit-Items, Teil-Updates und Syndikaten
//   updates/v1/recent.json      Pfade der 4 neuesten grossen Updates (lädt die App nach einem Update meist allein)
//   updates/v1/archive.json     Pfade aller übrigen Updates
//   updates/v1/art/*.webp       DEs Bild pro Update als WebP, 640 und 1280 px breit
//   updates/v1/undated.json     Pfade ohne Ort, mit Grund (Arbeitsliste, lädt die App nie)
//   updates/v1/notes.json       DEs Karten der Patch Notes und Updates aus den Wiki-Werten (Arbeitsdatei, lädt die App nie)
//   updates/v1/art/sources.json Adresse jedes Originalbilds → Hash, damit keins zweimal kommt (lädt die App nie)
//
// Läuft in der GitHub Action (Workflow `updates.yml`), einmal am Tag; von Hand: `node updates-file/build.mjs` im Repo.
// Im TennoDock-Repo liegt das Daten-Repo 1:1 unter `tools/tennodock-data/`; dort aufrufen.
//
// Zwei Arten von Lauf:
//   - Täglich: Seite 1 der Patch Notes (neue Updates stehen dort), neue Bilder, und neue Pfade aus den Teilen des DE-Exports
//     in diesem Repo (`public-export/v1/`, kein eigener Abruf): Was in keinem Update und nicht in `undated.json` steht, kommt
//     zum neuesten Update (oder seinem neuesten Teil-Update mit Namen).
//   - Nachholen (`BACKFILL=1`, im Workflow von Hand oder beim ersten Lauf ohne `archive.json`): alle Seiten der Patch Notes und
//     der Verlauf der Spieldaten aus WFCD `warframe-items` (Git ab 2018, `WFCD_DIR`, Dateien über raw.githubusercontent.com)
//     und public-export-plus (Git ab Juni 2024, `PLUS_DIR`), Regeln in `lib/history.mjs`. Rund 1 GB, nur in der Action.
// `UPDATES_WIKI=on` (Daves Entscheidung, auch im Release): Items vor Juni 2018 bekommen ihr Update aus den Wiki-Werten von WFCD
// (`introduced`) oder plus (`introducedAt`), dazu „Vanilla“; spätere Items, wo der Wert dem Verlauf nicht widerspricht
// (`withWiki` in `lib/history.mjs`). `off`: alles vor Juni 2018 in einem Topf „Update 22 und älter“, nur der Verlauf.
// Hosts: www.warframe.com (Liste), www-static.warframe.com (Bilder), github.com und raw.githubusercontent.com (Verlauf).
// Keine Abhängigkeiten ausser Node (ab 22), git und `cwebp` (im Workflow `apt-get install webp`).
// Doku: docs/pakete/349-timeline.md und docs/research/349-updates.md im App-Repo.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { readManifest } from '../public-export-file/lib/public-export.mjs';
import { artOf, hash8, imageSize, MAX_IMAGE_BYTES, planArt, QUALITY, readArtSources, staleArt, targetWidth, WIDTHS } from './lib/art.mjs';
import { catalogOf, isPlaceholder, MINIMUM_PATHS, PARTS } from './lib/catalog.mjs';
import { artSourcesText, byCode, groupAssignment, isoTime, itemFiles, notesText, readItems, readUndated, stableText, undatedText, updatesText } from './lib/files.mjs';
import { dateSnapshots, place, plusVersion, slotOfVersion, slotsOf, SourceHistory, upperBound, wikiSlot, withWiki } from './lib/history.mjs';
import { isAllowedImage, majorsOf, mergeEntries, outputMajors, parsePage, PATCH_NOTES_URL, readManual, readNotes, wikiUpdates } from './lib/notes.mjs';

const USER_AGENT = 'TennoDock-data/1 (+https://github.com/nxtdxve/TennoDock-data; daily update timeline)';
export const FILES = { updates: 'v1/updates.json', recent: 'v1/recent.json', archive: 'v1/archive.json', undated: 'v1/undated.json', notes: 'v1/notes.json', artSources: 'v1/art/sources.json', art: 'v1/art' };
/** Beginn des Spieldaten-Verlaufs (WFCD `data/json` in der heutigen Form, Recherche 1.6). */
export const HISTORY_START = '2018-05-25';
/** Höchstens so viele Seiten der Patch Notes (Dezember 2026: 30). */
const MAX_PAGES = 60;
/** Pausen zwischen zwei Abrufen bei DE (ms). */
const PAUSE = { page: 2000, image: 1000 };
/** Grenzen: so viele grosse Updates muss das Nachholen finden; mehr neue Pfade an einem Tag gelten als Fehler im Export. */
export const MINIMUM = { majors: 40, newPerDay: 3000 };
const WFCD_RAW = 'https://raw.githubusercontent.com/WFCD/warframe-items/';
/** WFCD-Dateien ohne Pfade, die zählen (gross und unnötig): Relikte, Gegner, Knoten, Bauteile, Fische, Sammel- und Sprachdateien. */
const WFCD_SKIP = new Set(['All.json', 'i18n.json', 'Relics.json', 'Enemy.json', 'Node.json', 'Components.json', 'Fish.json']);
/** Dateien von public-export-plus mit Pfaden, die zählen. */
const PLUS_FILES = ['ExportWarframes.json', 'ExportWeapons.json', 'ExportRailjackWeapons.json', 'ExportSentinels.json', 'ExportUpgrades.json', 'ExportArcanes.json', 'ExportKeys.json', 'ExportCustoms.json', 'ExportFlavour.json', 'ExportResources.json'];
const PLUS_INTRODUCED = ['ExportWarframes.json', 'ExportWeapons.json', 'ExportUpgrades.json'];

/**
 * @typedef {import('./lib/notes.mjs').Major} Major
 * @typedef {import('./lib/notes.mjs').Notes} Notes
 * @typedef {import('./lib/catalog.mjs').Catalog} Catalog
 * @typedef {import('./lib/files.mjs').Undated} Undated
 * @typedef {import('./lib/history.mjs').Slot} Slot
 * @typedef {{ read(path: string): Promise<string | undefined>, write(path: string, data: string | Uint8Array): Promise<void>, list(dir: string): Promise<string[]>, remove(path: string): Promise<void>, exists(path: string): boolean }} Files
 * @typedef {{ snapshots: Map<string, Set<string>>[], introduced: Map<string, { parent: string, date: string }> }} WfcdHistory
 * @typedef {{
 *   files: Files,
 *   loadExport(): Promise<Record<string, unknown> | undefined>,
 *   fetchPage(page: number): Promise<unknown>,
 *   fetchImage(url: string): Promise<Uint8Array>,
 *   convert?: (bytes: Uint8Array, width: number) => Promise<Uint8Array>,
 *   loadWfcd?: (points: { before?: string }[], keep: (path: string) => boolean) => Promise<WfcdHistory>,
 *   loadPlus?: (keep: (path: string) => boolean, visit: (subject: string, files: Map<string, Set<string>>) => void) => Promise<{ introducedAt: Map<string, number> }>,
 *   manual: unknown,
 *   wiki: boolean,
 *   backfill: boolean,
 *   now: number,
 *   log(text: string): void,
 *   pause(ms: number): Promise<void>,
 * }} RunDeps `files`: Ordner `updates/`. `convert`: ohne `cwebp` fehlt es, dann bleiben neue Bilder aus.
 * @typedef {{ written: string[], asOf: string, updates: number, paths: number, undated: number, mode: 'daily' | 'backfill' }} RunResult
 */

/** @param {unknown} value @returns {Record<string, unknown>} */
const record = (value) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {});
/** @param {string | undefined} text */
function parse(text) {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const today = (/** @type {number} */ now) => new Date(now).toISOString().slice(0, 10);

/**
 * Seiten der Patch Notes: nur Seite 1 (`all = false`) oder alle bis `hasMore` falsch ist, eine nach der anderen mit Pause.
 * @param {RunDeps} deps @param {boolean} all @param {Record<string, number>} titles
 * @returns {Promise<{ entries: Record<string, import('./lib/notes.mjs').NoteEntry>, pages: number } | undefined>}
 */
async function loadNotes(deps, all, titles) {
  /** @type {Record<string, import('./lib/notes.mjs').NoteEntry>} */
  let entries = {};
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1) await deps.pause(PAUSE.page);
    let parsed;
    try {
      parsed = parsePage(await deps.fetchPage(page), titles);
    } catch (error) {
      deps.log(`::warning::Patch notes page ${page}: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
    if (!parsed) {
      deps.log(`::warning::Patch notes page ${page} has an unexpected form`);
      return undefined;
    }
    if (parsed.rejected > 0) deps.log(`::warning::Patch notes page ${page}: ${parsed.rejected} images not on www-static.warframe.com/uploads/ ignored`);
    entries = { ...parsed.entries, ...entries };
    if (!all || !parsed.hasMore) return { entries, pages: page };
  }
  deps.log(`::warning::Patch notes: more than ${MAX_PAGES} pages, stopped`);
  return { entries, pages: MAX_PAGES };
}

/**
 * Verlauf → Ort pro Pfad (Nachholen). Gibt die Zuordnung, die Pfade ohne Ort und Zahlen fürs Log.
 * @param {RunDeps} deps @param {Catalog} catalog @param {Major[]} majors @param {Slot[]} slots @param {Map<string, string>} previous
 * @returns {Promise<{ assignment: Map<string, string>, undated: Map<string, Undated>, wikiUpdates: Record<string, import('./lib/notes.mjs').WikiUpdate> }>}
 */
async function backfill(deps, catalog, majors, slots, previous) {
  const { log } = deps;
  if (!deps.loadWfcd || !deps.loadPlus) throw new Error('Backfill needs WFCD_DIR and PLUS_DIR (clones of WFCD warframe-items and public-export-plus)');
  const keep = (/** @type {string} */ path) => catalog.has(path);
  const categoryOf = (/** @type {string} */ path) => catalog.get(path)?.cat ?? 'other';
  const points = dateSnapshots(slots, HISTORY_START, today(deps.now));
  if (points.length < 2) throw new Error('No update after the start of the history');
  const olderSlot = /** @type {{ end: number }} */ (points[0]).end;
  const firstHistory = /** @type {Slot} */ (slots[olderSlot + 1]).n;

  log(`WFCD: ${points.length} snapshots from ${slots[olderSlot]?.key} to ${slots[slots.length - 1]?.key}`);
  const wfcd = await deps.loadWfcd(points, keep);
  const wfcdHistory = new SourceHistory('WFCD');
  wfcd.snapshots.forEach((files, index) => {
    const end = /** @type {{ end: number }} */ (points[index]).end;
    wfcdHistory.add({ lo: end, hi: end }, files);
  });
  const plusHistory = new SourceHistory('plus', { bursts: false });
  let plusCommits = 0;
  let plusSkipped = 0;
  const plus = await deps.loadPlus(keep, (subject, files) => {
    const version = plusVersion(subject);
    if (!version) return;
    plusCommits++;
    const lo = slotOfVersion(version.start, slots);
    const hi = slotOfVersion(version.end, slots);
    if (lo === undefined || hi === undefined || lo > hi) {
      plusSkipped++;
      plusHistory.add({ lo: -1, hi: slots.length - 1 }, files);
    } else plusHistory.add({ lo, hi }, files);
  });
  log(`public-export-plus: ${plusCommits} version commits${plusSkipped > 0 ? `, ${plusSkipped} with an unknown update` : ''}`);

  /** @type {Map<string, import('./lib/history.mjs').Interval[]>} */
  const evidence = new Map();
  for (const source of [wfcdHistory, plusHistory]) {
    const { intervals, bursts, counts } = source.evidence(categoryOf);
    for (const [path, interval] of intervals) evidence.set(path, [...(evidence.get(path) ?? []), interval]);
    const label = (/** @type {number} */ step) => {
      const entry = source.steps[step];
      return entry ? `${slots[entry.lo]?.key ?? '?'}${entry.lo === entry.hi ? '' : `–${slots[entry.hi]?.key ?? '?'}`}` : '?';
    };
    counts.forEach((entry, step) => {
      const text = Object.entries(entry)
        .sort(([a], [b]) => byCode(a, b))
        .map(([category, count]) => `${category} ${count}`)
        .join(', ');
      const coverage = source.steps[step]?.fresh.filter((fresh) => fresh.coverage).length ?? 0;
      if (text || coverage) log(`${source.name} ${label(step)}: ${text || 'nothing'}${coverage ? ` (+${coverage} in files new to the source)` : ''}`);
    });
    for (const burst of bursts) log(`::notice::${source.name} ${label(burst.step)}: ${burst.count} new ${burst.category} paths look like the source started to cover them; counted as "at the latest here"`);
  }

  // Wiki-Werte: zuerst WFCD `introduced` (`parent`), sonst plus `introducedAt` (Tag), je als Slot; auch Updates, die nur die
  // Wiki-Werte kennen (Vanilla).
  const fromWiki = deps.wiki ? wikiUpdates(wfcd.introduced.values()) : {};
  const known = new Set([...majors.map((major) => major.n), ...Object.keys(fromWiki).map(Number)]);
  const wikiOnly = Object.entries(fromWiki)
    .filter(([n]) => !majors.some((major) => major.n === Number(n)))
    .map(([n, entry]) => ({ n: Number(n), date: entry.date, parts: [] }));
  const allSlots = slotsOf([...majors, ...wikiOnly]);
  /** @type {Map<string, string>} */
  const wiki = new Map();
  if (deps.wiki) {
    for (const [path, value] of wfcd.introduced) {
      const key = wikiSlot({ parent: value.parent }, allSlots);
      if (key !== undefined) wiki.set(path, key);
    }
    let fallback = 0;
    for (const [path, seconds] of plus.introducedAt) {
      if (wiki.has(path)) continue;
      const key = wikiSlot({ day: new Date(seconds * 1000).toISOString().slice(0, 10) }, allSlots);
      if (key === undefined) continue;
      wiki.set(path, key);
      fallback++;
    }
    log(`Wiki values: ${wiki.size - fallback} from WFCD, ${fallback} more from public-export-plus`);
  }

  /** @type {Map<string, string>} */
  const assignment = new Map();
  /** @type {Map<string, Undated>} */
  const undated = new Map();
  /** @type {Record<string, number>} */
  const stats = {};
  const count = (/** @type {string} */ key) => (stats[key] = (stats[key] ?? 0) + 1);
  const majorOf = (/** @type {string} */ key) => Number(key.split('.')[0]);
  let agree = 0;
  let disagree = 0;
  for (const [path, entry] of catalog) {
    const intervals = evidence.get(path) ?? [];
    let placement = place(intervals, slots, olderSlot);
    const wikiKey = wiki.get(path);
    if ('slot' in placement && wikiKey !== undefined && majorOf(placement.slot) >= firstHistory) {
      if (majorOf(placement.slot) === majorOf(wikiKey)) agree++;
      else disagree++;
    }
    if (deps.wiki) {
      const hi = upperBound(intervals);
      const result = withWiki(placement, wikiKey, { firstHistory, known, slots, ...(hi === undefined ? {} : { hi }) });
      if (result.by) count(`wiki ${{ before: 'before the history', earlier: 'earlier than the history', part: 'names the part', undated: 'for a path without a date' }[result.by]}`);
      placement = result.placement;
    }
    if ('slot' in placement) {
      assignment.set(path, placement.slot);
      count(majorOf(placement.slot) < firstHistory ? 'placed before the history' : 'placed in the history');
    } else if ('older' in placement) {
      assignment.set(path, String(firstHistory - 1));
      count('older');
    } else if (placement.undated === 'unseen' && previous.has(path)) {
      assignment.set(path, /** @type {string} */ (previous.get(path)));
      count('kept from daily runs');
    } else {
      undated.set(path, { why: placement.undated, name: entry.name });
      count(`undated ${placement.undated}`);
    }
  }
  log(`Placed: ${Object.entries(stats).map(([key, value]) => `${key} ${value}`).join(', ')}`);
  if (agree + disagree > 0) log(`History and wiki agree on the major update for ${agree} of ${agree + disagree} paths (${((100 * agree) / (agree + disagree)).toFixed(1)} %)`);
  return { assignment, undated, wikiUpdates: fromWiki };
}

/**
 * Bilder: vorhandene behalten, fehlende einmal laden und umwandeln. Ein Fehler lässt nur dieses Bild weg.
 * @param {RunDeps} deps @param {readonly Major[]} majors @returns {Promise<{ art: Map<number, string>, sources: Record<string, string>, written: string[] }>}
 */
async function updateArt(deps, majors) {
  const { files, log } = deps;
  const sources = readArtSources(parse(await files.read(FILES.artSources)));
  for (const url of Object.keys(sources)) if (!isAllowedImage(url)) delete sources[url];
  const plan = planArt(majors, sources, (path) => files.exists(`v1/${path}`));
  const art = new Map(plan.keep);
  /** @type {string[]} */
  const written = [];
  if (plan.load.length > 0 && !deps.convert) log(`::warning::cwebp is missing; ${plan.load.length} update images are not converted`);
  for (const [index, job] of (deps.convert ? plan.load : []).entries()) {
    if (index > 0) await deps.pause(PAUSE.image);
    try {
      if (!isAllowedImage(job.url)) throw new Error('not an allowed address');
      const bytes = await deps.fetchImage(job.url);
      const hash = hash8(bytes);
      const original = imageSize(bytes)?.width;
      const target = artOf(job.n, hash);
      for (const [kind, path] of /** @type {const} */ ([['card', target.card], ['hero', target.hero]])) {
        const webp = await /** @type {NonNullable<RunDeps['convert']>} */ (deps.convert)(bytes, targetWidth(WIDTHS[kind], original));
        await files.write(`v1/${path}`, webp);
        written.push(`v1/${path}`);
      }
      sources[job.url] = hash;
      art.set(job.n, hash);
      log(`Image for update ${job.n}: ${hash} (${Math.round(bytes.length / 1024)} KB${original ? `, ${original} px` : ''})`);
    } catch (error) {
      log(`::warning::Image for update ${job.n} not loaded: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  // Bilder, die kein Update mehr nennt, fallen weg; Adressen ohne Bild ebenso.
  for (const file of staleArt(await files.list(FILES.art), art)) {
    await files.remove(`${FILES.art}/${file}`);
    written.push(`${FILES.art}/${file}`);
  }
  const used = new Set(art.values());
  for (const [url, hash] of Object.entries(sources)) if (!used.has(hash)) delete sources[url];
  return { art, sources, written };
}

/** @param {RunDeps} deps @returns {Promise<RunResult>} */
export async function run(deps) {
  const { files, log, now } = deps;
  const manual = readManual(deps.manual);
  const asOf = isoTime(now);
  const day = today(now);
  const mode = deps.backfill ? 'backfill' : 'daily';
  log(`Mode: ${mode}, wiki values ${deps.wiki ? 'on' : 'off'}`);

  // 1. Liste der Updates.
  const stored = readNotes(parse(await files.read(FILES.notes)));
  const loaded = await loadNotes(deps, deps.backfill, manual.titles);
  if (deps.backfill && !loaded) throw new Error('Patch notes could not be read; nothing changed');
  /** @type {Notes} */
  const notes = { entries: mergeEntries(stored.entries, loaded?.entries ?? {}), wiki: stored.wiki };
  if (loaded) log(`Patch notes: ${loaded.pages} page${loaded.pages === 1 ? '' : 's'}, ${Object.keys(loaded.entries).length} cards`);
  let list = majorsOf(notes, manual, { wiki: deps.wiki });
  if (deps.backfill && list.majors.length < MINIMUM.majors) throw new Error(`Only ${list.majors.length} major updates found; nothing changed`);
  if (list.majors.length === 0) throw new Error('No major updates known yet; run with BACKFILL=1 first');

  // 2. Pfade aus dem DE-Export in diesem Repo.
  const parts = await deps.loadExport();
  const catalog = catalogOf(/** @type {never} */ (parts ?? {}));
  const exportOk = catalog.size >= MINIMUM_PATHS;
  if (!exportOk) {
    if (deps.backfill) throw new Error(`The public export in this repository has only ${catalog.size} paths; nothing changed`);
    log(`::warning::The public export in this repository has only ${catalog.size} paths; no new paths today`);
  }

  // 3. Zuordnung.
  const previous = readItems([parse(await files.read(FILES.recent)), parse(await files.read(FILES.archive))]);
  let undated = readUndated(parse(await files.read(FILES.undated)));
  /** @type {Map<string, string>} */
  let assignment;
  if (deps.backfill) {
    const slots = slotsOf(list.majors);
    const result = await backfill(deps, catalog, list.majors, slots, previous);
    assignment = result.assignment;
    undated = result.undated;
    notes.wiki = result.wikiUpdates;
    list = majorsOf(notes, manual, { wiki: deps.wiki });
  } else {
    assignment = previous;
    const fresh = [...catalog.keys()].filter((path) => !assignment.has(path) && !undated.has(path));
    const slots = slotsOf(list.majors).filter((slot) => slot.date <= day);
    const newest = slots[slots.length - 1];
    if (fresh.length === 0) log('No new paths');
    else if (!loaded) log(`::warning::${fresh.length} new paths wait for the next run (the list of updates could not be read)`);
    else if (!exportOk || fresh.length > MINIMUM.newPerDay) log(`::warning::${fresh.length} new paths at once; not assigned (check the public export)`);
    else if (newest) {
      for (const path of fresh) assignment.set(path, newest.key);
      log(`New paths: ${fresh.length} → ${newest.key}`);
    }
  }
  for (const line of list.warnings) log(`::warning::${line}`);

  // 4. Gruppen, Bilder, Dateien.
  const firstHistory = list.majors.filter((major) => major.date > HISTORY_START).reduce((min, major) => Math.min(min, major.n), Infinity);
  const majors = outputMajors(list.majors, { wiki: deps.wiki, firstHistory });
  const { groups, orphans } = groupAssignment(assignment, majors, { wiki: deps.wiki, firstHistory });
  for (const path of orphans) undated.set(path, { why: 'orphan', name: catalog.get(path)?.name ?? '' });
  if (orphans.length > 0) log(`::warning::${orphans.length} paths belong to no update in the list; kept in undated.json`);
  const art = await updateArt(deps, majors);

  /** @type {string[]} */
  const written = [...art.written];
  const write = async (/** @type {string} */ path, /** @type {(asOf: string) => string} */ build) => {
    const before = await files.read(path);
    const text = stableText(before, build, asOf);
    if (text === before) return;
    await files.write(path, text);
    written.push(path);
  };
  const items = (/** @type {string} */ stamp) => itemFiles(groups, majors, stamp);
  const which = items(asOf).which;
  await write(FILES.recent, (stamp) => items(stamp).recent);
  await write(FILES.archive, (stamp) => items(stamp).archive);
  await write(FILES.updates, (stamp) => updatesText(majors, groups, which, art.art, catalog, stamp));
  await write(FILES.undated, (stamp) => undatedText(undated, stamp));
  await write(FILES.notes, () => notesText(notes));
  await write(FILES.artSources, () => artSourcesText(art.sources));

  const paths = [...groups.values()].reduce((sum, group) => sum + group.items.length + [...group.parts.values()].reduce((total, list) => total + list.length, 0), 0);
  log(`${written.length > 0 ? `Written: ${written.join(', ')}` : 'Timeline up to date'} (${majors.length} updates, ${paths} paths, ${undated.size} undated, ${art.art.size} images)`);
  return { written, asOf, updates: majors.length, paths, undated: undated.size, mode };
}

/**
 * Ausgaben für `GITHUB_OUTPUT` (Commit-Meldung), streng geprüft; der Workflow übergibt sie nur über `env:`.
 * @param {RunResult} result
 */
export function outputLines(result) {
  const { asOf, updates, paths, undated, mode } = result;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(asOf) || ![updates, paths, undated].every((value) => Number.isSafeInteger(value) && value >= 0) || !['daily', 'backfill'].includes(mode)) throw new Error('Unexpected values for the step outputs');
  return `asOf=${asOf}\nupdates=${updates}\npaths=${paths}\nundated=${undated}\nmode=${mode}\n`;
}

/** Dateien im Ordner `root`. @param {string} root @returns {Files} */
export function folderFiles(root) {
  return {
    read: (path) => readFile(join(root, path), 'utf8').catch(() => undefined),
    async write(path, data) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), data);
    },
    list: (dir) => readdir(join(root, dir)).catch(() => []),
    remove: (path) => rm(join(root, path), { force: true }),
    exists: (path) => existsSync(join(root, path)),
  };
}

/**
 * Teile des DE-Exports aus `public-export/v1/` dieses Repos (über das Manifest).
 * @param {string} root Wurzel des Repos @returns {Promise<Record<string, unknown> | undefined>}
 */
export async function loadExport(root) {
  const base = join(root, 'public-export', 'v1');
  const manifest = readManifest(parse(await readFile(join(base, 'manifest.json'), 'utf8').catch(() => undefined)));
  if (!manifest) return undefined;
  /** @type {Record<string, unknown>} */
  const parts = {};
  for (const key of Object.values(PARTS)) {
    const file = /** @type {{ file?: unknown } | undefined} */ (manifest.parts[key])?.file;
    if (typeof file !== 'string' || !/^parts\/[A-Za-z0-9/._-]+\.json$/.test(file)) continue;
    parts[key] = parse(await readFile(join(base, file), 'utf8').catch(() => undefined));
  }
  return parts;
}

/** Eine Seite der Patch Notes (JSON). Der Text der Antwort kommt nie ins Log. @param {number} page */
export async function fetchPage(page) {
  const response = await fetch(`${PATCH_NOTES_URL}?page=${page}`, {
    headers: { 'User-Agent': USER_AGENT, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(30 * 1000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('not JSON');
  }
}

/** Ein Bild von www-static.warframe.com/uploads/, ohne Umleitung, höchstens `MAX_IMAGE_BYTES`. @param {string} url */
export async function fetchImage(url) {
  if (!isAllowedImage(url)) throw new Error('not an allowed address');
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(120 * 1000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!/^image\/(png|jpeg|webp)\b/.test(response.headers.get('content-type') ?? '')) throw new Error('not an image');
  if (Number(response.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) throw new Error('too large');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES || bytes.length === 0) throw new Error('empty or too large');
  return bytes;
}

const execFileAsync = promisify(execFile);

/** WebP mit `cwebp` (Qualität `QUALITY`, Breite `width`, Höhe im Verhältnis). @param {Uint8Array} bytes @param {number} width */
export async function convertWithCwebp(bytes, width) {
  const dir = await mkdtemp(join(tmpdir(), 'updates-art-'));
  try {
    const input = join(dir, 'original');
    const output = join(dir, 'out.webp');
    await writeFile(input, bytes);
    await execFileAsync('cwebp', ['-quiet', '-q', String(QUALITY), '-resize', String(width), '0', input, '-o', output], { timeout: 120 * 1000 });
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Ob `cwebp` da ist. */
function hasCwebp() {
  try {
    execFileSync('cwebp', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** git in einem Klon, Ausgabe als Buffer. @param {string} dir @param {string[]} args */
const git = (dir, args) => execFileSync('git', ['-C', dir, ...args], { maxBuffer: 512 * 1024 * 1024 });

/** Datei-Liste eines Baums: Name → Blob. @param {string} dir @param {string} treeish */
function blobs(dir, treeish) {
  /** @type {Map<string, string>} */
  const result = new Map();
  for (const line of git(dir, ['ls-tree', treeish]).toString('utf8').split('\n')) {
    const match = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    if (match) result.set(/** @type {string} */ (match[2]).replace(/^.*\//, ''), /** @type {string} */ (match[1]));
  }
  return result;
}

/** @param {() => Promise<Response>} request */
async function withRetry(request, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await request();
      if (response.ok || attempt >= attempts || response.status === 404) return response;
    } catch (error) {
      if (attempt >= attempts) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
  }
}

/** Eine Datei von WFCD über raw.githubusercontent.com. @type {(sha: string, name: string, blob: string) => Promise<string>} */
async function wfcdRaw(sha, name) {
  const response = await withRetry(() => fetch(`${WFCD_RAW}${sha}/data/json/${name}`, { headers: { 'User-Agent': USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(300 * 1000) }));
  if (!response.ok) throw new Error(`WFCD ${name} at ${sha.slice(0, 8)}: HTTP ${response.status}`);
  return response.text();
}

/**
 * WFCD `warframe-items`: pro Stand der letzte Commit vor dem Datum (`git rev-list --before`) in einem Klon ohne Bäume und Blobs
 * (`git clone --filter=tree:0`), die Dateien unter `data/json/` über raw.githubusercontent.com. Gleiche Blobs nur einmal.
 * @param {string} dir @param {(text: string) => void} log @param {(sha: string, name: string, blob: string) => Promise<string>} [read]
 * @returns {(points: { before?: string }[], keep: (path: string) => boolean) => Promise<WfcdHistory>}
 */
export function wfcdLoader(dir, log, read = wfcdRaw) {
  return async (points, keep) => {
    /** @type {Map<string, { paths: Set<string>, introduced: Map<string, { parent: string, date: string }> }>} */
    const cache = new Map();
    /** @type {Map<string, Set<string>>[]} */
    const snapshots = [];
    /** @type {Map<string, { parent: string, date: string }>} */
    let introduced = new Map();
    let bytes = 0;
    for (const point of points) {
      const sha = git(dir, ['rev-list', '-1', '--first-parent', ...(point.before ? [`--before=${point.before}T00:00:00Z`] : []), 'HEAD']).toString('utf8').trim();
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`WFCD: no commit before ${point.before}`);
      /** @type {Map<string, Set<string>>} */
      const files = new Map();
      introduced = new Map();
      for (const [name, blob] of blobs(dir, `${sha}:data/json`)) {
        if (!/^[A-Za-z-]+\.json$/.test(name) || WFCD_SKIP.has(name)) continue;
        let entry = cache.get(blob);
        if (!entry) {
          const text = await read(sha, name, blob);
          bytes += text.length;
          const list = parse(text);
          entry = { paths: new Set(), introduced: new Map() };
          if (!Array.isArray(list)) log(`::warning::WFCD ${name} at ${sha.slice(0, 8)} is not a list`);
          for (const item of Array.isArray(list) ? list : []) {
            const value = record(item);
            const path = value['uniqueName'];
            if (typeof path !== 'string' || !keep(path) || (typeof value['name'] === 'string' && isPlaceholder(value['name']))) continue;
            entry.paths.add(path);
            const intro = record(value['introduced']);
            if (typeof intro['parent'] === 'string' && typeof intro['date'] === 'string') entry.introduced.set(path, { parent: intro['parent'], date: intro['date'] });
          }
          cache.set(blob, entry);
        }
        files.set(name, entry.paths);
        for (const [path, value] of entry.introduced) introduced.set(path, value);
      }
      snapshots.push(files);
      log(`WFCD ${point.before ? `before ${point.before}` : 'newest'}: ${sha.slice(0, 8)}, ${files.size} files, ${new Set([...files.values()].flatMap((set) => [...set])).size} paths`);
    }
    log(`WFCD: ${Math.round(bytes / 1024 / 1024)} MB read`);
    return { snapshots, introduced };
  };
}

/**
 * public-export-plus: Commits mit Spielversion in der Meldung, Dateien aus dem Klon (`git cat-file`), einer nach dem anderen an
 * `visit` (so bleibt nur ein Stand im Speicher). Platzhalter `[Ph]` über `dict.en.json` desselben Commits. `introducedAt` aus
 * dem neuesten Stand. `limit`: nur die letzten so vielen Versions-Commits (Tests von Hand).
 * @param {string} dir @param {(text: string) => void} log @param {number} [limit]
 * @returns {NonNullable<RunDeps['loadPlus']>}
 */
export function plusLoader(dir, log, limit) {
  return async (keep, visit) => {
    const all = git(dir, ['log', '--first-parent', '--reverse', '--format=%H%x09%s', 'HEAD'])
      .toString('utf8')
      .split('\n')
      .map((line) => line.split('\t'))
      .filter((parts) => /^[0-9a-f]{40}$/.test(parts[0] ?? '') && plusVersion(parts[1] ?? '') !== undefined);
    const commits = limit === undefined ? all : all.slice(-limit);
    const read = (/** @type {string} */ blob) => record(parse(git(dir, ['cat-file', 'blob', blob]).toString('utf8')));
    /** Pro Datei der letzte gelesene Blob: Pfad → Namensschlüssel. @type {Map<string, { blob: string, entries: [string, string][] }>} */
    const lastFile = new Map();
    /** @type {{ blob: string, placeholders: Set<string> } | undefined} */
    let dict;
    for (const [sha, subject] of /** @type {[string, string][]} */ (commits)) {
      const tree = blobs(dir, sha);
      const dictBlob = tree.get('dict.en.json');
      if (dictBlob && dict?.blob !== dictBlob) {
        const placeholders = new Set(Object.entries(read(dictBlob)).flatMap(([key, text]) => (typeof text === 'string' && isPlaceholder(text) ? [key] : [])));
        dict = { blob: dictBlob, placeholders };
      }
      /** @type {Map<string, Set<string>>} */
      const files = new Map();
      for (const name of PLUS_FILES) {
        const blob = tree.get(name);
        if (!blob) continue;
        let file = lastFile.get(name);
        if (file?.blob !== blob) {
          /** @type {[string, string][]} */
          const entries = [];
          for (const [path, value] of Object.entries(read(blob))) {
            const nameKey = record(value)['name'];
            if (keep(path)) entries.push([path, typeof nameKey === 'string' ? nameKey : '']);
          }
          file = { blob, entries };
          lastFile.set(name, file);
        }
        const placeholders = dict?.placeholders;
        files.set(name, new Set(file.entries.flatMap(([path, nameKey]) => (placeholders?.has(nameKey) ? [] : [path]))));
      }
      visit(subject, files);
    }
    /** @type {Map<string, number>} */
    const introducedAt = new Map();
    const head = blobs(dir, 'HEAD');
    for (const name of PLUS_INTRODUCED) {
      const blob = head.get(name);
      if (!blob) continue;
      for (const [path, value] of Object.entries(read(blob))) {
        const seconds = record(value)['introducedAt'];
        if (keep(path) && typeof seconds === 'number' && Number.isFinite(seconds)) introducedAt.set(path, seconds);
      }
    }
    log(`public-export-plus: ${commits.length} of ${all.length} version commits read, ${introducedAt.size} paths with introducedAt`);
    return { introducedAt };
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const output = process.env['GITHUB_OUTPUT'];
  const log = (/** @type {string} */ text) => console.log(text);
  const root = process.env['REPO_DIR'] ?? '.';
  const here = dirname(fileURLToPath(import.meta.url));
  const backfillMode = ['1', 'true'].includes(process.env['BACKFILL'] ?? '');
  const wfcdDir = process.env['WFCD_DIR'];
  const plusDir = process.env['PLUS_DIR'];
  try {
    const manual = JSON.parse(await readFile(join(here, 'manual.json'), 'utf8'));
    const result = await run({
      files: folderFiles(join(root, 'updates')),
      loadExport: () => loadExport(root),
      fetchPage,
      fetchImage,
      ...(hasCwebp() ? { convert: convertWithCwebp } : {}),
      ...(wfcdDir ? { loadWfcd: wfcdLoader(wfcdDir, log) } : {}),
      ...(plusDir ? { loadPlus: plusLoader(plusDir, log) } : {}),
      manual,
      wiki: process.env['UPDATES_WIKI'] === 'on',
      backfill: backfillMode,
      now: Date.now(),
      log,
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    if (output) await writeFile(output, outputLines(result), { flag: 'a' });
  } catch (error) {
    console.log(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
