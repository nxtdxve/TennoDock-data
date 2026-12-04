// Reine Funktionen der Sortie-Namen (#333); Beispiele in der Form von `sortieData.json`, Werte erfunden bzw. öffentlich.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildNames, factionKey, MAX_NAME, nameOf, previousNames, readSource } from '../lib/sortie-names.mjs';

const EN = {
  bosses: { SORTIE_BOSS_HEK: { name: 'Councilor Vay Hek', faction: 'Grineer' }, SORTIE_BOSS_VOR: { name: 'Corrupted Vor', faction: 'Corrupted' }, OTHER_BOSS: { name: 'X', faction: 'Corpus' } },
  modifierTypes: { SORTIE_MODIFIER_LOW_ENERGY: 'Energy Reduction', SORTIE_MODIFIER_EXIMUS: 'Eximus Stronghold', NOPE: 'X' },
  modifierDescriptions: { SORTIE_MODIFIER_LOW_ENERGY: 'Beschreibung' },
};
const DE = {
  bosses: { SORTIE_BOSS_HEK: { name: 'Councilor Vay Hek', faction: 'Grineer' }, SORTIE_BOSS_VOR: { name: 'Verderbter Vor', faction: 'Korrumpierte' } },
  modifierTypes: { SORTIE_MODIFIER_LOW_ENERGY: 'reduzierte Energie', SORTIE_MODIFIER_EXIMUS: 'Eximus Stronghold' },
};

describe('nameOf und factionKey', () => {
  it('trimmt und ersetzt Steuerzeichen, lange oder fremde Werte fallen weg', () => {
    assert.equal(nameOf('  Energy\nReduction '), 'Energy Reduction');
    assert.equal(nameOf('x'.repeat(MAX_NAME + 1)), undefined);
    assert.equal(nameOf(3), undefined);
  });

  it('bildet die Fraktionen der Quelle ab, Unbekanntes bleibt offen', () => {
    assert.equal(factionKey('Corpus'), 'FC_CORPUS');
    assert.equal(factionKey('Grineer'), 'FC_GRINEER');
    assert.equal(factionKey('Infestation'), 'FC_INFESTATION');
    assert.equal(factionKey('Infested'), 'FC_INFESTATION');
    assert.equal(factionKey('Corrupted'), 'FC_OROKIN');
    assert.equal(factionKey('Orokin'), 'FC_OROKIN');
    assert.equal(factionKey('Narmer'), 'FC_NARMER');
    assert.equal(factionKey('Sentient'), undefined);
    assert.equal(factionKey(undefined), undefined);
  });
});

describe('readSource', () => {
  it('nur Schlüssel mit dem richtigen Präfix und brauchbarem Namen, keine Beschreibungen', () => {
    const source = readSource(EN);
    assert.deepEqual(Object.keys(source.bosses), ['SORTIE_BOSS_HEK', 'SORTIE_BOSS_VOR']);
    assert.deepEqual(source.modifiers, { SORTIE_MODIFIER_LOW_ENERGY: 'Energy Reduction', SORTIE_MODIFIER_EXIMUS: 'Eximus Stronghold' });
    assert.deepEqual(readSource(undefined), { bosses: {}, factions: {}, modifiers: {} });
  });
});

describe('buildNames', () => {
  it('Deutsch nur, wenn es anders lautet; Fraktion als FC_…', () => {
    const names = buildNames({ en: readSource(EN), de: readSource(DE) });
    assert.deepEqual(names.bosses, {
      SORTIE_BOSS_HEK: { en: 'Councilor Vay Hek', faction: 'FC_GRINEER' },
      SORTIE_BOSS_VOR: { en: 'Corrupted Vor', de: 'Verderbter Vor', faction: 'FC_OROKIN' },
    });
    assert.deepEqual(names.modifiers, { SORTIE_MODIFIER_EXIMUS: { en: 'Eximus Stronghold' }, SORTIE_MODIFIER_LOW_ENERGY: { en: 'Energy Reduction', de: 'reduzierte Energie' } });
    assert.deepEqual(names.unknownFactions, []);
  });

  it('eine unbekannte Fraktion fehlt im Eintrag und wird gemeldet', () => {
    const en = readSource({ bosses: { SORTIE_BOSS_NEW: { name: 'New Boss', faction: 'Sentient' } } });
    const names = buildNames({ en });
    assert.deepEqual(names.bosses, { SORTIE_BOSS_NEW: { en: 'New Boss' } });
    assert.deepEqual(names.unknownFactions, ['SORTIE_BOSS_NEW: Sentient']);
  });

  it('Bisheriges bleibt, auch das Deutsch, wenn die deutsche Quelle fehlt', () => {
    const previous = { bosses: { SORTIE_BOSS_OLD: { en: 'Old', faction: 'FC_CORPUS' }, SORTIE_BOSS_VOR: { en: 'Corrupted Vor', de: 'Alter Vor', faction: 'FC_OROKIN' } }, modifiers: { SORTIE_MODIFIER_OLD: { en: 'Old' } } };
    const names = buildNames({ en: readSource(EN), previous });
    assert.deepEqual(Object.keys(names.bosses), ['SORTIE_BOSS_HEK', 'SORTIE_BOSS_OLD', 'SORTIE_BOSS_VOR']);
    assert.deepEqual(names.bosses['SORTIE_BOSS_OLD'], { en: 'Old', faction: 'FC_CORPUS' });
    assert.deepEqual(names.bosses['SORTIE_BOSS_VOR'], { en: 'Corrupted Vor', de: 'Alter Vor', faction: 'FC_OROKIN' });
    assert.ok(names.modifiers['SORTIE_MODIFIER_OLD']);
  });

  it('previousNames liest nur gültige Einträge', () => {
    const previous = previousNames({ bosses: { SORTIE_BOSS_A: { en: 'A', de: 'Ä', faction: 'FC_CORPUS' }, SORTIE_BOSS_B: { de: 'B' }, X: { en: 'X' } }, modifiers: { SORTIE_MODIFIER_A: { en: 'A' }, Y: { en: 'Y' } } });
    assert.deepEqual(previous, { bosses: { SORTIE_BOSS_A: { en: 'A', de: 'Ä', faction: 'FC_CORPUS' } }, modifiers: { SORTIE_MODIFIER_A: { en: 'A' } } });
    assert.deepEqual(previousNames(undefined), { bosses: {}, modifiers: {} });
  });
});
