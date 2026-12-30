# Serpent Sorcery

A top-down action roguelite for desktop and phone browsers. One hand steers a wizard snake that never stops moving; the other hand draws magic sigils with the mouse (or a finger) to cast spells. Survive as long as you can across four maps, each several screens across, where the camera follows the serpent and every pillar, wall and fallen statue hurts to run into. Your snake grows longer and stronger, learns new sigils and evolves its spells, and each map sends ever nastier foes of its own, including a rival Archmage serpent at 5:00. Defeat it and a way down opens to the next map: from the Sunken Ruins to the Mycelium Hollows, the Rimefrost Catacombs and the Ember Depths. Beyond the last waits the Archmage Ascendant: defeat it to win the run, then claim the victory or play on into the endless depths. Shrines, rifts, cursed chests and merchants by the landmarks offer choices along the way. Before each run you pick a wizard and, if you dare, curses that raise the reward; or play the daily run, the same for everyone that day.

## Setup

Requires Node 18+.

```bash
npm install
npm run dev        # http://localhost:5173 (add ?inspector to look at any sprite or effect without playing)
npm test           # unit tests (recognizer, progression, persistence, movement, touch, music, hit-stop, recap, spells, depth, clean casts, Constrict, options, practice, maps, terrain, camera, navigation, breakables, buffs, descent, hazards, every map's foes and bosses, the Ascendant, sites, the daily run, achievements, records, the inspector)
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
npm run playtest   # ~6 min end-to-end play-test in a headless Edge/Chrome
npx vite-node scripts/balance.ts   # a bot plays every map headlessly; damage taken by kind, per map
node scripts/make-icons.mjs        # redraw the home-screen icons in public/icons from the game's sprites
node scripts/shop-icons.mjs        # redraw the shop's icons into src/ui/shopIcons.ts (--sheet out.png for a contact sheet)
node scripts/make-bold-w.mjs       # redraw the bold W that stands in for Silkscreen Bold's (src/ui/fonts)
```

On Windows PowerShell with script execution disabled, `npm` itself is blocked (`npm.ps1 cannot be loaded`). Use `npm.cmd` instead (for example `npm.cmd run dev`), or run the commands from Command Prompt or Git Bash.

### End-to-end play-test

`npm run playtest` starts its own dev server and drives an installed Edge or Chrome with real browser input through the DevTools Protocol. Keys are actually held down while the mouse draws multi-point strokes. It checks:

- steering, diagonals, U-turns, and the heading staying put after keys are released
- drawing V, circle and line sigils *while* steering
- aiming from the current head, cooldown feedback, rejected scribbles and clicks
- Escape, focus loss and resize handling
- every sound sample loading, music start/mute/duck/slider behavior
- the boss warning hushing the music, the Ruins' boss theme crossfading in, the freeze and slow motion when the boss dies, the victory sting and then the Hollows' music rising on the way down, the Hollows playing its own theme, and the development jukebox taking over and handing back
- drawing an unlearned triangle, then learning the triangle and zigzag sigils from level-up cards and casting them with real strokes, the ward blocking a real hit, frost slowing a foe, and an evolution card turning Arcane Bolt into Arcane Lance
- the boss's fall clearing the field and opening a way down (with an arrow while it's off-screen), and steering into it with a real key to reach Depth 2, the Mycelium Hollows, with its banner
- the big map: the camera following the serpent and Steady camera centring it, the aim staying on the world point pressed while the view scrolls, steering into a pillar with a real key (a bounce, 8 damage, recorded as the pillar), the boss clearing marked half a minute early with an arrow at the edge of the view, the minimap turned off and on with real clicks (checked in canvas pixels), a screenshot of every landmark, and frame times while the view races across the whole map; then each deeper map's landmarks, its own theme playing, and frame times racing across it, ice on the Frozen Lake halving the turn rate, and brambles in the Hollows stinging and named in the recap
- the trail reading a real V's first leg as a line and the finished stroke as a V, a careful V casting as Perfect or Clean, and a real WASD circle around a brute showing the loop hint and then Constricting it
- breakables: running into an urn smashes it for crystals, real Bolt strokes break a reliquary for a buff, the HUD chip counting down, Quickening speeding cooldowns by half, and a heart healing
- an autopilot run with level-ups through death, foes spawning just outside the view (never on screen) and staying around the serpent, breakables giving at most 15% of the XP, music layers building as the arena fills, the death recap, the reward banked once, and an instant restart
- the setup screen: the atlas showing the maps reached and the rest as silhouettes, the menu music following the start map, a reached map's theme played with a real click on Listen and stopped again, locked and unlocked wizards, picking Frostcoil and a curse with real clicks, the run starting with them, and the curse multiplying the banked shards
- shop purchases and reload persistence
- the options screen: toggles, sliders and rebinding set with real clicks and keys and saved, a key taken from another action, Esc cancelling a rebind, the run steering with the new key (and not the old one), 50% game speed advancing the run at half speed, and canvas pixels showing a struck foe not flashing white with reduced flashing and a charge lane and a vent's circle painted in hazard yellow with colorblind-safe warnings
- the sigil practice room: the live reading while drawing, a V graded as Forked Lightning, a square drawn for the triangle explaining that it has 4 corners, and the tally of attempts
- touch screens: a phone held sideways (the close-up view across the whole width, a slim HUD) and upright (a two-row HUD), a thumb steering while another finger draws a Bolt with real touch input, a phone starting with auto-aim on, a Bolt drawn on one side missing a brute on the steering side until auto-aim is switched on in the pause menu's options and then hitting it, auto-aim sending a Bolt at a reliquary on the steering side, the fullscreen button taking the page fullscreen and back with a tap while the run plays on, a tap casting the ultimate, and the manifest, icons and service worker for installing
- the Archmage Ascendant: Pyrecoil's fall raising it to the finale's music, its frost phase, the victory screen, playing on into the next loop, and the won run banked as a victory with its achievement
- shrines, merchants, cursed chests and rifts entered with a real key: a pact and a ware taken with real clicks, the chest's curse and the rift's count on the HUD, and the rift's relic
- the daily run with the day's wizard and curse, its score and the day's best, and the Hall of Records' achievements and bestiary
- a 400-action random keyboard/mouse fuzz asserting that permanent upgrades only change through a "Learn" click

Screenshots and `results.json` go to `playtest-output/`. Set `PLAYTEST_BROWSER` to use a different Chromium-based browser and `AUTOPILOT_SECONDS` to shorten the run.

## Desktop build (Steam)

`desktop/` is the game as a Windows program for Steam: the web build (`dist/`) in Electron, in a package of its own so the web project's install never downloads Electron. On the desktop:
- **The save** is a file Steam Cloud can sync: `%APPDATA%\Serpent Sorcery\saves\save.json`, with the save before it kept as `save.json.bak`.
- **Steam:** achievements unlock on Steam, and Steam's overlay works (Shift+Tab).
- **The window** opens fullscreen. F11 and Alt+Enter toggle it, and the title has a Quit button.

Without Steam running, it plays as usual without them. `docs/steam.md` lists what to set up on Steamworks.

```bash
npm run desktop:install    # once: Electron, electron-builder, esbuild and steamworks.js, into desktop/
npm run desktop            # build the game and run it in the program
npm run desktop:dev        # the program on the dev server, with live reloading
npm run desktop:package    # desktop/release/win-unpacked/, with "Serpent Sorcery.exe": the folder Steam ships
npm run desktop:typecheck  # type-check desktop/
npm run desktop:check      # package it, then check the real .exe end to end (~1 min)
```

`npm run desktop:check` launches the packaged program three times with a temporary data folder and a stand-in for Steam, and drives it over Chromium's remote debugging. It checks:
- the title draws, with its fonts and a Quit button;
- the save is written to the file and loads back after a relaunch;
- the save's achievements go to Steam;
- the window opens fullscreen and then as it was left;
- Backup & Restore says the save is kept;
- the page can't navigate away;
- Quit closes the program with the save intact.

A real save is never touched.

## Controls

| Input | Action |
| --- | --- |
| **W A S D** (or arrows) | Point the snake up / left / down / right. Hold two for diagonals. Release to keep the current heading. |
| **Hold left mouse** | Draw a sigil anywhere over the map. Where you *press* becomes the aim target, and it stays on that spot of the map while the view scrolls. |
| **Release** | Recognize the sigil and cast. |
| **Esc** | Pause / resume (focus loss also pauses) |
| **M** | Mute everything (volume sliders are on the title screen and pause menu) |
| **Space** (or **Q**) | Cast your wizard's ultimate once it's charged (or click its card at the bottom of the screen) |
| **Options** | Rebind every key above except Esc; see [Options](#options) |
| **1 / 2 / 3 / 4** | Pick a level-up card (or a relic on the way down) |
| **R / B / X** | On a level-up: reroll, banish a card, or skip it and heal |
| **Enter** (title) | Play with the saved wizard and curses; **Wizard & Curses** changes them |
| **R / Enter** | Play again from the game-over screen |
| **Touch: left thumb** | Hold anywhere on the left of the screen and slide the way to go (any angle); the stick follows a long drag. **Steer with the right thumb** in Options swaps sides. |
| **Touch: other hand** | Draw a sigil anywhere else, while steering. Spells aim at the nearest foe or breakable (**Auto-aim**, on by default on a phone), so what's on the steering side can be hit too. Tap the ultimate's card to cast it. |

### Sigils

| Draw | Spell | Effect |
| --- | --- | --- |
| Straight line (any direction) | **Arcane Bolt** | Fast projectile from the head toward your target; hits the first enemy (more with Piercing). |
| V (opening roughly upward, tilt up to ~60°) | **Forked Lightning** | Strikes an enemy near the aimed direction, then chains to nearby enemies. |
| Circle (either direction) | **Arcane Nova** | Shockwave centered on the snake. Knocks enemies back and dispels enemy shots. |
| Triangle (any rotation, either way round) | **Arcane Ward** | A shield around the head that blocks the next hit (walls still sting) and shoves nearby foes away, for 8 s. |
| Zigzag (Z, N, W or longer, any direction) | **Frost Field** | Freezing ground at your target for 5 s: foes inside move and attack at 45% speed, take damage over time, and enemy shots crawl through it. |
| Square (any rotation, either way round) | **Fireball** | A ball of fire flies to your target (or bursts on the first foe in its way) and explodes in an 80 radius: damage, knockback, a 1 s stagger (stuns the foe, bosses excepted) and burning for 3.5 s. It leaves burning ground for 3 s that hurts foes, never you. Cooldown 5 s. *Cinderscale's own; learned by other serpents once Cinderscale is unlocked.* |
| Spiral (inward or outward, at least 1.75 turns) | **Sporeburst** | A pod lobbed at your target bursts into a spore cloud (100 radius, 4 s) that poisons foes inside and slows them by 45% while they stand in it (1 s after), and the poison lingers 2.5 s. A foe that dies poisoned bursts and passes 80% of its poison to foes within 110. Cooldown 6 s. *Sporefang's own; learned by other serpents once Sporefang is unlocked.* |

Each wizard starts a run knowing three sigils. Drawing one you haven't learned says so and costs nothing. From level 3, level-up cards offer the missing sigils (guaranteed on levels 3, 6, 9 and so on while any are unknown); their own upgrades (Warding Runes, Deep Frost, Virulence, Kindling) only appear once you know them. Fireball and Sporeburst join the pool only once their wizard (Cinderscale, Sporefang) is unlocked.

**Aiming is independent of the stroke's shape.** On mouse-down the cursor's arena position is recorded and marked with a reticle, with a faint dashed guide from the head. On release, Bolt and Lightning fire from the snake's **current** head toward that recorded point, and Frost Field lands on it, so the snake can keep moving while you draw. If you press within ~48 units of the head, spells fire along the current heading instead.

**Auto-aim** (an option, on by default on phones and tablets) sends Bolt, Lightning and Frost Field to the nearest foe in view instead, wherever the stroke is drawn: one a bolt can reach (nothing solid in between) if there is one, never one underground. Bolt and Frost Field, which break things, count urns and reliquaries too, so whichever is nearest, foe or breakable, is hit; Lightning, which only strikes foes, keeps to foes. While you draw, brackets lock onto the pick in place of the reticle (for the stroke as read so far), and the dashed guide runs to them. With nothing in view, the spell goes where you pressed. It is there because on a phone the steering thumb covers its side of the screen, where a stroke can't begin.

**Clean casts.** While you draw, the stroke is read about 16 times a second: the trail takes the colour of the spell it currently reads as (grey if you haven't learned it), and a label by the pen names it and how cleanly it's drawn. On release, a **Perfect** sigil casts at +35% power and a **Clean** one at +15% (damage, plus duration for the Ward and size for Frost Field). The grade comes from the recognizer's confidence, compared with per-sigil thresholds in `CLEAN_CAST` (each sigil's scores spread differently: a careful line scores about 0.99, a careful circle about 0.88). They were set from thousands of randomized strokes so that Perfect is roughly the best third of careful strokes. The game-over recap counts your perfect and clean sigils.

Each spell has its own cooldown. An unrecognized stroke shows "Sigil unclear" and costs nothing. A recognized spell that is still recharging shows "… recharging 1.2s" and shakes its HUD card. Tiny drags and clicks are ignored silently.

## The maps

A run goes through four maps in order, one per Archmage: the **Sunken Ruins**, the **Mycelium Hollows**, the **Rimefrost Catacombs** and the **Ember Depths**, then round again, one depth deeper each time. They rise in what they ask of you: stone only, then stinging brambles and spore vents, then sliding ice, then lava and lobbed fire. The setup screen's atlas shows the maps you've reached; the rest are silhouettes.

| Map | Size | Landmarks | Hazards | Foes | Archmage |
| --- | --- | --- | --- | --- | --- |
| Sunken Ruins | 6400×3600 | Rune Plaza, Temple Steps, Collapsed Hall, Fallen Colossus, Drowned Garden, Broken Gate | stone only | Chaser, Caster, Brute, rival serpent | Ouroboros |
| Mycelium Hollows | 7600×4200 | Glowcap Ring, Spore Grotto, Heartroot, Fallen Giant, Bramble Thicket, Luminous Pool | brambles, spore vents | Sporeling, Puffcap, Thornback, Burrow Viper | Sporemaw |
| Rimefrost Catacombs | 8000×4400 | Bell Court, Ossuary, Crypt of Kings, Frozen Lake, Galleries, Breach | ice, falling icicles | Bone Rattler, Frost Archer, Crypt Golem, Wraith | Rimecoil |
| Ember Depths | 7200×4000 | Caldera, Lava Falls, Forge, Obsidian Spires, Molten Lake | lava, eruption vents | Cinder Imp, Pyromancer, Magma Brute, Salamander | Pyrecoil |

The **Sunken Ruins** is a temple city half sunk into the marsh, 6400×3600 world units: about four views across and four and a half down. The view shows the same amount of the world as the old one-screen arena (800 units tall, as wide as the window allows up to 1600), so foes and spell ranges look the same. The camera follows the head, looking 120 units ahead of it and easing after it over a quarter of a second, and stops at the map's edges.

- **Landmarks** to steer by, marked on the minimap: the **Rune Plaza** in the middle (where every run starts), a mosaic ringed by eight broken pillars with a way out on every side; north, an avenue of pillars up **The Temple Steps** to the temple's open doorway, between two ruined houses; west, under a fallen archway, **The Collapsed Hall**, its walls half down; east, past an obelisk, **The Fallen Colossus** face down across its courtyard, its head rolled away; south-west, **The Drowned Garden**'s flooded terraces round a broken fountain; south, **The Broken Gate**; and south-east, a cistern's sunken pool between two broken colonnades. Four walled courts in the corners and the plaza are the boss clearings. The water, moss, mosaics and silt are only floor: they look different but play the same.
- **The Ember Depths**, rebuilt the same way, is a volcanic cavern: basalt cliffs step in from every side and basalt outcrops stand out of the floor. You arrive in the **Caldera**, a crater floored with columnar basalt and ringed by columns. Lava pours over a lip of rock at the **Lava Falls** into a river that winds unbroken to the far edge. Three stone bridges cross it, humped decks raised on arches, the only dry ways over. A ruined **Forge** stands north-east, with its furnace and anvil, and its yard beside it. Shards of black glass rise among the **Obsidian Spires**, and the **Molten Lake** lies in two lobes either side of a causeway. The lava's pools and banks wander in natural shapes. It is crusted at its edges, lights the ground round it, breathes with heat, and has plates of crust drifting down the whole river (under the bridges) and swirling in the pools. The floor is ash in drifts, cinder banks along the river, and scorched stone.
- **The Mycelium Hollows**, rebuilt as well, is a fungal cavern with no straight walls: thickets of dense shrubbery stand out of the floor, a canopy of round leafy clumps, leaf-tips glowing here and there. You arrive in the **Glowcap Ring**, eight giant glowcaps lighting the floor round them. North, the **Spore Grotto** is a hollow walled in shrubbery against the cavern's wall, carpeted in moss and glowing mycelium. East stands the **Heartroot**, a great stump with growth rings and a glowing heart in its hollow, its roots curving away across a mat of mycelium; west lies the **Fallen Giant**, a giant mushroom toppled on its side, its domed cap and gills at one end and at the other the bulb it grew from, torn up and still clotted with soil. South, the **Bramble Thicket** rings a glade with clumps of thorns, and in the north-east court the **Luminous Pool** glows, lily pads drifting on it. The brambles wander in natural shapes, thorny tendrils swaying at their edges.
- **The Rimefrost Catacombs**, rebuilt too, is a frozen crypt. You arrive in the **Bell Court**, paved in rings round a great bronze bell set in the floor and ringed by eight pillars of ice. North, against the crypt's wall, stands the **Ossuary**, a hall of bones heaped against its walls, with columns down its middle; south, the **Crypt of Kings**, where four crowned kings lie carved on their sarcophagi either side of a royal runner. West, the **Galleries**: burial stacks standing free, their faces lined with niches of skulls. East lies the **Frozen Lake**, a knight drowned under its ice and statues frozen on its shore. In the north-east corner a glacier has burst through the wall at the **Breach**, crevassed, its ice and snow spilling out across the floor. The crypt's walls are cut with burial niches and hung with icicles. The ice wanders in natural shapes, frosted at its edges, cracked into plates, shallow enough near its edges to show the floor's joints, with a sheen sweeping across each whole sheet.
- **Stone hurts.** Running into anything solid (the boundary wall, a standing or crumbling wall, a pillar, a heap of rubble, the obelisk, the fountain, the colossus) bounces the serpent off at a clear angle, locks steering for 0.2 s and costs 8 health, like the old arena walls. The Ward doesn't block it. The death recap names what you hit ("a broken pillar").
- **Stone gives cover.** Walls and pillars stop enemy shots, Arcane Bolts and Arcane Lance beams. Forked Lightning arcs over them.
- **Foes find their way.** A flow field (40-unit cells, refreshed four times a second) leads them around walls to the serpent; with a clear line they come straight at you. Casters need a clear shot before they fire. A brute that charges into stone staggers 1.5× longer, so baiting one into a pillar is worth it.
- **Fair fights on a big map.** Foes spawn in a ring just outside the view, on open floor they can walk from, and never on screen. No foe starts an attack until it is on screen, so every telegraph is seen. Foes left far behind, or stuck out of sight, are brought back to the ring so the fight stays around you.
- **The boss** arrives in the clearing nearest you. Half a minute before, that clearing is marked on the ground and on the minimap, with an arrow at the edge of the view while it's off-screen; once the boss is out, the arrow points at it.
- **The way down.** When the Archmage falls, every other foe falls with it, every crystal flies to you, spawning stops and a way down opens where it fell (or on the nearest dry ground, if it fell in lava), with an arrow at the edge of the view. Steer into it, or after 15 s it pulls you in. The next map fades in with a banner naming its depth and a one-line tip; your level, upgrades and length carry over. Its foes unlock faster than the first map's (0, 20, 45 and 90 s after you arrive).
- **Breakables.** Containers never hurt. About 140 clay **urns** stand mostly along the stonework: run into one or hit it with any spell and it shatters into 2–3 XP of crystals, sometimes a heart (+20 health; twice as likely below 35% health) or, rarely, a buff. 24 gilded **reliquaries** stand against walls and by the landmarks: they're solid (you bump off them unhurt, foes can't pass and enemy shots stop at them) and take about three Bolts at depth 1, more deeper down. Each drops 8 XP, always a buff, and often a heart (a big one, +35% max health, when you're low). Bolts pass through urns without being used up. Bolt, Lance, Nova, Ward pulses, Frost Fields and Constrict all break them; Lightning only seeks foes, and foes never break anything. Most urns and every reliquary are there at the start; a broken slot refills after 60 s (urn) or 120 s (reliquary), once you're well away from it. Hearts wait on the ground while your health is full.
- **Buffs** show as chips under the health bar, counting down in game time: **Quickening** (cooldowns recover 50% faster, 15 s), **Empower** (+40% spell damage, on top of clean casts, 15 s), **Swiftscale** (+20% speed and turning, so the turning circle stays the same, 12 s) and **Stoneskin** (blocks the next hit from a foe, up to 30 s; stone still hurts). **Lodestone** pulls in every crystal on the map, and a **Shard Cache** adds 5 Arcane Shards (+2 per depth) to the run's reward, multiplied by curses. Picking up a buff you already have restarts it. The game-over recap counts what you smashed, health restored and buffs collected.
- **Varied per run:** a few optional pillars come and go (by the obelisk, and the cistern's colonnades lose different ones), and pillars sit a little differently each time.
- **Hazards.** Ground you touch always stings, even through the Ward and Stoneskin: **lava** (6), **brambles** (5) and **burning ground** (5) that some attacks leave. **Ice** never hurts but halves your turn rate, so turns are wider. Each map's **vents** (eruptions, spore puffs, falling icicles) go off under a circle that fills for a second first, only near the view; those are attacks, so the Ward and Stoneskin block them, and they hurt foes too. Foes path round stinging ground, but a map's own foes (and every boss) are at home in it; knocking others into it burns them. Every hazard has a pattern and outline, not just a colour, and colorblind-safe warnings stripe every circle.
- **New foes** each add one twist to an old one: Sporelings hop in packs; Puffcaps root and swell, then puff a fan of slow spores; Thornbacks charge and leave brambles; Burrow Vipers dive (they can't be hit underground) and erupt under where you're heading; Bone Rattlers struck down by a bolt or arc collapse and rise again in 3 s unless you hit the pile; Frost Archers draw a line, then loose an icicle down it; Crypt Golems slam a ring round themselves and leave ice; Wraiths drift through stone (taking less damage inside it) and lunge; Cinder Imps crouch and leap; Pyromancers lob fireballs over stone onto marked circles; Magma Brutes charge and leave lava; Salamanders breathe a cone of flame. Each Archmage keeps Ouroboros's body and swaps two moves: Sporemaw fans spores and burrows down its lane to erupt at the end, Rimecoil looses icicles down lines it draws and lays rings of ice round you, Pyrecoil rains meteors and leaves a trail of fire.

Maps are data in `src/game/maps/`: a text grid (one character per cell, 200×200 or, on the rebuilt maps, 100×100: `#` wall, `x` crumbling wall, `.` floor, `b` boss clearing, `S` start, digits for landmarks, `~` lava, `%` brambles, `=` ice) plus freely placed pieces, hazards, vents and breakable slots, and, for the art only, ground patches (mosaic, worn causeways, broken flagstones, moss, standing water, silt, steps, ash, cinder, columnar basalt, snow, heaped bones, ledger stones, a carpet, paving laid in rings, mycelium, a glowing pool) and props lying about. Hazards and solids can be `rough`: their edges wander in and out, for play and art alike (the Hollows' thickets of shrubbery are rough circles, with only clearings and landmarks left in its grid). Bridges are decks cut out of the lava beneath, so a river can run unbroken under them. `validate.ts` checks the layout rules for every map and 50 seeds in a unit test: corridors at least 220 wide (the serpent turns in about 86), no narrow pockets, all floor reachable from the start (and all dry floor without crossing lava or brambles), 3 to 5 clearings at least 1000×700 within 1900 units of all dry ground, hazards clear of stone, clearings, vents and the start, and a clear start. The full plan for more maps is in [docs/maps-requirements.md](docs/maps-requirements.md).

## Options

**Options** on the title screen and in the pause menu. Every change applies at once, even mid-run, and is saved.

- **Screen shake**: 0 to 100%. 0 turns it off.
- **Reduce flashing**: blinking and strobing become steady or softer. Foes no longer flash white when hit; the serpent stays see-through while invulnerable instead of blinking; lightning holds one shape instead of re-jittering 30 times a second; the hurt flash is softer and the low-health warning stops pulsing; the Ward fades out instead of blinking; Constrict's flash, the boss's wind-up glow and the blinking interface cues (low health, enraged boss, a refused spell) calm down.
- **Colorblind-safe warnings**: attack previews switch from red to yellow-and-black hazard stripes with dark casings, and every foe winding up an attack gets a yellow "!". Charge lanes fill with stripes as the charge builds, aim lines become solid with an arrowhead, and the boss's volley ring gets a casing. The colours are told apart by brightness, which every kind of colour vision keeps. A test simulates protanopia, deuteranopia and tritanopia (Machado et al., 2009). The yellow stays above 7:1 contrast against every arena floor under all of them. The standard red lane edge drops below 3:1 on some floors under protanopia.
- **Minimap** (on by default): the map in the bottom-right corner, with the visible area outlined, your serpent, elites, the boss and its clearing. Clicks and strokes pass straight through it.
- **Steady camera** (off by default): keeps the serpent in the middle of the view, with no look-ahead or easing, for players who find a moving camera uncomfortable.
- **Steer with the right thumb** (only offered with a touch screen): the right thumb steers and the left draws.
- **Auto-aim** (on by default on a phone or tablet, whose main pointer is a finger; off with a mouse): Bolt, Lightning and Frost Field go to the nearest foe in view instead of where you start drawing, and Bolt and Frost Field to an urn or reliquary when one is nearer. See [Sigils](#sigils).
- **Game speed**: 50 to 100% in 10% steps. It slows the whole run, but drawing happens in real time, so there's more time to draw. Shards and records count game time, so a slower run earns the same; the run summary notes the speed.
- **Keys**: two keys per action (steer up, down, left, right, ultimate, pause, mute). Click a key, then press the new one. Backspace clears it, Esc cancels. A key does one thing: binding one that's in use moves it and says which action lost it. A steering direction left with no key gets a warning. Keys are physical positions, so they work the same on any keyboard layout. Esc always pauses and goes back. Hints across the game (How to Play, the pause menu, button tooltips) show the keys you've bound.

## Sigil practice

**Practice Sigils** on the title screen (and How to Play) opens a drawing pad with nothing at stake. Choose a sigil to practise or leave it on **Any sigil**. While you draw, the trail takes the colour of what it reads, like in a run. On release you see what the recognizer saw:

- **The verdict**: the sigil and spell with its grade (Perfect, Clean or Rough) and a tip, or what went wrong: "Read as Circle, not V", "Too close to call", or the first requirement the chosen sigil missed.
- **Every sigil's score**: a bar from 0.5 (just readable) to 1, with ticks at that sigil's Clean and Perfect thresholds, or the reason it failed, such as "Simplifies to 4 corners; a triangle has 3", "Goes only 220° around; a circle needs 270°" or "Opens 80° away from up; a V opens upward (within 62°)".
- **On the pad**: the stroke as drawn and the 64 points the recognizer actually reads, the start and end, each sharp corner with the angle inside the bend, the gap a closed shape has to close, and the shape it fitted: the line's chord, the V's legs, the circle's centre and average radius, the triangle's three corners, the zigzag's legs.
- **Measurements**: straightness, roundness, turning, end gap, sharp corners and how much of the turning happens at them.
- **A tally** of recent attempts, how many cast and were perfect, and the current streak.

The explanations come from the game's own recognizer: `analyzeStroke` in `gesture.ts` runs the same pipeline as `recognize` and also reports, for each sigil, the first gate the stroke failed and the points its shape was built from. A test checks that it returns exactly the game's verdict across 600 random strokes and explains every failure.

## Gesture recognition

All in `src/game/gesture.ts`. It is local, deterministic and has no dependencies:

1. **Reject tiny strokes**: a bounding box under 26 px or a path under 40 px counts as a click.
2. **Resample** to 64 points equally spaced along the path, so drawing speed doesn't matter. Then **smooth** lightly to remove hand jitter.
3. **Normalize**: move the centroid to the origin and scale *uniformly* by the larger bounding-box side, which keeps proportions (a thin line stays thin).
4. **Extract rotation-invariant features**: straightness (chord / path length), PCA elongation, signed and absolute turning, closure gap, radial spread, the corner found at maximum deviation from the chord, and **sharp corners**: peaks of the turning summed over a 5-point window, plus the share of all turning that happens at them.
5. **Score each sigil.** Each one has hard gates plus a confidence score:
   - *Line*: very straight, very thin, tiny deviation from its chord.
   - *Circle*: turns 270–610° consistently one way, ends near its start, roundish, even radius.
   - *V*: one corner splitting the stroke into two straight legs of comparable length, opening between 14° and 122°, and the opening points up the screen within ±62°.
   - *Triangle*: the stroke closes on itself (overshooting past the start is fine), most of its turning happens at corners, and it simplifies to a three-sided polygon with no interior angle wider than 125° and no side under 30% of the longest. The polygon is fitted from the two most distant points, so it doesn't matter where on the triangle you start, and wobble vertices, overshoot spikes and near-duplicate corners are merged away.
   - *Zigzag*: an open stroke with 2 to 4 sharp corners (70°+) that turn alternately left and right, joined by straight legs of comparable length. A tiny hook at either end is ignored.
   - Circles are rejected if they have two or more really sharp (85°+) corners, which keeps triangles from reading as circles.
6. The best sigil wins. Nothing above 0.5 means **unclear**. Two candidates within 0.08 of each other means **ambiguous**, which also shows "Sigil unclear".

The tests in `src/game/__tests__/gesture*.test.ts` include a sweep of 300 randomized, noisy hand-drawn strokes per shape: triangles of varied shape started at a corner or mid-side with a gap or overlap, and zigzags of 3 to 5 legs at any rotation. Across three seeds (900 strokes per shape): lines 100%, circles 96–99%, Vs 100%, triangles 99–100%, zigzags 99%, zero strokes read as the wrong sigil, and about 1% of random scribbles accepted.

## Constrict

Once the serpent is long enough to bend into a full loop (about 22 segments, around level 6; a banner announces it), **loop your body around foes to crush them**. The loop closes when the head comes back within 30 units of a body point at least 10 segments back. Every foe inside takes 45 damage (scaled by spell damage), is held still for 1.1 s (bosses shrug that off) and is pulled toward the middle. As the head comes around a loop that would catch foes, a dashed line shows the gap left to close. Loops with nothing inside do nothing (unless one rings the Catacombs' bell, below), and crushes are at least 1.2 s apart. Constrict has its own row in the game-over recap. Tuning is `CONSTRICT` in `config.ts` and the logic is in `src/game/constrict.ts`.

The serpent now starts with 8 segments and grows 3 per level (it used to be 6 and 2) so Constrict arrives mid-run. Unaided, the body is harmless to you and to enemies (only heads bite), so length is what Constrict needs. From level 5 the level-up offer can give the body a job of its own: see **Serpent mutations** below.

## Spell evolutions

When a spell's own upgrade is maxed and its partner upgrade has 2 ranks, the next level-up includes a golden card that evolves it (the HUD card then shows the new name):

| Spell | Needs | Becomes |
| --- | --- | --- |
| Arcane Bolt | Piercing Bolt max + Arcane Potency 2 | **Arcane Lance**: instant beams (one per Split Bolt projectile) that pierce everything in a line for 1.8× damage |
| Forked Lightning | Forked Chains max + Quickened Runes 2 | **Tempest**: chains to 3 more foes, then strikes again 0.3 s later |
| Arcane Nova | Nova Expanse max + Serpent Vitality 2 | **Supernova**: a second, 1.5× wider ring follows, and each foe hit heals 1 (up to 20 per ring) |
| Arcane Ward | Warding Runes max + Shed Skin 2 | **Aegis**: lasts 4 s longer, and every blocked hit fires 8 bolts outward |
| Frost Field | Deep Frost max + Crystal Magnetism 2 | **Glacier**: foes entering the field freeze solid for 1.2 s and take 40% more damage while chilled |
| Sporeburst | Virulence max + Shed Skin 2 | **Blightbloom**: clouds drift toward foes, and every foe that dies in one sprouts a new cloud (75% size, up to 2 generations, 9 clouds) |
| Fireball | Kindling max + Arcane Potency 2 | **Meteor**: a marked spot, then the fireball falls from above in a 1.45× wider, 1.4× harder blast that leaves a larger pool of fire |

## Level-ups: rerolls, aspects, duos and overcharge

A level-up offers three cards (four with the Grimoire's Fourth Rune). Under them:

- **Reroll** (R) draws a fresh offer. A run starts with 2.
- **Banish** (B, then a card) takes that card out of the run for good, and a new one takes its place. A run starts with 1.
- **Skip** (X) takes nothing and heals 10% of max health.

From level 5, **aspects** join the offer: two for each spell that change how it behaves. A spell takes one, and the other leaves the pool.

| Spell | Aspect | Aspect |
| --- | --- | --- |
| Arcane Bolt | **Ricochet**: a spent bolt bounces on to the nearest foe within 260, at 70% damage | **Seeker**: bolts curve toward foes ahead and fly 40% farther |
| Forked Lightning | **Conductor**: no damage lost along the chain, and 40% longer jumps | **Overload**: struck foes are shocked for 3 s and take 20% more from everything |
| Arcane Nova | **Implosion**: pulls foes in instead of pushing them out, 25% harder | **Shockwave**: double knockback, and a 0.8 s stun |
| Arcane Ward | **Mirror**: shots that reach you while it's up bounce back as bolts, using no charge | **Sanctuary**: casting it heals 8%, and you regenerate 2 health a second while it lasts |
| Frost Field | **Shatter**: foes dying in a field burst for 40% of their max health against neighbours | **Permafrost**: fields last twice as long and are 25% wider |
| Sporeburst | **Creeping**: clouds creep toward the nearest foe | **Virulent**: poison stacks up to 3 times on a foe |
| Fireball | **Cluster**: the blast scatters 5 embers that each burst for 40% damage | **Ignite**: burning foes take 25% more from everything |

When both spells of a pair have **evolved**, a **duo** card can appear: Stormlance (Bolt + Lightning: hits arc lightning), Rimeshot (Bolt + Frost: hits chill), Shatterstorm (Lightning + Frost: double damage to chilled foes), Thunderclap (Nova + Lightning: the ring calls lightning on 4 foes), Bulwark (Ward + Nova: every blocked hit releases a Nova) and Blizzard (Nova + Frost: each Nova leaves a field), Miasma (Sporeburst + Nova: each Nova releases a spore cloud round you) and Brimstone (Fireball + Lightning: struck foes are set alight and leave burning ground). Stormlance, Thunderclap, Blizzard, Miasma and Brimstone are known from the start; the Grimoire teaches the rest.

### Serpent mutations

Also from level 5, **mutation** cards give the body a job. Each has 3 ranks, shown as pips on the card; taking a rank offers the next one, and a mutation at rank 3 leaves the pool (or earlier if banished). The ranks carry down every map. A mutation that deals damage gets its own row in the game-over recap. Empower does not strengthen Barbed Scales or Venom Trail (like Constrict, they are the body's own work); Mirror Scales' bolts are bolts, so it does.

| Mutation | Rank 1 / 2 / 3 |
| --- | --- |
| **Barbed Scales** | Foes touching any body segment (the head already bites) take 6 / 9 / 12 damage (scaled by spell damage), at most every 0.5 s each, and are shoved off. Bone spikes show on the body, longer with each rank. |
| **Venom Trail** | The tail drops a poison puddle every 30 units of travel, each lasting 2.5 / 3 / 3.5 s. A foe crossing one (bosses too) is poisoned for 3 s at 4 / 6 / 8 a second. Puddles never hurt the serpent. |
| **Mirror Scales** | A foe's shot that strikes the body (not the head) flies back at its shooter as a bolt (1× / 1.25× / 1.5× a bolt's damage). Ready again after 6 / 4.5 / 3 s; while it is ready, a pale sheen runs along the body. |

Tuning is `MUTATIONS`, `MUTATION_FROM_LEVEL` and `MUTATION_MAX_RANK` in `config.ts`; the logic is in `src/game/mutations.ts`.

Once nothing else is left to offer, endless **overcharge** cards fill the offer: +6% spell damage, +12 max health (and a heal), or 3% shorter cooldowns (down to half).

## Relics

Stepping into the way down after a boss offers **three relics** (four with the Grimoire's Seer's Eye) to carry for the rest of the run; pick one, or leave them and heal 40%. One of the three is always the next map's own relic, which blunts its hazards: Stoneshaper's Charm (stone doesn't hurt), Thornhide (brambles, half from spores), Rimewalker (ice doesn't widen turns, half from icicles) and Emberwalk (lava and burning ground, half from eruptions). The others range from the Ouroboros Coil (+1% damage per 4 body segments), the Tail Sigil (the tail fires bolts) and Glass Fang (+40% damage, −25% health) to Sacrificial Scales (once per map a killing blow sheds a third of the body instead) and Hunter's Mark (elites and bosses take 25% more). Carried relics show as icons under the HUD bars, with their effects in the pause menu. Ten are known from the start; the Grimoire unlocks eight more.

## Shrines, rifts, chests and merchants

Each map has two **sites** by its landmarks (three from the Catacombs on), on the minimap until used. Steer into one:

| Site | What it does |
| --- | --- |
| **Shrine of Pacts** | Choose one of three pacts for the rest of the run, each a boon with a price: Blood (+18% damage, −20% health), Haste (−12% cooldowns, foes hit 15% harder), Plenty (+25% XP and reach, −10% health), Glass (+30% damage, foes hit 30% harder), Stone (+25% health, foes hit 15% softer, +10% cooldowns). Or leave it. |
| **Elite Rift** | Elites pour out; defeat 6 (+1 per depth) within 35 s, counted on the HUD, for a relic choice |
| **Cursed Chest** | A relic at once, but foes hit 40% harder for 45 s and three elite guards come |
| **Wandering Merchant** | Sells a healing draught, a relic or a tome (a level), and an elixir (a buff), for the shards the run will bank. Prices rise each depth; it can be visited again. |

## Living landmarks

Two landmarks on each map do more than stand there. Each shows a one-time hint the first time you come near, counts toward "landmarks awakened" in the game-over recap, and resets when you reach a new map (or the same one again deeper). Their areas are read from the map's own data (its water, mosaic floor, ice, stone), so a layout change moves them along.

| Map | Landmark | What it does |
| --- | --- | --- |
| Ruins | **Drowned Garden** | A healing spring: while you glide through the water round the fountain you heal 4% of max health a second, up to 30% a visit. The water's glints thin and a ring round it empties as it drains. |
| Ruins | **Collapsed Hall** | Hit the hall's cracked pillar (the westernmost, glowing with a crack) with any spell: dust falls for 1 s with the hall floor marked, then every foe inside takes a heavy blow (90 plus a quarter of a non-boss foe's max health, scaled by spell damage) and you take 10 if you are in the hall. Once a visit. |
| Hollows | **Spore Grotto** | Enter the grotto to be attuned for 30 s: the map's spore vents never hurt you, burst at once (about a second's warning) when a foe is over them, at least 2.5 s apart, and hit foes twice as hard. Shown on the HUD; the ring round the grotto counts down, then refills over the 90 s before you can be attuned again. |
| Hollows | **Luminous Pool** | Glide across the pool to recharge half your ultimate's full cooldown. Once a visit, and only while the ultimate is recharging. |
| Catacombs | **Bell Court** | Loop the bell with your body (a closed Constrict loop round its centre) to ring it: every foe in view is stunned 2.5 s and a boss is slowed to 40% for 2.5 s. The rune ring round the bell fills over the 120 s it takes to ring again. |
| Catacombs | **Frozen Lake** | Cast any spell while your head is on the lake's own ice (not the map's other sheets): cracks spread for 1.5 s, then every non-boss foe on the lake takes a heavy blow (60 plus a fifth of its max health, scaled by spell damage) and freezes for 2 s. It refreezes, ready again, after 90 s. |
| Ember | **Forge** | Glide within 130 units of the anvil (not touching it: it's solid and hurts) to choose one of your known spells to temper: +20% damage for the rest of the run, stacking if tempered again on a later map. Once a visit; leaving the choice open lets you come back. |
| Ember | **Obsidian Spires** | While your head is among the spires, every sigil casts at Perfect power. It doesn't count toward the recap's Perfect tally or the Perfect-triggered relics, so feats stay honest. |

Ready landmarks show as a coloured dot on the minimap. The logic is `src/game/landmarks.ts`, the numbers are `LANDMARKS` in `config.ts`, and the tells (in pixels, each showing ready, working and spent or recharging) are `drawLandmarks` in `src/game/pixel/draw.ts`. They have their own random generator, so recorded runs still replay the same. In development, `?nosites` turns them off along with the sites.

## The shop: stat lines, the Grimoire, waystones and heat

The **Permanent Upgrades** screen spends the Arcane Shards runs bank. Its first tab has eleven **stat lines**, bought rank by rank:

| Line | Each rank | Ranks |
| --- | --- | --- |
| Hardy Scales | +10 max health | 5 |
| Ironscale Hide | foes deal 4% less damage | 4 |
| Mending Coils | +0.2 health regained a second | 3 |
| Sharpened Focus | +8% spell damage | 5 |
| Rune Fluency | spell cooldowns 3% shorter (still no lower than half) | 4 |
| Ancient Wisdom | +10% experience | 3 |
| Lodestone Fangs | +15% crystal pickup reach | 3 |
| Long Coils | the body starts 3 segments longer, so Constrict comes sooner | 3 |
| Lingering Elixirs | timed buffs (from urns and merchants) last 20% longer | 3 |
| Fortune's Eye | small urns hold a buff 1 point more often (3% to 6%), large ones a second buff 10% of the time | 3 |
| Serpent's Hoard | +10% Arcane Shards from every run, on top of curses and heat | 3 |

On a computer they sit three to a row and the whole shop grows with the screen, as the Hall of Records does. On a phone each line and unlock is a small tile with its price; tapping one (or buying it) reads it out below.

The second tab, the **Grimoire**, has one-time unlocks that add options rather than power. It sells the eight locked relics, three duos, extra rerolls and banishes, a fourth card at every level-up, a primed ultimate, **Seer's Eye** (every relic choice shows four), **Heirloom** (every run begins with a relic choice), the **Phoenix Scale** (once a run, a killing blow leaves you at half health with a free Nova and 3 s of safety; Sacrificial Scales goes first; a flame by the relic icons shows it's unspent) and **waystones**. A waystone (once you've reached that map) lets a run start on the Hollows, the Catacombs or the Ember Depths, picked in the atlas on the setup screen. To catch up, the run first chooses a relic and drafts twelve level-ups for each map it skips, through the usual panel, with **Auto-pick the rest** to hurry.

Winning a run, or reaching Depth 5 (the Ruins again), unlocks **heat**. Each heat level gives foes 12% more health, 6% more damage and 3% more elites, and the run 15% more shards. Winning or reaching Depth 5 at a heat unlocks the next, up to 10. It's set on the setup screen.

## Wizards

Chosen on the **Wizard & Curses** screen (reached from the title) and remembered between runs. Each has its own colours and its own **ultimate**.

| Wizard | Starting sigils | Perks | Ultimate | Unlock |
| --- | --- | --- | --- | --- |
| **Arcanist** | Line, V, Circle | Balanced | Starfall | Always |
| **Frostcoil** | Line, Zigzag, Circle | +20% Frost Field radius | Absolute Zero | Survive 3:00 |
| **Wardscale** | Line, Triangle, V | +25 max health, the ward blocks one more hit | Bastion | Reach level 10 |
| **Stormtongue** | V, Line, Zigzag | +20% spell damage, lightning chains once more, −25 max health | Maelstrom | Defeat Ouroboros |
| **Sporefang** | Spiral, Line, Circle | +25% poison and burn damage, +10 max health, poisoned foes move and attack 25% slower | Pandemic | Defeat Sporemaw |
| **Cinderscale** | Square, Line, V | +25% poison and burn damage, +10% spell damage, −10 max health, foes set alight are staggered for 0.4 s (once per foe every 3 s, bosses excepted) | Wildfire | Defeat Pyrecoil |

## Ultimates

Each wizard has one, cast with **Space** (or Q, rebindable) or by clicking its card at the bottom of the screen. It recharges over 70–80 s (Quickened Runes and the Hourglass relic shorten that, down to 45 s), and a run starts with 30 s to go. Ultimates scale with spell damage, and non-boss foes also lose a share of their own max health, so they stay decisive at depth:

| Ultimate | Effect |
| --- | --- |
| **Starfall** | For 3 s, 36 stars fall on foes in view (elites and the boss first), each bursting in a 75 radius |
| **Absolute Zero** | Every foe in view freezes for 4 s (a boss slows to 40%) and takes a heavy blow; frozen foes take 50% more, and shots in view shatter |
| **Bastion** | 6 s of immunity to everything, even stone; heals 35%, and foes touching the body are burned and shoved away |
| **Maelstrom** | For 6 s a storm strikes a foe near the head every 0.2 s, chaining to 2 more |
| **Pandemic** | Every foe in view is infected with heavy poison for 3 s, chokes (stunned 1.5 s, which interrupts shooters) and is slowed 40% while it lasts; infected foes that die infect others within 160. Cooldown 60 s |
| **Wildfire** | A wave of flame sweeps the view, throwing every foe back, stunning it for 1.5 s, slowing it 40% and setting it alight; the body trails burning ground for 6 s (it never burns you). Cooldown 60 s |

## Curses

Optional handicaps toggled on the same screen. Each adds to the run's shard multiplier, shown on the setup screen and the game-over screen (capped at ×3):

| Curse | Effect | Bonus |
| --- | --- | --- |
| Frenzied Foes | Enemies move and attack 25% faster | +25% |
| Glass Scales | 40% less max health | +30% |
| Swarming Ruins | Enemies spawn 40% faster and more can be out at once | +30% |
| Sluggish Sigils | Spell cooldowns 30% longer | +25% |
| Champions' Hunt | Elites appear from the start, and more often | +20% |
| Impatient Archmage | The boss arrives at 3:30, and every 3:30 after | +20% |

## Winning: the Archmage Ascendant

When Pyrecoil falls at the end of the Ember Depths, no way down opens: the field clears, the ground splits, and after a few seconds **Azhdaha, the Archmage Ascendant** rises from the four Archmages' magic. It has over twice an Archmage's health and fights in three phases, announced as they come: the Ruins' and Hollows' moves (volleys, spores, charges, burrows), then below two thirds of its health the Catacombs' (icicles, rings of ice), then below a third the Ember's (meteors and a fire trail) with everything else. It has its own theme, "Azhdaha", in the Ruins' key with every map's band at once.

Defeat it and the run is won. The victory screen offers **Claim victory** (end the run, with a 300-shard bonus) or **Descend into the endless depths**: a way down opens and the run goes on into the next loop, the win kept whenever it ends. The game-over screen shows a won run as a Victory, and the records count wins, the fastest, and the wizards who have won.

## Daily run, achievements and the bestiary

- **Daily Run** (on the title screen): one seed a day (UTC), the same for everyone, so the maps, foes, sites and every offer follow from it, with the day's wizard (any of the six, locked or not) and one curse. Its score counts time, foes, levels and Archmages, and a win most of all; the save keeps the day's best and a streak of days played in a row.
- **Hall of Records** (on the title screen): the run records, twenty **achievements** (from a first Archmage to winning with each of the four original wizards or at Heat 10, and feats like 50 Perfect sigils in a run), each paying shards once, and the **bestiary** of every foe and Archmage by map, with how many you've defeated.

## Playing on a phone

Hold the phone sideways for the widest view, and tap the **fullscreen** button (by the mute button, on the title screen and in a run) to hide the browser's address bar; tap it again to leave. iPhone Safari can't go fullscreen, so there the button is hidden: add the game to the home screen instead. Auto-aim starts on, so spells reach foes and breakables on the steering thumb's side of the screen too. A phone-sized window gets a closer view (the serpent stays big enough to see), a slimmer HUD (two rows when upright) and tighter panels. Add the game to the home screen to play it full screen and offline: it has a web manifest, icons and a service worker (in production builds).

## Depths and elites

Until the Ascendant, and after it if you play on, the run never ends on its own. Each Archmage defeated takes you one **depth** deeper (shown next to the kill count), onto the next map. Foes grow tougher with the time spent on the map you're on, not the run's length, and each depth adds a step: health ×(1 + 0.75·d + 0.1·d²) for d depths down, 25% more damage, 20% more spawns and room for 12 more foes each depth. So each map opens a little easier than the last one closed, and the boss keeps returning stronger.

From Depth 2, spawns can be **elites** (10% at Depth 2, +5% per depth, up to 35%): bigger, 1.6× health, 2.5× experience, a crown marker and one modifier:

- **Shielded**: a hexagonal barrier worth 80% of its health soaks damage and knockback until it breaks.
- **Swift**: lives on a 1.45× faster clock, so it moves, winds up and attacks faster.
- **Splitting**: bursts into two smaller fragments when it dies.

Frost works the same way in reverse: enemies inside a field run on a slower clock, which slows their attack wind-ups too. The game-over recap also counts hits the ward blocked, elites slain, the depth and map reached, and foes that fell to lava and fire.

## Music

The soundtrack is an original chiptune score, synthesized live with WebAudio, so it adds nothing to the download and reacts to the game. Each map has its own music: a run theme, a boss theme, its own band of instruments, a victory sting and (below the Ruins) an ambient bed.

| Map | Run theme | Boss theme | Band and ambience |
| --- | --- | --- | --- |
| Sunken Ruins | "Sigil of the Serpent": D minor, 132 BPM | "Ouroboros": 150 BPM, galloping bass | pulse-wave lead and arpeggio, triangle bass, noise drums |
| Mycelium Hollows | "Glowcap Hollow": E Dorian, 120 BPM, swung | "Sporemaw": a lurching half-time, 138 BPM | soft chorused ocarina, bubbling arpeggio, woodblocks and claps; dripping caves |
| Rimefrost Catacombs | "Rimefrost Bells": B minor in half-time, 140 BPM | "Rimecoil": a crypt-organ toccata, 150 BPM | celesta, glittering arpeggio, rim clicks, a tolling bell, a long dark room; wind and ice |
| Ember Depths | "The Forge Below": C# Phrygian dominant, 152 BPM | "Pyrecoil": 168 BPM, the fastest | buzzing saw lead, distorted bass, an anvil on the backbeat, tom rolls; lava |

Within a map, the music follows the run:

| When | What plays |
| --- | --- |
| Title, shop, setup | The **calm** arrangement (bass, arpeggio and melody) of the map the next run starts on |
| Early on a map | Driving bass, arpeggio, melody and hi-hats |
| The arena fills up | Drums join, then a harmony line, busier hats and fills. Driven by enemy load (heavier enemies count more), a slow build over each map's first two minutes and low health, with hysteresis so layers don't flicker |
| Boss warning | Melody and drums drop out |
| Boss fight | The map's boss theme crossfades in on the beat; it adds harmony when the boss is enraged |
| Boss defeated | The band stops for the map's two-bar victory sting |
| The way down | The **next** map's music rises quietly, so you arrive to a theme you've heard begin |
| Deeper loops | Each map plays a semitone higher per loop (up to two) |
| Death | Silence; the calm arrangement on the game-over screen |

Layer changes land on the next bar line, and theme changes on the next beat, so they sound like part of the song.

- **Listening:** the atlas on the setup screen names each reached map's theme; **Listen** plays it with the full band.
- **Starting:** browsers only allow audio after a user gesture, so it starts on your first click or key press.
- **Pausing:** it plays quieter while the game is paused and stops while the tab is hidden.
- **Volume:** the title screen and pause menu have **Music** and **Effects** sliders (0–100%, saved). Music at 0% turns it off. Dragging Effects plays a short blip so you can hear the level.
- **Quick mute:** **M** or the speaker button in the HUD mutes everything without moving the sliders.
- **Where it lives:** each map's themes, band (voices, drum kit, echo, room) and per-layer trims are data in `src/game/music/score.ts`; the instruments are in `synth.ts` and the ambient beds in `ambience.ts`; `player.ts` schedules them and holds the shared layer balance (`LAYER_LEVEL`) and the ambience levels; `mood.ts` picks what plays (`musicCue`). The overall loudness at 100% is `MUSIC_MAX` in `src/game/audio.ts` (the default 55% matches the old "Pixel Kingdom" track's loudness), and the paused level is `MUSIC_DUCKED`. The design is in `docs/music-requirements.md`.
- **Tuning:** open the dev server with `?jukebox` for a panel that plays any map's music in any arrangement and loop. `node scripts/music-mix.mjs` renders every map's music offline and compares each arrangement, each layer alone, each ambient bed and each sting with the Ruins.

## Sound effects

Effects are samples from Kenney's free CC0 packs (Impact, Sci-Fi, Interface and RPG sounds), in `src/assets/sfx/` with the license note. Frequent sounds pick between several variants with slightly randomized pitch, and crystal pickups climb a pentatonic scale while you keep collecting. Each effect's level was matched to the loudness of the synthesized effect it replaced. The synthesized versions remain as a fallback for browsers that can't decode Ogg Vorbis, and for the moment before the samples load. Layers, files and gains are in `src/game/sfx.ts`.

## Game feel

- **Hit-stop:** the action freezes for a few hundredths of a second when you get hurt, kill a brute or rival snake, chain lightning through 4+ foes or hit 6+ with one Nova. Killing the boss freezes for 0.45 s and then plays out in slow motion. Small freezes are rationed so a busy fight doesn't stutter. Timings are `HIT_STOP` in `config.ts`.
- **Death recap:** the game-over screen names the blow that ended the run, shows each spell's damage (overkill not counted), kills and casts, and what hurt you most.

## Art

Everything is pixel art. The view is drawn on a low-res canvas 320 art pixels tall (1 pixel = 2.5 world units), offset by the camera in whole pixels, and upscaled by a whole-number factor: ×2 at 1280×720, ×3 at 1920×1080. Very small windows fall back to fractional scaling.

- **Sprites** are generated in code with hard edges, a 1px outline and top-left rim lighting. Heads are drawn at 16 headings.
- **Pickups, containers and sites** are drawn by hand as rows of letters, one per pixel; `inked` in `bake.ts` can add the outline round them. Each buff is a sign shaded from its colour: an hourglass, a four-point star, a double chevron, a cracked stone shield, a magnet and crystal shards. The sites move a little while they can be used: the shrine's flame and sigil, the rift's shimmering edge with stars and stones turning round it, wisps from the cursed chest, and the merchant's lantern and blink.
- **The floor** is painted per pixel in 256×256 chunks: flagstones, cracks, moss, the rune circle, torch light, each map's ground patches (their organic edges wandering in and out) and props (fallen masonry, the arch's stones, rubble at the foot of crumbling walls, lily pads and reeds, heaped skulls, scattered bones, broken ice, little glowcaps, puffballs), and the stonework from each solid's exact distance. Every solid stands at its own height, seen from a little south of overhead: its top is its footprint lifted by that height, rim-lit top-left with a bright lip, and its south face (coursed stone, a fluted drum) fills the strip below, all inside the footprint, so nothing it stands beside is hidden and what you see is what you hit. Each casts a shadow down-right as long as it is tall. Every detail is keyed by its position on the map, so chunks meet without seams. The chunks around the view are painted a band at a time within 3 ms a frame, ahead of need.
- **Effects** use per-pixel lines and circles plus ordered (Bayer) dithering: charge lanes, lightning, Nova, enemy shots, crystals, particles and portals.
- **Overlay:** the sigil trail and hurt flash are drawn on a screen-sized overlay that lines up with the same pixel grid.
- **HUD and menus** use pixel fonts (Silkscreen, Pixelify Sans), stepped panels and bitmap icons. Silkscreen Bold's own W is nearly solid and reads as a heart, so a one-letter font drawn on its grid (`scripts/make-bold-w.mjs`) stands in for W and w wherever it is bold.

The pixel art lives in `src/game/pixel/`: `palette.ts`, `bake.ts` (sprite rasterizer), `sprites.ts`, `floor/` (the chunked floor: `ground.ts`, `stone.ts`, `hazards.ts`, `landmarks.ts`, `props.ts` and each area's colours in `palette.ts`) and `draw.ts`. The menu pieces are in `src/ui/art.tsx`. Pixel size is `PIXEL_ART.worldPerPixel` in `config.ts`. (An earlier vector style, "Classic", was dropped; a save that had chosen it simply opens in pixel art.)

## Inspector

Open the dev server with `?inspector` (http://localhost:5173/?inspector) to look at any sprite or effect without playing. It is development only and isn't part of the production build.

- **The list** on the left has the four serpents, every foe, every Archmage and the Ascendant, the five spells and four ultimates, breakables, pickups, crystals, portals, foes' shots, the way down, the Ascendant rising, the ground hazards and telegraphed blasts, the four sites, each map's floor, and the relics (all side by side, or one alone). Search filters it, and ↑ ↓ step through it. The address keeps the subject (`?inspector#foe:chaser`), so a reload or a link opens it again.
- **The stage** in the middle is drawn by the game's own renderer on a real map with nothing else on it. **Idle**, nothing thinks or moves and only the animation runs. **Live**, the subject's own logic runs: a foe or Archmage hunts a serpent that circles and can't be hurt, and spells and ultimates are cast at three training dummies that take every blow and stand. Drag to pan, scroll or press + − to zoom (1× to 12×; 3× is the game's size at 1920×1080), double-click to recenter. A **relic** is an icon, not a sprite, so the middle draws it as the menus do instead: large at any zoom from 1× to 24× (the pointer reads out the art pixel and colour under it), then as a relic card (3×), a HUD chip and a pause-list line (1×). All relics shows every one that way, side by side; click one to look at it alone.
- **The panel** on the right says what the subject is, with its numbers, then has time (pause, step, ¼× to 2×), the view (zoom, any map's floor or a plain backdrop, hitboxes, the art-pixel grid, safe warnings, less flashing, shake) and ways to pose it: turn and spin, hit, kill or break, an elite modifier, statuses (frozen, chilled, stunned, shocked, a viper burrowed, a rattler collapsed), an Archmage enraged, the Ascendant's phase, a breakable's variant, a spell's evolution, a site spent, the serpent's length, and each map's landmarks to jump to. For a relic it has where it's found, the file its pixels are drawn in, the zoom, a card-coloured, dark or light backdrop, the grid, and its palette (each colour, its letter and how many pixels use it).
- **Keys:** Space pause, . step, L idle or live, H hit, X kill, R reset, B hitboxes, G grid, 0 recenter.

The catalog and the stage are `src/game/inspect.ts`, the screen `src/ui/Inspector.tsx`. Its lists are keyed by the game's own kinds (breakables, blasts, ground, shots, pickups), and a test checks it has every foe, Archmage, wizard, spell, ultimate, map and relic, then puts every subject on its stage and runs it idle and live. Something new that it's missing, or that breaks it, fails the type check or `npm test`. In the console, `__inspector.stage()` is the stage and `__inspector.run(seconds)` steps it.

## Where to tune balance

**`src/game/config.ts`** holds every balance value:

- `SNAKE`: speed, turn rate, segment spacing and growth, health, invulnerability, pickup radius, aim fallback distance
- `SPELLS`: damage, cooldowns and their minimums, speeds, chain counts and range, Nova radius
- `HIT_STOP`: freeze lengths, what counts as a big hit, boss-kill slow motion
- `SPELLS.ward`, `SPELLS.frost`: the new spells' cooldowns, duration, charges, slow, damage
- `EVOLUTIONS`, `EVOLUTION_PARTNER_RANKS`: what each evolution needs and does
- `DEPTH`, `ELITE`, `HEAT`: per-depth scaling, elite chances and modifiers, and what each heat level adds
- `ASPECTS`, `DUOS`, `OVERCHARGE`, `LEVEL_TOOLS`: each aspect's and duo's numbers, overcharge ranks, and the rerolls, banishes and skip heal a run starts with
- `ULTIMATE`: how charged an ultimate starts and its cooldown floor (each ultimate's own numbers are in `src/game/ultimates.ts`, each relic's in `src/game/relics.ts`, and the Grimoire's prices in `src/game/grimoire.ts`)
- `CLEAN_CAST`: per-sigil Perfect and Clean thresholds and their power bonus
- `CONSTRICT`: loop closing distance, damage, hold, pull and cooldown
- `MUTATIONS`, `MUTATION_FROM_LEVEL`: each serpent mutation's damage, timing and puddle numbers by rank, and the level they first appear
- `ENEMIES`: per-type health, speed, damage, XP, telegraph timings, boss attack patterns
- `DIRECTOR`: spawn rate curve, alive cap, enemy-type unlock times, boss timing, difficulty scaling over the time on each map
- `PROGRESSION`: XP curve, passive survival XP, crystal cap
- `REWARDS`: Arcane Shards per 10 s survived, per kill, per level and per boss
- `BREAKABLES`, `PICKUPS`, `BUFFS`: urn and reliquary health, drops and refill times, heal sizes, and each buff's strength, length and drop weight
- `LANDMARKS`: each living landmark's healing, blow, timers, recharge and reach
- `HAZARDS`, `DESCENT`: lava, bramble and fire damage, ice's turn rate, each kind of vent, burning trails, and the way down
- `BOSSES`, `METEORS`, `BOSS_MOVES`: each Archmage's name, banners, moves and summons, and their themed attacks; `ARCHETYPE`: which older foe each new one is built on
- `ARENA`: damage and bounce from walls and every other solid; `CAMERA`: view size, look-ahead and easing; `NAV`: flow-field cells, the spawn ring, the off-screen attack margin, when stragglers are brought back, and how early the boss clearing is marked

Each map's layout is in `src/game/maps/` (`ruins.ts`, `hollows.ts`, `catacombs.ts`, `ember.ts`), and their order in `maps/index.ts`. After changing foes or hazards, `npx vite-node scripts/balance.ts` has a bot play every map at the same depth and level and prints the damage taken per minute by kind (melee, shots, bursts, vents, lava, fire, brambles, stone), deaths, kills and the share of XP from breakables. With depth 0 it plays whole runs instead: from level 1, levelling as it goes, taking cards and relics at random and casting its ultimate, and going down a map when each boss is due (`npx vite-node scripts/balance.ts 0 6 0 6 max` for six seeds, six maps, the shop maxed; `none` for an empty shop). With the shop maxed, the last pass measured 28, 29, 68, 115, 87 and 96 damage a minute on the six maps, with no deaths until the Ember Depths. Measured over six seeds (`npx vite-node scripts/balance.ts 240 6`), the last pass brought the four maps to 29–46 per minute, the Hollows the gentlest; it trimmed the Pyromancer's burning ground (2.5 s → 1.6 s), the Frost Archer's icicle (13 → 11 damage, 560 → 420 speed, a 0.9 s line) and the Puffcap's spores (10 → 7 damage, drifting 7 s).

Run upgrades (stack sizes and per-level effects), the level-up offer (when new sigils and evolutions appear) and permanent upgrades (costs and caps) are in **`src/game/progression.ts`**. Wizards are in **`src/game/wizards.ts`** and curses in **`src/game/curses.ts`**.

## Project layout

```
src/game/            framework-free game code (no React)
  config.ts          balance values
  engine.ts          Game class: fixed-timestep loop, phases, gesture → spell, events to React
  snake.ts           player movement, path trail for body segments, steering that bends U-turns away from stone
  maps/              the four maps as data, their order, building a run's layout from a seed, the layout validator
  terrain.ts         distances to solids, bounces, pushing bodies out, ray casts, line of sight
  camera.ts          the view following the serpent around the map
  nav.ts             the flow field foes follow to the serpent
  heap.ts, hash.ts   a min-heap for path searches; position-keyed randomness for seamless floors
  breakables.ts      urns and reliquaries, their drops, pickups, and buffs
  descent.ts         the way down after a boss, its relic choice, and moving the run to the next map
  finale.ts          the Archmage Ascendant rising after the last map, and winning the run
  sites.ts           shrines, rifts, cursed chests and merchants: where they stand and what they do
  landmarks.ts       living landmarks: the spring, falling roof, spore attunement, moonwell, bell, lake, forge and focusing spires
  daily.ts           the daily run's seed, wizard, curse and score
  achievements.ts    the achievements and what earns each
  bestiary.ts        every foe and Archmage, for the bestiary
  levelup.ts         level-up offers, applying cards, reroll, banish and skip
  relics.ts          the relics: their table, offers, and what each does as things happen
  ultimates.ts       the four ultimates: casting, cooldown, and their effects each step
  grimoire.ts        the Grimoire's unlocks, waystone starts and heat
  hazards.ts         lava, brambles, ice, burning trails, vents and telegraphed blasts
  telegraph.ts       what the renderer needs to preview attacks: lanes, aim lines, blasts in flight
  atlas.ts           the setup screen's map pictures
  icons.ts           the buff icons on the HUD's chips (on the floor, pickups are drawn in pixels)
  input.ts           keyboard (following the key bindings), pointer capture, and the touch stick and drawing zones; clears on blur/resize/pause
  keys.ts            key bindings: defaults, rebinding, validation, key labels
  options.ts         comfort and accessibility options: shake, flashing, warnings, minimap, camera, game speed
  gesture.ts         sigil recognizer, and the per-sigil explanations for practice
  practice.ts        the practice room's verdicts, fitted shapes and measurements
  spells.ts          all five spells and their evolutions, frost and swift time scaling, aim logic
  enemies.ts         spawn director and spawn ring, boss clearings, depth scaling, elites, AI for each archetype and its twists (packs, burrowing, collapsing, phasing, lobbing, slams), every boss's moves, line of sight, stragglers
  combat.ts          damage, deaths, crystals, contacts, enemy shots
  progression.ts     XP curve, run upgrades, rewards, permanent upgrades
  persistence.ts     validated localStorage save, award-once commit
  recap.ts           per-run spell and damage statistics for the game-over screen
  wizards.ts         playable wizards: starting sigils, perks, colours, unlocks
  curses.ts          optional pre-run curses and the shard multiplier
  cast.ts            clean-cast grading from the recognizer's confidence
  constrict.ts       loop detection and the Constrict crush
  mutations.ts       serpent mutations: barbs, venom puddles and the mirror
  render.ts          the renderer: the low-res view and its upscale, edge arrows, text, the sigil trail overlay
  minimap.ts         the map overview in the corner
  inspect.ts         the development inspector: every sprite and effect, and the stage it is shown on
  effects.ts         capped particles, floating text, screen shake, hit-stop
  audio.ts           WebAudio context, volumes, sample loading, music scheduling
  sfx.ts             sound-effect samples and the synthesized fallback
  music/             score (each map's themes and band as data), synth instruments, ambient beds, player, what plays when
src/ui/              React screens, HUD and overlays, and the development jukebox and inspector
public/              the web manifest, home-screen icons and the offline service worker
desktop/             the Windows program for Steam (Electron): its window, the save file, Steam, packaging
scripts/             the end-to-end play-test, the desktop check, the headless balance bot, the music mix report, and the icon renderers
```

The animation loop and all fast-changing state live in `Game` outside React. React gets phase changes, level-up offers, run results, and a HUD snapshot throttled to 20 Hz. The simulation runs at a fixed 120 Hz step, so movement, cooldowns and spawns don't depend on frame rate.

## Saves

Saved in `localStorage` under `serpent-sorcery-save-v1` (in the desktop program, in a file instead; see "Desktop build"): Arcane Shards, permanent upgrade levels, Grimoire unlocks, records (best time, level, kills, run count, lifetime bosses defeated, deepest depth, maps reached for the atlas, lifetime containers smashed, heat unlocked and cleared, wins, the fastest win, the wizards who have won and the highest heat won at, lifetime foes defeated, rifts won and wares bought, the bestiary's counts, the daily's date, best, tries and streak), achievements earned, mute/volume, the chosen wizard, curses, heat and start map, and the options (shake, reduced flashing, safe warnings, minimap, steady camera, game speed, key bindings, which thumb steers). Saved bindings are cleaned on load: unknown keys, duplicates and a stray Esc are dropped. A locked wizard in the save falls back to the Arcanist. Every field is validated and clamped on load. Missing or corrupt data falls back to defaults field by field. Each run has a unique id, and the reward is banked only if that id hasn't been committed before, so a run can never pay out twice.
