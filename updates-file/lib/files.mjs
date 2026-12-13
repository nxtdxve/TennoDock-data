// @ts-check
// Dateien der Timeline (#349) unter `updates/v1/`, Format siehe README („Update timeline“). Reine Funktionen.
//
//   updates.json   die grossen Updates (neueste zuerst) mit Name, Datum, Link, Bild, Leit-Items, Teil-Updates, Syndikaten
//   recent.json    Pfade der 4 neuesten grossen Updates, archive.json die übrigen; ein Pfad steht genau einmal
//   undated.json   Pfade ohne Ort, mit Grund (Arbeitsliste, lädt die App nie)
//   notes.json     DEs Karten (Titel, Datum, Link, Bild) und Updates aus den Wiki-Werten (Arbeitsdatei, lädt die App nie)

import { leadOf } from './catalog.mjs';
import { artOf } from './art.mjs';

export const FORMATS = /** @type {const} */ ({
  updates: 'tennodock-updates',
  items: 'tennodock-update-items',
  undated: 'tennodock-update-undated',
  notes: 'tennodock-update-notes',
  art: 'tennodock-update-art',
});
export const VERSION = 1;
/** So viele grosse Updates stehen in `recent.json`. */
export const RECENT = 4;
const LOTUS = '/Lotus/';

/**
 * @typedef {import('./notes.mjs').Major} Major
 * @typedef {import('./notes.mjs').Notes} Notes
 * @typedef {import('./catalog.mjs').Catalog} Catalog
 * @typedef {{ items: string[], parts: Map<string, string[]> }} Group Pfade mit `/Lotus/`.
 * @typedef {{ why: string, name: string }} Undated
 */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Vergleich nach Code-Einheiten, gleich in jeder Umgebung. @param {string} a @param {string} b */
export const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Zeitpunkt für `asOf`: ISO in UTC auf die Sekunde. @param {number} now
 */
export const isoTime = (now) => `${new Date(now).toISOString().slice(0, 19)}Z`;

/**
 * Pfade nach Update und Teil-Update. Ein Pfad mit dem Schlüssel eines Teil-Updates, das nicht mehr in der Liste steht, kommt
 * zum grossen Update; ohne Wiki-Werte kommt alles vor `firstHistory` in den Topf. Was keinem Update der Liste gehört, ist
 * `orphans` (bleibt in `undated.json`, damit es nicht als neu gilt).
 * @param {ReadonlyMap<string, string>} assignment Pfad mit `/Lotus/` → Schlüssel („45“, „44.1“)
 * @param {readonly Major[]} majors Liste für die Ausgabe (`outputMajors`) @param {{ wiki: boolean, firstHistory: number }} options
 * @returns {{ groups: Map<number, Group>, orphans: string[] }}
 */
export function groupAssignment(assignment, majors, options) {
  /** @type {Map<number, Group>} */
  const groups = new Map(majors.map((major) => [major.n, { items: [], parts: new Map(major.parts.map((part) => [part.v, []])) }]));
  const older = majors.find((major) => major.older);
  /** @type {string[]} */
  const orphans = [];
  for (const [path, key] of assignment) {
    const n = Number(key.split('.')[0]);
    let group = groups.get(n);
    if (!group && !options.wiki && older && n < options.firstHistory) group = groups.get(older.n);
    if (!group) {
      orphans.push(path);
      continue;
    }
    (group.parts.get(key) ?? group.items).push(path);
  }
  for (const group of groups.values()) {
    group.items.sort(byCode);
    for (const list of group.parts.values()) list.sort(byCode);
  }
  return { groups, orphans: orphans.sort(byCode) };
}

/** Pfad ohne `/Lotus/`. @param {string} path */
const short = (path) => path.slice(LOTUS.length);

/**
 * Dateien `recent.json` (die `RECENT` neuesten grossen Updates) und `archive.json` (alle übrigen), jedes Update mit `items`
 * und, wenn es Teil-Updates hat, `parts` (auch leer). Text mit einer Zeile pro Update.
 * @param {ReadonlyMap<number, Group>} groups @param {readonly Major[]} majors neueste zuerst @param {string} asOf
 * @returns {{ recent: string, archive: string, which: Map<number, 'recent' | 'archive'> }}
 */
export function itemFiles(groups, majors, asOf) {
  /** @type {Map<number, 'recent' | 'archive'>} */
  const which = new Map(majors.map((major, index) => [major.n, index < RECENT ? 'recent' : 'archive']));
  const text = (/** @type {'recent' | 'archive'} */ file) => {
    const lines = majors
      .filter((major) => which.get(major.n) === file)
      .map((major) => {
        const group = groups.get(major.n) ?? { items: [], parts: new Map() };
        /** @type {{ items: string[], parts?: Record<string, string[]> }} */
        const value = { items: group.items.map(short) };
        if (major.parts.length > 0) value.parts = Object.fromEntries(major.parts.map((part) => [part.v, (group.parts.get(part.v) ?? []).map(short)]));
        return `${JSON.stringify(String(major.n))}:${JSON.stringify(value)}`;
      });
    return `{"format":${JSON.stringify(FORMATS.items)},"v":${VERSION},"asOf":${JSON.stringify(asOf)},"updates":{\n${lines.join(',\n')}\n}}\n`;
  };
  return { recent: text('recent'), archive: text('archive'), which };
}

/**
 * Bisherige Zuordnung aus `recent.json` und `archive.json` (Pfade wieder mit `/Lotus/`).
 * @param {readonly unknown[]} files gelesenes JSON @returns {Map<string, string>}
 */
export function readItems(files) {
  /** @type {Map<string, string>} */
  const assignment = new Map();
  for (const file of files) {
    if (!isRecord(file) || file['format'] !== FORMATS.items || file['v'] !== VERSION || !isRecord(file['updates'])) continue;
    for (const [n, value] of Object.entries(file['updates'])) {
      if (!/^\d{1,3}$/.test(n) || !isRecord(value)) continue;
      for (const path of Array.isArray(value['items']) ? value['items'] : []) if (typeof path === 'string') assignment.set(`${LOTUS}${path}`, n);
      for (const [v, list] of Object.entries(isRecord(value['parts']) ? value['parts'] : {})) {
        if (!new RegExp(`^${n}\\.\\d{1,2}$`).test(v) || !Array.isArray(list)) continue;
        for (const path of list) if (typeof path === 'string') assignment.set(`${LOTUS}${path}`, v);
      }
    }
  }
  return assignment;
}

/**
 * `updates.json`: ein Eintrag pro grossem Update, neueste zuerst.
 * @param {readonly Major[]} majors @param {ReadonlyMap<number, Group>} groups @param {ReadonlyMap<number, 'recent' | 'archive'>} which
 * @param {ReadonlyMap<number, string>} art Update → Hash des Bilds @param {Catalog} catalog @param {string} asOf
 */
export function updatesText(majors, groups, which, art, catalog, asOf) {
  const updates = majors.map((major) => {
    const group = groups.get(major.n);
    const paths = group ? [...group.items, ...major.parts.flatMap((part) => group.parts.get(part.v) ?? [])] : [];
    /** @type {Record<string, unknown>} */
    const entry = { n: major.n };
    if (major.older) entry['older'] = true;
    entry['name'] = major.name;
    entry['date'] = major.date;
    if (major.link) entry['link'] = major.link;
    const hash = art.get(major.n);
    if (hash) entry['art'] = artOf(major.n, hash);
    entry['lead'] = major.lead ?? leadOf(paths, catalog);
    if (major.parts.length > 0) entry['parts'] = major.parts.map((part) => ({ v: part.v, name: part.name, date: part.date }));
    if (major.syndicates.length > 0) entry['syndicates'] = [...new Set(major.syndicates)];
    entry['items'] = which.get(major.n) ?? 'archive';
    return entry;
  });
  return `${JSON.stringify({ format: FORMATS.updates, v: VERSION, asOf, updates }, null, 1)}\n`;
}

/**
 * `undated.json`: Pfade ohne Ort mit Grund und englischem Namen, eine Zeile pro Pfad.
 * @param {ReadonlyMap<string, Undated>} undated @param {string} asOf
 */
export function undatedText(undated, asOf) {
  const lines = [...undated].sort(([a], [b]) => byCode(a, b)).map(([path, entry]) => `${JSON.stringify(path)}:${JSON.stringify({ why: entry.why, name: entry.name })}`);
  return `{"format":${JSON.stringify(FORMATS.undated)},"v":${VERSION},"asOf":${JSON.stringify(asOf)},"items":{\n${lines.join(',\n')}\n}}\n`;
}

/** @param {unknown} value @returns {Map<string, Undated>} */
export function readUndated(value) {
  /** @type {Map<string, Undated>} */
  const result = new Map();
  if (!isRecord(value) || value['format'] !== FORMATS.undated || !isRecord(value['items'])) return result;
  for (const [path, entry] of Object.entries(value['items'])) {
    if (path.startsWith(LOTUS) && isRecord(entry) && typeof entry['why'] === 'string') result.set(path, { why: entry['why'], name: typeof entry['name'] === 'string' ? entry['name'] : '' });
  }
  return result;
}

/** `notes.json`: eine Zeile pro Karte. @param {Notes} notes */
export function notesText(notes) {
  const entries = Object.entries(notes.entries).map(([key, entry]) => `${JSON.stringify(key)}:${JSON.stringify(entry)}`);
  const wiki = Object.entries(notes.wiki)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${JSON.stringify(entry)}`);
  return `{"format":${JSON.stringify(FORMATS.notes)},"v":${VERSION},"entries":{\n${entries.join(',\n')}\n},"wiki":{${wiki.length > 0 ? `\n${wiki.join(',\n')}\n` : ''}}}\n`;
}

/** `art/sources.json`: Adresse des Originals → Hash. @param {Readonly<Record<string, string>>} images */
export function artSourcesText(images) {
  const sorted = Object.fromEntries(Object.entries(images).sort(([a], [b]) => byCode(a, b)));
  return `${JSON.stringify({ format: FORMATS.art, v: VERSION, images: sorted }, null, 1)}\n`;
}

/**
 * `asOf` bleibt, solange sich sonst nichts ändert: Ergibt der Text mit dem bisherigen `asOf` genau die bisherige Datei, bleibt
 * sie (gleiche ETag in der App, kein Commit).
 * @param {string | undefined} previous bisheriger Text @param {(asOf: string) => string} build @param {string} asOf
 */
export function stableText(previous, build, asOf) {
  const previousAsOf = previous === undefined ? undefined : /"asOf":\s*"([^"]+)"/.exec(previous)?.[1];
  if (previousAsOf !== undefined && build(previousAsOf) === previous) return previous;
  return build(asOf);
}
