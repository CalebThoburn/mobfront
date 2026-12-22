# Mobfront

A blocky, isometric, **asymmetric real-time strategy** fan game. Pick a mob faction (Zombies, Creepers or Endermen), build up a base, research new tech, and be the first to **get the Dragon Egg and hold it for 30 seconds**.

It's pure static HTML and JS with no build step, so it runs on **GitHub Pages**. Multiplayer is **peer-to-peer** over WebRTC (PeerJS), and the host's browser runs the game.

> A fan project. Not affiliated with Mojang or Microsoft. All art is generated in code. No game assets are included.

## Play

- **Play vs AI**: solo against 1 or 2 AI factions.
- **Host Online Game**: creates a 5-letter room code and an invite link. Friends click **Join**, or open the link. Empty slots can be filled with AI.
- **How to Play**: full rules plus every unit, building and research for each faction.

## Deploy to GitHub Pages

1. Create a GitHub repository and push this folder to it (`index.html` must be at the repository root).
2. On GitHub, open **Settings → Pages**, then under **Build and deployment** pick **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. After about a minute the game is live at `https://<you>.github.io/<repo>/`.

To test locally, serve the folder over HTTP. ES modules don't load from `file://`.

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Victory

There is one prize: the **Dragon Egg**, on the exit portal in **the End**. The first player to get it and hold it for **30 seconds** wins.

**Total Annihilation** is the other way to win: destroy every mob and building a rival owns (roofs, walls and Nether outposts count; mobs hiding in a mine pop out when it falls) and they're out. The last player standing wins.

- Light the stronghold's End portal with 12 Eyes of Ender (12 Ender Pearls + 6 Blaze Rods from the Nether Fortress) to reach it.
- A unit carrying it holds it, and so does your home Storage Pile once it's brought there. Kill the carrier and it drops; enemies can steal it from your Storage Pile by standing next to it for 6 seconds without being hit.
- Losing the egg stops the clock. The next holder starts from 30 again.
- Once anyone lights the End portal it stays open for everyone.

**Ender Pearls come from the warped forest.** The Nether has a patch of teal warped nylium with huge warped fungi (they're trees: chop them for wood). A warped forest's only monster is the enderman, so it's the one place you can build a **Warped Enderman Farm** (96 Cobblestone, 48 Planks, most of its footprint on nylium). It's the same spawning platform as the dark-room Mob Farm, ~300 mobs an hour, but every one is an enderman: killed for ~150 pearls an hour, so 12 pearls take about 5 minutes. The Void recruits them as units; set the farm to Kill to bank pearls instead.

(The Pigstep Disc, Pink Sheep, Beacon, Mooshroom Island and Nether Star prizes are out of play; the island is still there as scenery.)

### Dimensions and portals

The Overworld, the Nether and the End are separate areas side by side. Pan straight from one to the next (the view switches dimension as you cross over), or use the 🌍 🔥 🌌 buttons. Order mobs to a spot in another dimension and they walk to a portal first, then carry on over there (if there's no way in yet, you're told what's missing).

- **Nether Portal** (anyone, 10 Lava Buckets + 1 Water Bucket, cast on the spot like a bucket portal): build it in the Overworld and its partner opens in the Nether at the matching spot (or build one in the Nether to get home). Right-click a portal with units to go through. Anyone can use anyone's portal, and destroying either side breaks both.
- **The Nether**: netherrack hills on a lava sea, with a teal **warped forest** (the place for Enderman Farms). It holds a **fortress** (nether-brick bridges, two blaze spawners for Blaze Rods, and the Nether Star) and a **bastion remnant** (blackstone walls, the Pigstep Disc). No sun or rain, so zombies don't burn and endermen don't get wet. Build a Storage Pile there to bank what you gather.
- **The End**: the stronghold in the Overworld holds an End portal frame. Right-click it with units; if you have **12 Eyes of Ender** (12 Ender Pearls + 6 Blaze Rods, since 1 rod makes 2 blaze powder) it lights and stays lit for everyone. Units arrive on the obsidian platform; the **exit portal** in the middle (where the egg sits) takes them back to the stronghold.
- **Obsidian** is never found underground: you make it. With **Buckets** researched, select workers, click **Make Obsidian** and left-click lava: they pour water on it and each lava tile casts into 1 Obsidian (it cools to stone). Village loot chests sometimes hold some too.
- **Buckets**: with the research, right-click lava with workers to fill **Lava Buckets**, or right-click any water, the ocean included, to fill **Water Buckets** (they fill up at the nearest shore they can reach). A worker carries 4 per trip back to storage, and pools don't run dry. Surface lava pools are well away from every base, so lava is an expedition.
- **Sand** deposits sit on beaches and in deserts (every start has one nearby). Smelt Sand into Glass.

- A carrier that walks next to its own home Storage Pile stores the item there.
- An enemy unit that stands beside your home pile for 6 seconds without taking damage steals it. Endermen take 3 seconds, or 1 second with Silent Hands.
- Killing a carrier makes it drop the item.

## Terrain

Each map is generated from its seed using layered noise for continentalness, peaks, temperature and humidity. Like Minecraft, this gives real biomes:

- ocean and beaches
- plains, forest, birch forest, taiga and snowy plains
- desert and badlands
- stony mountains with snow caps
- one **swamp**: dark mud and grass with shallow pools and a few oaks, placed so the trip is as even as possible for every base. It's the only place the Void can build a **Redstone Farm**
- winding rivers with fords

**Size.** The Overworld is 88×88 tiles (about 176 blocks across). Bases sit on a circle around the centre, **60 tiles apart**, well under a minute's march. The Nether (120×120) and the End (40×40) are separate regions reached through portals. **Trees don't block movement**: mobs push through a wood at half speed, and paths go round it when that's quicker.

Every map also has:
- **2–3 big forests** stamped over the noise biomes (oak, birch or spruce depending on climate)
- **1–2 villages**: houses and a smithy along crossing dirt paths, a well, wheat fields, and **loot chests** beside the houses. Gather a chest like a tree: each take is a random village item (iron, coal, logs, obsidian, gold, glass, sometimes a diamond or ender pearl)
- **1–2 surface lava pools** ringed with stone. Nothing can cross lava
- the Mooshroom island somewhere in the sea (never near a base), and the stronghold near the middle

Starts are flattened and every player gets the same ore in their home chunks, so the map stays fair.

The world is far too big to draw at once, so the game streams it in 32×32-tile regions around the camera and drops far ones, like Minecraft loading chunks. Multiplayer only sends the map's seed: every machine generates the same world.

## Items and economy

Everything you own is a real Minecraft item, listed in the **inventory on the left** with its icon beside the count. Tabs above the list sort it: **Blocks** (logs, planks, cobblestone, stone), **Resources** (coal, ores, ingots, redstone, diamonds, your faction item), and **All**, ranked by amount.

Wood comes from trees. **Everything else is underground.** It needs a **Mine** (40 planks, every faction), which works the 8×8-tile chunk (16×16 blocks) it sits on.

- **Chunks.** Each chunk holds a fixed amount of rock:
  - The upper layer is mostly stone, plus coal and iron.
  - The deep layer adds gold, redstone and diamonds.
  - Mountains are richer in iron and badlands in gold. Every chunk has at least one diamond deep down.
- **Tunnelling.** When a chunk is 100% mined, miners have to tunnel into the nearest unfinished neighbouring chunk. Each chunk adds 16 blocks of walking each way, so trips keep getting longer until you sink a new shaft.
- **Seeing chunks.** Select or place a Mine to see the chunk grid with each chunk's % mined (**K** toggles it on permanently). The Mine panel shows the working chunk, the tunnel length and how many miners it has.
- **Carrying.** Workers take 8 blocks per trip and drop them at the nearest Storage Pile.

How each faction mines:

| Faction | How they mine |
|---|---|
| Zombies | Vanilla pickaxe: stone → Cobblestone, ores → Coal, Raw Iron, Raw Gold, 4–5 Redstone, Diamond |
| Creepers | A creepling lights its fuse at the face and blows up 27 blocks; each drops with 1/3 chance, as in a real explosion. The blaster dies. Others haul the loose drops up (shown in the Mine panel) |
| Endermen | Block handling: they dig **twice as fast** (trees too), but with **silk touch**. They bring up Stone and ore blocks, which must be smelted. For Cobblestone they build a **Cobblestone Generator** (lava + water, two miners at a time) |

Smelting turns Cobblestone → Stone, Raw Iron or Iron Ore → Iron Ingot, Raw Gold or Gold Ore → Gold Ingot, and Coal, Redstone or Diamond Ore → the item. Coal is fuel: 8 smelts each, while planks give 1.5.

A Crafting Station's furnace runs on **Auto** by default: ores first, whatever output you have least of, and Cobblestone → Stone only when you have plenty of cobblestone. Select a furnace to give it a fixed recipe instead.

**There is no passive income.** After the starting kit, everything comes from trees, mines, farms and loot. When one of your mobs kills an enemy mob, you get its Minecraft drops as a player kill: Rotten Flesh (and rarely an Iron Ingot) from zombies, Gunpowder from creepers, Ender Pearls from endermen. A creeper that explodes drops nothing.

## Buildings

Zombies start with their dungeon Zombie Spawner Farm (~288 zombies/hour) and a plank **Roof** over it and their starting mobs, so they don't burn at the first sunrise. Creepers and Endermen start with a regular Mob Farm. Nobody starts with storage, so the first job is a Storage Pile, which becomes your home.

**Building block.** Most builds (Mine, Redstone Workshop, Mob Farm, both creeper farms, Wall, Roof, TNT Cannon) are mostly plain blocks. Right-click any of their build cards to choose what they're made of; the choice sticks until you change it:

| Building block | Health | Explosions | Pays with |
|---|---|---|---|
| Wood Planks | 1x | full damage | Oak Planks |
| Cobblestone | 1.5x | half damage | Cobblestone |
| Stone | 1.75x | half damage | Stone |
| Iron | 3x | half damage | Iron Ingots |

Only the plain-block share of the cost changes (for example 256 of the Mob Farm's cobblestone, 40 of a Mine's planks); the other materials stay as they are. Half damage from explosions follows Minecraft's blast resistance: 3 for planks, 6 for the other three.

**Construction is block by block.** Each building is made of a set number of blocks (12 for a Storage Pile, 291 for a Mob Farm, 368 for a Creeper Farm), and they appear one at a time, bottom layer first. Blocks are only placed while mobs stand next to the site working; if the builders leave, the site stops. Endermen place blocks twice as fast. Cancelling an unfinished site is instant but refunds only 75%.

**Deconstruct** (on any of your buildings except the Zombie Spawner, which breaks into nothing without Silk Touch): up to 3 nearby mobs (or the ones you have selected) take it apart block by block. When the last block comes off you get the full cost back. A building being taken apart stops working; **Stop** leaves it half-built for builders to finish again. A deconstructed Beacon returns the Nether Star to your home; a deconstructed Nether Portal breaks its partner too.

**Your Mobs panel** (right side): a head for every one of your mobs, grouped by job (Idle, Building, Deconstructing, Mining, Gathering, Fighting, Carrying, Travelling, Moving). Click a head to select and jump to that mob (shift-click to add it), or click a group's heading to select the whole group.

Buildings:

| Building | Who | Cost | What it does |
|---|---|---|---|
| Storage Pile | Everyone | 32 planks | A pile of chests where mobs drop off what they carry. Your first pile is your **home**, where victory items are stored. If it falls, home moves to another pile |
| Crafting Station | Everyone | 4 planks, 8 cobblestone | One crafting table and one furnace: 1 log → 4 planks, and smelting |
| Mine | Everyone | 40 planks | Mineshaft into the chunk below (see above) |
| Redstone Workshop | Everyone | 50 planks, 30 stone | Research |
| Mob Farm | Everyone | 256 cobblestone, 48 planks, 15 iron | Dark-room farm |
| Hourglass Creeper Farm | Creepers | 300 planks | The early, cheap creeper farm: an hourglass-shaped platform under a trapdoor roof, two cats on carpets scaring creepers into a campfire channel. ~190 creepers/hour (one guide reports a stack of gunpowder in 20 minutes), a quarter of the full Creeper Farm. The real build's hoppers and chests are left out: drops are picked up by hand |
| Creeper Farm | Creepers | 800 planks |
| Zombie Spawner Farm | Zombies only, start with one (can't be built) | — |
| Redstone Farm | Endermen, in the swamp only, after the Redstone Farm research | 80 planks, 78 cobblestone, 6 iron, 6 redstone, 10 string | A witch hut on stilts with spawning platforms. A tripwire trips 2 Dispensers that wash witches off, and 4 Pistons sweep them into the kill chamber. 4–6 Redstone about every 45 s (~400/hour). The cost covers 4 Pistons, 2 Dispensers with bows (3 String each), 2 Tripwire Hooks and the tripwire |
| Super Smelter | Endermen, after Super Smelters | 64 cobblestone, 5 iron, 16 planks | A hopper-fed bank of furnaces: smelts 4× as fast as a Crafting Station |
| Iron Farm | Everyone, inside a village only | 64 planks, 32 cobblestone | Villagers in pods, a caged zombie and a lava blade: an iron golem about every 45 s, 3-5 Iron Ingots each (~320/hour) |
| Nether Portal | Everyone | 10 lava buckets, 1 water bucket |
| Cobblestone Generator | Endermen | 16 stone, 6 iron (two buckets) | Endless cobblestone, 2 miners at a time |
| Roof | Zombies, Endermen | 2 planks per tile | A plank-slab roof on four log posts, any size from 2×2 to 32×32 tiles (drag it out). Nothing under it burns in the sun or gets rained on; mobs walk under it freely. A finished roof turns see-through while the mouse is over it, so you can see and click what's underneath |
| TNT Cannon | Endermen (research TNT Cannons) | 48 cobblestone, 12 redstone, 6 iron | Lobs TNT (5 gunpowder + 4 sand from your stores per shot) up to 16 tiles every 8 s, power 4 |

## Mobs and farms

Each faction has one mob: the plain Minecraft mob, with Normal-difficulty health and damage. Speeds keep Minecraft's ratios. Every mob can chop, mine, build and fight.

| Mob | Health | Damage | Speed (MC attribute) |
|---|---|---|---|
| Zombie | 20 | 3 | 0.23 |
| Baby Zombie (5% of spawned zombies, as in Java) | 20 | 3 | 0.345 (50% faster) |
| Creeper | 20 | Explosion power 3: up to 43, over 6 blocks; 1.5 s fuse | 0.25 |
| Enderman | 40 | 7 | 0.3 |

**New mobs only come from farms.** There is no mob cap: every mob your farms make can join you.

| Farm | Output (Java Edition mechanics) |
|---|---|
| **Mob Farm** (dark-room tower) | ~300 mobs/hour by Java plains spawn weights: Zombie 95, Zombie Villager 5, Skeleton 100, Spider 100, Creeper 100, Enderman 10, Witch 5. That works out to ~58 zombies/hour for the Zombies, ~58 creepers/hour for the Creepers and ~6 endermen/hour for the Endermen |
| **Creeper Farm** (trapdoor design) | ~700 creepers/hour (Chapman's 2-cat design). Trapdoors under 2-high ceilings leave a gap only creepers fit through |

Mobs of your kind join you. Everything else is killed and its real drops go into your chests:
- Zombie: 0–2 Rotten Flesh
- Skeleton: 0–2 Bones and 0–2 Arrows
- Spider: 0–2 String
- Enderman: 0–1 Ender Pearl
- Creeper: 0–2 Gunpowder
- Witch: 1–3 rolls of Glowstone, Sugar, Redstone, Spider Eye, Glass Bottle, Gunpowder or Stick

**Looting III** (research, every faction) makes farm kills count as player kills and adds 0–3 to each drop. Switch a farm to **Drops only** to kill everything.

## Factions (asymmetric, ROOT-style)

| | Zombies: The Horde | Creepers: The Fuse | Endermen: The Void |
|---|---|---|---|
| Mining | Normal pickaxe drops | Creepers can't dig or chop at all: **everything is mined by blowing it up**. In a Mine one creeper blasts 27 blocks and dies (1/3 drop, as in a real explosion); others haul. On the surface (trees, sand, ore, wheat) right-clicking a resource sends the group: one creeper walks up and explodes, breaking every resource node in its blast radius (a felled tree or crop drops all of itself, stone and ore a third), and the rest carry the pile of drops home. They always carry home any drops lying there first, then blow up the next one nearby, even a creeper sent alone (its drops wait in a pile for the next creeper you send). A creeper about to blow walks to the spot where its blast breaks the most, often right into the middle of a wood. A big crew works as a team: once the drops are carried, it fires a **volley**, one blaster for every four creepers going off together at separate spots (each only where it breaks at least 4 trees), while the rest carry. In a crew of four or more, a new volley waits until three empty-handed carriers are back on site. Computer players work in pairs and keep the carrier alive. Village chests are opened by hand | 2× faster, but silk touch: smelt ore blocks; cobblestone from a generator |
| Mobs from | Mob Farm (~95/hour each) | Creeper Farm (~700/hour each) | Mob Farm (~10/hour each) |
| Strength | Many sturdy, cheap mobs | **Stealth** (hidden beyond 6 tiles); explosions wreck groups and buildings | **Blink** teleport, fast theft, 40 HP and 7 damage; buildings build themselves |
| Weakness | **Burns in direct sun** (1 HP/s, and keeps burning 3 s after reaching shade; not at night or in rain). Only a Roof overhead or being underground shades it; standing next to buildings doesn't (research: Iron Helmets, Husks) | Every explosion costs a mob | **Rain hurts** (1 HP/s) unless under a Roof or down a mine; standing next to buildings doesn't help (research: Carved Pumpkins) |

Your mobs never drop an order to find cover. Idle burning zombies walk to the nearest Roof (within 40 tiles); idle wet endermen go next to a building.

**See through cover.** Mobs hidden behind or under anything (a roof, a building, a tree, a hill) show as a solid silhouette: blue for yours, red for everyone else's.

### Research tree

**Research costs time only.** Every upgrade is free; it just takes its time in a Redstone Workshop. Each Workshop researches one upgrade at a time, so build more Workshops to research several at once (the tree sends each click to the least busy one). The next step of a path can be queued while its prerequisite is still being researched: it waits behind it in the same Workshop.

Open it with **Research Tree** on a Redstone Workshop (just before Deconstruct), or press **Tab**. It opens over the game (which keeps running). Click an upgrade to research it at your least busy Workshop. The root is the Crafting Table; three paths grow from it, each node needing the one below it:

| Path | Upgrades (in order) |
|---|---|
| ⚒️ Tools & Armor (everyone) | **Buckets** (fill lava and water buckets for a Nether Portal; Make Obsidian by pouring water on lava) → **Iron Armor** (+25% HP) → **Diamond Pickaxes** (mine 50% faster) → **Diamond Armor** (another +25%) |
| ★ Zombies | **Shields** (unlocks Shield Zombies) → **Iron Helmets** (no burning) → **Chicken Jockeys** (babies ride chickens: +40% speed, 1 in 5 zombies is a baby) → **Husks** (never burn, +4 HP, hits give Hunger: target 40% slower for 3 s) |
| ★ Creepers | **Courage** (creepers may enter villages) → **Totem Creepers** (survive their first explosion at full health) → **Charged Creepers** (power 3 → 6: twice the radius and damage). Side branches: Camouflage, Short Fuse, Obsidian Walls |
| ★ Endermen | **TNT Cannons** (unlocks the building) → **Super Smelters** (unlocks the Super Smelter building). Side branches: Carved Pumpkins, **Redstone Farm** (unlocks the witch farm), Silent Hands |
| ✨ Enchanting (everyone) | **Efficiency III** (gathering and mining 33% faster) → **Looting III** → **Protection IV** (20% less damage) |

**Villages, cats and golems.** Each village has **3 cats** and **1 Iron Golem**.

- **Cats:** Creepers without the Courage research can't set foot in a village, and they run from any cat within 9 tiles (it used to be 6). Right-click a cat with any mobs to **tame** it (creepers need Courage). A tamed cat wears a collar in your colour, walks to your base and lives there, bringing you **1 String every morning**. It also keeps enemy creepers without Courage at a distance. Anyone who reaches it can tame it away to their own base.
- **The Iron Golem** (100 HP, hits for 7–21) attacks any mob that comes into its village. It takes about six mobs to kill. Right-click it to attack, and whoever kills it gets 3–5 Iron Ingots. It doesn't come back, which opens the village for an Iron Farm and the cats.

**Zombie units.** 1 in 20 new zombies is a **Zombie Leader**: it glows green, rolls 2-5x a zombie's health, and every time it's hurt there's a 3 in 4 chance another zombie joins it. The Horde starts with one. After the **Shields** research, set a zombie farm to **Shield Zombies** (each costs 1 Iron Ingot + 6 Planks; when you can't pay, a plain zombie comes out instead). A Shield Zombie takes no damage at all from the front.

**Starting forces.** The Horde starts with a Leader and 6 zombies, the Fuse with 8 creepers and the Void with 5 endermen. These are matched in fight tests so that whichever two fight, both are left crippled, which hands the third the advantage.

## Controls

| Input | Action |
|---|---|
| Left click / drag | Select (Shift adds, double-click selects all of a type) |
| Right click | Context command: move, attack, pick up, help build; right-click a tree anywhere (leaves or trunk) to chop it down: each tree holds exactly the logs its trunk shows (3–6) and a mob carries 8, so two mobs fell a tree in one trip; on a Mine or Cobblestone Generator, workers go to work there. With a farm selected it sets the rally point; put it on a tree, sand, a mine, a building site or an enemy and new mobs go straight to that job |
| Build bar (bottom) | The bottom of the screen always lists what you can build, in tabs: **Utility** (Crafting Station, Storage Pile, Redstone Workshop, Nether Portal), **Production** (Mine, Mob Farm, plus the Creeper Farm or Cobblestone Generator), **Defences** (Cobblestone Wall, plus the Roof for zombies or the TNT Cannon for endermen) and **Orders**. Each card shows the building's blueprint. Click one (or its key) and left-click the map to place a **blue blueprint**. Mobs you have selected start building it straight away; with none selected it waits until you select mobs and **right-click the blueprint**. Nothing progresses without mobs placing blocks. **Walls and Roofs are dragged out**: drag a straight line of wall, or a Roof rectangle of any size from 2×2 to 32×32 (a plain click gives 8×8), with a live preview and the total cost. Selecting one of your buildings swaps the bar for that building's panel |
| Orders tab | What selected mobs can be told to do: **Plant**, Boats, Attack-move, Make Obsidian, Stop, Detonate. **Plant**: drag over an area and the selected mobs plant every free grass or dirt tile in it (up to 24×24). Right-click the Plant button to choose **Oak Saplings** (grow into oak trees in about 90 s) or **Wheat** (tills the ground into farmland; ripe in about 45 s, then harvest it like any resource for Wheat). Planting is free |
| Research | Select a Redstone Workshop and click **Research Tree** (just before Deconstruct), or press Tab |
| Shift + right-click | Add the order to the end of each selected mob's task queue: they finish what they're doing first (a tree until it's felled, one haul from a mine), then work through the queue. Shift while placing a blueprint queues it too |
| Your Mobs panel | Click a head to select it, Shift-click to add, or **drag a box over heads** to select several |
| Ctrl+1–9, 1–9 | Set / recall control groups |
| H / I / F / Space | Select home pile / next idle mob / all mobs / center camera |
| Q / E | Rotate camera |
| WASD, arrows, screen edge, middle-drag | Pan (across all three boards) |
| K | Toggle the chunk grid (% mined) |
| Wheel / `,` `.` | Zoom / rotate camera (also Q / E) |
| Enter | Chat |

**Orders always interrupt.** Any order replaces what a mob is doing, even mid-swing or mid-build. Miners underground climb straight out when ordered (select them from the Your Mobs panel).

**Movement.** Groups move in ranks: rows across the direction of travel, front-most mobs in the front row. Mobs step around each other instead of pushing head-on, idle mobs shuffle out of the way, and a mob that stops making progress re-plans its path around whoever is in the way. Long trips are planned over 8×8 chunks first (knowing which side of a lake or river each area is on), then walked one short leg at a time.

**Gathering.** When a tree (or sand pile, or chest) runs out, the mob moves on to the nearest one of the same kind within 16 tiles, preferring ones nobody else is working.

## Code layout

```
index.html, style.css   UI shell and styling
js/data.js              all balance data: factions, units, buildings, research, objectives
js/map.js               seeded procedural map generation
js/sim.js               authoritative game simulation (runs on the host)
js/ai.js                AI opponent (issues normal commands); its strategy is a set of numbers (GENES)
js/ai_tuned.js          the strategy numbers each faction learned in self-play training
tools/train.mjs         self-play trainer: node tools/train.mjs (train) or --eval (balance report)
tools/nn_train.mjs      neural AI trainer: imitate | rl | eval
js/nn.js                small neural network library (no dependencies; runs in Node and the browser)
js/nn_policy.js         what the neural AI sees (observe) and decides (DECISIONS)
js/nn/<faction>.json    the trained networks
js/net.js               PeerJS host/client, chunked JSON messages
js/game.js              client: HUD, input, selection, minimap, sound
js/render.js            Three.js isometric renderer, particles, weather, day/night
fonts/mobfront-pixel.ttf the game's blocky 5x7 pixel font
tools/make_font.py      draws that font from scratch and writes the .ttf (python3 tools/make_font.py)
js/models.js            voxel mobs; buildings assembled block-by-block and merged per material
js/textures.js          procedurally drawn 16×16 block textures and item icons (no copied assets)
```

**Networking model:** the host runs the simulation at 20 ticks/s and sends compact snapshots to clients 10 times a second. Clients only send commands. If a client disconnects, an AI takes over their faction.

**Connectivity note:** PeerJS's free public broker is used only to introduce players to each other. After that, traffic flows directly between browsers using STUN. Some strict corporate or mobile networks block direct WebRTC connections. Those would need a TURN server added to `ICE` in `js/net.js`.

**Computer players.** The AI follows hand-written rules, but every strategic choice is a number: how many mobs work, wave sizes and timing, when to raid and whom, when to hunt down a nearly beaten rival, whether to raid only by night, crew sizes and more. `tools/train.mjs` tunes those numbers by self-play: each faction keeps its own population of strategies that play headless 3-way games against the others' (random maps and seats), and the winners breed, so each faction learns its own way to play. The results go in `js/ai_tuned.js`. After changing balance, retrain (`node tools/train.mjs`, about half an hour on 10 cores) and check `node tools/train.mjs --eval`.

**Neural AI.** On top of the rule-based AI there is a neural network per faction (`js/nn.js`, `js/nn_policy.js`). Every 5 seconds it reads about 110 numbers describing the game (time of day, its mobs, buildings, research, resources, the egg, threats at home, each rival's size and distance) and makes the strategic choices: mission (hold, go for the egg, raid the weakest/nearest/strongest rival, hunt one down), how many mobs work the economy, what to build next, what farms make, and whether to keep a Nether crew. The rule-based AI then carries those choices out. Train it in two steps:

1. `node tools/nn_train.mjs imitate --games 30` makes a starting network that plays exactly like the tuned rule-based AI. Every decision's first option is **auto** ("do what the script would do"), and imitation teaches the network to answer auto.
2. `node tools/nn_train.mjs rl --iters 200` then learns when to do something other than the script, by self-play reinforcement learning (PPO: win +1, lose -1). Half of each batch is played against the rule-based AI so it keeps facing a fixed, strong opponent. Run it as long as you like; each iteration saves the networks, and progress goes to `tools/train-log/nn.jsonl`.

Check it with `node tools/nn_train.mjs eval` (each network against rule-based rivals; equal strength wins a third). To play against it, open the game with `?nn=1` on the address (e.g. `http://localhost:8000/?nn=1`). Training never draws anything: games run headless in Node, as fast as the simulation goes.

**Graphics.** Mobs are drawn in batches (one instanced draw per body part per mob type), so hundreds of mobs on screen cost about as much as a few. The render resolution adapts to the machine: if the frame rate drops below 48 it steps the resolution down, then turns shadows off, and steps back up when there's room. Add `?gfx=low` to the address to start at low settings, or `?gfx=high` to keep full settings.

Tweak balance in `js/data.js`. `VICTORY_HOLD_SECONDS`, unit stats, costs and research times are all there.
