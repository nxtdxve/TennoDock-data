// @ts-check
// Baut die Namen der Sortie-Bosse und -Modifier für TennoDock (#333) im öffentlichen Daten-Repo: `sorties/v1/names.json`,
// Englisch und, wo es anders lautet, Deutsch. Läuft in der GitHub Action (Workflow `sorties.yml`), von Hand mit:
//
//   node sorties-file/build.mjs   Quelldateien holen, Datei schreiben, wenn sich etwas geändert hat
//
// Im TennoDock-Repo liegt das Daten-Repo 1:1 unter `tools/tennodock-data/`; dort aufrufen.
//
// Quellen: WFCD `warframe-worldstate-data` (MIT), `data/sortieData.json` und `data/de/sortieData.json`, je wenige KB. Zwei
// Abrufe pro Lauf. Keine Abhängigkeiten ausser Node (ab 20).
// Doku: docs/pakete/333-today.md im App-Repo.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildNames, isRecord, previousNames, readSource } from './lib/sortie-names.mjs';

const WFCD = 'https://raw.githubusercontent.com/WFCD/warframe-worldstate-data/master/data';
export const EN_URL = `${WFCD}/sortieData.json`;
export const DE_URL = `${WFCD}/de/sortieData.json`;
export const SOURCE = 'github.com/WFCD/warframe-worldstate-data';
export const LICENSE = 'MIT';
export const FILE = 'v1/names.json';
const FORMAT = 'tennodock-sortie-names';
const VERSION = 1;
const USER_AGENT = 'TennoDock-data/1 (+https://github.com/nxtdxve/TennoDock-data; sortie names)';
/** Plausibel ist ein Stand mit mindestens so vielen Bosses (die Quelle führt rund 20). */
const MIN_BOSSES = 15;
/** Plausibel ist ein Stand mit mindestens so vielen Modifiern (die Quelle führt rund 30). */
const MIN_MODIFIERS = 20;
/** So oft fragt der Lauf eine Adresse höchstens ab, wenn die Quelle gerade nicht antwortet. */
const ATTEMPTS = 3;

/**
 * @typedef {import('./lib/sortie-names.mjs').BossName} BossName
 * @typedef {import('./lib/sortie-names.mjs').ModifierName} ModifierName
 * @typedef {{ status: number, text: string }} Response
 * @typedef {(url: string) => Promise<Response>} FetchText Wirft, wenn keine Antwort kommt.
 * @typedef {{ read(path: string): Promise<string | undefined>, write(path: string, text: string): Promise<void> }} Files
 *   Dateien relativ zum Datenordner (`sorties/`).
 * @typedef {{ format: string, v: number, asOf: string, generatedAt: string, source: string, license: string, bosses: Record<string, BossName>, modifiers: Record<string, ModifierName> }} NamesFile
 * @typedef {{ fetchText: FetchText, files: Files, now: number, log(text: string): void, sleep?: (ms: number) => Promise<void>, minBosses?: number, minModifiers?: number }} RunDeps
 *   `sleep`: Pause vor einem neuen Versuch (Tests ohne Wartezeit). `minBosses`, `minModifiers`: Untergrenzen der Prüfung
 *   (Tests mit kleinen Beispielen).
 * @typedef {{ written: boolean, asOf: string, bosses: number, modifiers: number }} RunResult
 */

/** @param {string} text */
function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Antwort von einer Adresse. Kommt keine oder ist die Quelle gerade überlastet (429, 5xx), bis zu dreimal, mit 10 s und 20 s
 * Pause. Andere Antworten, z. B. 404, gelten sofort: Ein neuer Versuch ändert daran nichts.
 * @param {RunDeps} deps @param {string} url @returns {Promise<Response>}
 */
async function fetchPatiently(deps, url) {
  const sleep = deps.sleep ?? ((/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms)));
  for (let attempt = 1; ; attempt++) {
    let reason;
    try {
      const response = await deps.fetchText(url);
      if (attempt === ATTEMPTS || (response.status !== 429 && response.status < 500)) return response;
      reason = `HTTP ${response.status}`;
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      reason = error instanceof Error ? error.message : String(error);
    }
    const ms = 10_000 * attempt;
    deps.log(`${reason} for ${url}; trying again in ${ms / 1000} s`);
    await sleep(ms);
  }
}

/**
 * JSON von einer Adresse; wirft bei einem Fehler.
 * @param {RunDeps} deps @param {string} url @returns {Promise<unknown>}
 */
async function fetchJson(deps, url) {
  const response = await fetchPatiently(deps, url);
  if (response.status !== 200) throw new Error(`HTTP ${response.status} for ${url}`);
  const json = parse(response.text);
  if (json === undefined) throw new Error(`Not JSON: ${url}`);
  return json;
}

/** Inhalt ohne Zeit des Laufs und ohne Stand, zum Vergleich. @param {NamesFile} file */
const content = ({ generatedAt: _generatedAt, asOf: _asOf, ...rest }) => JSON.stringify(rest);

/**
 * Bisherige Datei, wenn sie lesbar ist.
 * @param {string | undefined} text @returns {NamesFile | undefined}
 */
export function readNamesFile(text) {
  const value = text === undefined ? undefined : parse(text);
  if (!isRecord(value) || value['format'] !== FORMAT || value['v'] !== VERSION) return undefined;
  return /** @type {NamesFile} */ ({ ...value, ...previousNames(value) });
}

/**
 * Datei aus den Tabellen; `asOf` ist der Tag des Laufs, an dem sich etwas geändert hat.
 * @param {{ bosses: Record<string, BossName>, modifiers: Record<string, ModifierName> }} names @param {number} now @returns {NamesFile}
 */
export function buildFile({ bosses, modifiers }, now) {
  const iso = new Date(now).toISOString();
  return { format: FORMAT, v: VERSION, asOf: iso.slice(0, 10), generatedAt: iso.replace(/\.\d{3}Z$/, 'Z'), source: SOURCE, license: LICENSE, bosses, modifiers };
}

/** @param {RunDeps} deps @returns {Promise<RunResult>} */
export async function run(deps) {
  const { files, log } = deps;
  const en = readSource(await fetchJson(deps, EN_URL));
  const bossCount = Object.keys(en.bosses).length;
  const modifierCount = Object.keys(en.modifiers).length;
  if (bossCount < (deps.minBosses ?? MIN_BOSSES) || modifierCount < (deps.minModifiers ?? MIN_MODIFIERS)) {
    throw new Error(`Only ${bossCount} bosses and ${modifierCount} modifiers in English; check the form of ${EN_URL}`);
  }
  // Deutsch ist eine Ergänzung: Ohne die Datei bleibt das bisherige Deutsch, sonst gilt Englisch.
  let de;
  try {
    de = readSource(await fetchJson(deps, DE_URL));
  } catch (error) {
    log(`German file not read (${error instanceof Error ? error.message : String(error)}); continuing with English only`);
  }
  const previous = readNamesFile(await files.read(FILE));
  const built = buildNames({ en, de, previous: previous ? { bosses: previous.bosses, modifiers: previous.modifiers } : undefined });
  for (const entry of built.unknownFactions) log(`Unknown faction, left out: ${entry}`);
  const file = buildFile(built, deps.now);
  const bosses = Object.keys(file.bosses).length;
  const modifiers = Object.keys(file.modifiers).length;
  // Ohne Änderung bleibt die Datei, wie sie ist (kein Commit, kein neuer ETag, kein neuer Download in der App).
  if (previous && content(previous) === content(file)) {
    log(`Sortie names up to date (${bosses} bosses, ${modifiers} modifiers, as of ${previous.asOf})`);
    return { written: false, asOf: previous.asOf, bosses, modifiers };
  }
  await files.write(FILE, `${JSON.stringify(file)}\n`);
  log(`Written: ${FILE} (${bosses} bosses, ${modifiers} modifiers)`);
  return { written: true, asOf: file.asOf, bosses, modifiers };
}

/**
 * Ausgaben des Schritts für `GITHUB_OUTPUT` (Commit-Meldung), streng geprüft; der Workflow übergibt sie nur über `env:`.
 * @param {RunResult} result @returns {string}
 */
export function outputLines(result) {
  const { asOf, bosses, modifiers } = result;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isSafeInteger(bosses) || bosses < 0 || !Number.isSafeInteger(modifiers) || modifiers < 0) {
    throw new Error('Unexpected values for the step outputs');
  }
  return `asOf=${asOf}\nbosses=${bosses}\nmodifiers=${modifiers}\n`;
}

/** Dateien im Ordner `root`. @param {string} root @returns {Files} */
export function folderFiles(root) {
  return {
    read: (path) => readFile(join(root, path), 'utf8').catch(() => undefined),
    async write(path, text) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    },
  };
}

/** Abruf mit eigener Kennung und Frist. @type {FetchText} */
export async function fetchWithAgent(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(60 * 1000) });
  return { status: response.status, text: await response.text() };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const output = process.env['GITHUB_OUTPUT'];
  try {
    const result = await run({ fetchText: fetchWithAgent, files: folderFiles(process.env['DATA_DIR'] ?? 'sorties'), now: Date.now(), log: (text) => console.log(text) });
    if (output) await writeFile(output, outputLines(result), { flag: 'a' });
  } catch (error) {
    console.log(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
