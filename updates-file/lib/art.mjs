// @ts-check
// Bilder der grossen Updates für die Timeline (#349, Recherche 2.4): DEs Bild von den Patch Notes, einmal geladen und als WebP
// in zwei Breiten gespiegelt (`art/<n>-<hash8>-640.webp` für Karten, `-1280.webp` für das Kopfbild). `hash8` sind die ersten
// 8 Hex-Zeichen des SHA-256 der Originaldatei: Ein neuer Name heisst neuer Inhalt, die App cacht die Bilder dauerhaft.
// `art/sources.json` merkt sich Adresse → Hash, damit kein Bild zweimal kommt (die App lädt die Datei nie). Reine Funktionen.

import { createHash } from 'node:crypto';

export const WIDTHS = /** @type {const} */ ({ card: 640, hero: 1280 });
/** Qualität für `cwebp -q`. */
export const QUALITY = 75;
/** Grösster Download pro Bild (die grössten Originale haben rund 5 MB). */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
/** Dateien, die das Skript unter `art/` schreibt; nur solche räumt es auf. */
export const ART_FILE = /^(\d{1,3})-([0-9a-f]{8})-(640|1280)\.webp$/;

/** @param {Uint8Array} bytes */
export const hash8 = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

/** Pfad relativ zu `updates/v1/`. @param {number} n @param {string} hash @param {number} width */
export const artPath = (n, hash, width) => `art/${n}-${hash}-${width}.webp`;

/** @param {number} n @param {string} hash @returns {{ card: string, hero: string }} */
export const artOf = (n, hash) => ({ card: artPath(n, hash, WIDTHS.card), hero: artPath(n, hash, WIDTHS.hero) });

/**
 * Breite und Höhe aus dem Kopf einer PNG-, JPEG-, GIF- oder WebP-Datei; unbekannt `undefined`.
 * @param {Uint8Array} bytes @returns {{ width: number, height: number } | undefined}
 */
export function imageSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (/** @type {number} */ start, /** @type {number} */ length) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (bytes.length >= 24 && ascii(1, 3) === 'PNG' && ascii(12, 4) === 'IHDR') return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length >= 10 && ascii(0, 3) === 'GIF') return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const chunk = ascii(12, 4);
    if (chunk === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: 1 + (view.getUint16(24, true) | (view.getUint8(26) << 16)), height: 1 + (view.getUint16(27, true) | (view.getUint8(29) << 16)) };
    return undefined;
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return undefined;
      const marker = /** @type {number} */ (bytes[offset + 1]);
      if (marker === 0xff) {
        offset++;
        continue;
      }
      const length = view.getUint16(offset + 2);
      // SOF0–SOF15 ohne DHT (C4), JPG (C8) und DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) };
      if (length < 2) return undefined;
      offset += 2 + length;
    }
  }
  return undefined;
}

/**
 * Zielbreite: nie grösser als das Original (Update 8–14 haben 840 px), unbekannt die volle Breite.
 * @param {number} width @param {number | undefined} original
 */
export const targetWidth = (width, original) => (original !== undefined && original > 0 && original < width ? original : width);

/**
 * Gespeicherte Zuordnung Adresse → Hash (`art/sources.json`).
 * @param {unknown} value @returns {Record<string, string>}
 */
export function readArtSources(value) {
  /** @type {Record<string, string>} */
  const result = {};
  const images = typeof value === 'object' && value !== null ? /** @type {Record<string, unknown>} */ (value)['images'] : undefined;
  if (typeof images !== 'object' || images === null) return result;
  for (const [url, hash] of Object.entries(images)) if (typeof hash === 'string' && /^[0-9a-f]{8}$/.test(hash)) result[url] = hash;
  return result;
}

/**
 * Was pro Update zu tun ist: vorhandene Bilder behalten, sonst laden. `exists` prüft eine Datei unter `updates/v1/`.
 * @param {readonly { n: number, image?: string }[]} majors @param {Readonly<Record<string, string>>} sources
 * @param {(path: string) => boolean} exists
 * @returns {{ keep: Map<number, string>, load: { n: number, url: string }[] }} `keep`: Update → Hash.
 */
export function planArt(majors, sources, exists) {
  /** @type {Map<number, string>} */
  const keep = new Map();
  /** @type {{ n: number, url: string }[]} */
  const load = [];
  for (const major of majors) {
    if (!major.image) continue;
    const hash = sources[major.image];
    const art = hash ? artOf(major.n, hash) : undefined;
    if (art && exists(art.card) && exists(art.hero)) keep.set(major.n, /** @type {string} */ (hash));
    else load.push({ n: major.n, url: major.image });
  }
  return { keep, load };
}

/**
 * Bilder unter `art/`, die kein Update mehr nennt (nur Dateien im Muster des Skripts).
 * @param {readonly string[]} files Dateinamen in `art/` @param {ReadonlyMap<number, string>} used Update → Hash
 */
export function staleArt(files, used) {
  return files.filter((file) => {
    const match = ART_FILE.exec(file);
    return match !== null && used.get(Number(match[1])) !== match[2];
  });
}
