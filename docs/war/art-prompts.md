# Art prompts for Nano Banana (World War: Strategy)

Ready to paste into Nano Banana (Google Gemini image model). The game currently uses emoji as placeholders. Output standard follows the existing tiles: 512x512 PNG, then convert to WebP (as the city tiles are) and put files in `assets/war/` with lowercase, hyphenated names (for example `assets/war/units/tank.webp`).

Tips:
- Generate one icon per prompt; ask for 2 to 4 variations and pick one.
- Keep the style suffix identical across a set so the icons match.
- If the background is not clean, follow up with: "Make the background fully transparent, keep the subject unchanged."
- Avoid real flags, logos and insignia; the prompts ask for neutral markings so any nation can use the same unit art (the UI tints by nation color).

## Status (2026-12-06)

All 36 images are in the game (`assets/war/`): 9 units, 8 buildings, 6 resources, 9 nation emblems, map background, title, victory and defeat banners. To re-import after regenerating any of them, keep the same folder layout and file names (`units/fighter-jet.png` and so on) and run `node scripts/import-war-art.mjs <folder>`. Nano Banana draws a fake checkerboard instead of real transparency; the script removes it. Small checker patches can remain where the background is fully enclosed (inside the shipyard gantry, for example).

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

When you have images, drop them in `/mnt/project-files/war-art/` or the repo, and the UI can switch from emoji to the icons.
