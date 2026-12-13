// @ts-check
// #349: Liste der grossen Updates aus DEs Patch Notes und der Datei von Hand. Karten nach dem Muster der JSON-Schnittstelle
// (gekürzt, nur die Felder, die das Skript liest); Bildadressen erfunden.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isAllowedImage, majorsOf, mergeEntries, noteKey, outputMajors, parseDate, parsePage, readManual, readNotes, titleName, wikiMajor, wikiUpdates } from '../lib/notes.mjs';

const UPLOADS = 'https://www-static.warframe.com/uploads/';

/** @param {string} title @param {string} link @param {string} date @param {string} tag @param {string | null} [image] */
const card = (title, link, date, tag, image = null) => ({ version: 0, main: { title, page_link: link, release_date: date, hubsite_url: null, platform: 'pc', image, tag }, notes: [] });

describe('Patch Notes lesen (#349)', () => {
  it('Datum wie auf DEs Karten', () => {
    assert.equal(parseDate('Dec 9, 2026'), '2026-12-09');
    assert.equal(parseDate('Sep 23, 2026'), '2026-09-23');
    assert.equal(parseDate(''), undefined);
    assert.equal(parseDate('Feb 30, 2026'), undefined);
    assert.equal(parseDate(null), undefined);
  });

  it('Bilder nur von www-static.warframe.com/uploads/', () => {
    assert.ok(isAllowedImage(`${UPLOADS}0123456789abcdef0123456789abcdef.png`));
    assert.ok(isAllowedImage(`${UPLOADS}buildnotes-29-0.jpg`));
    assert.equal(isAllowedImage('http://www-static.warframe.com/uploads/a.png'), false);
    assert.equal(isAllowedImage('https://example.com/uploads/a.png'), false);
    assert.equal(isAllowedImage('https://www-static.warframe.com.example.com/uploads/a.png'), false);
    assert.equal(isAllowedImage('https://www-static.warframe.com/images/a.png'), false);
    assert.equal(isAllowedImage(`${UPLOADS}a.png?x=1`), false);
    assert.equal(isAllowedImage(`${UPLOADS}../a.png`), false);
    assert.equal(isAllowedImage(`${UPLOADS}a.svg`), false);
    assert.equal(isAllowedImage('https://user@www-static.warframe.com/uploads/a.png'), false);
  });

  it('Schlüssel aus dem Link', () => {
    assert.equal(noteKey('/patch-notes/pc/45-0-0'), '45-0-0');
    assert.equal(noteKey('/patch-notes/pc/38-05-0'), '38-5-0');
    assert.equal(noteKey('https://example.com/patch-notes/pc/45-0-0'), undefined);
    assert.equal(noteKey('/patch-notes/pc/45-0-0/x'), undefined);
  });

  it('eine Seite: nur grosse Updates und Teil-Updates, fremde Bilder fallen weg', () => {
    const page = parsePage({
      groupedNotes: [
        card('Update 45: Tau', '/patch-notes/pc/45-0-0', 'Dec 9, 2026', 'mainUpdate', `${UPLOADS}tau.png`),
        card('Update 44.1.0: Iceblade of Narin: The Icebind', '/patch-notes/pc/44-1-0', 'Oct 7, 2026', 'update', 'https://example.com/x.png'),
        card('Tau: Hotfix 45.0.2', '/patch-notes/pc/45-0-2', 'Dec 11, 2026', 'hotfix'),
        card('Update 39.1: Caliban Prime', '/patch-notes/pc/39-1-0', '', 'update'),
        card('Warframe: Archwing', '', 'Oct 24, 2014', 'mainUpdate'),
        { main: 'kaputt' },
      ],
      hasMore: true,
    }, { 'Warframe: Archwing': 15 });
    assert.ok(page);
    assert.equal(page.hasMore, true);
    assert.equal(page.rejected, 1);
    assert.deepEqual(page.entries, {
      '45-0-0': { tag: 'mainUpdate', title: 'Update 45: Tau', date: '2026-12-09', image: `${UPLOADS}tau.png` },
      '44-1-0': { tag: 'update', title: 'Update 44.1.0: Iceblade of Narin: The Icebind', date: '2026-10-07' },
      '39-1-0': { tag: 'update', title: 'Update 39.1: Caliban Prime' },
      '15-0-0': { tag: 'mainUpdate', title: 'Warframe: Archwing', date: '2014-10-24' },
    });
    assert.equal(parsePage({ groupedNotes: [] }), undefined);
    assert.equal(parsePage('<html>'), undefined);
  });

  it('Name aus den uneinheitlichen Titeln', () => {
    assert.equal(titleName('Update 45: Tau', 45), 'Tau');
    assert.equal(titleName('Update 38: Warframe: 1999', 38), 'Warframe: 1999');
    assert.equal(titleName('Update 43: Jade Shadows: Constellations', 43), 'Jade Shadows: Constellations');
    assert.equal(titleName('Veilbreaker: Update 32', 32), 'Veilbreaker');
    assert.equal(titleName('Fortuna: Update 24.0', 24), 'Fortuna');
    assert.equal(titleName('(PC) Update 33: The Duviri Paradox', 33), 'The Duviri Paradox');
    assert.equal(titleName('Warframe Update 22: Plains of Eidolon', 22), 'Plains of Eidolon');
    assert.equal(titleName('Update 6 - "New Stompin’ Grounds"', 6), 'New Stompin’ Grounds');
    assert.equal(titleName('Update #5 is here!', 5), '');
    assert.equal(titleName('Warframe: Sanctuary', 16), 'Warframe: Sanctuary');
  });
});

describe('Datei von Hand (#349)', () => {
  it('liest Namen, Teil-Updates, Syndikate und Leit-Items', () => {
    const manual = readManual({
      titles: { 'Warframe: Archwing': 15 },
      updates: { '15': { name: 'Archwing', syndicates: ['RedVeilSyndicate'] }, '44': { parts: [{ v: '44.1', name: 'The Icebind' }], lead: ['Powersuits/Example/Example'] } },
    });
    assert.deepEqual(manual.titles, { 'Warframe: Archwing': 15 });
    assert.deepEqual(manual.updates['44'], { parts: [{ v: '44.1', name: 'The Icebind' }], lead: ['Powersuits/Example/Example'] });
  });

  it('Tippfehler fallen auf', () => {
    assert.throws(() => readManual({ updates: { '44': { parts: [{ v: '43.5', name: 'Falsches Update' }] } } }), /parts\[0\]\.v/);
    assert.throws(() => readManual({ updates: { '44': { syndicates: ['Red Veil'] } } }), /syndicates/);
    assert.throws(() => readManual({ updates: { '44': { lead: ['/Lotus/Powersuits/Example'] } } }), /lead/);
    assert.throws(() => readManual({ updates: { '44': { date: '23.09.2026' } } }), /date/);
    assert.throws(() => readManual({ titles: { X: 'fünfzehn' } }), /titles/);
  });
});

describe('Liste der grossen Updates (#349)', () => {
  /** @type {import('../lib/notes.mjs').Notes} */
  const notes = {
    entries: {
      '45-0-0': { tag: 'mainUpdate', title: 'Update 45: Tau', date: '2026-12-09', image: `${UPLOADS}tau.png` },
      '44-1-0': { tag: 'update', title: 'Update 44.1.0: Iceblade of Narin: The Icebind', date: '2026-10-07' },
      '44-0-0': { tag: 'mainUpdate', title: 'Update 44: Iceblade of Narin', date: '2026-09-23' },
      '39-1-0': { tag: 'update', title: 'Update 39.1: Caliban Prime' },
      '39-0-0': { tag: 'mainUpdate', title: 'Update 39: Isleweaver', date: '2025-06-25' },
      '22-0-0': { tag: 'mainUpdate', title: 'Warframe Update 22: Plains of Eidolon', date: '2017-10-12' },
      '15-0-0': { tag: 'mainUpdate', title: 'Warframe: Archwing', date: '2014-10-24' },
      '1-0-0': { tag: 'mainUpdate', title: 'Update #1 is here!', date: '2012-10-26' },
      '2-0-0': { tag: 'mainUpdate', title: 'Update #2 is Here!' },
    },
    wiki: { '0': { name: 'Vanilla', date: '2012-10-25' }, '45': { name: '', date: '2026-12-08' } },
  };
  const manual = readManual({
    updates: {
      '15': { name: 'Archwing', syndicates: ['RedVeilSyndicate'] },
      '22': { syndicates: ['CetusSyndicate'] },
      '39': { parts: [{ v: '39.1', name: 'Caliban Prime', date: '2025-08-26' }] },
      '44': { parts: [{ v: '44.1', name: 'The Icebind' }] },
      '45': { parts: [{ v: '45.5', name: 'Kommt noch' }] },
    },
  });

  it('DE zuerst, von Hand überschrieben, Teil-Updates mit Datum von DE oder von Hand, Wiki nur ohne Karte', () => {
    const { majors, warnings } = majorsOf(notes, manual, { wiki: true });
    assert.deepEqual(
      majors.map((major) => [major.n, major.name, major.date]),
      [
        [45, 'Tau', '2026-12-09'],
        [44, 'Iceblade of Narin', '2026-09-23'],
        [39, 'Isleweaver', '2025-06-25'],
        [22, 'Plains of Eidolon', '2017-10-12'],
        [15, 'Archwing', '2014-10-24'],
        [1, '', '2012-10-26'],
        [0, 'Vanilla', '2012-10-25'],
      ],
    );
    assert.deepEqual(majors[0], { n: 45, name: 'Tau', date: '2026-12-09', link: 'https://www.warframe.com/en/patch-notes/pc/45-0-0', image: `${UPLOADS}tau.png`, parts: [], syndicates: [] });
    assert.deepEqual(majors[1]?.parts, [{ v: '44.1', name: 'The Icebind', date: '2026-10-07' }]);
    assert.deepEqual(majors[2]?.parts, [{ v: '39.1', name: 'Caliban Prime', date: '2025-08-26' }]);
    assert.equal(majors[6]?.link, undefined);
    assert.deepEqual(warnings, ['Update 2 has no date', 'Part 45.5 has no date']);
  });

  it('ohne Wiki kein Vanilla; für die Ausgabe alles vor dem Verlauf in einem Topf', () => {
    const { majors } = majorsOf(notes, manual, { wiki: false });
    assert.equal(majors.some((major) => major.n === 0), false);
    const out = outputMajors(majors, { wiki: false, firstHistory: 23 });
    assert.deepEqual(
      out.map((major) => major.n),
      [45, 44, 39, 22],
    );
    assert.deepEqual(out[3], { n: 22, name: '', date: '2017-10-12', parts: [], syndicates: ['CetusSyndicate', 'RedVeilSyndicate'], older: true });
    assert.equal(outputMajors(majors, { wiki: true, firstHistory: 23 }).length, majors.length);
  });

  it('gespeicherte Karten: neue gehen vor, Unpassendes fällt weg', () => {
    const merged = mergeEntries({ '44-0-0': { tag: 'mainUpdate', title: 'alt' }, '45-0-0': { tag: 'mainUpdate', title: 'alt' } }, { '45-0-0': { tag: 'mainUpdate', title: 'Update 45: Tau' } });
    assert.deepEqual(Object.keys(merged), ['45-0-0', '44-0-0']);
    assert.equal(merged['45-0-0']?.title, 'Update 45: Tau');
    const read = readNotes({ entries: { '45-0-0': { tag: 'mainUpdate', title: 'Update 45: Tau', image: 'https://example.com/a.png', date: 'gestern' }, 'x': { tag: 'mainUpdate', title: 'y' } }, wiki: { '0': { name: 'Vanilla', date: '2012-10-25' } } });
    assert.deepEqual(read, { entries: { '45-0-0': { tag: 'mainUpdate', title: 'Update 45: Tau' } }, wiki: { '0': { name: 'Vanilla', date: '2012-10-25' } } });
  });

  it('Wiki-Werte: ganze Nummer aus `parent`, frühestes Datum pro Update', () => {
    assert.equal(wikiMajor('33.0'), 33);
    assert.equal(wikiMajor('45'), 45);
    assert.equal(wikiMajor('0.0'), 0);
    assert.equal(wikiMajor('TBA'), undefined);
    assert.deepEqual(wikiUpdates([{ parent: '0.0', date: '2012-10-25' }, { parent: '7.0', date: '2013-03-20' }, { parent: '7.0', date: '2013-03-18' }, { parent: 'TBA', date: '' }]), {
      '0': { name: 'Vanilla', date: '2012-10-25' },
      '7': { name: '', date: '2013-03-18' },
    });
  });
});
