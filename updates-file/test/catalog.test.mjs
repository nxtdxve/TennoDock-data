// @ts-check
// #349: Welche Pfade zählen, und Leit-Items. Erfundene Teile nach dem Muster von `public-export/v1/`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { catalogOf, leadOf, resourceCategory } from '../lib/catalog.mjs';

const parts = {
  'catalog/warframes': { items: { '/Lotus/Powersuits/Example/Example': { category: 'Suits' }, '/Lotus/Powersuits/Example/ExamplePrime': { category: 'Suits' }, '/Lotus/Powersuits/Archwing/ExampleJetPack/ExampleJetPack': { category: 'SpaceSuits' } } },
  'catalog/upgrades': { mods: {}, modSets: { '/Lotus/Upgrades/Mods/Sets/Example/ExampleSetMod': 6 } },
  'names/en/ExportWarframes': {
    names: {
      '/Lotus/Powersuits/Example/Example': 'Example',
      '/Lotus/Powersuits/Example/ExamplePrime': 'Example Prime',
      '/Lotus/Powersuits/Example/ExampleAbility': 'Example Ability',
      '/Lotus/Powersuits/Archwing/ExampleJetPack/ExampleJetPack': 'Example Wing',
    },
  },
  'names/en/ExportWeapons': { names: { '/Lotus/Weapons/Tenno/Example/ExampleRifle': 'Example Rifle', '/Lotus/Weapons/Tenno/Example/PlaceholderGun': '[Ph] Gun' } },
  'names/en/ExportSentinels': { names: { '/Lotus/Types/Sentinels/SentinelPowersuits/ExamplePowerSuit': 'Example Sentinel' } },
  'names/en/ExportUpgrades': {
    names: {
      '/Lotus/Upgrades/Mods/Example/ExampleMod': 'Example Mod',
      '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare': 'Rifle Riven Mod',
      '/Lotus/Upgrades/Mods/Sets/Example/ExampleSetMod': 'Example Set',
    },
  },
  'names/en/ExportRelicArcane': { names: { '/Lotus/Upgrades/CosmeticEnhancers/Example/ExampleArcane': 'Arcane Example', '/Lotus/Types/Game/Projections/T1VoidProjectionExampleA': 'Lith E1 Intact' } },
  'names/en/ExportKeys': { names: { '/Lotus/Types/Keys/ExampleQuest/ExampleQuestKeyChain': 'The Example' } },
  'names/en/ExportCustoms': { names: { '/Lotus/Upgrades/Skins/Example/ExampleSkin': 'Example Skin', '/Lotus/Upgrades/Skins/Example/EmptySkin': '' } },
  'names/en/ExportFlavour': { names: { '/Lotus/Types/StoreItems/AvatarImages/AvatarImageExample': 'Example Glyph' } },
  'names/en/ExportResources': {
    names: {
      '/Lotus/Types/Items/ShipDecos/ExampleDeco': 'Example Decoration',
      '/Lotus/Types/Items/MiscItems/IncarnonAdapters/Primary/ExampleIncarnonUnlocker': 'Example Incarnon Genesis',
      '/Lotus/Types/Items/MiscItems/CapturaDates/Example/PhotoboothTileDateExample': 'Example Scene',
      '/Lotus/Types/Items/MiscItems/OrokinCell': 'Orokin Cell',
    },
  },
};

describe('Pfade, die zählen (#349)', () => {
  it('Meisterbares, Mods, Arcanes, Quests, Kosmetik, Dekorationen; keine Fähigkeiten, Riven, Sets, Relikte, Ressourcen, Platzhalter', () => {
    const catalog = catalogOf(parts);
    assert.deepEqual(Object.fromEntries([...catalog].map(([path, entry]) => [path, entry.cat])), {
      '/Lotus/Powersuits/Example/Example': 'warframe',
      '/Lotus/Powersuits/Example/ExamplePrime': 'warframe',
      '/Lotus/Powersuits/Archwing/ExampleJetPack/ExampleJetPack': 'archwing',
      '/Lotus/Weapons/Tenno/Example/ExampleRifle': 'weapon',
      '/Lotus/Types/Sentinels/SentinelPowersuits/ExamplePowerSuit': 'companion',
      '/Lotus/Upgrades/Mods/Example/ExampleMod': 'mod',
      '/Lotus/Upgrades/CosmeticEnhancers/Example/ExampleArcane': 'arcane',
      '/Lotus/Types/Keys/ExampleQuest/ExampleQuestKeyChain': 'quest',
      '/Lotus/Upgrades/Skins/Example/ExampleSkin': 'cosmetic',
      '/Lotus/Types/StoreItems/AvatarImages/AvatarImageExample': 'flavour',
      '/Lotus/Types/Items/ShipDecos/ExampleDeco': 'decoration',
      '/Lotus/Types/Items/MiscItems/IncarnonAdapters/Primary/ExampleIncarnonUnlocker': 'incarnon',
      '/Lotus/Types/Items/MiscItems/CapturaDates/Example/PhotoboothTileDateExample': 'captura',
    });
    assert.equal(catalog.get('/Lotus/Powersuits/Example/Example')?.name, 'Example');
    assert.equal(resourceCategory('/Lotus/Types/Items/MiscItems/OrokinCell'), undefined);
    assert.equal(catalogOf({}).size, 0);
  });

  it('Leit-Items: Warframe, Waffe, Begleiter, Original vor Prime, höchstens drei, ohne /Lotus/', () => {
    const catalog = catalogOf(parts);
    assert.deepEqual(
      leadOf(['/Lotus/Upgrades/Mods/Example/ExampleMod', '/Lotus/Powersuits/Example/ExamplePrime', '/Lotus/Types/Sentinels/SentinelPowersuits/ExamplePowerSuit', '/Lotus/Weapons/Tenno/Example/ExampleRifle', '/Lotus/Powersuits/Example/Example'], catalog),
      ['Powersuits/Example/Example', 'Weapons/Tenno/Example/ExampleRifle', 'Types/Sentinels/SentinelPowersuits/ExamplePowerSuit'],
    );
    assert.deepEqual(leadOf(['/Lotus/Powersuits/Example/ExamplePrime', '/Lotus/Powersuits/Example/Example'], catalog), ['Powersuits/Example/Example', 'Powersuits/Example/ExamplePrime']);
    assert.deepEqual(leadOf(['/Lotus/Upgrades/Mods/Example/ExampleMod'], catalog), []);
  });
});
