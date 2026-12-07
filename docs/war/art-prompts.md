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

