// @ts-check
// Pfade, die eine Liste der Timeline (#349) zeigt, aus den Teilen des DE-Exports in diesem Repo (`public-export/v1/`, alle
// 30 min von `public-export.yml` erneuert; kein eigener Abruf). Reine Funktionen.
//
// Mit dabei: alles Meisterbare (Warframes, Archwings, Necramechs, alle Waffen samt Arch-Guns, Arch-Melee, Amps, modularen
// Teilen und Railjack-Waffen, Begleiter), Mods, Arcanes, Quests (`ExportKeys`), Kosmetik (`ExportCustoms`, `ExportFlavour`:
// Glyphen, Emotes, Paletten …), Dekorationen, Captura-Szenen und Incarnon-Adapter aus `ExportResources`. Nicht: Fähigkeiten,
// übrige Ressourcen, Relikte, Bauteile, Riven, Mod-Sets und Namen mit `[Ph]`. Im Zweifel mit: Die App verwirft, was ihr
// eigener Katalog nicht kennt (Format #349).

/** Teile des Manifests, die gelesen werden. */
export const PARTS = /** @type {const} */ ({
  warframes: 'catalog/warframes',
  upgrades: 'catalog/upgrades',
  namesWarframes: 'names/en/ExportWarframes',
  namesWeapons: 'names/en/ExportWeapons',
  namesSentinels: 'names/en/ExportSentinels',
  namesUpgrades: 'names/en/ExportUpgrades',
  namesRelicArcane: 'names/en/ExportRelicArcane',
  namesKeys: 'names/en/ExportKeys',
  namesCustoms: 'names/en/ExportCustoms',
  namesFlavour: 'names/en/ExportFlavour',
  namesResources: 'names/en/ExportResources',
});
/** So viele Pfade liefert der Export mindestens (Dezember 2026: rund 12'500); sonst ist er unvollständig. */
export const MINIMUM_PATHS = 5000;
const WARFRAME_CATEGORIES = /** @type {Record<string, string>} */ ({ Suits: 'warframe', SpaceSuits: 'archwing', MechSuits: 'necramech', SpecialItems: 'warframe' });

/**
 * @typedef {{ cat: string, name: string }} Entry
 * @typedef {Map<string, Entry>} Catalog Pfad mit `/Lotus/` → Art und englischer Name.
 */

/** @param {unknown} value @returns {Record<string, unknown>} */
const record = (value) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {});

/** Platzhalter, der noch nicht zählt (Recherche 1.6). @param {string} name */
export const isPlaceholder = (name) => /\[ph\]/i.test(name) || name.trim() === '';

/** Art eines Pfads aus `ExportResources`, oder `undefined`, wenn er nicht zählt. @param {string} path */
export function resourceCategory(path) {
  if (path.includes('/ShipDecos/')) return 'decoration';
  if (path.includes('/IncarnonAdapters/')) return 'incarnon';
  if (path.includes('/PhotoboothTile')) return 'captura';
  return undefined;
}

/**
 * Katalog aus den Teilen (Schlüssel wie im Manifest, Wert das gelesene JSON).
 * @param {Partial<Record<(typeof PARTS)[keyof typeof PARTS], unknown>>} parts @returns {Catalog}
 */
export function catalogOf(parts) {
  /** @type {Catalog} */
  const catalog = new Map();
  const names = (/** @type {keyof typeof PARTS} */ key) => /** @type {Record<string, unknown>} */ (record(record(parts[PARTS[key]])['names']));
  /** @param {string} cat @param {Record<string, unknown>} entries @param {(path: string) => string | undefined} [kind] */
  const add = (cat, entries, kind = () => cat) => {
    for (const [path, name] of Object.entries(entries)) {
      if (typeof name !== 'string' || isPlaceholder(name) || !path.startsWith('/Lotus/')) continue;
      const found = kind(path);
      if (found) catalog.set(path, { cat: found, name: name.trim() });
    }
  };
  const warframes = record(record(parts[PARTS.warframes])['items']);
  add('warframe', names('namesWarframes'), (path) => WARFRAME_CATEGORIES[String(record(warframes[path])['category'])]);
  add('weapon', names('namesWeapons'));
  add('companion', names('namesSentinels'));
  const upgrades = record(parts[PARTS.upgrades]);
  const sets = record(upgrades['modSets']);
  add('mod', names('namesUpgrades'), (path) => (path.includes('/Randomized/') || Object.hasOwn(sets, path) ? undefined : 'mod'));
  add('arcane', names('namesRelicArcane'), (path) => (path.includes('/Projections/') ? undefined : 'arcane'));
  add('quest', names('namesKeys'));
  add('cosmetic', names('namesCustoms'));
  add('flavour', names('namesFlavour'));
  add('decoration', names('namesResources'), resourceCategory);
  return catalog;
}

/** Prime-Variante (für die Wahl der Leit-Items kommt das Original zuerst). @param {string} name */
const isPrime = (name) => /\bPrime\b/.test(name);

/**
 * Leit-Items eines Updates (höchstens 3, ohne `/Lotus/`): zuerst ein Warframe, dann eine Waffe, dann ein Begleiter, dann
 * auffüllen in derselben Reihenfolge. Innerhalb einer Art das Original vor Prime, sonst in der Reihenfolge der Pfade.
 * @param {readonly string[]} paths Pfade mit `/Lotus/`, zuerst die des grossen Updates, dann die der Teil-Updates.
 * @param {Catalog} catalog @returns {string[]}
 */
export function leadOf(paths, catalog) {
  const order = ['warframe', 'weapon', 'companion'];
  /** @type {string[][]} */
  const groups = order.map((cat) =>
    paths
      .map((path, index) => ({ path, index, entry: catalog.get(path) }))
      .filter((item) => item.entry?.cat === cat)
      .sort((a, b) => Number(isPrime(/** @type {Entry} */ (a.entry).name)) - Number(isPrime(/** @type {Entry} */ (b.entry).name)) || a.index - b.index)
      .map((item) => item.path),
  );
  /** @type {string[]} */
  const lead = [];
  for (const group of groups) if (group[0] !== undefined) lead.push(group[0]);
  for (const group of groups) for (const path of group.slice(1)) if (lead.length < 3 && !lead.includes(path)) lead.push(path);
  return lead.slice(0, 3).map((path) => path.slice('/Lotus/'.length));
}
