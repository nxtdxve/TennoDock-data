// @ts-check
// #349: Bilder der Updates. Kleine, von Hand gebaute Dateiköpfe statt echter Bilder.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { artOf, hash8, imageSize, planArt, readArtSources, staleArt, targetWidth } from '../lib/art.mjs';

/** PNG-Kopf mit Breite und Höhe. @param {number} width @param {number} height */
function png(width, height) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

/** JPEG mit APP0 und SOF0. @param {number} width @param {number} height */
function jpeg(width, height) {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3, ...new Array(9).fill(0)];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9]);
}

describe('Bilder der Updates (#349)', () => {
  it('Hash und Dateinamen', () => {
    const hash = hash8(new TextEncoder().encode('Beispielbild'));
    assert.match(hash, /^[0-9a-f]{8}$/);
    assert.deepEqual(artOf(45, '1a2b3c4d'), { card: 'art/45-1a2b3c4d-640.webp', hero: 'art/45-1a2b3c4d-1280.webp' });
  });

  it('Grösse aus dem Kopf von PNG, JPEG, GIF und WebP', () => {
    assert.deepEqual(imageSize(png(1920, 1080)), { width: 1920, height: 1080 });
    assert.deepEqual(imageSize(jpeg(840, 400)), { width: 840, height: 400 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x80, 0x02, 0x90, 0x01]);
    assert.deepEqual(imageSize(gif), { width: 640, height: 400 });
    const webp = new Uint8Array(30);
    webp.set([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8X')]);
    webp.set([0x7f, 0x02, 0x00, 0x67, 0x01, 0x00], 24);
    assert.deepEqual(imageSize(webp), { width: 640, height: 360 });
    assert.equal(imageSize(new Uint8Array([1, 2, 3])), undefined);
  });

  it('nie grösser als das Original', () => {
    assert.equal(targetWidth(1280, 840), 840);
    assert.equal(targetWidth(640, 840), 640);
    assert.equal(targetWidth(1280, undefined), 1280);
  });

  it('vorhandene Bilder bleiben, fehlende werden geladen, alte fallen weg', () => {
    const url = 'https://www-static.warframe.com/uploads/tau.png';
    const sources = readArtSources({ images: { [url]: '1a2b3c4d', 'https://www-static.warframe.com/uploads/x.png': 'kaputt' } });
    assert.deepEqual(sources, { [url]: '1a2b3c4d' });
    const have = new Set(['art/45-1a2b3c4d-640.webp', 'art/45-1a2b3c4d-1280.webp', 'art/44-0badc0de-640.webp']);
    const plan = planArt(
      [{ n: 45, image: url }, { n: 44, image: 'https://www-static.warframe.com/uploads/narin.png' }, { n: 7 }],
      { ...sources, 'https://www-static.warframe.com/uploads/narin.png': '0badc0de' },
      (path) => have.has(path),
    );
    assert.deepEqual([...plan.keep], [[45, '1a2b3c4d']]);
    assert.deepEqual(plan.load, [{ n: 44, url: 'https://www-static.warframe.com/uploads/narin.png' }]);
    assert.deepEqual(staleArt(['45-1a2b3c4d-640.webp', '45-1a2b3c4d-1280.webp', '45-00000000-640.webp', '44-0badc0de-640.webp', 'sources.json'], plan.keep), ['45-00000000-640.webp', '44-0badc0de-640.webp']);
  });
});
