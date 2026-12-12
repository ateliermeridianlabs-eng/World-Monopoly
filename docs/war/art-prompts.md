# Art prompts for Nano Banana (World Civilizations)

Ready to paste into Nano Banana (Google Gemini image model). The game currently uses emoji as placeholders. Output standard follows the existing tiles: 512x512 PNG, then convert to WebP (as the city tiles are) and put files in `assets/war/` with lowercase, hyphenated names (for example `assets/war/units/tank.webp`).

Tips:
- Generate one icon per prompt; ask for 2 to 4 variations and pick one.
- Keep the style suffix identical across a set so the icons match.
- If the background is not clean, follow up with: "Make the background fully transparent, keep the subject unchanged."
- Avoid real flags, logos and insignia; the prompts ask for neutral markings so any nation can use the same unit art (the UI tints by nation color).

## Status (2026-12-07)

All 36 images are in the game (`assets/war/`): 9 units, 8 buildings, 6 resources, 9 nation emblems, map background, title, victory and defeat banners. To re-import after regenerating any of them, keep the same folder layout and file names (`units/fighter-jet.png` and so on) and run `node scripts/import-war-art.mjs <folder>`. Nano Banana draws a fake checkerboard instead of real transparency; the script removes it. Small checker patches can remain where the background is fully enclosed (inside the shipyard gantry, for example).

The survival rework (2026-12-07) added 24 early-age icons, prompts 29 to 52 below. Until each file arrives the game shows an emoji for it. Missing files are skipped by the importer, so you can import a partial set at any time.

## v3 rebuild (2026-12-12)

The war game was rebuilt as a fictional-map survival game ("The Crown of Ten", see `DESIGN.md`). Prompts 53 to 98 at the bottom of this file cover what v3 adds: the Chief, the survival camp, wolves and tribes, the Crown gates and Throne, 8 landmarks, 10 realm emblems, season icons and map overlays. Notes on the older sets:

- Prompt 12 (gas field) and prompt 20 (natural gas) are no longer used: v3 dropped natural gas. Skip them.
- Prompt 28 (nine real-nation emblems) is replaced by prompts 84 to 93 (ten fictional realms). Do not use real flags.
- Prompt 29 (villager) now doubles as the survivors icon; prompt 39 (town center) is the town hall.
- Prompts 29 to 52 are still not made. They are still needed for v3, so make them first.
- The importer (`scripts/import-war-art.mjs`) has a fixed file list. The new files below need entries there and in the UI manifest; that is part of the integration work, so generate the images first and the wiring follows.

## Shared style suffix (append to every unit, building and resource prompt)

> Flat vector game icon, top-down three-quarter view, bold clean silhouette, thick dark outline, limited palette of olive green, steel grey and warm sand with one bright accent, soft single light from top left, no text, no letters, no numbers, no flags, no national insignia, centered with generous padding, transparent background, 512x512, consistent style for a strategy board game icon set.

## Units

1. **Infantry:** "A squad of three modern soldiers in helmets and body armor advancing with rifles, compact group silhouette." + suffix
2. **Artillery:** "A modern towed howitzer with long barrel raised at an angle, wheels and stabilizer legs visible." + suffix
3. **Tank:** "A modern main battle tank with turret turned slightly, wide tracks, long gun barrel." + suffix
4. **Fighter jet:** "A sleek modern twin-tail fighter jet seen from above at a slight angle, swept wings." + suffix
5. **Bomber:** "A large long-range strategic bomber with wide swept wings seen from above, four engines." + suffix
6. **Transport ship:** "A military amphibious transport ship with a flat deck carrying small landing craft, side view at three-quarter angle." + suffix
7. **Destroyer:** "A modern naval destroyer warship with a forward gun turret and angular superstructure, three-quarter view." + suffix
8. **Submarine:** "A modern attack submarine surfacing, conning tower visible, water splash at the bow." + suffix
9. **Aircraft carrier:** "A modern aircraft carrier with a flat flight deck, island tower on the right, two small jets on deck." + suffix

## Buildings

10. **Factory:** "An industrial factory with sawtooth roof and two smokestacks with light smoke." + suffix
11. **Oil well:** "An oil pumpjack beside a small storage tank." + suffix
12. **Gas field:** "A natural gas processing plant with a spherical storage tank and a small flare stack flame." + suffix
13. **Mine:** "An open-pit mine entrance with a headframe tower and a mine cart full of ore." + suffix
14. **Rare earth mine:** "A mining facility with glowing purple crystalline ore piles and a conveyor belt." + suffix
15. **Shipyard:** "A naval shipyard dry dock with a large gantry crane and a ship hull under construction." + suffix
16. **Airbase:** "A military airfield with a runway, a curved hangar and a small control tower." + suffix
17. **Research lab:** "A modern research laboratory building with a satellite dish and a glass dome." + suffix

## Resources (small, used in the top bar; ask for 256x256 if possible)

18. **Money:** "A neat stack of gold coins next to a banknote bundle." + suffix
19. **Oil:** "A black oil barrel with a single oil drop above it." + suffix
20. **Natural gas:** "A blue gas flame rising from a pipe valve." + suffix
21. **Metals:** "Three stacked steel ingots with a metallic sheen." + suffix
22. **Rare earths:** "A cluster of glowing violet crystals on a rock." + suffix
23. **Research points:** "A glowing atom symbol above an open notebook." + suffix

## Map and screens (no style suffix; use these as written)

24. **World map background:** "Stylized top-down world ocean texture for a strategy game map, deep navy blue water with subtle wave lines and faint latitude and longitude grid, no land, no text, seamless edges left and right, 2340x1200, calm and dark so colored territories on top stand out."
25. **Title screen art:** "Cinematic illustration for a modern strategy game title screen: a war room table with a glowing holographic world map, silhouettes of generals around it, aircraft carriers and fighter jets faintly visible through a large window at dusk, dramatic teal and orange lighting, no text, no flags, no logos, 1920x1080."
26. **Battle result banner (victory):** "Wide banner illustration of a sunrise over a battlefield with tanks on a ridge and jets overhead, heroic mood, warm gold light, no text, no flags, 1600x400."
27. **Battle result banner (defeat):** "Wide banner illustration of a smoky battlefield at dusk with damaged vehicles, somber blue-grey mood, no text, no flags, no gore, 1600x400."

## Nation emblems (optional, avoid real flags)

28. Per nation, replace NAME and COLOR: "A simple heraldic shield emblem for a fictional strategy game faction called NAME, main color COLOR, abstract geometric pattern with a star, flat vector, thick outline, no text, no real flag, transparent background, 512x512."
   - Japan #d6455d, China #e8590c, Russia #8e3b46, Germany #495057, United Kingdom #3b5bdb, United States #1c7ed6, South America #2f9e5b, Africa #c9822b, Australia #e0a526.

## Early ages (survival rework, 2026-12-07)

Save each image as PNG into `~/Downloads/war-art/` under the folder and file name shown in brackets, then run `node scripts/import-war-art.mjs ~/Downloads/war-art` (or ask Claude to import it). Same rendering rules as the modern set, warmer palette:

> Flat vector game icon, top-down three-quarter view, bold clean silhouette, thick dark outline, limited palette of warm brown, stone grey, leaf green and sand with one bright accent, soft single light from top left, no text, no letters, no numbers, no flags, no symbols of real peoples or religions, centered with generous padding, transparent background, 512x512, consistent style for a strategy board game icon set.

### Early units

29. **Villager** [`units/villager.png`]: "A simple early settler in a plain tunic carrying a wooden basket on the back and a stone axe in hand." + early suffix
30. **Clubman** [`units/clubman.png`]: "A rugged early warrior in fur clothing raising a heavy wooden club." + early suffix
31. **Raft** [`units/raft.png`]: "A small log raft tied with rope, a wooden paddle and a short mast with a hide sail." + early suffix
32. **Spearman** [`units/spearman.png`]: "A bronze age soldier with a round wooden shield and a long spear with a bronze tip." + early suffix
33. **Archer** [`units/archer.png`]: "An archer in a leather vest drawing a wooden longbow, quiver of arrows on the back." + early suffix
34. **Galley** [`units/galley.png`]: "An ancient wooden war galley with a row of oars, one square sail and a ram at the bow, three-quarter view." + early suffix
35. **Swordsman** [`units/swordsman.png`]: "An iron age soldier in chainmail with a rectangular shield and a short iron sword, helmet with cheek guards." + early suffix
36. **Cavalry** [`units/cavalry.png`]: "A rider in leather armor on a galloping brown horse, holding a lance, three-quarter view." + early suffix
37. **Catapult** [`units/catapult.png`]: "A wooden siege catapult with a throwing arm pulled back and a stone in the bucket, on wooden wheels." + early suffix
38. **Frigate** [`units/frigate.png`]: "A three-masted wooden sailing warship with white sails and a row of cannon ports, three-quarter view." + early suffix

### Early buildings

39. **Town center** [`buildings/town-center.png`]: "A wooden longhouse village hall with a thatched roof, a palisade fence around it and a small fire pit in front." + early suffix
40. **House** [`buildings/house.png`]: "A small round hut with mud walls and a thatched cone roof, a wooden door." + early suffix
41. **Farm** [`buildings/farm.png`]: "A small field of golden wheat rows with a wooden fence and a scarecrow." + early suffix
42. **Lumber camp** [`buildings/lumber-camp.png`]: "A forest clearing with a stack of cut logs, a tree stump with an axe in it and a small lean-to shelter." + early suffix
43. **Quarry** [`buildings/quarry.png`]: "A rocky stone quarry with cut grey blocks stacked beside a pickaxe and a wooden ramp." + early suffix
44. **Dock** [`buildings/dock.png`]: "A wooden pier on posts over water with a small boat moored and coiled rope." + early suffix
45. **Barracks** [`buildings/barracks.png`]: "A sturdy wooden barracks with a stone base, a weapon rack of spears and shields outside, plain cloth banner without symbols." + early suffix
46. **Market** [`buildings/market.png`]: "An open market stall with a striped cloth awning, baskets of fruit and grain and a balance scale." + early suffix
47. **Library** [`buildings/library.png`]: "A small stone library with columns at the entrance, scrolls and books visible through an open door." + early suffix
48. **Workshop** [`buildings/workshop.png`]: "A craftsman workshop with a wooden roof, an anvil, a workbench with tools and a half-built wooden wheel." + early suffix

### Early resources (ask for 256x256 if possible)

49. **Food** [`resources/food.png`]: "A roasted meat leg next to a loaf of bread and a bunch of wheat." + early suffix
50. **Wood** [`resources/wood.png`]: "Three cut logs stacked in a small pyramid, visible tree rings on the ends." + early suffix
51. **Stone** [`resources/stone.png`]: "A small pile of rough grey stone blocks." + early suffix
52. **Population** [`resources/population.png`]: "Three simple people silhouettes standing together, the middle one slightly taller." + early suffix

Tips for this set: generate the villager first, then attach it to later prompts with "match the style of this image" so the set stays consistent.


## v3 additions (2026-12-12)

Same workflow as the early ages: save each PNG into `~/Downloads/war-art/` under the folder and file name in brackets (the same folders as before, plus `landmarks/` and `overlays/`), then import. New folders and files are not in the importer yet (see the v3 note at the top), so keep the exact names.

Use the early-age suffix for everything marked "+ early suffix" (warm palette, defined above under "Early ages"). Landmarks and Crown art use the same suffix with one change noted in each section. Tip: generate the Chief (53) first and attach it to later character prompts with "match the style of this image".

### Survival start and wildlife

53. **Chief** [`units/chief.png`]: "A weathered tribal chief in a fur-trimmed cloak and a simple leather headband, holding a tall wooden staff topped with a carved bone, standing proudly, calm confident face." + early suffix
54. **Scout** [`units/scout.png`]: "A lean young scout in light leather clothes with a small hide pack, one hand shading the eyes, a short walking stick in the other, mid-stride." + early suffix
55. **Survivors at camp** [`units/survivors.png`]: "Three simple people in rough clothes huddled close around a small fire, one warming hands, one holding a bowl, one watching the dark, from above at three-quarter angle." + early suffix
56. **Campfire** [`buildings/campfire.png`]: "A ring of grey stones around a small crackling campfire with logs leaning over it, a few embers and a thin trail of smoke." + early suffix
57. **Hut** [`buildings/hut.png`]: "A small hut of woven branches and hide with a low arched door and a smoke hole on top, a firewood stack beside it. Clearly simpler and more primitive than the mud-walled house." + early suffix
58. **Storehouse** [`buildings/storehouse.png`]: "A raised wooden storehouse on stilts with a plank roof, sacks and baskets stacked below and a ladder up to the door." + early suffix
59. **Palisade** [`buildings/palisade.png`]: "A short section of sharpened wooden log fence with a simple gate and a rope lashing, two logs leaning in front." + early suffix
60. **Stone walls** [`buildings/stone-walls.png`]: "A thick grey stone wall section with a crenelated top and a small square tower at one end, mortar lines visible." + early suffix
61. **Stable** [`buildings/stable.png`]: "A wooden stable with an open half door, a horse head looking out, a hay bale and a feed trough." + early suffix
62. **Wolves** [`units/wolves.png`]: "Two grey wolves, one standing with lowered head and bared teeth, one snarling beside it, shaggy fur, alert glowing eyes, no blood." + early suffix
63. **Wolf den** [`buildings/wolf-den.png`]: "A dark cave mouth under a rocky outcrop with scattered bones and paw prints in front, dead branches around, ominous but not gory." + early suffix
64. **Tribe camp** [`buildings/tribe-camp.png`]: "A neutral tribal camp of three hide tents around a fire pit, carved wooden posts with skulls of animals, a drying rack of furs, plain unmarked banners." + early suffix
65. **Tribe warrior** [`units/tribe-warrior.png`]: "A wild tribal warrior with face paint, a hide shield and a stone-headed spear, crouched ready to fight, no symbols of any real people." + early suffix

### Crown, Throne and isles

Use the early suffix but swap the accent for gold, so the contested center feels special.

66. **Crown gate** [`buildings/crown-gate.png`]: "A massive ancient stone gateway with two tall pillars and a heavy lintel, carved with simple geometric patterns, golden light glowing in the arch, moss on the stones, a short stone road leading to it." + early suffix with a gold accent
67. **Crown gate, oil-rich** [`buildings/crown-gate-oil.png`]: "The same ancient stone gateway with a dark oil seep pooling at its base and a small wooden derrick beside it." + early suffix with a gold accent. Attach prompt 66 and say "match this image".
68. **Crown gate, rare-vein** [`buildings/crown-gate-rare.png`]: "The same ancient stone gateway with glowing violet crystal veins growing out of the rock beside it." + early suffix with a gold accent. Attach prompt 66 and say "match this image".
69. **The Throne** [`buildings/throne.png`]: "A giant carved stone throne on a circular stepped platform of nine rings, a golden crown floating faintly above the seat, ancient and imposing, no faces, no real symbols." + early suffix with a gold accent
70. **Isle** [`buildings/isle.png`]: "A small tropical island with a sandy beach, a few palm trees and a rocky hill with a hidden treasure chest glimpse, surrounded by a ring of shallow turquoise water." + early suffix
71. **Rebel band** [`units/rebel-band.png`]: "A small band of three ragged fighters in mismatched armor around a torn plain banner on a stick, defiant stance, dusty colors, no real insignia." + early suffix

### Landmarks (8)

Age-up landmarks built in the capital. Size 512x512, one building each, same early suffix with the palette pushed one step more majestic. Folder `landmarks/`.

72. **Granary Mound** [`landmarks/granary-mound.png`]: "A large earthen mound topped with a round thatched granary on stilts, sacks of grain stacked at the base, a ramp leading up, golden wheat around it." + early suffix
73. **War Totem** [`landmarks/war-totem.png`]: "A tall carved wooden war totem with stacked animal faces, bronze spearheads set into its sides, feathers and red ribbons, standing on a ring of stones, no real religious symbols." + early suffix
74. **Great Forge** [`landmarks/great-forge.png`]: "A large stone-and-brick forge building with a glowing furnace mouth, a chimney with smoke, a big anvil outside and racks of iron bars." + early suffix
75. **Merchant Hall** [`landmarks/merchant-hall.png`]: "A grand two-story timber and stone merchant hall with a balcony, striped awnings, a hanging scales sign, crates and coin chests at the door." + early suffix
76. **Royal Academy** [`landmarks/royal-academy.png`]: "A stately domed academy building with columns, a telescope on a small tower and stacks of books on the steps, warm lantern light in the windows." + early suffix
77. **Arsenal** [`landmarks/arsenal.png`]: "A long brick arsenal with large arched doors, cannons and crates of ammunition outside, a crane lifting a barrel, sturdy and industrial." + early suffix
78. **Grand Parliament** [`landmarks/grand-parliament.png`]: "A grand parliament building with a central dome, a long colonnade, wide steps and two flag poles flying plain cloth with no symbols." + early suffix
79. **Strategic Command** [`landmarks/strategic-command.png`]: "A modern command bunker complex with a radar dish, a control tower and a concrete shelter half buried in a hill, antennas and a glowing map-room window." + early suffix

### Season icons (small, ask for 256x256)

HUD and tooltip icons. Folder `resources/`.

80. **Spring** [`resources/season-spring.png`]: "A young green sprout with two leaves and a tiny blossom." + early suffix
81. **Summer** [`resources/season-summer.png`]: "A bright sun with short rays over a small golden wheat stalk." + early suffix
82. **Autumn** [`resources/season-autumn.png`]: "A single orange and red autumn leaf with a small pumpkin next to it." + early suffix
83. **Winter** [`resources/season-winter.png`]: "A large six-pointed snowflake over a small pile of snow." + early suffix

### Realm emblems (10 fictional realms)

Replace the nine real-nation emblems. These realm names come from the map spec; the final names and colors live in `data/war/realms.json`, so if that file differs, use its names and colors instead. The UI also shows a letter on each emblem for color-blind players, so keep the shape simple and do not draw the letter yourself.

Prompt: "A simple heraldic shield emblem for a fictional strategy game realm called NAME, main color COLOR, with SYMBOL as the central abstract symbol, flat vector, thick dark outline, no text, no letters, no real flag, no real coat of arms, transparent background, 512x512." Save to `emblems/NAME-lowercase.png`.

84. **Ashvale** `#b5473a`, SYMBOL: a rising ash cloud over a green valley [`emblems/ashvale.png`]
85. **Brightmoor** `#d9a21b`, SYMBOL: a low sun over a heath [`emblems/brightmoor.png`]
86. **Cindral** `#e07a2e`, SYMBOL: a flame above a coal ring [`emblems/cindral.png`]
87. **Duskmere** `#6b4fa0`, SYMBOL: a crescent moon over still water [`emblems/duskmere.png`]
88. **Embersky** `#c2416e`, SYMBOL: sparks rising into a red sky [`emblems/embersky.png`]
89. **Frosthold** `#7fb3df`, SYMBOL: a snowflake over a stone tower [`emblems/frosthold.png`]
90. **Greywater** `#2f6f8f`, SYMBOL: three wave lines under a rain cloud [`emblems/greywater.png`]
91. **Hollowpine** `#3f8a4a`, SYMBOL: a hollow pine tree trunk [`emblems/hollowpine.png`]
92. **Ironreach** `#62626e`, SYMBOL: an iron fist gripping a hammer [`emblems/ironreach.png`]
93. **Jadecliff** `#24a38a`, SYMBOL: a jade stone atop a cliff edge [`emblems/jadecliff.png`]

These colors are copied from `data/war/realms.json` (the map and UI use the same ones). If that file changes, use its colors.

### Map and overlays (no style suffix; use as written)

94. **Map parchment** [`screens/map-parchment.png`]: "A stylized hand-drawn parchment map background for a fantasy strategy game, warm tan paper with soft darker edges, faint compass lines and tiny sea monsters near the border, no land shapes, no text, no letters, seamless left and right, calm low contrast so colored territories on top stand out, 2340x1500."
95. **Outer sea texture** [`screens/outer-sea.png`]: "Top-down deep teal sea texture with subtle wave lines and soft foam streaks for a fantasy strategy map, no land, no text, seamless edges, calm and slightly dark, 2340x1500."
96. **Winter overlay** [`overlays/winter.png`]: "A transparent overlay for a strategy map: soft white-blue snow haze at the edges, scattered snowflakes, a gentle cold vignette, fully transparent in the middle so the map shows through, no text, 2340x1500."
97. **Fog of war tile** [`overlays/fog.png`]: "A seamless tileable dark grey-blue fog or cloud texture with soft wisps, semi-transparent, no hard shapes, no text, 1024x1024."
98. **Title screen v3** [`screens/title-v3.png`]: "Cinematic illustration for a fantasy survival strategy game title screen: a lone traveler with a staff beside a small campfire in a dark valley at night, far on the horizon a glowing golden crown-shaped gateway on a mountain under a huge starry sky, teal and gold lighting, no text, no flags, 1920x1080."

### Counting what is needed

New for v3: 46 prompts (53 to 98). With the 24 early-age prompts (29 to 52) that are still not made, that makes 70 images for a fully illustrated v3. If you only want a minimum set: 53, 56, 57, 62, 66, 69, 72 to 79 and 84 to 93 cover the new things the map will show first; everything else keeps its emoji.

## Realm edges (2026-12-12)

Each realm now has its own edge (ability), shown today as an emoji badge in the top bar, Age tab, setup and diplomacy table. Optional: replace the emoji with small badges. Ask for 256x256, append the shared style suffix, and save as `edges/<realm id>.png`. The importer and UI manifest need entries for them (not wired yet).

99. **Forgeborn (Ashvale)** [`edges/ashvale.png`]: "A blacksmith hammer crossed over an ore-veined rock with glowing ember sparks."
100. **Open Roads (Brightmoor)** [`edges/brightmoor.png`]: "A winding dirt road through golden wheat fields toward a small milestone."
101. **Black Gold (Cindral)** [`edges/cindral.png`]: "A bubbling black tar pit with a wooden derrick and a lump of slag stone beside it."
102. **Fenfolk (Duskmere)** [`edges/duskmere.png`]: "A reed basket full of mushrooms and berries resting on mossy marsh ground."
103. **Horse Lords (Embersky)** [`edges/embersky.png`]: "A rearing horse head in profile with a flowing mane and a simple bridle."
104. **Mountain Folk (Frosthold)** [`edges/frosthold.png`]: "A round shield in front of a snowy mountain peak."
105. **Seafarers (Greywater)** [`edges/greywater.png`]: "A small sailing ship on a curling wave with a fish leaping beside it."
106. **Longbows (Hollowpine)** [`edges/hollowpine.png`]: "A tall wooden longbow with a nocked arrow in front of a pine tree."
107. **Stonewrights (Ironreach)** [`edges/ironreach.png`]: "A mason's chisel resting on a neatly cut stone block."
108. **Jade Traders (Jadecliff)** [`edges/jadecliff.png`]: "A pair of balance scales with a jade stone on one side and gold coins on the other."
