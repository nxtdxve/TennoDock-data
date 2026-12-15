// @ts-check
// Zuordnung Pfad → Update aus dem Verlauf der Spieldaten (#349, Recherche 1.6 und 5.1). Reine Funktionen, kein Netz.
//
// Ein Pfad gehört zu dem Update, in dem er zum ersten Mal in den Daten steht. Quellen sind Folgen von Ständen:
//   - WFCD `warframe-items` (Git, ab 25.05.2018): je der letzte Commit vor dem Datum jedes Updates und Teil-Updates, dazu der
//     neueste; ein Stand zeigt also das Ende eines Abschnitts („Slot“).
//   - public-export-plus (Git, ab 01.06.2024): Commits, deren Meldung die Spielversion nennt („43.5.4“, „44.0.0-44.1.4.1“).
// Jede Quelle liefert pro Pfad ein Intervall von Slots (`lo` bis `hi`; `lo = -1`: nur „spätestens hier“). Die Intervalle aller
// Quellen werden geschnitten; widersprechen sie sich, gilt die Quelle, die den Pfad am frühesten hatte.
// Wiki-Werte (nur `UPDATES_WIKI=on`) gelten vor dem Verlauf und überall dort, wo sie dem Verlauf nicht widersprechen: Ein Pfad
// steht in einer Quelle nie vor seinem Update, aber oft später (WFCD hinkte nach); ein Wiki-Wert bis zur Obergrenze gilt.
// Fallen (Recherche 1.6): Dateien wechseln (darum immer die Vereinigung aller Dateien einer Quelle), Platzhalter `[Ph]` (zählen
// erst mit richtigem Namen; das macht der Leser), Pfade verschwinden und kommen wieder (das erste Auftauchen bleibt), und eine
// Quelle beginnt eine Art erst später zu führen (neue Datei oder ein Schub weit über dem Üblichen): Solche Pfade bekommen
// nur „spätestens hier“.

/**
 * @typedef {{ key: string, n: number, v?: string, date: string }} Slot Abschnitt: ein grosses Update (`key` „45“) oder ein
 *   Teil-Update mit Namen (`key` „44.1“), vom eigenen Datum bis zum nächsten Abschnitt.
 * @typedef {{ lo: number, hi: number }} Interval Slots (Index in `slots`), `lo = -1`: ohne Untergrenze.
 * @typedef {{ path: string, coverage: boolean }} Fresh Pfad, der in einem Stand neu ist; `coverage`: nur in neuen Dateien.
 * @typedef {{ lo: number, hi: number, first: boolean, fresh: Fresh[] }} Step
 * @typedef {{ slot: string } | { older: true } | { undated: 'unseen' | 'coverage' | 'ambiguous' | 'older' | 'conflict' }} Placement
 */

/** Schub: so viele neue Pfade einer Art in einem Stand gelten als „Quelle führt die Art neu“ (nur „spätestens hier“). */
export const BURST = { min: 100, factor: 4 };

/** @param {string} a @param {string} b */
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Versionsnummer als Zahlen („43.5.4“ → [43, 5, 4]); unlesbar `undefined`. @param {string} text */
export function versionParts(text) {
  return /^\d{1,3}(\.\d{1,4}){0,4}$/.test(text) ? text.split('.').map(Number) : undefined;
}

/** @param {readonly number[]} a @param {readonly number[]} b */
export function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}

/**
 * Abschnitte in zeitlicher Reihenfolge: jedes grosse Update, danach seine Teil-Updates.
 * @param {readonly { n: number, date: string, parts: readonly { v: string, date: string }[] }[]} majors @returns {Slot[]}
 */
export function slotsOf(majors) {
  /** @type {Slot[]} */
  const slots = [];
  for (const major of majors) {
    slots.push({ key: String(major.n), n: major.n, date: major.date });
    for (const part of major.parts) slots.push({ key: part.v, n: major.n, v: part.v, date: part.date });
  }
  return slots.sort((a, b) => byCode(a.date, b.date) || a.n - b.n || compareVersions(versionParts(a.v ?? `${a.n}`) ?? [], versionParts(b.v ?? `${b.n}`) ?? []));
}

/**
 * Slot einer Spielversion: das grosse Update ihrer ersten Zahl oder sein letztes Teil-Update, das nicht nach ihr kommt.
 * @param {string} version @param {readonly Slot[]} slots @returns {number | undefined}
 */
export function slotOfVersion(version, slots) {
  const parts = versionParts(version);
  if (!parts) return undefined;
  /** @type {number | undefined} */
  let found;
  slots.forEach((slot, index) => {
    if (slot.n !== parts[0]) return;
    if (slot.v === undefined || compareVersions(versionParts(slot.v) ?? [], parts) <= 0) {
      if (found === undefined || slot.v !== undefined) found = index;
    }
  });
  return found;
}

/**
 * Commit-Meldung von public-export-plus mit Spielversion: „43.5.4“ oder „44.0.0-44.1.4.1“. Paketversionen wie „0.6.10“
 * (erste Zahl unter 10) und alle anderen Meldungen `undefined`.
 * @param {string} subject @returns {{ start: string, end: string } | undefined}
 */
export function plusVersion(subject) {
  const match = /^(\d{2,3}(?:\.\d{1,4}){1,4})(?:\s*[-–]\s*(\d{2,3}(?:\.\d{1,4}){1,4}))?$/.exec(subject.trim());
  if (!match) return undefined;
  const start = /** @type {string} */ (match[1]);
  const end = match[2] ?? start;
  const a = versionParts(start);
  const b = versionParts(end);
  if (!a || !b || (a[0] ?? 0) < 10 || compareVersions(a, b) > 0) return undefined;
  return { start, end };
}

/**
 * Stände für WFCD: vor dem Datum jedes Slots ab dem ersten nach `start` (Beginn des Verlaufs) der letzte Commit davor (Ende
 * des vorigen Slots), dazu der neueste Stand (Ende des letzten Slots bis `today`). Slots in der Zukunft zählen nicht.
 * @param {readonly Slot[]} slots @param {string} start @param {string} today
 * @returns {{ before?: string, end: number }[]} `before`: Datum (UTC, 00:00) für „letzter Commit vor“; ohne: neuester Stand.
 */
export function dateSnapshots(slots, start, today) {
  const first = slots.findIndex((slot) => slot.date > start);
  if (first < 1) return [];
  const last = slots.findLastIndex((slot) => slot.date <= today);
  if (last < first) return [];
  /** @type {{ before?: string, end: number }[]} */
  const result = [];
  for (let index = first; index <= last; index++) result.push({ before: /** @type {Slot} */ (slots[index]).date, end: index - 1 });
  result.push({ end: last });
  return result;
}

/**
 * Sammelt die Stände einer Quelle nacheinander: pro Stand die Dateien mit ihren Pfaden (nur Pfade, die zählen).
 * `evidence` gibt danach pro Pfad sein Intervall.
 */
export class SourceHistory {
  /**
   * @param {string} name @param {{ bursts?: boolean }} [options] `bursts: false`: kein Schub-Test (public-export-plus folgt DEs
   *   Export; ein grosses Update bringt dort viel Neues, keine neu geführte Art).
   */
  constructor(name, options = {}) {
    this.name = name;
    this.burstTest = options.bursts ?? true;
    /** @type {Set<string>} */
    this.seen = new Set();
    /** @type {Set<string>} */
    this.files = new Set();
    /** @type {Step[]} */
    this.steps = [];
  }

  /**
   * Ein Stand: Pfade, die vorher in keiner Datei standen, sind neu. Steht ein neuer Pfad nur in Dateien, die die Quelle vorher
   * nie hatte, führt sie ihn nur neu (`coverage`). Der erste Stand gibt nur „spätestens hier“.
   * @param {Interval} interval @param {ReadonlyMap<string, ReadonlySet<string>>} files
   */
  add(interval, files) {
    const first = this.steps.length === 0;
    /** @type {Map<string, boolean>} */
    const fresh = new Map();
    const known = [...files.keys()].filter((file) => this.files.has(file));
    const added = [...files.keys()].filter((file) => !this.files.has(file));
    for (const file of known) for (const path of /** @type {ReadonlySet<string>} */ (files.get(file))) if (!this.seen.has(path)) fresh.set(path, false);
    for (const file of added) for (const path of /** @type {ReadonlySet<string>} */ (files.get(file))) if (!this.seen.has(path) && !fresh.has(path)) fresh.set(path, !first);
    for (const path of fresh.keys()) this.seen.add(path);
    for (const file of files.keys()) this.files.add(file);
    this.steps.push({ lo: interval.lo, hi: interval.hi, first, fresh: [...fresh].map(([path, coverage]) => ({ path, coverage })) });
  }

  /**
   * Intervall pro Pfad. Ein Schub (mehr als `BURST.min` neue Pfade einer Art in einem Stand und mehr als `BURST.factor`-mal
   * der Median dieser Art über alle Stände mit neuen Pfaden) gilt wie eine neue Datei.
   * @param {(path: string) => string} categoryOf
   * @returns {{ intervals: Map<string, Interval>, bursts: { step: number, category: string, count: number }[], counts: Record<string, number>[] }}
   */
  evidence(categoryOf) {
    /** @type {Record<string, number>[]} */
    const counts = this.steps.map((step) => {
      /** @type {Record<string, number>} */
      const byCategory = {};
      if (!step.first) for (const fresh of step.fresh) if (!fresh.coverage) byCategory[categoryOf(fresh.path)] = (byCategory[categoryOf(fresh.path)] ?? 0) + 1;
      return byCategory;
    });
    /** @type {Map<string, number>} */
    const medians = new Map();
    for (const category of new Set(counts.flatMap((entry) => Object.keys(entry)))) {
      const values = counts.map((entry) => entry[category] ?? 0).filter((value) => value > 0).sort((a, b) => a - b);
      medians.set(category, values.length === 0 ? 0 : /** @type {number} */ (values[Math.floor((values.length - 1) / 2)]));
    }
    /** @type {{ step: number, category: string, count: number }[]} */
    const bursts = [];
    counts.forEach((entry, step) => {
      if (this.burstTest) for (const [category, count] of Object.entries(entry)) if (count > BURST.min && count > BURST.factor * (medians.get(category) ?? 0)) bursts.push({ step, category, count });
    });
    const burstSet = new Set(bursts.map((burst) => `${burst.step}\u0000${burst.category}`));
    /** @type {Map<string, Interval>} */
    const intervals = new Map();
    this.steps.forEach((step, index) => {
      for (const fresh of step.fresh) {
        const upperOnly = step.first || fresh.coverage || burstSet.has(`${index}\u0000${categoryOf(fresh.path)}`);
        intervals.set(fresh.path, { lo: upperOnly ? -1 : step.lo, hi: step.hi });
      }
    });
    return { intervals, bursts, counts };
  }
}

/**
 * Obergrenze aller Intervalle eines Pfads: das kleinste `hi`, bei einem Widerspruch das der Quelle mit dem frühesten Stand.
 * @param {readonly Interval[]} intervals @returns {number | undefined}
 */
export function upperBound(intervals) {
  if (intervals.length === 0) return undefined;
  return Math.min(...intervals.map((entry) => entry.hi));
}

/**
 * Ort eines Pfads aus den Intervallen aller Quellen. Schnitt aller Intervalle; ist er leer, gilt das Intervall mit dem
 * frühesten `hi`. Ein Slot, wenn `lo = hi`; dasselbe grosse Update, wenn beide Enden darin liegen (dann ohne Teil-Update);
 * „vor dem Verlauf“ (`older`), wenn es nur „spätestens am Ende von `olderSlot`“ ist; sonst ohne Datum mit Grund.
 * @param {readonly Interval[]} intervals @param {readonly Slot[]} slots @param {number} olderSlot @returns {Placement}
 */
export function place(intervals, slots, olderSlot) {
  if (intervals.length === 0) return { undated: 'unseen' };
  let lo = Math.max(...intervals.map((entry) => entry.lo));
  let hi = Math.min(...intervals.map((entry) => entry.hi));
  let conflict = false;
  if (lo > hi) {
    conflict = true;
    const earliest = [...intervals].sort((a, b) => a.hi - b.hi || b.lo - a.lo)[0];
    lo = /** @type {Interval} */ (earliest).lo;
    hi = /** @type {Interval} */ (earliest).hi;
  }
  if (lo < 0) return hi <= olderSlot ? { older: true } : { undated: conflict ? 'conflict' : 'coverage' };
  const low = /** @type {Slot} */ (slots[lo]);
  const high = /** @type {Slot} */ (slots[hi]);
  if (lo === hi) return { slot: low.key };
  if (low.n === high.n) return { slot: String(low.n) };
  return { undated: 'ambiguous' };
}

/**
 * Slot-Schlüssel eines Wiki-Werts: `parent` von WFCD („23.10“ → „23“, „24.8“ → „24.4“, falls 24.4 ein Teil-Update mit Namen
 * ist) oder ein Tag (`introducedAt` von public-export-plus: der letzte Slot, der an diesem Tag schon da war).
 * @param {{ parent: string } | { day: string }} value @param {readonly Slot[]} slots @returns {string | undefined}
 */
export function wikiSlot(value, slots) {
  if ('parent' in value) {
    const index = slotOfVersion(value.parent, slots);
    return index === undefined ? undefined : /** @type {Slot} */ (slots[index]).key;
  }
  return slots.findLast((slot) => slot.date <= value.day)?.key;
}

/**
 * Wiki-Werte (nur `UPDATES_WIKI=on`). Vor dem Verlauf (`n < firstHistory`) gilt das Wiki, auch gegen einen späteren Ort aus
 * dem Verlauf (die Quelle führte das Item dann erst später; Recherche 1.6). Danach gilt es, wenn es nicht nach der Obergrenze
 * des Verlaufs liegt (`hi`): früher als der Verlauf (WFCD hinkte nach), oder für einen Pfad ohne Datum. Liegt es danach, hatte
 * eine Quelle den Pfad schon vorher, und der Verlauf bleibt. „Vor dem Verlauf“ ohne Wiki-Wert, oder mit einem Wiki-Wert danach,
 * bleibt ohne Datum.
 * @param {Placement} placement @param {string | undefined} wiki Slot-Schlüssel („7“, „23“, „24.4“)
 * @param {{ firstHistory: number, known: ReadonlySet<number>, slots: readonly Slot[], hi?: number }} options
 * @returns {{ placement: Placement, by?: 'before' | 'earlier' | 'part' | 'undated' }} `by`: wie das Wiki den Ort geändert hat.
 */
export function withWiki(placement, wiki, options) {
  const n = wiki === undefined ? undefined : Number(wiki.split('.')[0]);
  if (wiki !== undefined && n !== undefined && n < options.firstHistory) {
    if (!options.known.has(n)) return { placement: 'older' in placement ? { undated: 'older' } : placement };
    return { placement: { slot: String(n) }, ...('slot' in placement ? { by: /** @type {const} */ ('before') } : {}) };
  }
  if ('older' in placement) return { placement: { undated: wiki === undefined ? 'older' : 'conflict' } };
  if (wiki === undefined || options.hi === undefined) return { placement };
  const index = options.slots.findIndex((slot) => slot.key === wiki);
  if (index < 0 || index > options.hi) return { placement };
  if (!('slot' in placement)) return { placement: { slot: wiki }, by: 'undated' };
  if (placement.slot === wiki) return { placement };
  // Früher als der Verlauf; oder im selben Update, wo der Verlauf das Teil-Update offen liess.
  const placed = options.slots.findIndex((slot) => slot.key === placement.slot);
  return { placement: { slot: wiki }, by: index < placed ? 'earlier' : 'part' };
}
