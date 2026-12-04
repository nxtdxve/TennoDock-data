// @ts-check
// Namen der Sortie-Bosse und -Modifier für TennoDock (#333): reine Funktionen ohne Netz. Die Quelle ist `sortieData.json`
// aus WFCD `warframe-worldstate-data` (MIT), Englisch (`data/`) und Deutsch (`data/de/`): `bosses` als
// `{ <Schlüssel>: { name, faction } }` und `modifierTypes` als `{ <Schlüssel>: <Name> }`. Die Schlüssel sind die des
// worldState (`Sorties[].Boss`, `Variants[].modifierType`). Beschreibungen, Endzustände und `modifiers` bleiben weg.

/** Höchstens so lang darf ein Name sein; längere Texte sind Beschreibungen, keine Namen. */
export const MAX_NAME = 80;
export const BOSS_PREFIX = 'SORTIE_BOSS_';
export const MODIFIER_PREFIX = 'SORTIE_MODIFIER_';

/** Fraktion der Quelle (englisch und deutsch) → Fraktionsschlüssel des worldState. */
const FACTIONS = new Map([
  ['corpus', 'FC_CORPUS'],
  ['grineer', 'FC_GRINEER'],
  ['infestation', 'FC_INFESTATION'],
  ['infested', 'FC_INFESTATION'],
  ['corrupted', 'FC_OROKIN'],
  ['orokin', 'FC_OROKIN'],
  ['narmer', 'FC_NARMER'],
]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Name aus einem Text: ohne Steuerzeichen, getrimmt, höchstens `MAX_NAME` Zeichen. Sonst `undefined`.
 * @param {unknown} raw @returns {string | undefined}
 */
export function nameOf(raw) {
  if (typeof raw !== 'string') return undefined;
  // Steuerzeichen werden Leerzeichen (ohne Regex mit Steuerzeichen).
  const plain = [...raw].map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? ' ' : char)).join('');
  const text = plain.replace(/\s+/g, ' ').trim();
  return text && text.length <= MAX_NAME ? text : undefined;
}

/**
 * Fraktionsschlüssel (`FC_…`) zu einer Fraktion der Quelle; `undefined`, wenn sie unbekannt ist.
 * @param {unknown} faction @returns {string | undefined}
 */
export function factionKey(faction) {
  return typeof faction === 'string' ? FACTIONS.get(faction.trim().toLowerCase()) : undefined;
}

/**
 * @typedef {{ en: string, de?: string, faction?: string }} BossName
 * @typedef {{ en: string, de?: string }} ModifierName
 * @typedef {{ bosses: Record<string, string>, factions: Record<string, unknown>, modifiers: Record<string, string> }} Source
 *   Namen der Quelle je Schlüssel; `factions` roh, damit unbekannte im Log landen.
 */

/**
 * Bosses und Modifier einer `sortieData.json`; Einträge mit fremdem Schlüssel oder ohne brauchbaren Namen fallen weg.
 * @param {unknown} json @returns {Source}
 */
export function readSource(json) {
  /** @type {Source} */
  const source = { bosses: {}, factions: {}, modifiers: {} };
  if (!isRecord(json)) return source;
  for (const [key, entry] of Object.entries(isRecord(json['bosses']) ? json['bosses'] : {})) {
    const name = isRecord(entry) ? nameOf(entry['name']) : undefined;
    if (!key.startsWith(BOSS_PREFIX) || !name || !isRecord(entry)) continue;
    source.bosses[key] = name;
    source.factions[key] = entry['faction'];
  }
  for (const [key, entry] of Object.entries(isRecord(json['modifierTypes']) ? json['modifierTypes'] : {})) {
    const name = nameOf(entry);
    if (key.startsWith(MODIFIER_PREFIX) && name) source.modifiers[key] = name;
  }
  return source;
}

/**
 * Deutsch nur, wenn es anders lautet: Manche Namen bleiben auch im deutschen Spiel englisch.
 * @param {string} en @param {string | undefined} de
 */
const withGerman = (en, de) => (de && de !== en ? { en, de } : { en });

/**
 * Tabellen der Namen. Ein Eintrag, den die Quelle nicht mehr führt, bleibt; ein geänderter wird übernommen. Fehlt die
 * deutsche Quelle (`de` ist `undefined`), bleibt das bisherige Deutsch. Fraktionen, die nicht abgebildet sind, kommen in
 * `unknownFactions` (Schlüssel und Wert) und fehlen im Eintrag.
 * @param {{ en: Source, de?: Source, previous?: { bosses: Record<string, BossName>, modifiers: Record<string, ModifierName> } }} input
 * @returns {{ bosses: Record<string, BossName>, modifiers: Record<string, ModifierName>, unknownFactions: string[] }}
 */
export function buildNames({ en, de, previous = { bosses: {}, modifiers: {} } }) {
  /** @type {Record<string, BossName>} */
  const bosses = {};
  /** @type {Record<string, ModifierName>} */
  const modifiers = {};
  /** @type {string[]} */
  const unknownFactions = [];
  for (const key of [...new Set([...Object.keys(previous.bosses), ...Object.keys(en.bosses)])].sort()) {
    const english = en.bosses[key] ?? previous.bosses[key]?.en;
    if (!english) continue;
    const german = de ? de.bosses[key] ?? previous.bosses[key]?.de : previous.bosses[key]?.de;
    const raw = en.factions[key];
    const faction = key in en.bosses ? factionKey(raw) : previous.bosses[key]?.faction;
    if (key in en.bosses && !faction) unknownFactions.push(`${key}: ${typeof raw === 'string' ? raw : String(raw)}`);
    bosses[key] = { ...withGerman(english, german), ...(faction ? { faction } : {}) };
  }
  for (const key of [...new Set([...Object.keys(previous.modifiers), ...Object.keys(en.modifiers)])].sort()) {
    const english = en.modifiers[key] ?? previous.modifiers[key]?.en;
    if (!english) continue;
    const german = de ? de.modifiers[key] ?? previous.modifiers[key]?.de : previous.modifiers[key]?.de;
    modifiers[key] = withGerman(english, german);
  }
  return { bosses, modifiers, unknownFactions };
}

/**
 * Bisherige Tabellen aus der Datei, nur gültige Einträge.
 * @param {unknown} file @returns {{ bosses: Record<string, BossName>, modifiers: Record<string, ModifierName> }}
 */
export function previousNames(file) {
  /** @type {Record<string, BossName>} */
  const bosses = {};
  /** @type {Record<string, ModifierName>} */
  const modifiers = {};
  for (const [key, entry] of Object.entries(isRecord(file) && isRecord(file['bosses']) ? file['bosses'] : {})) {
    const en = isRecord(entry) ? nameOf(entry['en']) : undefined;
    const de = isRecord(entry) ? nameOf(entry['de']) : undefined;
    const faction = isRecord(entry) && typeof entry['faction'] === 'string' && entry['faction'].startsWith('FC_') ? entry['faction'] : undefined;
    if (en && key.startsWith(BOSS_PREFIX)) bosses[key] = { ...withGerman(en, de), ...(faction ? { faction } : {}) };
  }
  for (const [key, entry] of Object.entries(isRecord(file) && isRecord(file['modifiers']) ? file['modifiers'] : {})) {
    const en = isRecord(entry) ? nameOf(entry['en']) : undefined;
    const de = isRecord(entry) ? nameOf(entry['de']) : undefined;
    if (en && key.startsWith(MODIFIER_PREFIX)) modifiers[key] = withGerman(en, de);
  }
  return { bosses, modifiers };
}
