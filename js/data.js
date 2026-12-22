// ============================================================================
// Game data: items, factions, units, buildings, research, objectives, constants.
// Everything balance-related lives here so it is easy to tweak.
// ============================================================================

export const TICK_RATE = 20;              // simulation ticks per second
export const DT = 1 / TICK_RATE;
export const NET_SNAPSHOT_EVERY = 2;      // send a snapshot every N ticks (10/s)
// The board: 88 tiles across (it was 976, then 128), bases 60 apart.
export const BASE_DISTANCE = 60;
export const MAP_SIZE = 224;             // whole grid: Overworld + Nether + End, separated by void
// Dimensions are separate regions of one grid. Portals move units between them.
// The Nether is 1/8 the Overworld's size, as in Minecraft, so it's a shortcut.
export const DIMS = {
  over: { name: 'Overworld', x0: 0, y0: 0, w: 88, h: 88 },
  nether: { name: 'Nether', x0: 104, y0: 0, w: 120, h: 120 },
  end: { name: 'The End', x0: 144, y0: 144, w: 40, h: 40 },
};
export function dimAt(x, y) {
  for (const k in DIMS) { const d = DIMS[k]; if (x >= d.x0 && y >= d.y0 && x < d.x0 + d.w && y < d.y0 + d.h) return k; }
  return null;
}
export const OVER_C = { x: 44, y: 44 };   // overworld centre
// One prize decides the game: whoever holds the Dragon Egg (carried, or stored at home) for 30 s wins
export const VP_TO_WIN = 1;
export const VICTORY_HOLD_SECONDS = 30;
export const DAY_LENGTH = 240;            // full day/night cycle (seconds)
export const NIGHT_START = 150;
// village cats (creepers without Courage run from them) and the one iron golem guarding each village
export const CATS_PER_VILLAGE = 3;
export const CAT_SCARE = 9;               // tiles (it used to be 6)
export const GOLEM = { hp: 100, dmg: [7, 21], cd: 1.25, range: 1.5, speed: 1.3, sight: 7, leash: 14 };           // seconds into the cycle when night begins
export const AGGRO_RANGE = 6;
export const BUCKET_CARRY = 4;            // buckets a worker carries per trip
export const AFTERBURN = 3;               // seconds a zombie keeps burning after reaching shade
export const BURN_DPS = 1;                // Minecraft fire: 1 HP per second
export const BASE_STEAL_TIME = 6;         // seconds to steal an objective stored at an HQ
export const CARRIER_SPEED_MULT = 0.75;
export const BLOCK = 0.5;                 // one Minecraft block = half a map tile (mobs are 2 blocks tall)

// Ground types
export const G = { GRASS: 0, SAND: 1, WATER: 2, DIRT: 3, MYCELIUM: 4, OBSIDIAN: 5, NETHERRACK: 6, GRAVEL: 7, SNOW: 8, STONE: 9, PODZOL: 10, RED_SAND: 11, VOID: 12, LAVA: 13, SOUL_SAND: 14, END_STONE: 15, BLACKSTONE: 16, NETHER_BRICK: 17, STONE_BRICK: 18, PATH: 19, FARMLAND: 20, WARPED_NYLIUM: 21, SWAMP: 22 };
// Biomes (Minecraft-style, picked from temperature / humidity / continentalness noise)
export const BIOME = { OCEAN: 0, BEACH: 1, PLAINS: 2, FOREST: 3, BIRCH: 4, TAIGA: 5, SNOWY: 6, DESERT: 7, BADLANDS: 8, MOUNTAINS: 9, RIVER: 10, MUSHROOM: 11, SWAMP: 12 };
export const BIOME_NAMES = ['Ocean', 'Beach', 'Plains', 'Forest', 'Birch Forest', 'Taiga', 'Snowy Plains', 'Desert', 'Badlands', 'Stony Peaks', 'River', 'Mushroom Fields'];

// ----------------------------------------------------------------------------
// Items. cat: 'block' (building blocks) or 'res' (resources / materials)
// ----------------------------------------------------------------------------
export const ITEMS = {
  oak_log: { name: 'Oak Log', cat: 'block' },
  oak_planks: { name: 'Oak Planks', cat: 'block' },
  cobblestone: { name: 'Cobblestone', cat: 'block' },
  stone: { name: 'Stone', cat: 'block' },
  coal: { name: 'Coal', cat: 'res' },
  raw_iron: { name: 'Raw Iron', cat: 'res' },
  iron_ingot: { name: 'Iron Ingot', cat: 'res' },
  raw_gold: { name: 'Raw Gold', cat: 'res' },
  gold_ingot: { name: 'Gold Ingot', cat: 'res' },
  redstone: { name: 'Redstone Dust', cat: 'res' },
  diamond: { name: 'Diamond', cat: 'res' },
  rotten_flesh: { name: 'Rotten Flesh', cat: 'res', faction: 'zombie' },
  gunpowder: { name: 'Gunpowder', cat: 'res', faction: 'creeper' },
  ender_pearl: { name: 'Ender Pearl', cat: 'res', faction: 'ender' },
  // silk-touch ore blocks (Endermen mine these; smelt them for the resource)
  coal_ore: { name: 'Coal Ore', cat: 'res', desc: 'Silk-touch block. Smelt for Coal.' },
  iron_ore: { name: 'Iron Ore', cat: 'res', desc: 'Silk-touch block. Smelt for an Iron Ingot.' },
  gold_ore: { name: 'Gold Ore', cat: 'res', desc: 'Silk-touch block. Smelt for a Gold Ingot.' },
  redstone_ore: { name: 'Redstone Ore', cat: 'res', desc: 'Silk-touch block. Smelts into 1 Redstone Dust (mining it normally gives 4–5).' },
  diamond_ore: { name: 'Diamond Ore', cat: 'res', desc: 'Silk-touch block. Smelt for a Diamond.' },
  // mob-farm drops
  bone: { name: 'Bone', cat: 'res', desc: 'Skeleton drop. Fossil Pits are built from bone blocks.' },
  arrow: { name: 'Arrow', cat: 'res', desc: 'Skeleton drop. Your HQ and Dispenser Towers shoot them.' },
  string: { name: 'String', cat: 'res', desc: 'A tamed cat brings its owner one every morning; spiders drop it too. Tripwires and the bows in Dispensers need it.' },
  spider_eye: { name: 'Spider Eye', cat: 'res', desc: 'Witch drop (spiders drop it only with Looting).' },
  glowstone_dust: { name: 'Glowstone Dust', cat: 'res', desc: 'Witch drop.' },
  sugar: { name: 'Sugar', cat: 'res', desc: 'Witch drop.' },
  glass_bottle: { name: 'Glass Bottle', cat: 'res', desc: 'Witch drop.' },
  stick: { name: 'Stick', cat: 'res', desc: 'Witch drop.' },
  wheat: { name: 'Wheat', cat: 'res', desc: 'Harvested from crops you plant (Orders → Plant: Wheat). Chicken Jockeys research needs it.' },
  sand: { name: 'Sand', cat: 'block', desc: 'Dug from beaches and deserts. Smelt into Glass.' },
  glass: { name: 'Glass', cat: 'block', desc: 'Smelted from Sand. A Beacon needs 5.' },
  obsidian: { name: 'Obsidian', cat: 'block', desc: 'Made by pouring water on lava (Buckets research: Make Obsidian). A Beacon needs 3.' },
  lava_bucket: { name: 'Lava Bucket', cat: 'res', desc: 'Filled at a lava pool (Buckets research: right-click lava). A Nether Portal needs 10.' },
  water_bucket: { name: 'Water Bucket', cat: 'res', desc: 'Filled at any shore (Buckets research: right-click water). A Nether Portal needs 1.' },
  blaze_rod: { name: 'Blaze Rod', cat: 'res', desc: 'From the blaze spawners in the Nether Fortress. Ground into blaze powder for Eyes of Ender.' },
};
export const ITEM_ORDER = Object.keys(ITEMS);

// Resource nodes on the map → item mined, amount per node, seconds per item, carry cap
export const R = { NONE: 0, TREE: 1, STONE: 2, IRON: 3, COAL: 4, GOLD: 5, REDSTONE: 6, DIAMOND: 7, SAND: 8, BLAZE: 9, CHEST: 10, SAPLING: 11, CROP: 12, WHEAT: 13 };
// planted things you can walk through (everything else on a tile blocks it)
// (trees don't block: mobs push through the undergrowth, at TREE_SLOW speed)
export function resBlocks(r) { return r > 1 && r < 11; }
export const TREE_SLOW = 0.5;        // walking speed among trees
export const TREE_PATH_COST = 2.5;   // so paths go round a wood when that's quicker
// Logs in a tree: exactly the trunk the renderer draws (oak 3-4, birch 4-5, spruce 5-6)
export function treeLogs(x, y, kind) {
  const hs = ((x * 73856093) ^ (y * 19349663)) >>> 0;
  return (kind === 2 ? 5 : kind === 1 ? 4 : 3) + (hs % 2);
}
export const NODES = {
  1: { item: 'oak_log', amount: 4, time: 1.0, cap: 8, name: 'Oak Tree' },   // amount per tree: treeLogs()
  2: { item: 'cobblestone', silk: 'stone', amount: 150, time: 0.5, cap: 10, name: 'Stone' },
  3: { item: 'raw_iron', silk: 'iron_ore', amount: 100, time: 0.9, cap: 8, name: 'Iron Ore' },
  4: { item: 'coal', silk: 'coal_ore', amount: 80, time: 0.7, cap: 10, name: 'Coal Ore' },
  5: { item: 'raw_gold', silk: 'gold_ore', amount: 60, time: 1.1, cap: 6, name: 'Gold Ore' },
  6: { item: 'redstone', silk: 'redstone_ore', amount: 80, time: 0.8, cap: 10, name: 'Redstone Ore' },
  7: { item: 'diamond', silk: 'diamond_ore', amount: 12, time: 2.0, cap: 3, name: 'Diamond Ore' },
  8: { item: 'sand', amount: 24, time: 0.5, cap: 8, name: 'Sand' },
  9: { item: 'blaze_rod', amount: 40, time: 4.0, cap: 2, name: 'Blaze Spawner' },
  // village chests: each take is one random item from a village loot table
  10: { item: 'iron_ingot', amount: 6, time: 1.5, cap: 6, name: 'Village Chest',
    loot: [['iron_ingot', 30], ['coal', 18], ['oak_log', 14], ['obsidian', 10], ['gold_ingot', 10], ['glass', 6], ['diamond', 3], ['ender_pearl', 2]] },
  13: { item: 'wheat', amount: 1, time: 0.6, cap: 12, name: 'Wheat' },   // planted and grown (a sapling / young crop isn't a node yet)
};

// ----------------------------------------------------------------------------
// Underground: chunks and mining
// ----------------------------------------------------------------------------
// A chunk is 16x16 blocks = 8x8 tiles. Each holds a fixed number of mineable
// blocks in two layers: the upper stone layer, then the deep (deepslate) layer.
// Mining always takes the upper layer first, like digging down in Minecraft.
export const CHUNK = 8;
export const ORE_TYPES = ['stone', 'coal', 'iron', 'gold', 'redstone', 'diamond', 'obsidian'];
// Average blocks per chunk layer, shaped on Java 1.18+ ore distribution:
// coal and iron near the surface; gold, redstone and diamonds deep down.
export const CHUNK_LAYERS = {
  upper: { stone: 112, coal: 14, iron: 12, gold: 1, redstone: 0, diamond: 0, obsidian: 0 },
  deep: { stone: 95, coal: 2, iron: 7, gold: 5, redstone: 8, diamond: 3, obsidian: 0 },   // no obsidian underground: you make it
};
// What one mined block gives. Normal = pickaxe drops; silk = silk touch (Endermen).
export const BLOCK_DROPS = {
  stone: { normal: [['cobblestone', 1, 1]], silk: [['stone', 1, 1]], time: 0.6 },
  coal: { normal: [['coal', 1, 1]], silk: [['coal_ore', 1, 1]], time: 0.9 },
  iron: { normal: [['raw_iron', 1, 1]], silk: [['iron_ore', 1, 1]], time: 0.9 },
  gold: { normal: [['raw_gold', 1, 1]], silk: [['gold_ore', 1, 1]], time: 0.9 },
  redstone: { normal: [['redstone', 4, 5]], silk: [['redstone_ore', 1, 1]], time: 0.9 },
  diamond: { normal: [['diamond', 1, 1]], silk: [['diamond_ore', 1, 1]], time: 0.9 },
  // obsidian drops nothing without a diamond pickaxe, and creeper blasts can't break it
  obsidian: { normal: [['obsidian', 1, 1]], silk: [['obsidian', 1, 1]], time: 3.0, pick: 'diamondPick' },
};
export const MINE_CARRY = 8;              // blocks a miner brings up per trip
export const MINE_ENTER_TIME = 2;         // climbing down / up the ladder (s)
// Creepers mine by exploding: power-3 blast clears ~27 blocks; each drops with
// 1/3 chance (Java mobExplosionDropDecay). Haulers then pick up the loose drops.
export const CREEPER_BLAST = { blocks: 27, dropChance: 1 / 3, pickup: 0.25, surfaceTake: 9 };   // surfaceTake: most units one blast takes from a non-tree node
export const ENDER_GATHER_MULT = 2;       // Endermen handle blocks twice as fast
export const COBBLEGEN_TIME = 0.6;        // seconds per cobblestone at a generator

// Crafting / smelting (Minecraft recipes)
export const CRAFT = { input: 'oak_log', output: 'oak_planks', ratio: 4 };     // 1 log → 4 planks
export const SMELT = {
  iron: { input: 'raw_iron', output: 'iron_ingot', name: 'Iron Ingots' },
  gold: { input: 'raw_gold', output: 'gold_ingot', name: 'Gold Ingots' },
  stone: { input: 'cobblestone', output: 'stone', name: 'Stone' },
  coal_ore: { input: 'coal_ore', output: 'coal', name: 'Coal' },
  iron_ore: { input: 'iron_ore', output: 'iron_ingot', name: 'Iron Ingots' },
  gold_ore: { input: 'gold_ore', output: 'gold_ingot', name: 'Gold Ingots' },
  redstone_ore: { input: 'redstone_ore', output: 'redstone', name: 'Redstone' },
  diamond_ore: { input: 'diamond_ore', output: 'diamond', name: 'Diamonds' },
  glass: { input: 'sand', output: 'glass', name: 'Glass' },
};
export const SMELT_ORDER = ['iron', 'gold', 'glass', 'stone', 'coal_ore', 'iron_ore', 'gold_ore', 'redstone_ore', 'diamond_ore'];
export const FUEL = { coal: 8, oak_planks: 1.5 };   // items smelted per fuel item
// ----------------------------------------------------------------------------
// Mob farms — rates and drops follow Java Edition mechanics (see README).
// ----------------------------------------------------------------------------
// Java plains monster spawn weights, minus slimes (not a slime chunk).
// A plain dark room makes creepers as often as zombies.
export const DARKROOM_WEIGHTS = { zombie: 95, zombie_villager: 5, skeleton: 100, spider: 100, creeper: 100, enderman: 10, witch: 5 };
export const FARMS = {
  // Dark-room spawning-platform farm (small survival tower, no perimeter): ~300 mobs/hour
  darkroom: { perHour: 300, weights: DARKROOM_WEIGHTS },
  // Dungeon spawner: 4 spawn attempts every 200–799 ticks (10–39.95 s); about half succeed
  // in a typical build (~288/hour). It pauses while 6+ of its mobs stand nearby.
  spawner: { mob: 'zombie', minDelay: 10, maxDelay: 39.95, attempts: 4, success: 0.5, nearbyCap: 6 },
  // Trapdoor creeper farm (Chapman's 2-cat design): ~700 creepers/hour
  creeper: { perHour: 700, weights: { creeper: 1 } },
  // Hourglass creeper farm (13x16-block hourglass platform, 2 cats on carpets, campfire kill
  // channel): one guide reports a stack of gunpowder in 20 minutes, i.e. ~190 creepers/hour
  hourglass: { perHour: 190, weights: { creeper: 1 } },
  // Platform farm in a warped forest: the same spawning platform as the dark room, but a warped
  // forest's only monster is the enderman, so every spawn is one (~300/hour, ~150 pearls if all are killed)
  warped: { perHour: 300, weights: { enderman: 1 } },
};
// A farm keeps at most this many recruited mobs alive (a spawner stops at 6 of its mobs);
// extra spawns are killed for their drops.
export const FARM_RECRUIT_CAP = 6;
// Which spawned mobs each faction can recruit (as unit types)
export const FARM_RECRUITS = {
  zombie: { zombie: 'zombie', zombie_villager: 'zombie' },
  creeper: { creeper: 'creeper' },
  ender: { enderman: 'enderman' },
};
// What a farm can be set to make, per faction (the first is the base unit; others cost farmCost each)
export const FARM_UNITS = { zombie: ['zombie', 'shieldzombie'], creeper: ['creeper'], ender: ['enderman'] };
export const LEADER_CHANCE = 0.05;   // 1 in 20 new zombies is a Zombie Leader
export const LEADER_SUMMON = 0.75;   // chance a Leader calls a zombie each time it is hurt
export const MOB_NAMES = { zombie: 'Zombie', zombie_villager: 'Zombie Villager', skeleton: 'Skeleton', spider: 'Spider', enderman: 'Enderman', witch: 'Witch', creeper: 'Creeper' };
// Java drop tables. [item, min, max]; 'player' entries only drop when a player
// (here: the Looting research) lands the killing blow.
export const MOB_DROPS = {
  iron_golem: { drops: [['iron_ingot', 3, 5]], player: [] },
  zombie: { drops: [['rotten_flesh', 0, 2]], rare: [['iron_ingot', 0.025]] },
  zombie_villager: { drops: [['rotten_flesh', 0, 2]], rare: [['iron_ingot', 0.025]] },
  skeleton: { drops: [['bone', 0, 2], ['arrow', 0, 2]] },
  spider: { drops: [['string', 0, 2]], player: [['spider_eye', 0, 1]] },
  enderman: { drops: [['ender_pearl', 0, 1]] },
  creeper: { drops: [['gunpowder', 0, 2]] },
  // 1–3 rolls; each roll picks one entry (stick has weight 2) and gives 0–2
  witch: { rolls: [1, 3], pool: [['glowstone_dust', 1], ['sugar', 1], ['redstone', 1], ['spider_eye', 1], ['glass_bottle', 1], ['gunpowder', 1], ['stick', 2]], count: [0, 2] },
};

// Starting kit (there is no passive income: after this, everything comes from
// trees, mines, farms and loot from kills)
export const START_ITEMS = { oak_log: 8, oak_planks: 96, cobblestone: 16, coal: 4 };
export const START_SPECIAL = 0;
export const POP_CAP = 70;                // Minecraft's hostile mob cap
export const BABY_CHANCE = 0.05;          // Java: 5% of spawned zombies are babies

// ----------------------------------------------------------------------------
// Factions
// ----------------------------------------------------------------------------
export const FACTIONS = {
  zombie: {
    id: 'zombie', name: 'The Horde', mob: 'Zombies', color: '#3a9be0',
    special: { item: 'rotten_flesh', name: 'Rotten Flesh', short: 'Flesh' },
    unit: 'zombie',
    startBuildings: ['spawner'],
    startRoof: true,   // a plank roof over the start, so the first zombies don't burn at sunrise
    startUnits: ['leader', 'zombie', 'zombie', 'zombie', 'zombie', 'zombie', 'zombie'],
    blurb: 'Plain, sturdy and numerous. Zombies start with a dungeon Zombie Spawner Farm (~288 zombies an hour), faster than the Mob Farm the others start with. They mine like you would. ' +
      '1 in 20 is a fast Baby Zombie and 1 in 20 a glowing Zombie Leader (2-5x health, calls more zombies when hurt; you start with one). Research Shields to make Shield Zombies, immune from the front. Zombies burn in daylight (not in rain) unless sheltered near buildings, under a Roof, or wearing Iron Helmets.',
    traits: ['Vanilla miners: normal pickaxe drops', 'Starts with a Zombie Spawner Farm (~288 zombies/hour)', 'Mob Farm makes ~58 zombies/hour (5% babies)', 'Burns in daylight (not in rain) unless under a Roof', 'Zombie: 20 HP, 3 damage', 'Starts with a Zombie Leader', 'Shield Zombies: immune from the front'],
    ai: { build: ['storage', 'craftstation', 'mine', 'roof', 'mine', 'roof', 'redstonelab', 'mobfarm', 'mine', 'craftstation', 'roof'], research: ['shields', 'buckets', 'helmets', 'ironArmor', 'efficiency', 'diamondPick', 'jockeys', 'looting', 'husks', 'diamondArmor', 'protection'] },
  },
  creeper: {
    id: 'creeper', name: 'The Fuse', mob: 'Creepers', color: '#56c93d',
    special: { item: 'gunpowder', name: 'Gunpowder', short: 'Powder' },
    unit: 'creeper',
    startBuildings: ['mobfarm'],
    startUnits: Array(8).fill('creeper'),   // starting forces are matched so any two who fight leave both crippled (tools: forces test)
    blurb: 'Silent and devastating. Creepers stay hidden until they are close, then trade their lives for explosions that wreck armies and buildings. ' +
      'They mine by blowing up, so they mine badly, but the trapdoor Creeper Farm makes ~700 creepers an hour.',
    traits: ['Starts with a Mob Farm (~58 creepers/hour)', 'Stealth: hidden from enemies beyond 6 tiles', 'Mine by blasting: the blaster dies, others haul', 'Creeper Farm (~700 creepers/hour)', 'Creeper: 20 HP, explosion up to 43'],
    ai: { build: ['storage', 'craftstation', 'hourglass', 'powderfarm', 'mine', 'mine', 'redstonelab', 'mobfarm', 'powderfarm', 'mine'], research: ['buckets', 'courage', 'shortFuse', 'ironArmor', 'efficiency', 'diamondPick', 'totem', 'camo', 'charged', 'looting', 'obsidian', 'diamondArmor'] },
  },
  ender: {
    id: 'ender', name: 'The Void', mob: 'Endermen', color: '#b04ae0',
    special: { item: 'ender_pearl', name: 'Ender Pearls', short: 'Pearls' },
    unit: 'enderman',
    startBuildings: ['mobfarm'],
    startUnits: Array(5).fill('enderman'),
    blurb: 'Elite and elusive. Endermen blink across the battlefield, steal objectives twice as fast and move blocks twice as fast, ' +
      'but they mine with silk touch, are hurt by rain, and only the Mob Farm makes more of them (~6 an hour).',
    traits: ['Starts with a Mob Farm (~6 endermen/hour)', 'Blink: teleport toward their destination', 'Handle blocks 2x faster, but with silk touch', 'Cobblestone Generator for cobblestone', 'Hurt by rain unless under a Roof or down a mine', 'Enderman: 40 HP, 7 damage'],
    ai: { build: ['storage', 'craftstation', 'roof', 'mine', 'cobblegen', 'craftstation', 'redstonelab', 'roof', 'mobfarm', 'mine', 'mobfarm'], research: ['buckets', 'hoods', 'ironArmor', 'efficiency', 'diamondPick', 'witchFarm', 'tntCannon', 'supersmelters', 'looting', 'diamondArmor', 'thieves'] },
  },
};

// ----------------------------------------------------------------------------
// Units: the plain Minecraft mobs (Normal difficulty health and damage).
// Speeds keep Minecraft's ratios (movement attribute x 6.5 = tiles/s).
// Every unit can chop, mine, build and fight. Units come only from farms.
// ----------------------------------------------------------------------------
export const UNITS = {
  zombie: { faction: 'zombie', name: 'Zombie', worker: true, hp: 20, dmg: 3, range: 1, cd: 1.0, speed: 1.5, supply: 1,
    desc: 'Movement 0.23. Burns in daylight. Mines with normal pickaxe drops.' },
  baby: { faction: 'zombie', name: 'Baby Zombie', worker: true, hp: 20, dmg: 3, range: 1, cd: 1.0, speed: 2.25, supply: 1, small: true,
    desc: '5% of spawned zombies. Same health and damage as a zombie, 50% faster (movement 0.345).' },
  shieldzombie: { faction: 'zombie', name: 'Shield Zombie', worker: true, hp: 20, dmg: 3, range: 1, cd: 1.0, speed: 1.5, supply: 1, shield: true, req: 'shields', farmCost: { iron_ingot: 1, oak_planks: 6 },
    desc: 'A zombie with an iron-rimmed plank shield: completely immune to anything that hits it from the front. Made by a zombie farm set to Shield Zombies (1 Iron Ingot + 6 Planks each; a plain zombie if you can\'t pay).' },
  leader: { faction: 'zombie', name: 'Zombie Leader', worker: true, hp: 20, dmg: 3, range: 1, cd: 1.0, speed: 1.5, supply: 1, leader: true,
    desc: '1 in 20 zombies. Glows green, has 2-5x a zombie\'s health, and 3 times in 4 calls another zombie to its side when it is hurt.' },
  creeper: { faction: 'creeper', name: 'Creeper', worker: true, hp: 20, dmg: 0, range: 1, cd: 1, speed: 1.63, supply: 1,
    explode: { power: 3, fuse: 1.5 },
    desc: 'Movement 0.25. 1.5s fuse, explosion power 3: up to 43 damage, falling off over 6 blocks (3 tiles).' },
  enderman: { faction: 'ender', name: 'Enderman', worker: true, hp: 40, dmg: 7, range: 1.1, cd: 1.0, speed: 1.95, supply: 1, blink: true,
    desc: 'Movement 0.3. Teleports. Handles blocks twice as fast but with silk touch. Hurt by rain.' },
};

// ----------------------------------------------------------------------------
// Buildings (hp is scaled to Minecraft mob damage)
// ----------------------------------------------------------------------------
export const BUILDINGS = {
  spawner: { faction: 'zombie', name: 'Zombie Spawner Farm', hp: 120, size: 2, cost: { cobblestone: 64 }, time: 25, farm: 'spawner', noBuild: true, over: true,
    desc: 'A dungeon spawner, walled in. 4 spawn tries every 10–40 s, about half succeed (~288 zombies/hour). Pauses while 6+ zombies stand next to it. You cannot build spawners, only find one.' },
  storage: { faction: 'all', name: 'Storage Pile', hp: 80, size: 1, cost: { oak_planks: 32 }, time: 10, dropoff: true, hotkey: 'C',
    desc: 'A pile of chests. Miners and woodcutters drop off here. The first one you finish is your home: store victory items next to it.' },
  craftstation: { faction: 'all', name: 'Crafting Station', hp: 80, size: 1, cost: { oak_planks: 4, cobblestone: 8 }, time: 8, crafts: 0.8, smelts: 1.5, hotkey: 'Z',
    desc: 'One crafting table and one furnace. The table turns Oak Logs into Oak Planks (1 → 4); the furnace smelts raw ores and ore blocks into ingots and items, and cobblestone into stone, burning Coal (or planks).' },
  crafting_table: { faction: 'all', name: 'Crafting Table', hp: 50, size: 1, cost: { oak_planks: 4 }, time: 5, crafts: 0.8, noBuild: true,
    desc: 'Turns Oak Logs into Oak Planks (1 → 4).' },
  mine: { faction: 'all', name: 'Mine', hp: 100, size: 2, cost: { oak_planks: 40 }, generic: 40, base: 'planks', time: 15, mine: true, over: true, hotkey: 'M',
    desc: 'A mineshaft down into the chunk below. Right-click it with units to mine. When the chunk is 100% mined, the tunnels push into the next chunk, so trips get longer.' },
  furnace: { faction: 'all', name: 'Furnace', hp: 70, size: 1, cost: { cobblestone: 8 }, time: 6, smelts: 1.5, noBuild: true,
    desc: 'Smelts raw ores and ore blocks into ingots and items, and cobblestone into stone. Burns Coal (or planks).' },
  redstonelab: { faction: 'all', name: 'Redstone Workshop', hp: 120, size: 2, cost: { oak_planks: 50, stone: 30 }, generic: 50, base: 'planks', modelBlock: 'stonebrick', time: 30, lab: true, hotkey: 'B',
    desc: 'Research upgrades here.' },
  mobfarm: { faction: 'all', name: 'Mob Farm', hp: 150, size: 3, cost: { cobblestone: 256, oak_planks: 48, iron_ingot: 15 }, generic: 256, base: 'cobblestone', time: 40, farm: 'darkroom', over: true, hotkey: 'V',
    desc: 'A dark-room spawner: ~300 mobs/hour at real plains weights: about 58 each of zombies, skeletons, spiders and creepers, ~6 endermen and ~3 witches. Mobs of your kind join you; the rest are killed for drops.' },
  ironfarm: { faction: 'all', name: 'Iron Farm', hp: 120, size: 3, cost: { oak_planks: 64, cobblestone: 32 }, time: 40, ironfarm: true, village: true, hotkey: 'I',
    desc: 'Only inside a village. Three villagers in pods scared by a caged zombie: an iron golem spawns about every 45 s, falls on a lava blade, and its 3-5 Iron Ingots go down a hopper into your chests (~320/hour).' },
  redstonefarm: { faction: 'ender', name: 'Redstone Farm', hp: 120, size: 3, cost: { oak_planks: 80, cobblestone: 78, iron_ingot: 6, redstone: 6, string: 10 }, time: 40, req: 'witchFarm', witchfarm: true, swamp: true, hotkey: 'X',
    parts: '4 Pistons, 2 Dispensers (each needs a bow: 3 String), 2 Tripwire Hooks and a 4-String tripwire',
    desc: 'Only in the swamp. A witch hut on stilts ringed with spawning platforms. A tripwire across the drop trips 2 Dispensers that wash witches off the platforms, 4 Pistons sweep them into the chute and they fall to a kill chamber; the redstone goes down a hopper: 4-6 Redstone about every 45 s (~400/hour). The cost includes 4 Pistons, 2 Dispensers (each needs a bow: 3 String), 2 Tripwire Hooks and a 4-String tripwire.' },
  supersmelter: { faction: 'ender', name: 'Super Smelter', hp: 140, size: 2, cost: { cobblestone: 64, iron_ingot: 5, oak_planks: 16 }, time: 25, req: 'supersmelters', smelts: 0.375, hotkey: 'Y',
    desc: 'A bank of hopper-fed furnaces: a chest of ore on top feeds them and the output drains into a chest below. Smelts 4x as fast as a Crafting Station\'s furnace (same fuel per item).' },
  warpedfarm: { faction: 'all', name: 'Warped Enderman Farm', short: 'Enderman Farm', hp: 150, size: 3, cost: { cobblestone: 96, oak_planks: 48 }, time: 35, farm: 'warped', warped: true, hotkey: 'K',
    desc: 'Only in the warped forest in the Nether. A spawning platform where only endermen spawn: ~300/hour. Endermen join the Void; for everyone else they are killed for Ender Pearls (~150/hour), and 12 pearls light the End portal.' },
  hourglass: { faction: 'creeper', name: 'Hourglass Creeper Farm', short: 'Hourglass Farm', hp: 120, size: 3, cost: { oak_planks: 300 }, generic: 120, base: 'planks', modelBlock: 'cobble', time: 35, farm: 'hourglass', over: true, hotkey: 'H',
    desc: 'The small early creeper farm: an hourglass-shaped platform under a trapdoor roof, cats on carpets scaring creepers into a campfire channel. Several stacks of trapdoors, slabs and building blocks, all wood here (300 planks). ~190 creepers/hour, a quarter of the full Creeper Farm.' },
  powderfarm: { faction: 'creeper', name: 'Creeper Farm', hp: 150, size: 3, cost: { oak_planks: 800 }, generic: 400, base: 'planks', modelBlock: 'cobble', time: 60, farm: 'creeper', over: true, hotkey: 'N',
    desc: 'Trapdoor creeper farm, built almost entirely from wood (trapdoors, platforms, slabs). Trapdoors stop every other mob from spawning. ~700 creepers/hour.' },
  cobblegen: { faction: 'ender', name: 'Cobblestone Generator', hp: 60, size: 1, cost: { stone: 16, iron_ingot: 6 }, time: 15, cobblegen: true, over: true, hotkey: 'G',
    desc: 'Lava and water buckets (3 iron each) make endless cobblestone. 2 Endermen can mine here at once.' },
  wall: { faction: 'all', name: 'Wall', hp: 100, size: 1, cost: { cobblestone: 8 }, generic: 8, base: 'cobblestone', time: 4, wall: true, hotkey: 'W',
    desc: 'A wall 2 blocks high, filling one tile (8 blocks of your chosen building block). Nothing walks through it. Drag to lay a line of wall.' },
  roof: { faction: 'zombie', also: ['ender'], name: 'Roof', hp: 100, size: 8, cost: { oak_planks: 2 }, generic: 2, base: 'planks', perTile: true, rect: true, minSize: 2, maxSize: 32, time: 0.9, roof: true, noOcc: true, over: true, hotkey: 'J',
    desc: 'A plank-slab roof on four log posts, any size from 2×2 to 32×32 tiles: drag it out. 2 planks per tile it covers. Mobs under it never burn in the sun or get rained on, and walk under it freely.' },
  tntcannon: { faction: 'ender', name: 'TNT Cannon', hp: 120, size: 2, cost: { cobblestone: 48, redstone: 12, iron_ingot: 6 }, generic: 48, base: 'cobblestone', time: 30, req: 'tntCannon', cannon: { range: 16, cd: 8, power: 4, shot: { gunpowder: 5, sand: 4 } }, hotkey: 'L',
    desc: 'A water-channel TNT cannon. Every 8s it lobs a TNT (5 gunpowder + 4 sand from your stores) up to 16 tiles at the nearest enemy building or mob. Power 4 explosion.' },
};

Object.assign(BUILDINGS, {
  netherportal: { faction: 'all', name: 'Nether Portal', hp: 200, size: 2, cost: { lava_bucket: 10, water_bucket: 1 }, time: 10, portal: true, hotkey: 'P',
    desc: 'Cast on the spot: 10 buckets of lava poured into a frame, set with 1 bucket of water, then lit. A matching portal opens on the other side: build it in the Overworld to reach the Nether, or in the Nether to get home. Right-click it with units to travel. Anyone can use it, and destroying either side breaks both.' },
  beacon: { faction: 'all', name: 'Beacon', hp: 250, size: 3, cost: { glass: 5, obsidian: 3 }, time: 20, beacon: true, over: true, needsStar: true, hotkey: 'O',
    desc: '5 Glass, 3 Obsidian and the Nether Star (stored at your home). Build it anywhere in the Overworld, then add the 4 pyramid layers. A full beacon is a victory point. If it is destroyed the Nether Star drops.' },
});

// ----------------------------------------------------------------------------
// Research (at the Redstone Workshop)
// ----------------------------------------------------------------------------
// The research tree: one root, then three paths. 'gear' and 'magic' are the same
// for everyone; 'fac' is each mob's own path. A node needs the one before it (req).
// side: -1/1 hangs the node off to the left/right of its parent in the tree view.
export const RESEARCH_ROOT = 'crafting';
export const RESEARCH_PATHS = {
  gear: { name: 'Tools & Armor', icon: 'item:iron_chestplate' },
  fac: { name: 'Mob path', icon: 'head:faction' },
  magic: { name: 'Enchanting', icon: 'item:enchanted_book' },
};
export const RESEARCH = {
  crafting: { faction: 'all', root: true, name: 'Crafting Table', icon: 'item:crafting_table', cost: {}, time: 0, desc: 'Where every upgrade starts. You know this already.' },
  // ---- Tools & Armor (everyone)
  buckets: { faction: 'all', path: 'gear', req: 'crafting', name: 'Buckets', icon: 'item:bucket', cost: { iron_ingot: 9 }, time: 30,
    desc: 'Buckets for your workers. Right-click lava to fill Lava Buckets, or a shore to fill Water Buckets (a Nether Portal takes 10 lava and 1 water). Make Obsidian: pour water on a lava tile, which casts into 1 Obsidian and cools to stone.' },
  ironArmor: { faction: 'all', path: 'gear', req: 'buckets', name: 'Iron Armor', icon: 'item:iron_chestplate', cost: { iron_ingot: 40 }, time: 45, desc: 'All your mobs +25% max health.' },
  diamondPick: { faction: 'all', path: 'gear', req: 'ironArmor', name: 'Diamond Pickaxes', icon: 'item:diamond_pickaxe', cost: { diamond: 3, oak_planks: 2 }, time: 30,
    desc: 'Your miners dig 50% faster underground.' },
  diamondArmor: { faction: 'all', path: 'gear', req: 'diamondPick', name: 'Diamond Armor', icon: 'item:diamond_chestplate', cost: { diamond: 8, iron_ingot: 10 }, time: 60, desc: 'All your mobs another +25% max health (+50% with Iron Armor).' },
  // ---- Enchanting (everyone)
  efficiency: { faction: 'all', path: 'magic', req: 'crafting', name: 'Efficiency III', icon: 'item:enchanted_book', cost: { redstone: 10, iron_ingot: 10 }, time: 40, desc: 'Chopping, digging and mining are 33% faster.' },
  looting: { faction: 'all', path: 'magic', req: 'efficiency', name: 'Looting III', icon: 'item:iron_sword', cost: { redstone: 20, iron_ingot: 20 }, time: 50, desc: 'Looting III swords: kills and farm kills get player-kill drops (spider eyes, rare iron) and +0–3 to each drop.' },
  protection: { faction: 'all', path: 'magic', req: 'looting', name: 'Protection IV', icon: 'item:shield', cost: { diamond: 4, obsidian: 4, redstone: 20 }, time: 60, desc: 'Your mobs take 20% less damage from everything.' },
  // ---- Zombies
  shields: { faction: 'zombie', path: 'fac', req: 'crafting', name: 'Shields', icon: 'item:shield', cost: {}, time: 30, desc: 'Unlocks Shield Zombies: set a zombie farm to make them (1 Iron Ingot + 6 Planks each). Completely immune from the front.' },
  helmets: { faction: 'zombie', path: 'fac', req: 'shields', name: 'Iron Helmets', icon: 'item:iron_helmet', cost: { iron_ingot: 30, rotten_flesh: 20 }, time: 40, desc: 'Zombies no longer burn in daylight.' },
  jockeys: { faction: 'zombie', path: 'fac', req: 'helmets', name: 'Chicken Jockeys', icon: 'head:chicken', cost: { rotten_flesh: 40, wheat: 24 }, time: 45, desc: 'Baby zombies ride chickens: 40% faster still, and 1 in 5 new zombies is a baby (instead of 1 in 20).' },
  husks: { faction: 'zombie', path: 'fac', req: 'jockeys', name: 'Husks', icon: 'head:husk', cost: { rotten_flesh: 60, sand: 40, gold_ingot: 4 }, time: 60, desc: 'Your zombies become desert Husks: they never burn, have +4 health, and their hits give Hunger (the target is 40% slower for 3s).' },
  // ---- Creepers
  courage: { faction: 'creeper', path: 'fac', req: 'crafting', name: 'Courage', icon: 'head:cat', cost: { gunpowder: 20, oak_planks: 30 }, time: 30, desc: 'Villages are full of cats. Without Courage, creepers cannot even set foot in a village.' },
  totem: { faction: 'creeper', path: 'fac', req: 'courage', name: 'Totem Creepers', icon: 'item:totem', cost: { gunpowder: 60, gold_ingot: 8, diamond: 1 }, time: 50, desc: 'Each creeper carries a Totem of Undying: the first time it blows up, it survives at full health and can blow up again.' },
  charged: { faction: 'creeper', path: 'fac', req: 'totem', name: 'Charged Creepers', icon: 'head:charged', cost: { gunpowder: 100, redstone: 30, diamond: 2 }, time: 70, desc: 'Lightning-charged creepers: explosion power 3 → 6, so twice the blast radius and twice the damage.' },
  camo: { faction: 'creeper', path: 'fac', req: 'courage', side: -1, name: 'Camouflage', icon: 'item:oak_leaves', cost: { gunpowder: 40, oak_planks: 40 }, time: 40, desc: 'Stealth range drops from 6 to 3 tiles.' },
  shortFuse: { faction: 'creeper', path: 'fac', req: 'courage', side: 1, name: 'Short Fuse', icon: 'item:tnt', cost: { gunpowder: 30, redstone: 10 }, time: 40, desc: 'Fuse time drops from 1.5s to 0.75s.' },
  obsidian: { faction: 'creeper', path: 'fac', req: 'totem', side: 1, name: 'Obsidian Walls', icon: 'item:obsidian', cost: { stone: 120, diamond: 3 }, time: 50, desc: 'All your buildings +40% max health.' },
  // ---- Endermen
  tntCannon: { faction: 'ender', path: 'fac', req: 'crafting', name: 'TNT Cannons', icon: 'bld:tntcannon', cost: { gunpowder: 20, redstone: 20, iron_ingot: 10 }, time: 50, desc: 'Unlocks the TNT Cannon: a water-and-redstone cannon that lobs TNT (5 gunpowder + 4 sand a shot) up to 16 tiles at enemy buildings and mobs.' },
  supersmelters: { faction: 'ender', path: 'fac', req: 'tntCannon', name: 'Super Smelters', icon: 'item:furnace_lit', cost: {}, time: 50, desc: 'Unlocks the Super Smelter: a hopper-fed bank of furnaces that smelts 4x as fast as a Crafting Station. (Endermen mine with Silk Touch, so every ore needs smelting.)' },
  hoods: { faction: 'ender', path: 'fac', req: 'tntCannon', side: -1, name: 'Carved Pumpkins', icon: 'item:carved_pumpkin', cost: { oak_planks: 60, iron_ingot: 10 }, time: 40, desc: 'Rain no longer hurts your units.' },
  witchFarm: { faction: 'ender', path: 'fac', req: 'tntCannon', side: 1, name: 'Redstone Farm', icon: 'bld:redstonefarm', cost: {}, time: 45, desc: 'Unlocks the Redstone Farm, a witch farm that can only be built in the swamp. It needs String (from cats or spiders) for its tripwire and dispenser bows.' },
  thieves: { faction: 'ender', path: 'fac', req: 'supersmelters', side: -1, name: 'Silent Hands', icon: 'item:chest', cost: { ender_pearl: 6, redstone: 10 }, time: 45, desc: 'Steal stored objectives in 1s.' },
};
// Research costs time only: every upgrade is free, it just takes its time in a lab.
for (const r of Object.values(RESEARCH)) r.cost = {};


// ----------------------------------------------------------------------------
// Objectives (victory points)
// ----------------------------------------------------------------------------
export const OBJECTIVES = {
  egg: { name: 'Dragon Egg', kind: 'carry', icon: 'item:dragon_egg', desc: 'On the exit portal in the End. Get it and hold it (carry it, or keep it at home) for 30 seconds to win.' },
  disc: { name: 'Pigstep Disc', kind: 'carry', icon: 'item:music_disc', desc: 'In a bastion remnant in the Nether. Carry it home.' },
  sheep: { name: 'Pink Sheep', kind: 'carry', entity: true, icon: 'head:sheep', desc: 'Lead it with a unit or pen it at your home Storage Pile.' },
  beacon: { name: 'Full Beacon', kind: 'build', icon: 'item:beacon', desc: 'Build a Beacon (glass, obsidian and the Nether Star) and raise its pyramid to level 4.' },
  island: { name: 'Mooshroom Island', kind: 'point', radius: 3.5, icon: 'item:red_mushroom', desc: 'Sail units out in boats and hold the island.' },
  star: { name: 'Nether Star', kind: 'carry', noVP: true, icon: 'item:nether_star', desc: 'In the Nether Fortress. Bring it home to build a Beacon.' },
};
// (the old prizes - disc, sheep, beacon, island, Nether Star - are kept as data but out of play)
export const CARRY_KEYS = ['egg'];
export const POINT_KEYS = [];
// How many blocks each building is made of (counted from its model). Builders
// place them one at a time; each block takes time / blocks seconds of work.
// a Roof: 2x2 slab blocks per tile it covers, plus four 13-block log posts
export function roofBlocks(w, h) { return 4 * w * h + 52; }
export const BUILD_BLOCKS = { supersmelter: 40, hourglass: 60, wall: 8, craftstation: 9, roof: 315, tntcannon: 44, spawner: 84, storage: 12, crafting_table: 13, mine: 63, furnace: 14, redstonelab: 57, mobfarm: 291, powderfarm: 368, cobblegen: 22, netherportal: 41, beacon: 2, warpedfarm: 150, ironfarm: 130, redstonefarm: 120 };
// Endermen move blocks twice as fast, so they also place and remove them twice as fast
export const PLACE_SPEED = { zombie: 1, creeper: 1, ender: 2 };
export const BOAT_COST = { oak_planks: 5 };   // Minecraft: 5 planks per boat
// End portal in the stronghold: 12 Eyes of Ender (each 1 pearl + 1 blaze powder; 1 rod = 2 powder)
export const EYES_COST = { ender_pearl: 12, blaze_rod: 6 };
export const OBJ_ORDER = ['egg'];
// Beacon pyramid layers (Minecraft: 9x9, 7x7, 5x5, 3x3 of mineral blocks)
export const BEACON_TIERS = [
  { iron_ingot: 40 },
  { iron_ingot: 60 },
  { gold_ingot: 40 },
  { diamond: 12 },
];

export const HQ_ABILITIES = {
  horde: { name: 'Horde Rush', req: 'horde', cd: 60, desc: 'All your units +50% speed for 10s.' },
  recall: { name: 'Recall', req: 'recall', cd: 90, desc: 'Teleport every unit carrying an objective to your Spire.' },
};

export function costText(cost) {
  if (!cost) return '';
  return Object.entries(cost).map(([k, v]) => `${v} ${ITEMS[k]?.name || k}`).join(', ');
}
// The "building block": most builds are mostly plain blocks, and you choose which. It sets
// what they cost and how tough they are. hp: max health multiplier. blast: share of explosion
// damage taken (Minecraft's blast resistance is 3 for planks and 6 for the other three, so
// those take half).
export const MATERIALS = {
  planks: { name: 'Wood Planks', item: 'oak_planks', block: 'planks', hp: 1, blast: 1 },
  cobblestone: { name: 'Cobblestone', item: 'cobblestone', block: 'cobble', hp: 1.5, blast: 0.5 },
  stone: { name: 'Stone', item: 'stone', block: 'stone', hp: 1.75, blast: 0.5 },
  iron: { name: 'Iron', item: 'iron_ingot', block: 'iron_block', hp: 3, blast: 0.5 },
};
// A building's cost when built of `mat` (its generic blocks swapped for that material), w x h for a Roof
export function buildCost(type, mat, w = 1, h = 1) {
  const def = BUILDINGS[type];
  const out = { ...def.cost };
  if (def.generic && mat && MATERIALS[mat] && mat !== def.base) {
    const from = MATERIALS[def.base].item, to = MATERIALS[mat].item;
    out[from] -= def.generic; if (out[from] <= 0) delete out[from];
    out[to] = (out[to] || 0) + def.generic;
  }
  if (def.perTile) for (const k in out) out[k] *= w * h;
  return out;
}
// The build bar's tabs, in order
export const BUILD_TABS = [
  { id: 'utility', name: 'Utility', icon: 'item:crafting_table', list: ['craftstation', 'storage', 'redstonelab', 'netherportal'] },
  { id: 'production', name: 'Production', icon: 'item:iron_pickaxe', list: ['mine', 'mobfarm', 'hourglass', 'powderfarm', 'cobblegen', 'warpedfarm', 'ironfarm', 'redstonefarm', 'supersmelter'] },
  { id: 'defence', name: 'Defences', icon: 'bld:wall', list: ['wall', 'roof', 'tntcannon'] },
  { id: 'orders', name: 'Orders', icon: 'item:compass', list: [], orders: true },   // what selected mobs can be told to do
];
// what workers can plant (Plant order, right-click the button to choose)
export const PLANTS = {
  sapling: { name: 'Oak Saplings', icon: 'item:oak_sapling', grow: 90, desc: 'Grow into oak trees in about 90 s.' },
  wheat: { name: 'Wheat', icon: 'item:wheat', grow: 45, desc: 'Tills the ground into farmland. Ripe in about 45 s, then harvest it for Wheat.' },
};
export function buildingsFor(faction) {
  return Object.keys(BUILDINGS).filter(k => (BUILDINGS[k].faction === faction || BUILDINGS[k].faction === 'all' || BUILDINGS[k].also?.includes(faction)) && !BUILDINGS[k].noBuild);
}
