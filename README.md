# TennoDock data

Public data files for [TennoDock](https://github.com/nxtdxve), a Warframe companion app for Overwolf. The app downloads
them at most once or twice a day; nothing in this repository is personal data.

## Market prices

`prices/v1/prices.json` holds a usual platinum price for every tradable item that sold in the last 14 days.

- **What the price is:** the median of the daily median prices of completed trades over the last 14 days (UTC), weighted
  by the number of items sold. If the median sell offer of the newest day is lower, that offer is used instead.
  Mods and arcanes have a price per rank, relics per refinement, Ayatan sculptures per number of stars.
- **Source:** the daily statistics files of [relics.run](https://relics.run/history/), which come from
  [warframe.market](https://warframe.market). If relics.run has no new file for two days, the workflow falls back to
  warframe.market itself (the daily list of Prime prices).
- **Updated:** every day, for the previous day, usually between 02:30 and 04:30 UTC. GitHub starts scheduled runs hours
  late, so the workflow is scheduled every hour from 18:17 to 04:17 UTC: a run before relics.run has the new day asks
  once and ends, the first run after it builds the files, later runs fetch nothing. A run at 10:17 UTC catches a day
  when all of them failed.
- TennoDock is not affiliated with Digital Extremes, warframe.market or relics.run.

### Format (version 1)

```json
{
  "format": "tennodock-prices",
  "v": 1,
  "asOf": "2026-10-22",
  "generatedAt": "2026-10-23T04:21:07Z",
  "windowDays": 14,
  "minTrades": 3,
  "source": "relics.run",
  "items": 3512,
  "dirs": {
    "Powersuits/Rhino/": { "RhinoPrime": [59, 535, 0] },
    "Upgrades/Mods/Rifle/": { "WeaponDamageAmountMod": { "r0": [3, 3, 9], "r10": [40, 25, 0] } }
  }
}
```

- `dirs`: game paths (`gameRef` on warframe.market) without the leading `/Lotus/`, grouped by folder. The full path of the
  first entry above is `/Lotus/Powersuits/Rhino/RhinoPrime`.
- Each price is `[platinum, sold, daysSinceLastSale, spread?]`: the price, the number of items sold in the window, the
  days between the last sale and `asOf` and, for variants with trades on at least 7 days of the window, the spread of the
  daily median prices (half the interquartile range, in platinum). Below `minTrades` sold, treat the price as uncertain.
- An item with variants has one entry per variant: `r<rank>`, a subtype such as `intact` … `radiant`, or
  `a<amber>c<cyan>` for sculptures. An item without variants has the price array directly.
- `asOf` is the newest day in the window. Items without a sale in the window are missing.
- An incompatible change gets a new folder (`prices/v2/`); `v1` keeps being written while apps still read it.

### Other files

- `prices/days/<day>.json`: the trades and offers of each day in the window, as read from the source, and for Prime parts
  the number of sell offers (`offerCounts`). The workflow needs them to compute the 14-day price from one download a day.
- `prices/items.json`: warframe.market item ids with their game path, slug and ducat value (`0` except for Prime parts).
- `price-file/`: the script (Node 20 or newer, no dependencies) and its tests: `node --test "price-file/**/*.test.mjs"`.
  Run it locally with `node price-file/build.mjs`; `REBUILD=1` rebuilds the file without a new day. It also writes the
  price trends, the market analytics and the ducat offers (below).
- `.github/workflows/prices.yml`: the daily workflow. Run it by hand under *Actions › Prices › Run workflow*.

## Price trends

`prices/v1/trends.json` holds the price history of every Prime set: one value per week for two years and one value per
day for the last 90 days. TennoDock shows it on its Vault Tracker page, next to the times a Prime was back at Varzia.

- **What a value is:** the median price of the completed trades of the set on that day (warframe.market slug
  `…_prime_set`), rounded to whole platinum. A week is the median of its days; older weeks keep their value after their
  days leave the 90-day part.
- **Source and update:** the same daily files as the market prices, in the same run. The file is also its own store:
  each run adds the days in `prices/days/` and drops values older than the range. Weeks before the first run were
  backfilled once from relics.run, one day (the Thursday) per week.
- **Backfill:** *Actions › Prices › Run workflow* with *backfill* fetches the Thursday of every week without any value,
  3 seconds apart (about 105 files of 4 MB the first time, then only weeks that are still empty). Locally:
  `TRENDS_BACKFILL=1 node price-file/build.mjs`. A file that is missing or not readable costs only its week.
- **Errors:** a failing trends build never holds back the price file. The workflow commits what is ready and fails
  afterwards (step *Report trends*), so GitHub sends a mail. An unreadable `trends.json` is never replaced silently.

### Format (version 1)

```json
{
  "format": "tennodock-trends",
  "v": 1,
  "asOf": "2026-10-25",
  "generatedAt": "2026-10-26T04:18:30Z",
  "source": "relics.run",
  "weekStart": "2024-10-28",
  "dayStart": "2026-07-28",
  "items": 165,
  "dirs": {
    "Powersuits/Odalisk/": { "ProteaPrime": { "w": [41, 43, null, 40], "d": [36, 35, null, 35] } }
  }
}
```

- `dirs`: game paths without the leading `/Lotus/`, grouped by folder, as in the price file. The path of a set is the
  path of the Prime itself (`/Lotus/Powersuits/Odalisk/ProteaPrime` is the Protea Prime set).
- `w`: 105 weekly values; index `i` is the week (Monday to Sunday, UTC) starting `weekStart + 7·i` days. The last one is the
  running week.
- `d`: 90 daily values; index `i` is the day `dayStart + i`, the last one is `asOf`.
- `null`: no trade that week or day (or no data yet). A set without any value is missing.
- An incompatible change gets a new folder (`prices/v2/`).

## Market analytics

`analytics/v1/market.json` tells, for every item that sold in the last 14 days, how much platinum changed hands, how
many sold and how its price moved. TennoDock shows it on its Analytics page, next to the items the player owns.

- **What the numbers are:** the last 7 days (UTC, up to `asOf`) and the 7 days before, from the same daily files as the
  market prices, in the same run, without any extra download. Platinum is the daily median price times the number sold,
  summed over all ranks or refinements of an item.
- **Outliers:** players report their sales on warframe.market themselves, and some report absurd prices (99,999
  platinum). A day of an item is left out when its median is more than `outlierFactor` (5) times the reference and at
  least 100 platinum. The reference is the lower of the median sell offer that day and the median of the item's other
  days; without either, a day above 5,000 platinum is left out. The number of rows left out is in the workflow log.
- **Price change:** only for the main variant (the rank or refinement with the most platinum), with at least `minTrades`
  (10) sales in both weeks and a price of at least `minPrice` (10) platinum in one of them. Otherwise `null`.
- **Errors:** like the price trends, a failing analytics build never holds back the price file. The workflow fails after
  the commit (step *Report analytics*), so GitHub sends a mail. The file is only written when something changed.

### Format (version 1)

```json
{
  "format": "tennodock-market",
  "v": 1,
  "asOf": "2026-11-06",
  "generatedAt": "2026-11-07T03:12:00Z",
  "source": "relics.run",
  "windowDays": 7,
  "minTrades": 10,
  "minPrice": 10,
  "outlierFactor": 5,
  "items": 3550,
  "days": [["2026-10-24", 2384205, 102325], ["2026-11-06", 1847896, 80454]],
  "dirs": {
    "Powersuits/Geode/": { "CitrinePrime": [214167, 3031, 252014, 3535, 70, 0] },
    "Upgrades/Mods/Warframe/Expert/": { "AvatarPowerMaxModExpert": [55672, 906, 47586, 829, 92, 2, "r10", 38.5, 10] }
  }
}
```

- `days`: the whole market per day, oldest first, up to 14 days: `[day, platinum, items sold]`, without outliers. A
  fourth value `"partial"` marks a day from the warframe.market fallback, which only knows Prime items.
- `dirs`: game paths without the leading `/Lotus/`, grouped by folder, as in the price file. Per item:
  `[platinum last 7 days, sold last 7 days, platinum 7 days before, sold 7 days before, price, change, variant, base price, base change]`.
  - `price`: price of the main variant in the last 7 days, the median of its daily medians weighted by the number sold
    (from the week before when it did not sell since).
  - `change`: price change of the main variant in percent against the week before, rounded, or `null` (see above).
  - `variant`: the main variant as in the price file (`r5`, `intact`, …); missing for items without variants.
  - `base price`, `base change`: the same for the base variant (rank 0 for mods and arcanes, intact for relics), the
    form most players own, when it is not the main variant and sold in the last 14 days; otherwise missing. The base
    change is `null` under the same rules as `change`.
- An incompatible change gets a new folder (`analytics/v2/`).

## Ducat offers

`ducats/v1/offers.json` tells, for every Prime part (parts and blueprints, no sets), how many ducats Baro Ki'Teer's
kiosk gives for it and what sellers on warframe.market ask for it. TennoDock shows it on its page *Buy for ducats*: the
parts that give the most ducats per platinum.

- **What the numbers are:** the median asking price of all sell offers on the newest day with offers (PC), the number of
  sell offers that day and the median 7 days before. Offers, not sales: a buyer pays what sellers ask, and for Prime
  parts that is about 15 % more than the price of completed trades.
- **Source and update:** the same daily files from relics.run as the market prices, in the same run, without any extra
  download. Days from the warframe.market fallback have no offers; then the file keeps the newest day with offers.
- **Prime parts:** items with a ducat value in the warframe.market item list, except sets (about 594). The item list
  (`prices/items.json`) keeps the ducat value as a third value; a list from before that is loaded again once.
- **Errors:** like the analytics, a failing build never holds back the price file. The workflow fails after the commit
  (step *Report ducats*). The file is only written when something changed.

### Format (version 1)

```json
{
  "format": "tennodock-ducat-offers",
  "v": 1,
  "asOf": "2026-11-10",
  "generatedAt": "2026-11-11T03:40:00Z",
  "source": "relics.run (warframe.market sell offers, PC)",
  "trendDays": 7,
  "weekAgo": "2026-11-03",
  "items": 594,
  "dirs": {
    "Types/Recipes/Weapons/": { "DualZorenPrimeBlueprint": [45, 3, 380, 4] },
    "Types/Recipes/Weapons/WeaponParts/": { "BratonPrimeStock": [25, 2, null] }
  }
}
```

- `dirs`: game paths without the leading `/Lotus/`, grouped by folder, as in the price file. Per part:
  `[ducats, asking price, offers, asking price 7 days before]`.
  - `offers`: the number of sell offers that day, or `null` for days stored before it was recorded.
  - The fourth value is missing when there was no offer 7 days before. `weekAgo` names that day; it is missing when the
    window has no day 7 days before `asOf`.
- An incompatible change gets a new folder (`ducats/v2/`).

## KIM conversations

`kim/v1/en.json` and `kim/v1/de.json` hold the KIM conversations of the Protoframes in Warframe 1999: for every
conversation the choices, the chemistry each answer gives and whether it starts or rules out a romance. TennoDock shows
them in its in-game overlay, hidden until the player asks for them (story spoilers).

- **Source:** [Sainan/warframe-kim-dialogues](https://github.com/Sainan/warframe-kim-dialogues) (`data/` and `dicts/`),
  read from the game files by its author. Each file names the commit it was built from (`commit`, `asOf`).
- **License:** the source repository has no license. A request to its author is pending; until it is answered, these
  files are a copy for testing and may be removed. The conversation texts are © Digital Extremes.
- **Updated:** the workflow checks the source once a day at about 05:43 UTC and rebuilds only after a new commit.
- TennoDock is not affiliated with Digital Extremes or the author of the source.

### Format (version 1)

```json
{
  "format": "tennodock-kim",
  "v": 1,
  "lang": "en",
  "asOf": "2026-06-17",
  "generatedAt": "2026-10-27T05:43:12Z",
  "source": "Sainan/warframe-kim-dialogues",
  "commit": "fc6affb35380324297b29eb75e06619f767078da",
  "texts": true,
  "people": {
    "Arthur": {
      "ArthurRank2Convo3": {
        "r": 2,
        "first": "First message of the conversation",
        "c": [
          { "p": "Message before the choice", "a": [{ "t": "Answer", "c": 10 }, { "t": "Other answer", "c": 20, "m": 5, "f": "n" }] },
          { "p": "…", "a": [{ "t": "…" }, { "t": "…", "c": 5 }], "af": [0, [0]], "if": ["ArthurLikesCats", true] },
          { "p": "…", "a": [{ "t": "A" }, { "t": "B" }, { "t": "C" }, { "t": "D" }, { "t": "E" }], "v": [[2, "ArthurLikesCats", true], [3]] }
        ]
      }
    }
  }
}
```

- `people`: one entry per dialogue file (`/Lotus/Types/Gameplay/1999Wf/Dialogue/<Person>Dialogue_rom.dialogue`), then
  one per conversation. The key is the id the game stores in `DialogueHistory.Dialogues[].Completed[].Id`. Files without
  chemistry (group chat, Loid, introductions) and birthday messages are missing.
- `r`: the chemistry rank of the conversation (`…Rank3Convo2`), missing for special conversations. `first`: its first
  message, at most 160 characters.
- `c`: the choices with at least two answers, in the order of the conversation (empty for a conversation without a
  choice). `p`: the message before the choice (at
  most 160 characters). `af: [i, [j…]]`: the choice only comes after one of the answers `j` of choice `i`.
  `if: [name, value]`: it only comes if the flag `name` from an earlier conversation is set (`true`) or not (`false`).
  `v`: the branches of a choice whose answers hang on a check in the source (`CheckBooleanDialogueNode`,
  `CheckMultiBooleanDialogueNode`, `CheckCounterDialogueNode`). The game shows the answers of one branch only; `a` holds
  all of them, branch after branch, so `af` of later choices keeps pointing at the same answers. Each branch is
  `[count]` or `[count, name, value]`: the number of its answers, and the flag from an earlier conversation the game
  checks for it (`value` as in `if`). A branch without a flag depends on something else: the fallback of a multiple
  check (always its last branch), a counter, a comparison or a flag of the same conversation. The counts add up to the
  number of answers. Missing when all answers of the choice are shown together. Optional: a reader that does not know
  `v` reads the file as before. Not to be confused with the top-level `v`, the format version.
- Answers: `t` the text, `c` the chemistry until the next choice (the highest of all paths, missing for 0), `m` the
  lowest one if it is lower (the path depends on a flag), `f` flags: `n` rules out a romance with the person, `d` starts
  one (derived from the flag names, e.g. `AoiNoDate`, `AoiDating`). Answers keep the order of the source.
- `texts: false`: the files were built without game texts (repository variable `KIM_TEXTS=none`): no `t` and no `p`, and
  `first` holds only the first three words.
- An incompatible change gets a new folder (`kim/v2/`).

### Other files

- `kim-file/`: the script (Node 20 or newer, no dependencies) and its tests: `node --test "kim-file/**/*.test.mjs"`.
  Run it locally with `node kim-file/build.mjs`; `REBUILD=1` rebuilds without a new commit. A file whose content did
  not change is not written again (same file, same ETag, no new download in the app).
- `.github/workflows/kim.yml`: the daily workflow. Run it by hand under *Actions › KIM › Run workflow*.

## Game assets

`assets/v1/` holds images from the game that TennoDock needs but Digital Extremes does not serve in its Public Export:
the frame parts of mod cards, ten syndicate logos, the glyphs of the focus nodes, the game's one-colour menu glyphs,
pictures of collectibles, the icons of the profile challenges, the symbols of damage types and intrinsics and pictures
of items the Public Export has no picture for (Railjack ordnance). TennoDock downloads a family only when a page needs
it, or at start when an in-game overlay card that needs it is switched on, and keeps it on disk; without a network it
shows simple cards and icons instead.

- **Families:** `mod-frames` (frame parts of mod, riven and arcane cards), `syndicate-logos` (one-colour logos, tinted
  by the app), `focus-glyphs` (masks of the 75 focus nodes), `game-glyphs` (one-colour menu glyphs of the game for item
  categories and sources, drawn as masks), `collectibles` (lore and Somachord fragments, tiles of the page
  Collectibles), `challenges` (the icon of each profile challenge, named by its key), `damage-types` (the 13 damage-type
  symbols, in colour), `intrinsics` (the nine Railjack and Drifter intrinsic classes, drawn as masks), `item-icons`
  (pictures of items the Public Export has no picture for, named like the icon file in warframe-public-export-plus;
  today the Railjack ordnance Tycho Seeker, Milati and Galvarc). Each folder has a `SOURCES.md` (origin, licence, date
  and size of every file) and an `origin.json` (source of every file for the manifest).
- **Rights:** the images are © Digital Extremes. They come from the WARFRAME Wiki (content CC BY-NC-SA 3.0) and from
  [WFCD/genesis-assets](https://github.com/WFCD/genesis-assets) (Apache-2.0 for the collection, the licence text lies in
  each folder that uses it). The challenge icons are textures from the game files, unpacked and served by
  [browse.wf](https://browse.wf) at the paths listed in
  [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus); the MIT licence of both
  projects covers their code and data, not these images, and no licence covers the images themselves. The same holds for
  `item-icons`. Two white sigils in `game-glyphs` are copies from Digital Extremes' Public Export, kept here because the
  app draws them as masks. Whether an app may ship them is an open question that TennoDock settles before its release;
  the folders may change or be removed until then.
- **Updated:** by hand, when TennoDock needs a new part. There is no schedule.
- TennoDock is not affiliated with Digital Extremes or WFCD.

### Format (version 1)

`assets/v1/manifest.json`:

```json
{
  "format": "tennodock-assets",
  "v": 1,
  "asOf": "2026-11-06",
  "sources": { "wiki": "WARFRAME Wiki …", "genesis-assets": "WFCD/genesis-assets …" },
  "families": {
    "mod-frames": {
      "pack": "packs/mod-frames.json",
      "sha256": "07286c59…",
      "bytes": 650045,
      "files": {
        "GoldFrameTop": { "file": "mod-frames/GoldFrameTop.webp", "sha256": "…", "bytes": 2662, "w": 281, "h": 117, "src": "wiki" }
      }
    }
  }
}
```

- `asOf`: the day of the last change to any family. A rebuild without a change keeps it.
- `pack`: one file per family with every image as a data URL: `{ "format": "tennodock-asset-pack", "v": 1, "family": …,
  "parts": { "GoldFrameTop": "data:image/webp;base64,…" } }`. `sha256` and `bytes` are those of the pack file; TennoDock
  downloads a pack only when its hash changes and checks the hash before it uses the pack.
- `files`: every image with hash, size, width and height in pixels and its source (`src`, a key of `sources`).
- An incompatible change gets a new folder (`assets/v2/`).

### Other files

- `assets-file/`: the script (Node 20 or newer, no dependencies) and its tests: `node --test "assets-file/**/*.test.mjs"`.
  After adding or changing an image (and its line in `SOURCES.md`), run `node assets-file/build.mjs` and commit the
  packs and the manifest with it.
- `.github/workflows/assets.yml`: runs the tests and `node assets-file/build.mjs --check` on every push that touches the
  assets. It commits nothing.

## Discord icon

`assets/discord/tennodock-v2.png` (256 × 256 PNG, transparent) is TennoDock's mark on its own, without the plate and
frame of the app icon, centred with a margin so Discord's round crop never cuts it. TennoDock's Discord notifications
name it as the sender picture (`avatar_url`) and as the picture of the test message; Discord downloads it itself, the
app never does.

`assets/discord/tennodock-v1.png` (128 × 128 PNG) is the first version, the app icon with its plate. App builds from
before v2 still name it, so it stays.

The file name carries a version: a new icon gets a new name, so no cache keeps showing an old one. It moves to
TennoDock's own server later. © TennoDock.

## Creator glyph codes

`glyph-codes/v1/codes.json` holds the promo codes of creator glyphs: for every glyph its code, its name if it differs
from the code, and its image on the wiki. TennoDock shows the code on the sheet of a glyph the player does not have yet,
with a button to copy it and a link to redeem it on warframe.com.

- **Source:** the [WARFRAME Wiki](https://wiki.warframe.com/w/Glyph#Creator_Glyphs), page *Glyph*, section
  *Creator Glyphs* (template `GlyphBoxPromo`). The wiki says the list is incomplete; codes can change or stop working.
- **License:** the wiki content is licensed under
  [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). This file is an extract of it under the same
  license; the file names its source page, the revision it was built from and the license.
- **Updated:** once a week, on Mondays at about 06:29 UTC. A new file is written only when the list or the revision of
  the page changed (same file, same ETag, no new download in the app).
- TennoDock is not affiliated with Digital Extremes or the WARFRAME Wiki.

### Format (version 1)

```json
{
  "format": "tennodock-glyph-codes",
  "v": 1,
  "asOf": "2026-10-22",
  "revisedAt": "2026-10-22T18:20:30Z",
  "generatedAt": "2026-11-09T06:29:12Z",
  "source": "wiki.warframe.com",
  "page": "https://wiki.warframe.com/w/Glyph#Creator_Glyphs",
  "revision": 2820835,
  "license": "CC BY-NC-SA 3.0",
  "codes": [
    { "code": "ExampleCreator", "image": "ExampleCreatorGlyph.png" },
    { "code": "EXAMPLECODE", "image": "ExampleGlyphW2.png", "name": "Example Name" }
  ]
}
```

- `asOf` and `revisedAt`: day and time of the revision of the wiki page the file was built from (`revision`).
- `codes`: in the order of the wiki, each code once (compared without case). `code` is what the player types in;
  `name` is only there if the wiki shows a name that differs from the code; `image` is the file name on the wiki.
- Entries the script cannot read as a code (empty, with spaces) are left out. A run that reads fewer than 50 codes, or
  fewer than half of the codes before, fails and keeps the file as it was.
- An incompatible change gets a new folder (`glyph-codes/v2/`).

### Other files

- `glyph-codes-file/`: the script (Node 20 or newer, no dependencies) and its tests:
  `node --test "glyph-codes-file/**/*.test.mjs"`. Run it locally with `node glyph-codes-file/build.mjs`.
- `.github/workflows/glyph-codes.yml`: the weekly workflow. Run it by hand under *Actions › Glyph codes › Run workflow*.

## Promo codes

`promo-codes/v1/codes.json` holds the active promo codes for WARFRAME: for every code the occasion, the dates if known,
the day it first showed up in the list and its rewards, matched to items of the game where possible. TennoDock shows the
codes on its Checklist page and under *Ready now*, with a button to copy a code and a link to redeem it on
warframe.com, and can notify the player when a new code shows up. The app checks the file at most every 12 hours.

- **Source:** the [WARFRAME Wiki](https://wiki.warframe.com/w/Promo_Codes), page *Promo Codes*, table *Active Codes*.
  The table *Inactive Codes* is only used to check that the page is complete. The wiki says the list is incomplete;
  codes can expire or stop working at any time. Creator glyph codes are in `glyph-codes/` instead.
- **Item names:** the English names of the game's public export by Digital Extremes (`index_en.txt.lzma` from
  content.warframe.com, or from origin.warframe.com if that fails, unpacked with `xz`, and the export files from
  content.warframe.com), the same source as the item images in the app. origin.warframe.com refused the GitHub runner
  (HTTP 403); content.warframe.com serves the same index. They are loaded only when a reward is new. If the public export cannot be read, the names of
  [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus) (export files and
  `dict.en`) are used instead; that repository can lag behind new game updates. If neither can be read, the file is
  still written and the names are matched on a later run. A reward without a match keeps its text from the wiki.
- **License:** the wiki content is licensed under
  [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). This file is an extract of it under the same
  license; the file names its source page, the revision it was built from and the license.
- **Updated:** every 6 hours (01:11, 07:11, 13:11 and 19:11 UTC). A new file is written only when the content changed,
  that is the list or the revision of the wiki page (same file, same ETag, no new download in the app). On Wednesdays,
  rewards without an item are matched again, but only if the index of the public export changed since the last match
  (`namesIndex`).
- TennoDock is not affiliated with Digital Extremes or the WARFRAME Wiki.

### Format (version 1)

```json
{
  "format": "tennodock-promo-codes",
  "v": 1,
  "asOf": "2026-11-02",
  "revisedAt": "2026-11-02T18:28:15Z",
  "generatedAt": "2026-11-06T07:11:04Z",
  "source": "wiki.warframe.com",
  "page": "https://wiki.warframe.com/w/Promo_Codes",
  "revision": 2822826,
  "license": "CC BY-NC-SA 3.0",
  "namesIndex": "e6c0051daa63817a",
  "codes": [
    {
      "code": "EXAMPLE2026",
      "context": "Example event 2026",
      "from": "2026-11-02",
      "until": "2026-11-16",
      "firstSeen": "2026-11-02",
      "rewards": [
        { "text": "3 Day Affinity Booster", "path": "/Lotus/Types/StoreItems/Boosters/AffinityBooster3DayStoreItem" },
        { "text": "One-time 20% Platinum discount" }
      ]
    }
  ],
  "removed": [{ "code": "OLDCODE", "firstSeen": "2026-10-01", "removedOn": "2026-11-05" }]
}
```

- `asOf` and `revisedAt`: day and time of the revision of the wiki page the file was built from (`revision`).
- `codes`: only active codes, in the order of the wiki, each code once (compared without case), at most 40. Codes whose
  end date has passed are left out, even if the wiki still lists them as active. Words such as "None" or "TBA" in the
  code column are never a code; a row with only such a word, or with no code and no reward, is skipped. A row whose code
  column describes a code instead of naming one (text with spaces or brackets, such as `DUVIRI-(Warframe name)`) is
  skipped with a warning in the run's log, as is a row whose rewards cannot be read (for example only an unknown
  template). Occasions and rewards are cut at 120 characters, at most 20 rewards per code.
- `from` and `until`: first and last day (UTC) from the column *Dates Active*, only from a clear range such as
  `2026-07-01 to 2027-05-31`. A single date is left out: on the wiki it is sometimes the start, sometimes the end. A
  range that ends before it starts is left out as well. A code whose start lies ahead is listed; the app shows it as
  coming up and announces it on its first day.
- `firstSeen`: the day the workflow first saw the code in the table. Codes that were already there on the first run get
  their start date, or no value if it is unknown.
- `removed`: codes that left the table, with their `firstSeen` if they had one, kept for 30 days after `removedOn`. If
  such a code comes back (for example after a revert), it keeps its old `firstSeen` (or none) and the app does not
  announce it again. The app ignores this list.
- `rewards[].text`: the reward as written on the wiki (English). `rewards[].path`: the item in the game, if its English
  name matches; the app then shows the name in its own language and the image from the game's public export.
- `namesIndex`: a short hash of the public export's index entries the item names came from. The workflow uses it to
  skip the download when nothing changed; the app ignores it.
- A run fails and keeps the file as it was if a section, its table or a known column is missing; if the table of
  inactive codes has fewer than 20 rows (a blanked page); if an active row lists rewards but its code column cannot be
  read (for example a code inside a template, or a single word that is not a valid code); if there are more than 40 active codes; or if at least 3 codes, and more
  than half of them, leave the active table at once without having reached their end date and without showing up under
  *Inactive Codes* (a damaged table rather than a clean-up). An empty list of active codes is allowed.
- An incompatible change gets a new folder (`promo-codes/v2/`).

### Other files

- `promo-codes-file/`: the script (Node 20 or newer and `xz`, no npm dependencies) and its tests:
  `node --test "promo-codes-file/**/*.test.mjs"`. Run it locally with `node promo-codes-file/build.mjs`;
  `REBUILD=1` also matches rewards without an item again. It shares the wiki helpers in `glyph-codes-file/`.
- `.github/workflows/promo-codes.yml`: the workflow. Run it by hand under *Actions › Promo codes › Run workflow*.

## Public export parts

`public-export/v1/` holds the tables TennoDock derives from the official
[WARFRAME Public Export](https://wiki.warframe.com/w/Public_Export) of Digital Extremes, split into parts: item names per
file and language (English, German), mod effect texts, the catalog (items, recipes, relics, mods, Endo), node names,
palette colours, the list of cosmetics, image paths and Nightwave targets. TennoDock downloads only the parts that changed
(about 0.9 MB gzip in total instead of about 15 MB of raw export files whenever Digital Extremes updates the export).

- **Source:** Data from the WARFRAME Public Export, © Digital Extremes Ltd. TennoDock is not affiliated with or endorsed
  by Digital Extremes. No raw export files and no images are stored here, only the derived tables the app shows. To ask
  for something to be removed, please open an issue in this repository.
- **Updated:** the workflow reads the export index (about 0.5 KB per language) every 30 minutes and builds only the parts
  whose source file changed. Each source file is downloaded at most once per run.
- **Same code as the app:** `public-export-file/lib/derive.mjs` is generated from `src/core/masterdata/public-export-parts.ts`
  in the TennoDock repository, so a part here is exactly what the app would derive itself.
- **The app stays independent:** TennoDock compares every part with the export index it reads itself and checks its
  SHA-256. If this repository is more than 6 hours behind, not reachable or in a different format, the app downloads
  the export files directly from Digital Extremes.

### Format (version 1)

```json
{
 "format": "tennodock-public-export",
 "v": 1,
 "generatedAt": "2026-11-08T12:07:41Z",
 "index": { "en": "7dd4d9a10aed3b47", "de": "0599fe2dd89b5ca1" },
 "parts": {
  "names/en/ExportUpgrades": {
   "entry": "ExportUpgrades_en.json!00_…",
   "format": "names-3/part-1",
   "file": "parts/names/en/ExportUpgrades.1f0c2b9a7d3e4c55.json",
   "sha256": "1f0c2b9a7d3e4c55…",
   "bytes": 412034
  }
 }
}
```

- `parts`: key → the line of the export index the part comes from (`entry`), the format of the derived data, the file and
  its SHA-256. The file name contains the first 16 characters of the hash, so a file never changes its content.
- Keys: `names/<language>/<file>`, `modstats/<language>/<file>`, `catalog/<part>`, `regions/<language>`, `palettes`,
  `cosmetics`, `drones` (duration and health of extractors, #189), `images`, `nightwave`. The content of each part is
  plain JSON as returned by the functions in `derive.mjs`.
- `index`: a short hash of each export index, for the log and the commit message.
- Files no longer listed in the manifest are deleted (they stay in the git history). A new format in the app gets new
  `format` values; the app ignores parts in another format.

### Other files

- `public-export-file/`: the script (Node 22 or newer, no dependencies; `xz` for the export index) and its tests:
  `node --test "public-export-file/**/*.test.mjs"`. Run it locally with `node public-export-file/build.mjs`; `REBUILD=1`
  builds all parts again.
- `.github/workflows/public-export.yml`: the workflow every 30 minutes. Run it by hand under
  *Actions › Public export › Run workflow*. If the export index cannot be read, a run changes nothing and only warns;
  only the run at 06 UTC fails, so a longer outage sends at most one or two mails a day.

### Switching it off

- Stop building: disable the workflow under *Actions › Public export › Disable workflow*. The app keeps using the parts
  it has and compares them with the export index; after 6 hours behind it downloads changed files from Digital Extremes.
- Emergency stop for the app: delete `public-export/v1/manifest.json`. TennoDock then treats this repository as not
  reachable and loads everything it needs directly from Digital Extremes, as before.

## Built-in polarities

`polarities/v1/polarities.json` holds the polarities that Warframes, weapons and companions have from the start: on
their mod slots, the Aura slot, the Exilus slot and the Stance slot. TennoDock shows them next to the polarities the
player set with Forma.

- **Source:** [WFCD/warframe-items](https://github.com/WFCD/warframe-items) (`data/json/`, values from the WARFRAME
  Wiki). Each file names the commit it was built from (`commit`, `asOf`).
- **License:** MIT (WFCD/warframe-items). WFCD takes the values from the WARFRAME Wiki, whose content is licensed
  CC BY-NC-SA 3.0; whether that covers plain game facts like polarities is an open question that TennoDock settles before
  its release.
- **Mod slot positions (`pm`):** no open source says which mod slot a built-in polarity sits on. Positions are kept by
  hand in `polarity-file/positions.json`, one entry per item with its source and date, and merged as `pm` while they still
  match the WFCD list. An entry can also replace the WFCD list where WFCD names none or a different one. An item without
  `pm` keeps `p` as a list. Source of the current positions: Overframe (see *Mod slot positions* below).
- **Updated:** the workflow checks the source once a week (Monday, about 06:29 UTC) and writes the file only when the
  polarities changed.
- TennoDock is not affiliated with Digital Extremes or WFCD.

### Format (version 1)

```json
{
  "format": "tennodock-polarities",
  "v": 1,
  "asOf": "2026-11-06",
  "generatedAt": "2026-11-06T06:29:12Z",
  "source": "WFCD/warframe-items",
  "commit": "…",
  "license": "MIT",
  "items": {
    "/Lotus/Powersuits/Volt/Volt": { "p": ["AP_TACTIC", "AP_ATTACK"], "a": "AP_ATTACK" },
    "/Lotus/Weapons/Tenno/Rifle/BratonPrime": { "x": "AP_TACTIC" }
  }
}
```

- `items`: game path → `p` built-in polarities of the mod slots (order as on the wiki), `pm` the mod slot of each entry of
  `p` in the same order (only when known), `a` Aura slot (a list for frames with two Aura slots), `x` Exilus slot, `s`
  Stance slot. A missing key means no built-in polarity (or, for `pm`, unknown positions).
- Mod slots count like the game data: the highest slot is top left of the in-game mod grid, slot 0 bottom right (for 8 slots:
  top row 7 6 5 4, bottom row 3 2 1 0).
- `positionSources`: the sources of the `pm` values in this file, only when there are any.
- Polarities use the names of the game data: `AP_ATTACK` (Madurai), `AP_DEFENSE` (Vazarin), `AP_TACTIC` (Naramon),
  `AP_POWER` (Zenurik), `AP_WARD` (Unairu), `AP_PRECEPT` (Penjaga), `AP_UMBRA`, `AP_ANY` (universal, Aura or Omni Forma).

### Mod slot positions

`polarity-file/positions.json` is edited by hand, never fetched by the workflow:

```json
{
  "format": "tennodock-polarity-positions",
  "v": 1,
  "items": {
    "/Lotus/Powersuits/Example/Example": { "p": ["AP_TACTIC", "AP_ATTACK"], "pm": [7, 0], "source": "…", "date": "2026-11-08", "note": "…" }
  }
}
```

- `p` is the WFCD list the positions belong to. If WFCD later changes the list of an item (rework), its positions are left
  out and the run summary of the workflow names the item.
- **Replacing the WFCD list (`wfcd`):** an entry with the key `wfcd` replaces the built-in mod polarities of WFCD with its
  own `p` and `pm`. `wfcd` is the WFCD list at the time of the entry, or `null` when WFCD names none or does not know the
  item at all. `p` may be empty: the item has no built-in mod polarities. While WFCD still names the same list, the entry
  wins; when WFCD changes it, the entry is left out (named in the run summary) and the WFCD list applies again.
- `a` (optional) sets the order of the Aura slots, for frames with two of them (Jade); it must name the same polarities as
  WFCD. `x` (Exilus) and `s` (Stance) are only allowed for items WFCD does not know.
- `pm` must stay on the item's normal mod slots: 0–7 for Warframes, Archwings and weapons, 0–9 for companions, 0–11 for
  Necramechs. Entries outside are left out and named in the run summary.
- `source`, `date` and `note` say where a position comes from. Data from a third party is only added with its permission;
  the source and the terms are named here.
- **Current entries:** 617 items, source [Overframe](https://overframe.gg) (`ArtifactSlots` of its item database), saved
  once from the website by the TennoDock maintainer on 2026-11-08 and used with Overframe's permission as a one-time
  import (`note`: "one-time import with permission"). Nothing is fetched from Overframe again, neither by the workflow nor
  by the app. 21 of them replace the WFCD list (`wfcd`, TennoDock #213): 6 items for which WFCD names no built-in mod
  polarity, 6 items WFCD does not know (companion and Arch-gun weapons, the bayonet of the Vinquibus) and 9 items for
  which Overframe and WFCD disagree. For Narin the Aura polarity stays as in WFCD (Naramon), confirmed in the game;
  Overframe names Madurai. Jade's entry sets the order of its two Aura slots (8 Vazarin, 10 Omni).
  Exalted weapons are left out (TennoDock does not show their builds). TennoDock is not affiliated with Overframe or MOBA
  Network.

### Other files

- `polarity-file/`: the script (Node 20 or newer, no dependencies) and its tests:
  `node --test "polarity-file/**/*.test.mjs"`. Run it locally with `node polarity-file/build.mjs`; `REBUILD=1` rebuilds
  without a new commit. A file whose content did not change is not written again.
- `.github/workflows/polarities.yml`: the weekly workflow. Run it by hand under *Actions › Polarities › Run workflow*.

## Build templates

`builds/v1/warframes.json` holds TennoDock's build templates for warframes: per warframe one all-round build and only the
role builds that make sense for it (farm, support, speed …). TennoDock fills them with the player's own mods.

- **Format:** `{ "format": "tennodock-builds", "v": 1, "asOf": "YYYY-MM-DD", "frames": [ { "frames": [paths], "builds": [...] } ] }`.
  `frames` lists all versions with the same abilities (base first, then Prime). A build has `id`, `kind` (`allround` or
  `role`), `tags`, `title` and `summary` (`en`, `de`), `aura`, `exilus`, exactly 8 `mods`, optional `extras`, `shards`,
  `arcanes`, `helminth` and `targets`. A slot has a `task`, a `chain` of mod paths (best first) and optional `core`,
  `ability`, `polarity`, `dropIf` and `why`.
- **Source:** written in the TennoDock app repository (`src/modules/builds/library/warframes.json`, #319) and checked there
  against DE's Public Export (paths exist, mods fit the warframe and slot, capacity, no duplicates). This repository only
  publishes the file, without whitespace. The texts were drafted with AI help.
- **Updated:** with each change of the templates. An incompatible change gets a new folder (`builds/v2/`).
- **Traffic:** the app fetches it at most once a day with `ETag`, and only while its beta part "Build library" is on.

## Incarnon order

`incarnon/v1/ranking.json` holds the order in which TennoDock suggests the Incarnon Genesis adapters of The Circuit
(Steel Path), best first. TennoDock recommends the two best adapters of the week that the player is still missing.

- **Format:** `{ "format": "incarnon-ranking-1", "asOf": "YYYY-MM-DD", "order": [tokens] }`. A token is the weapon part
  of the adapter's game path (`…/LatronIncarnonUnlocker` → `Latron`). Adapters not in the list come last, in the game's
  order.
- **Source:** TennoDock's own order, a consensus of public community tier lists; Digital Extremes publishes no numbers on
  this. Written in the TennoDock app repository (`src/modules/incarnon/ranking/ranking.json`, #338). The app has the same
  file built in and uses the newer of both (`asOf`). This repository only publishes the file, without whitespace.
- **Updated:** by hand when the order changes, for example after a balance update. An incompatible change gets a new folder
  (`incarnon/v2/`).
- **Traffic:** the app fetches it at most once every 7 days with `ETag`, only while its Incarnon page is open and the beta
  part "Ranking" is on.

## Item sources

`sources/v1/` holds where to find items that the game data does not tell: the place of every lore fragment, Somachord
song and Frame Fighter fragment (`collectibles.json`), how to get Captura scenes, Sigils, Syandanas and Ephemeras and the
names of some vendors (`items.json`), and the items of these kinds that still have no source (`missing.json`). TennoDock
shows them on the item sheet and in its Collectibles page, next to what it reads from the game data itself.

- **Source:** the [WARFRAME Wiki](https://wiki.warframe.com): the pages *Fragments/…*, *Somachord/Tones*,
  *Frame Fighter*, *Captura*, *Syandana*, *Ephemera*, *Sigils* (only for Sigils the module leaves without a source),
  *Decorations/Orbiter Decorations* (Prex cards) and the modules *Sigils/data* and *Vendors/data*, all in one request
  to the MediaWiki API per run. Game paths and English names come from Digital Extremes' public export (fallback:
  [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus), MIT), the lists of
  fragments from public-export-plus (`ExportCodex`, names from `dict.en`), vendor manifests from its `ExportVendors`.
- **What counts as missing:** an item of these kinds with no entry in the two wiki files and no source that TennoDock
  reads from the game data itself (`sources-file/lib/covered.mjs`, the same rules as the app): sold in the Market or in
  a Market bundle, sold by a vendor or syndicate, a standard item, unlocked with another item, not available on PC,
  in a Supporter Pack, replaced by a newer version, or a rule by name or path (Prime Access, Twitch, TennoCon, clan and
  alliance sigils). For this, the build also reads `ExportCustoms`, `ExportResources`, `ExportBundles` and
  `ExportSyndicates` from public-export-plus.
- **License:** the wiki content is licensed under
  [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). `collectibles.json` and `items.json` are
  extracts of it under the same license; both files name their source and license. `missing.json` holds only game paths
  and names. Details per file: `sources/v1/SOURCES.md`.
- **Updated:** once a week, on Tuesdays at about 06:37 UTC. A file is written only when its content changed.
- **Switch:** `SOURCES_WIKI: 'off'` in `.github/workflows/sources.yml` stops all requests to the wiki; the two wiki files
  stay as they are and `missing.json` is still checked against the public export. `SOURCES_ISSUE: 'on'` opens an issue on
  the first run of a month with the items that have had no source since the previous month (off by default).
- TennoDock is not affiliated with Digital Extremes or the WARFRAME Wiki.

### Format (version 1)

```json
{
  "format": "tennodock-sources-collectibles",
  "v": 1,
  "asOf": "2026-10-29",
  "generatedAt": "2026-11-10T06:37:12Z",
  "source": "wiki.warframe.com",
  "license": "CC BY-NC-SA 3.0",
  "fragments": { "/Lotus/Types/Lore/Fragments/EarthFragmentA": "Earth" },
  "songs": { "/Lotus/Types/Lore/Fragments/MusicFragments/ArchwingSongFragment": { "place": "Neptune" } },
  "fighters": { "/Lotus/Types/Lore/Fragments/FrameFighterFragments/AshFighterFragment": "Uranus" }
}
```

```json
{
  "format": "tennodock-sources-items",
  "v": 1,
  "asOf": "2026-10-29",
  "generatedAt": "2026-11-10T06:37:12Z",
  "source": "wiki.warframe.com",
  "license": "CC BY-NC-SA 3.0",
  "items": {
    "/Lotus/Types/Items/MiscItems/PhotoboothTileCetusTown": [{ "k": "syndicate", "t": "Purchased from Ostron offerings (Rank 5: Kin)" }]
  },
  "vendors": { "Deimos/OtakLastWishManifest": "Otak" }
}
```

- `asOf`: day of the newest revision among the wiki pages. Places and texts are English, as on the wiki.
- `fragments`, `fighters`: game path → place. `songs`: game path → `place` (where the fragment is), `vendor` (who sells
  the song) and/or `how` (another way, e.g. a quest).
- `items`: game path → list of sources, each with a rough kind `k` (`market`, `baro`, `varzia`, `primeAccess`, `event`,
  `syndicate`, `vendor`, `nightwave`, `quest`, `drop`, `tribute`, `reward`, `default`, `unavailable`, `other`) and the
  text `t` from the wiki (cut at the first sentence when longer than 160 characters).
- `vendors`: vendor manifest (without `/Lotus/Types/Game/VendorManifests/`) → name of the vendor on the wiki, when at
  least three and more than half of its items match one vendor.
- `missing.json` (`tennodock-sources-missing`): per kind (`fragments`, `songs`, `fighters`, `captura`, `sigils`,
  `syandanas`, `ephemeras`) the number of items and the list of items without an entry, each with `path`, `name` and
  `since` (the day it was first seen without one).
- A run that reads fewer than a minimum, or fewer than half of the entries before, fails and keeps the files as they were.
  If the public export delivers almost no items, or one of the four rule files from public-export-plus is missing or
  almost empty, `missing.json` stays as it is. An incompatible change gets a new folder
  (`sources/v2/`).

### Other files

- `sources-file/`: the script (Node 22 or newer, no dependencies; `xz` for the public export) and its tests:
  `node --test "sources-file/**/*.test.mjs"`. Run it locally with `node sources-file/build.mjs`.
- `.github/workflows/sources.yml`: the weekly workflow. Run it by hand under *Actions › Sources › Run workflow*.

## Riven prices

`rivens/v1/prices.json` tells, per weapon and combination of riven stats, for how much similar rivens are offered on
warframe.market, and for how much rivens of each weapon really traded last week according to Digital Extremes. TennoDock
shows it on its My Rivens page, so the app itself never searches warframe.market for rivens.

- **What the range is:** the 25th to 60th percentile of the buyout prices of similar auctions (offers, not sales). Only
  auctions with a buyout price, changed since `since` (hotfix 44.1.3, when all weapons got the same disposition) and at
  most `maxAgeDays` (60) old. Joke prices are left out (above Q3 + 1.5 × IQR, but never below twice the median). An entry
  needs at least `minUnsure` (5) auctions; TennoDock calls it a rough guess below `minRange` (8).
- **Which combinations:** for each weapon, the pairs of its key stats (damage, multishot, critical chance and critical
  damage; shotguns also status chance; melee damage, critical chance, critical damage and attack speed). A search for a
  pair returns every auction with both stats, so one search gives the pair alone, the pair with each third stat that
  occurs, and the pair with any third stat. Each entry is split by the kind of curse: none, harmless or harmful.
- **Searches:** warframe.market returns at most 100 auctions per search. With 100, the workflow repeats the search for
  each of the three riven polarities (they do not affect the price); a part with 100 again also gets the most expensive
  ones. Popular and medium weapons (by the weekly popularity from Digital Extremes) are searched every 3 days, rarely
  traded ones every 7 days with two pairs (critical chance with critical damage, damage with critical chance), each weapon
  on a fixed day. About 500 searches a day, one every 8 seconds, at most 1,200 per UTC day over all runs (counted in
  `rivens/state.json`), with the User-Agent of this repository. After 180 minutes a run starts no new weapon and writes
  what it has, so the commit comes before the job's timeout. Sellers, notes and auction ids are never stored.
- **Roll luck:** the workflow computes how good each auction's values rolled (0 to 1), from the base values in the public
  export of Digital Extremes. Entries with at least 16 auctions also get ranges for windows of similar luck.
- **Weekly values:** `weeklyRivensPC.json` from Digital Extremes (www-static.warframe.com), built from real riven trades
  for platinum in the game, per weapon and rolled or unrolled, without stats. Fetched once per run.
- **Errors:** a weapon whose searches fail keeps its previous entries with their date. If warframe.market refuses the
  searches (403, a Cloudflare page, three errors in a row, five rate limits in one run) the run stops, commits what it has
  and fails afterwards (step *Report warframe.market*), so GitHub sends a mail. A much shorter weapon list (below 80 % of
  the last one) is ignored. An invalid file is never written. If the weekly file of Digital Extremes cannot be read for
  14 days, or does not change for 14 days, the step *Report weekly rivens* fails. `RIVENS_WFM=off` (repository variable)
  turns the searches off; then only the weekly values are updated. They need the weapon list from an earlier run with
  warframe.market (`rivens/state.json`), so the very first run has to search.
- TennoDock is not affiliated with Digital Extremes or warframe.market.

### Format (version 1)

```json
{
  "format": "tennodock-rivens",
  "v": 1,
  "asOf": "2026-11-09",
  "generatedAt": "2026-11-09T02:45:00Z",
  "source": "warframe.market, Digital Extremes",
  "since": "2026-10-22",
  "maxAgeDays": 60,
  "range": [0.25, 0.6],
  "minRange": 8,
  "minUnsure": 5,
  "luckWindow": 0.2,
  "deAt": "2026-11-09",
  "stats": ["WeaponCritChanceMod", "WeaponCritDamageMod", "WeaponFireIterationsMod"],
  "weapons": {
    "Weapons/Example/ExampleRifle": {
      "at": "2026-11-09",
      "de": [300, 100, 40, 80],
      "pairs": ["0.1", "0.2", "1.2!"],
      "c": {
        "0.1|n": [430, 470, 30, [405, 470, 515]],
        "0.1.2|h": [945, 1155, 60, [855, 1095, 1335], 0, { "5": [990, 1100, 20] }],
        "*0.1|s": [345, 365, 6]
      }
    }
  }
}
```

- `stats`: riven stat tags as in the game; entries refer to them by index. New tags are added at the end, existing
  indices never change. Melee rivens use their own tags for damage and faction damage (`WeaponMeleeDamageMod`, …), as
  in the game.
- `weapons`: game paths without the leading `/Lotus/`. `at`: day of the searches (missing for weapons with weekly values
  only). `de`: `[median rolled, popularity rolled, median unrolled, popularity unrolled]` from Digital Extremes, `null`
  where a row is missing; popularity is relative to the most traded weapon (100). `pairs`: the searched pairs, `!` when
  the search could not see every auction.
- `c`: entries keyed by `<stat indices>|<curse>`, curse `n` (none), `h` (harmless) or `s` (harmful). A key starting
  with `*` is the pair with any third stat (rivens with three stats). Each entry is
  `[low, high, count, [p10, median, p90] or 0, incomplete, luck windows]`; the spread only from 8 auctions, `incomplete`
  1 when no complete search covered it, luck windows keyed by their centre × 10 (`[low, high, count]`, at least 8). Short
  entries leave out trailing parts.
- A combination of a searched pair without an entry had fewer than 5 auctions. An incompatible change gets a new folder
  (`rivens/v2/`).

### Other files

- `rivens/state.json`: what the next run needs (weapon list for runs without warframe.market, pairs that had 100
  auctions, base values for the roll luck, searches of the current UTC day, a hash of the last weekly file). Not for apps.
- `rivens-file/`: the script (Node 20 or newer, no dependencies; `xz` for the index of the public export) and its tests:
  `node --test "rivens-file/**/*.test.mjs"`. Run it locally with `node rivens-file/build.mjs`; `RIVENS_BUDGET=20` limits
  the searches, `RIVENS_WFM=off` only updates the weekly values.
- `.github/workflows/rivens.yml`: the daily workflow. Run it by hand under *Actions › Rivens › Run workflow*.

## Color palettes

`palettes/v1/palettes.json` says for every color palette in the game whether a player can still get it: any time, only
at times (events, holidays, Baro Ki'Teer, Nightwave), or no longer. TennoDock marks missing palettes that are no longer
available, so a player can see whether they already have everything they can get.

- **Source:** the [WARFRAME Wiki](https://wiki.warframe.com/w/Color_Picker_Extension), page *Color Picker Extension*,
  checked against Digital Extremes' public export and
  [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus) (Market, bundles, vendors)
  and the world state (Varzia's permanent stock). Each entry names its sources and the day it was checked.
- **License:** the wiki content is licensed under
  [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). This file is a summary of it under the same
  license, in its own words; it names its source page and the license.
- **Updated:** by hand when palettes change (a few times a year). Built from the wiki by a workflow only later, once the
  wiki's operator has agreed in writing.
- TennoDock is not affiliated with Digital Extremes or the WARFRAME Wiki.

### Format (version 1)

```json
{
  "format": "tennodock-palettes",
  "v": 1,
  "asOf": "2026-11-08",
  "source": "wiki.warframe.com",
  "page": "https://wiki.warframe.com/w/Color_Picker_Extension",
  "license": "CC BY-NC-SA 3.0",
  "palettes": {
    "/Lotus/Types/StoreItems/SuitCustomizations/ColourPickerExampleA": { "a": "limited", "k": "baro", "src": ["wiki", "export"], "checked": "2026-11-08", "n": "Baro Ki'Teer" }
  }
}
```

- Keys are the game paths of the palettes.
- `a`: `buy` (any time: Market, Market bundle, Varzia's permanent stock), `limited` (comes back or only at times),
  `gone` (no longer available), `console` (only on consoles), `never` (never given to players), `unknown`.
- `k`: how or why: `market`, `bundle`, `varzia`, `event`, `seasonal` (Market on a holiday), `baro`, `nightwave`,
  `anniversary`, `promo`, `twitch`, `supporterPack`, `none`. Apps write their own text from `a` and `k`.
- `src`: `wiki`, `export` (public export or public-export-plus), `worldstate`. `checked`: the day the entry was checked.
  `n`: a short note for whoever maintains the file; apps do not show it.
- A palette that is not in the file is unknown, never gone. What the game data says right now (sold in the Market, Baro
  is here, an event is running) comes first. An incompatible change gets a new folder (`palettes/v2/`).

### Other files

- `palettes-file/`: a check of the file (Node 20 or newer, no dependencies) and its tests:
  `node --test "palettes-file/**/*.test.mjs"`. Run `node palettes-file/check.mjs` after every change.

## Cosmetics availability

`cosmetics/v1/availability.json` says for cosmetics that TennoDock cannot place from the game data alone whether a player
can still get them: any time (by a way the game data does not name), only at times, no longer, only on consoles, or never
(not a real collectible). TennoDock marks missing cosmetics with it, so a player can see what is left to get.

- **Source:** [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus) (MIT): paths,
  English names and descriptions by Digital Extremes, bundles, vendors and challenges. States come from fixed, tested
  patterns over these files (bundle and folder names, names, descriptions such as "awarded … during the … event") and from
  entries made by hand, each with a note, a source link and the day it was checked. No content from the WARFRAME Wiki.
- **Updated:** every Wednesday by a workflow. A commit only when an entry changes; most weeks there is none. Entries that
  are new as `gone`, `console` or `never` are listed by name in the commit message and as notices in the run, so someone
  can check them; a wrong one gets `"a": "unknown"` in `cosmetics-file/exceptions.json`.
- TennoDock is not affiliated with Digital Extremes.

### Format (version 1)

```json
{
  "format": "tennodock-cosmetics-availability",
  "v": 1,
  "asOf": "2026-11-18",
  "items": {
    "/Lotus/Upgrades/Skins/Clan/ExampleEventBadgeItem": { "a": "gone", "k": "event" },
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageExampleAccoladeGlyph": { "a": "now", "k": "accolade" },
    "/Lotus/Upgrades/Skins/Example/": { "a": "limited", "k": "seasonal" }
  }
}
```

- Keys are game paths as in the public export, or a folder ending in `/` (only from entries by hand); the longest matching
  key wins.
- `a`: `now` (any time, by a way the game data does not name), `limited` (comes back, not for sure), `gone` (no longer
  available), `console` (only on consoles), `never` (not a collectible for players in general: cut content, personal
  glyphs, ranking emblems, emblems of a role such as TennoGen artist or translator, other game clients).
- `k`: how or why. With `now`: `genetic` (random when incubating), `accolade` (Steel Path boss, solo), `coda`, `kuvaLich`,
  `sisters`, `tribute` (Daily Tribute). With `limited`: `seasonal` (Market on a holiday), `anniversary`, `conquera`,
  `moframe`, `baro`, `event`. With `gone`: `event`, `operation`, `promo`, `partner`, `convention`, `twitch`, `retired`.
  With `console`: `console`. With `never`: `cut`, `personal`, `special` (a role), `partner`. Apps write their own text from
  `a` and `k` and read unknown values as unknown.
- A cosmetic that is not in the file is unknown, never gone. What the game data says (sold in the Market, at a vendor, on
  sale right now) comes first. `asOf` changes only when an entry changes, so the file keeps its ETag between runs. Color
  palettes are in `palettes/v1/palettes.json`, not here. An incompatible change gets a new folder (`cosmetics/v2/`).

### Other files

- `cosmetics/v1/unknown.json`: cosmetics with neither a source nor a state, with the day since they are missing and their
  English name. A work list for entries by hand; apps do not load it.
- `cosmetics/v1/SOURCES.md`: where the data comes from.
- `cosmetics-file/`: the script (Node 22 or newer, no dependencies), the patterns (`lib/rules.mjs`), the entries by hand
  (`exceptions.json`) and the tests: `node --test "cosmetics-file/**/*.test.mjs"`. Run it locally with
  `node cosmetics-file/build.mjs` from the root of the repository. It reuses the rules of the app from
  `sources-file/lib/covered.mjs`.
- `.github/workflows/cosmetics.yml`: the weekly workflow. Run it by hand under *Actions › Cosmetics › Run workflow*. With
  `COSMETICS_ISSUE: 'on'` it opens an issue on the first run of a month with new cosmetics without a state.

## Event names

`events/v1/names.json` holds the names of Warframe events and operations, such as *Operation: Belly of the Beast* or
*Plague Star*. The game's world state names a running event only by a language key (`Goals[].Desc`); Digital Extremes
publishes no text for it. TennoDock looks the key up in this file to name the event on its Opportunities page. Without a
name it shows the event's currency instead.

- **Source:** the language files of [WFCD warframe-worldstate-data](https://github.com/WFCD/warframe-worldstate-data)
  (`data/languages.json` and `data/de/languages.json`). The script also reads Digital Extremes' public world state
  (`api.warframe.com`, the same host the app uses) so that a running event with an unusual key gets its name too.
- **License:** WFCD warframe-worldstate-data is licensed under the
  [MIT License](https://github.com/WFCD/warframe-worldstate-data/blob/master/LICENSE), copyright Matej Voboril. This file
  is an extract of it; the file names its source and the license.
- **Updated:** every 6 hours (01:41, 07:41, 13:41 and 19:41 UTC). A new file is written only when a name is added or
  changes (same file, same ETag, no new download in the app). Names are never removed: an event that comes back keeps
  its name.
- TennoDock is not affiliated with Digital Extremes or WFCD.

### Format (version 1)

```json
{
  "format": "tennodock-event-names",
  "v": 1,
  "asOf": "2026-11-23",
  "generatedAt": "2026-11-23T13:41:07Z",
  "source": "github.com/WFCD/warframe-worldstate-data",
  "license": "MIT",
  "names": {
    "/lotus/language/events/halloweennaberusname": { "en": "Nights of Naberus", "de": "Die Naberus Nacht" },
    "/lotus/language/jadeshadows/jadeshadowseventname": { "en": "Operation: Belly of the Beast" }
  }
}
```

- Keys are the language keys of `Goals[].Desc` in lower case; apps compare them in lower case.
- `en` is always there. `de` is there only when the German name differs; otherwise apps show `en`, as the game often does.
- Names are plain text, at most 80 characters, without control characters.
- `asOf` is the day of the last change. A run that reads fewer than 1,000 English entries or ends with fewer than 5
  names fails and keeps the file as it was. An incompatible change gets a new folder (`events/v2/`).

### Other files

- `events-file/`: the script (Node 20 or newer, no dependencies), the rules for event keys (`lib/event-names.mjs`) and
  the tests: `node --test "events-file/**/*.test.mjs"`. Run it locally with `node events-file/build.mjs`.
- `.github/workflows/events.yml`: the workflow every 6 hours. Run it by hand under *Actions › Event names › Run workflow*.

## Sortie names

`sorties/v1/names.json` holds the names of the Sortie and Archon Hunt bosses and of the Sortie modifiers, such as
*Councilor Vay Hek* or *Energy Reduction*. The game's world state names them only by a key (`Sorties[].Boss`,
`Variants[].modifierType`); Digital Extremes publishes no text for it. TennoDock looks the key up in this file to show the
boss, its faction and the modifier of each mission. Without a name it shows a readable form of the key instead.

- **Source:** `data/sortieData.json` and `data/de/sortieData.json` of
  [WFCD warframe-worldstate-data](https://github.com/WFCD/warframe-worldstate-data). Descriptions are not copied.
- **License:** WFCD warframe-worldstate-data is licensed under the
  [MIT License](https://github.com/WFCD/warframe-worldstate-data/blob/master/LICENSE), copyright Matej Voboril. This file
  is an extract of it; the file names its source and the license.
- **Updated:** once a day (03:19 UTC). A new file is written only when a name is added or changes (same file, same ETag,
  no new download in the app). Entries are never removed. The German names are a community translation by WFCD; whether
  they match the game's texts is unconfirmed.
- TennoDock is not affiliated with Digital Extremes or WFCD.

### Format (version 1)

```json
{
  "format": "tennodock-sortie-names",
  "v": 1,
  "asOf": "2026-12-04",
  "generatedAt": "2026-12-04T03:19:07Z",
  "source": "github.com/WFCD/warframe-worldstate-data",
  "license": "MIT",
  "bosses": {
    "SORTIE_BOSS_HEK": { "en": "Councilor Vay Hek", "faction": "FC_GRINEER" }
  },
  "modifiers": {
    "SORTIE_MODIFIER_LOW_ENERGY": { "en": "Energy Reduction", "de": "reduzierte Energie" }
  }
}
```

- Keys are exactly those of the world state: `SORTIE_BOSS_…` for bosses, `SORTIE_MODIFIER_…` for modifiers.
- `en` is always there. `de` is there only when the German name differs; otherwise apps show `en`.
- `faction` (bosses only) is the faction key of the world state: `FC_CORPUS`, `FC_GRINEER`, `FC_INFESTATION`, `FC_OROKIN` or
  `FC_NARMER`. A faction the script does not know is left out and logged.
- Names are plain text, at most 80 characters, without control characters.
- `asOf` is the day of the last change. A run that reads fewer than 15 English bosses or fewer than 20 modifiers fails and
  keeps the file as it was. A German file that cannot be read is logged; the run goes on with English and the German
  names already in the file. If the source is briefly unavailable (429, 5xx or no answer), a run asks up to three times,
  after 10 s and 20 s, before it fails. An incompatible change gets a new folder (`sorties/v2/`).

### Other files

- `sorties-file/`: the script (Node 20 or newer, no dependencies), the rules for the names (`lib/sortie-names.mjs`) and the
  tests: `node --test "sorties-file/**/*.test.mjs"`. Run it locally with `node sorties-file/build.mjs`.
- `.github/workflows/sorties.yml`: the daily workflow. Run it by hand under *Actions › Sortie names › Run workflow*.

## Update timeline

`updates/v1/` says which major Warframe update brought which item: warframes and all other masterables, mods, arcanes,
quests, cosmetics, glyphs and other flavour items, decorations and Incarnon adapters. TennoDock shows it as a timeline
with the image and the lead items of each update and marks what a player still misses from it.

- **Sources:** the patch notes of Digital Extremes (`www.warframe.com/en/patch-notes`, the list of updates with their
  names, dates and images), the public export parts in this repository (`public-export/v1/`, new items every day), and once
  for the backfill the Git history of [WFCD warframe-items](https://github.com/WFCD/warframe-items) (MIT, from June 2018)
  and of [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus) (MIT, from June 2024).
  With `UPDATES_WIKI: 'on'` (the default) items from before June 2018 get their update from the values WFCD takes from
  the WARFRAME Wiki (`introduced`) or from `introducedAt` of public-export-plus, and the list starts with "Vanilla". Later
  items take the wiki value too where it does not contradict the history (a source lists an item after its update, never
  before). With `'off'` items from before June 2018 share one entry "Update 22 and older".
- **Updated:** once a day (04:49 UTC): page 1 of the patch notes, new images, and items that are new in the public
  export go to the newest update (or its newest named partial update). A commit only when something changes. The whole
  timeline is rebuilt by hand (*Actions › Updates › Run workflow* with *backfill*) or on the first run.
- Images are the patch notes images of Digital Extremes as WebP (640 and 1280 pixels wide); each is downloaded once.
- TennoDock is not affiliated with Digital Extremes or WFCD.

### Format (version 1)

```json
{
  "format": "tennodock-updates",
  "v": 1,
  "asOf": "2026-12-13T06:12:00Z",
  "updates": [
    {
      "n": 44,
      "name": "Iceblade of Narin",
      "date": "2026-09-23",
      "link": "https://www.warframe.com/en/patch-notes/pc/44-0-0",
      "art": { "card": "art/44-1a2b3c4d-640.webp", "hero": "art/44-1a2b3c4d-1280.webp" },
      "lead": ["Powersuits/Example/Example"],
      "parts": [{ "v": "44.1", "name": "The Icebind", "date": "2026-10-07" }],
      "items": "recent"
    }
  ]
}
```

```json
{
  "format": "tennodock-update-items",
  "v": 1,
  "asOf": "2026-12-13T06:12:00Z",
  "updates": {
    "44": { "items": ["Powersuits/Example/Example"], "parts": { "44.1": ["Upgrades/Mods/Example/ExampleMod"] } }
  }
}
```

- `updates.json`: one entry per major update, newest first; `n: 0` is "Vanilla". `name` without "Update 45:", `date` the
  release day, `link` the patch notes page, `art` both image sizes (`<n>-<first 8 hex of the sha256 of the original>`),
  `lead` up to 3 lead items, `parts` named partial updates (oldest first), `syndicates` syndicates that came with the
  update, `items` the file with its paths. With `UPDATES_WIKI: 'off'` the last entry is `{ "n": 22, "older": true }`.
- `recent.json` holds the paths of the 4 newest major updates, `archive.json` all others. Paths are game paths without
  `/Lotus/`, sorted; each path is in one place only. An item stays where it first appeared.
- `asOf` changes only when the file changes. An incompatible change gets a new folder (`updates/v2/`).

### Other files

- `updates/v1/undated.json`: items the history cannot place, with the reason (`older`: before June 2018 without a wiki
  value, `coverage`: the source began to list them later, `ambiguous`, `conflict`, `unseen`, `orphan`) and their English
  name. A work list; apps do not load it.
- `updates/v1/notes.json`: the patch notes cards the script uses (title, date, image) and the updates from the wiki
  values. `updates/v1/art/sources.json`: each original image address with its hash, so no image is downloaded twice.
  Apps load neither.
- `updates-file/`: the script (Node 22 or newer, git, `cwebp`, no dependencies), the entries by hand (`manual.json`: names
  DE writes oddly, named partial updates, syndicates, lead items) and the tests: `node --test "updates-file/**/*.test.mjs"`.
  Run it locally with `node updates-file/build.mjs` from the root of the repository (daily mode; the backfill needs
  `BACKFILL=1`, `WFCD_DIR` and `PLUS_DIR`, see the workflow).
- `.github/workflows/updates.yml`: the daily workflow.
