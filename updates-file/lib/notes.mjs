// @ts-check
// Liste der grossen Updates für die Timeline (#349): DEs Patch Notes (JSON hinter „Load 10 More“ auf
// www.warframe.com/en/patch-notes), die Datei von Hand (`manual.json`) und, nur mit `UPDATES_WIKI=on`, Updates ohne Eintrag
// bei DE aus den Wiki-Werten von WFCD (`introduced`, heute nur „Vanilla“). Reine Funktionen, kein Netz.
//
// Von DEs Antwort bleiben nur Titel, Datum, Link und Bild der Karten mit `tag` `mainUpdate` und `update`; alles andere (auch
// Werte, die die Seite selbst braucht) wird nie gelesen, gespeichert oder ausgegeben.

export const PATCH_NOTES_URL = 'https://www.warframe.com/en/patch-notes/pc/json';
/** Link auf die Seite eines Updates: `https://www.warframe.com/en/patch-notes/pc/45-0-0`. */
export const LINK_BASE = 'https://www.warframe.com/en/patch-notes/pc/';
const IMAGE_HOST = 'www-static.warframe.com';
const IMAGE_FOLDER = '/uploads/';
const TAGS = new Set(['mainUpdate', 'update']);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Name eines Syndikats wie in der App (`Affiliations[].Tag`). */
const SYNDICATE = /^[A-Za-z0-9]+Syndicate$/;
/** Pfad ohne `/Lotus/` für `lead`. */
const LEAD_PATH = /^(?!Lotus\/)[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)+$/;

/**
 * @typedef {{ tag: string, title: string, date?: string, image?: string }} NoteEntry Karte von DE; Schlüssel `45-0-0`.
 * @typedef {{ name: string, date: string }} WikiUpdate Update ohne Karte bei DE (nur mit `UPDATES_WIKI=on`).
 * @typedef {{ entries: Record<string, NoteEntry>, wiki: Record<string, WikiUpdate> }} Notes
 * @typedef {{ v: string, name: string, date: string }} Part Teil-Update mit eigenem Namen, z. B. 43.5.
 * @typedef {{ n: number, name: string, date: string, link?: string, image?: string, parts: Part[], syndicates: string[], lead?: string[], older?: true }} Major
 * @typedef {{ name?: string, date?: string, parts?: { v: string, name: string, date?: string }[], syndicates?: string[], lead?: string[] }} ManualUpdate
 * @typedef {{ titles: Record<string, number>, updates: Record<string, ManualUpdate> }} Manual
 */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Text für Datei und Log: eine Zeile, ohne Steuerzeichen, gekürzt. @param {string} text */
export const oneLine = (text, max = 160) =>
  text
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const isDay = (/** @type {unknown} */ value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/**
 * Datum wie auf DEs Karten („Dec 9, 2026“) als `2026-12-09`; ohne Datum (39.1) oder unlesbar `undefined`.
 * @param {unknown} text @returns {string | undefined}
 */
export function parseDate(text) {
  if (typeof text !== 'string') return undefined;
  const match = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(text.trim());
  if (!match) return undefined;
  const month = MONTHS.indexOf(/** @type {string} */ (match[1]).toLowerCase());
  if (month < 0) return undefined;
  const day = `${match[3]}-${String(month + 1).padStart(2, '0')}-${String(match[2]).padStart(2, '0')}`;
  return isDay(day) ? day : undefined;
}

/**
 * Nur Bilder von `https://www-static.warframe.com/uploads/…` (PNG, JPEG oder WebP), ohne Abfrage, Anker oder Anmeldung.
 * @param {unknown} url @returns {url is string}
 */
export function isAllowedImage(url) {
  if (typeof url !== 'string' || url.length > 300) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    parsed.hostname === IMAGE_HOST &&
    parsed.port === '' &&
    !parsed.username &&
    !parsed.password &&
    !parsed.search &&
    !parsed.hash &&
    parsed.href === url &&
    parsed.pathname.startsWith(IMAGE_FOLDER) &&
    /^\/uploads\/[A-Za-z0-9._-]+\.(png|jpe?g|webp)$/i.test(parsed.pathname)
  );
}

/** Schlüssel einer Karte aus `page_link` (`/patch-notes/pc/45-0-0` → `45-0-0`). @param {unknown} link */
export function noteKey(link) {
  if (typeof link !== 'string') return undefined;
  const match = /^\/patch-notes\/pc\/(\d{1,3})-(\d{1,3})-(\d{1,3})$/.exec(link);
  return match ? `${Number(match[1])}-${Number(match[2])}-${Number(match[3])}` : undefined;
}

/**
 * Eine Seite der JSON-Schnittstelle: `{ groupedNotes: [{ main: { title, page_link, release_date, image, tag } }], hasMore }`.
 * Nimmt nur grosse Updates und Teil-Updates; Bilder anderer Hosts fallen weg (`rejected`). Ohne die erwartete Form `undefined`.
 * Karten ohne lesbaren `page_link` bekommen über `titles` (manual.json) einen Schlüssel, sonst fallen sie weg.
 * @param {unknown} json @param {Record<string, number>} [titles]
 * @returns {{ entries: Record<string, NoteEntry>, hasMore: boolean, rejected: number, skipped: number } | undefined}
 */
export function parsePage(json, titles = {}) {
  if (!isRecord(json) || !Array.isArray(json['groupedNotes']) || typeof json['hasMore'] !== 'boolean') return undefined;
  /** @type {Record<string, NoteEntry>} */
  const entries = {};
  let rejected = 0;
  let skipped = 0;
  for (const group of json['groupedNotes']) {
    const main = isRecord(group) ? group['main'] : undefined;
    if (!isRecord(main) || typeof main['tag'] !== 'string' || !TAGS.has(main['tag']) || typeof main['title'] !== 'string') continue;
    const title = oneLine(main['title']);
    const byTitle = titles[title];
    const key = noteKey(main['page_link']) ?? (byTitle === undefined ? undefined : `${byTitle}-0-0`);
    if (!key || !title) {
      skipped++;
      continue;
    }
    /** @type {NoteEntry} */
    const entry = { tag: main['tag'], title };
    const date = parseDate(main['release_date']);
    if (date) entry.date = date;
    if (isAllowedImage(main['image'])) entry.image = main['image'];
    else if (typeof main['image'] === 'string' && main['image'] !== '') rejected++;
    entries[key] ??= entry;
  }
  return { entries, hasMore: json['hasMore'], rejected, skipped };
}

/**
 * Name des Updates aus DEs Titel: „Update 45: Tau“, „Veilbreaker: Update 32“, „(PC) Update 33: The Duviri Paradox“,
 * „Warframe Update 22: Plains of Eidolon“, „Update 7 - "stormbringer"“; „Update #5 is here!“ hat keinen Namen.
 * @param {string} title @param {number} n @returns {string}
 */
export function titleName(title, n) {
  const text = oneLine(title).replace(/^\(PC\)\s*/i, '');
  const number = `#?${n}(?:\\.0+)*`;
  const after = new RegExp(`^(?:Warframe\\s+)?(?:PC\\s+)?Update\\s+${number}\\s*(?::|-|–)\\s*(.+)$`, 'i').exec(text);
  if (after) return unquote(/** @type {string} */ (after[1]));
  const before = new RegExp(`^(.+?)\\s*:\\s*Update\\s+${number}$`, 'i').exec(text);
  if (before) return unquote(/** @type {string} */ (before[1]));
  if (new RegExp(`^Update\\s+${number}(\\s+is\\s+here!?)?$`, 'i').test(text)) return '';
  return text;
}
/** @param {string} text */
const unquote = (text) => text.replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();

/**
 * Datei von Hand lesen und prüfen; Fehler sind Ausnahmen (die Datei liegt im Repo, ein Tippfehler soll auffallen).
 * @param {unknown} value @returns {Manual}
 */
export function readManual(value) {
  if (!isRecord(value)) throw new Error('manual.json: not an object');
  /** @type {Record<string, number>} */
  const titles = {};
  for (const [title, n] of Object.entries(isRecord(value['titles']) ? value['titles'] : {})) {
    if (!Number.isSafeInteger(n) || /** @type {number} */ (n) < 0) throw new Error(`manual.json: titles.${title} is not an update number`);
    titles[oneLine(title)] = /** @type {number} */ (n);
  }
  /** @type {Record<string, ManualUpdate>} */
  const updates = {};
  for (const [key, raw] of Object.entries(isRecord(value['updates']) ? value['updates'] : {})) {
    if (!/^\d{1,3}$/.test(key) || !isRecord(raw)) throw new Error(`manual.json: updates.${key} is not valid`);
    /** @type {ManualUpdate} */
    const entry = {};
    if (raw['name'] !== undefined) {
      if (typeof raw['name'] !== 'string') throw new Error(`manual.json: updates.${key}.name`);
      entry.name = oneLine(raw['name'], 80);
    }
    if (raw['date'] !== undefined) {
      if (!isDay(raw['date'])) throw new Error(`manual.json: updates.${key}.date`);
      entry.date = /** @type {string} */ (raw['date']);
    }
    if (raw['parts'] !== undefined) {
      if (!Array.isArray(raw['parts'])) throw new Error(`manual.json: updates.${key}.parts`);
      entry.parts = raw['parts'].map((part, index) => {
        const where = `manual.json: updates.${key}.parts[${index}]`;
        if (!isRecord(part) || typeof part['v'] !== 'string' || !new RegExp(`^${key}\\.[1-9]\\d?$`).test(part['v'])) throw new Error(`${where}.v`);
        if (typeof part['name'] !== 'string' || !part['name'].trim()) throw new Error(`${where}.name`);
        if (part['date'] !== undefined && !isDay(part['date'])) throw new Error(`${where}.date`);
        return { v: part['v'], name: oneLine(part['name'], 80), ...(part['date'] === undefined ? {} : { date: /** @type {string} */ (part['date']) }) };
      });
    }
    if (raw['syndicates'] !== undefined) {
      if (!Array.isArray(raw['syndicates']) || !raw['syndicates'].every((tag) => typeof tag === 'string' && SYNDICATE.test(tag))) throw new Error(`manual.json: updates.${key}.syndicates`);
      entry.syndicates = /** @type {string[]} */ (raw['syndicates']);
    }
    if (raw['lead'] !== undefined) {
      if (!Array.isArray(raw['lead']) || raw['lead'].length > 3 || !raw['lead'].every((path) => typeof path === 'string' && LEAD_PATH.test(path))) throw new Error(`manual.json: updates.${key}.lead`);
      entry.lead = /** @type {string[]} */ (raw['lead']);
    }
    updates[String(Number(key))] = entry;
  }
  return { titles, updates };
}

/** @param {string} a @param {string} b */
const byDateDesc = (a, b) => (a < b ? 1 : a > b ? -1 : 0);

/**
 * Alle grossen Updates, neueste zuerst: Karten mit `mainUpdate` und Schlüssel `<n>-0-0`, Name und Datum von DE, von Hand
 * überschrieben; Teil-Updates nur aus der Datei von Hand (Datum von DEs Karte `<n>-<m>-0`, wenn die Datei keines hat).
 * Mit `wiki` dazu Updates ohne Karte aus den Wiki-Werten (`notes.wiki`). Ein Update ohne Datum fällt weg (`warnings`).
 * @param {Notes} notes @param {Manual} manual @param {{ wiki: boolean }} options
 * @returns {{ majors: Major[], warnings: string[] }}
 */
export function majorsOf(notes, manual, options) {
  /** @type {Map<number, Major>} */
  const majors = new Map();
  /** @type {string[]} */
  const warnings = [];
  for (const [key, entry] of Object.entries(notes.entries)) {
    const [n, minor, patch] = key.split('-').map(Number);
    if (entry.tag !== 'mainUpdate' || n === undefined || minor !== 0 || patch !== 0 || majors.has(n)) continue;
    const hand = manual.updates[String(n)] ?? {};
    const date = hand.date ?? entry.date;
    if (!date) {
      warnings.push(`Update ${n} has no date`);
      continue;
    }
    /** @type {Major} */
    const major = { n, name: hand.name ?? titleName(entry.title, n), date, link: `${LINK_BASE}${key}`, parts: [], syndicates: hand.syndicates ?? [] };
    if (entry.image) major.image = entry.image;
    if (hand.lead) major.lead = hand.lead;
    majors.set(n, major);
  }
  if (options.wiki) {
    for (const [key, entry] of Object.entries(notes.wiki)) {
      const n = Number(key);
      if (majors.has(n) || !isDay(entry.date)) continue;
      const hand = manual.updates[String(n)] ?? {};
      majors.set(n, { n, name: hand.name ?? entry.name, date: hand.date ?? entry.date, parts: [], syndicates: hand.syndicates ?? [], ...(hand.lead ? { lead: hand.lead } : {}) });
    }
  }
  for (const major of majors.values()) {
    for (const part of manual.updates[String(major.n)]?.parts ?? []) {
      const [, minor] = part.v.split('.');
      const date = part.date ?? notes.entries[`${major.n}-${Number(minor)}-0`]?.date;
      if (!date) warnings.push(`Part ${part.v} has no date`);
      else if (date < major.date) warnings.push(`Part ${part.v} is dated before its update`);
      else major.parts.push({ v: part.v, name: part.name, date });
    }
    major.parts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : Number(a.v.split('.')[1]) - Number(b.v.split('.')[1])));
  }
  for (const n of Object.keys(manual.updates).map(Number)) if (!majors.has(n) && (n > 0 || options.wiki)) warnings.push(`manual.json has update ${n}, but no list does`);
  return { majors: [...majors.values()].sort((a, b) => byDateDesc(a.date, b.date) || b.n - a.n), warnings };
}

/**
 * Für die Ausgabe: Ohne Wiki-Werte fallen alle Updates vor `firstHistory` (23, Beginn des Spieldaten-Verlaufs) in einen Topf
 * `{ n: firstHistory - 1, older: true, name: '' }` mit dem Datum dieses Updates; mit Wiki-Werten bleibt jedes Update.
 * @param {readonly Major[]} majors @param {{ wiki: boolean, firstHistory: number }} options @returns {Major[]}
 */
export function outputMajors(majors, options) {
  if (options.wiki) return [...majors];
  const n = options.firstHistory - 1;
  const last = majors.find((major) => major.n === n);
  const kept = majors.filter((major) => major.n >= options.firstHistory);
  if (!last) return kept;
  return [...kept, { n, name: '', date: last.date, parts: [], syndicates: majors.filter((major) => major.n <= n).flatMap((major) => major.syndicates), older: true }];
}

/**
 * Karten einer neuen Abfrage in die gespeicherten übernehmen (neue Werte gehen vor, alte bleiben).
 * @param {Record<string, NoteEntry>} stored @param {Record<string, NoteEntry>} fresh @returns {Record<string, NoteEntry>}
 */
export function mergeEntries(stored, fresh) {
  const merged = { ...stored, ...fresh };
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => compareKeys(b, a)));
}
/** @param {string} a @param {string} b */
function compareKeys(a, b) {
  const x = a.split('-').map(Number);
  const y = b.split('-').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/**
 * Gespeicherte Karten (`updates/v1/notes.json`) lesen; was nicht passt, fällt weg.
 * @param {unknown} value @returns {Notes}
 */
export function readNotes(value) {
  /** @type {Notes} */
  const notes = { entries: {}, wiki: {} };
  if (!isRecord(value)) return notes;
  for (const [key, raw] of Object.entries(isRecord(value['entries']) ? value['entries'] : {})) {
    if (noteKey(`/patch-notes/pc/${key}`) !== key || !isRecord(raw) || typeof raw['tag'] !== 'string' || !TAGS.has(raw['tag']) || typeof raw['title'] !== 'string') continue;
    /** @type {NoteEntry} */
    const entry = { tag: raw['tag'], title: oneLine(raw['title']) };
    if (isDay(raw['date'])) entry.date = /** @type {string} */ (raw['date']);
    if (isAllowedImage(raw['image'])) entry.image = raw['image'];
    notes.entries[key] = entry;
  }
  for (const [key, raw] of Object.entries(isRecord(value['wiki']) ? value['wiki'] : {})) {
    if (/^\d{1,3}$/.test(key) && isRecord(raw) && typeof raw['name'] === 'string' && isDay(raw['date'])) notes.wiki[key] = { name: oneLine(raw['name'], 80), date: /** @type {string} */ (raw['date']) };
  }
  return notes;
}

/**
 * Updates aus den Wiki-Werten von WFCD (`introduced` mit `parent` und `date`): pro ganzer Nummer das früheste Datum;
 * „Vanilla“ (0) heisst so, alle anderen ohne Namen (DE hat für 1–45 eigene Karten).
 * @param {Iterable<{ parent: string, date: string }>} introduced @returns {Record<string, WikiUpdate>}
 */
export function wikiUpdates(introduced) {
  /** @type {Record<string, WikiUpdate>} */
  const result = {};
  for (const value of introduced) {
    const n = wikiMajor(value.parent);
    if (n === undefined || !isDay(value.date)) continue;
    const current = result[String(n)];
    if (!current || value.date < current.date) result[String(n)] = { name: n === 0 ? 'Vanilla' : '', date: value.date };
  }
  return result;
}

/** Ganze Nummer aus `parent` („33.0“, „45“, „0.0“); „TBA“ und Unlesbares `undefined`. @param {unknown} parent */
export function wikiMajor(parent) {
  if (typeof parent !== 'string' || !/^\d{1,3}(\.\d+)*$/.test(parent.trim())) return undefined;
  return Number(parent.trim().split('.')[0]);
}
