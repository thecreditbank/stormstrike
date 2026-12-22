// ============ GLOBAL CONFIG & BALANCE ============
export const MAP_SIZE = 3600;
export const TILE = 120;

export const RARITY = {
  common:    { name: 'COMMON',    color: '#c8d3df', mult: 1.00, glow: '#9aa8b8' },
  uncommon:  { name: 'UNCOMMON',  color: '#5df08e', mult: 1.08, glow: '#2fc766' },
  rare:      { name: 'RARE',      color: '#4db6ff', mult: 1.16, glow: '#2187e5' },
  epic:      { name: 'EPIC',      color: '#c480ff', mult: 1.26, glow: '#9349ea' },
  legendary: { name: 'LEGENDARY', color: '#ffc94a', mult: 1.38, glow: '#ea8c1a' },
};
export const RARITY_KEYS = Object.keys(RARITY);

export const WEAPONS = {
  rifle:   { name: 'ASSAULT RIFLE', short: 'RIFLE',   mag: 30, reserve: 120, damage: 16, rate: 0.105, spread: 0.055, pellets: 1, speed: 1450, range: 760, auto: true,  reload: 1.65, sound: 'rifle',   color: '#d9e2ee', tracer: '#ffe08a', recoil: 2.2 },
  smg:     { name: 'SUBMACHINE',    short: 'SMG',     mag: 36, reserve: 180, damage: 11, rate: 0.068, spread: 0.085, pellets: 1, speed: 1350, range: 560, auto: true,  reload: 1.35, sound: 'smg',     color: '#c6d2df', tracer: '#ffd27a', recoil: 1.4 },
  shotgun: { name: 'PUMP SHOTGUN',  short: 'SHOTGUN', mag: 6,  reserve: 36,  damage: 12, rate: 0.72,  spread: 0.23,  pellets: 7, speed: 1250, range: 370, auto: false, reload: 2.05, sound: 'shotgun', color: '#b7a58c', tracer: '#ffc27a', recoil: 7.0 },
  sniper:  { name: 'SNIPER RIFLE',  short: 'SNIPER',  mag: 5,  reserve: 20,  damage: 78, rate: 1.15,  spread: 0.008, pellets: 1, speed: 2200, range: 1350,auto: false, reload: 2.3,  sound: 'sniper',  color: '#8fb7d9', tracer: '#9ff0ff', recoil: 9.0, pierce: true },
  pistol:  { name: 'SIDEARM',       short: 'PISTOL',  mag: 12, reserve: 72,  damage: 15, rate: 0.22,  spread: 0.045, pellets: 1, speed: 1350, range: 620, auto: false, reload: 1.15, sound: 'pistol',  color: '#cfd6de', tracer: '#ffe6a3', recoil: 2.6 },
};

export const PLAYER = {
  radius: 17,
  speed: 268,
  sprintMult: 1.42,
  maxHp: 100,
  maxShield: 100,
  maxMedkits: 3,
  maxShieldsItems: 3,
};

export const STORM_PHASES = [
  { wait: 28, shrink: 24, radius: 2300, dps: 3 },
  { wait: 22, shrink: 22, radius: 1550, dps: 6 },
  { wait: 18, shrink: 20, radius: 980,  dps: 10 },
  { wait: 15, shrink: 18, radius: 540,  dps: 16 },
  { wait: 12, shrink: 16, radius: 220,  dps: 24 },
  { wait: 8,  shrink: 14, radius: 50,   dps: 34 },
];

export const TEAM_COLORS = ['#4aa3ff', '#ff6b5a', '#76e88a', '#c480ff', '#ffc94a'];
export const TEAM_NAMES  = ['STORM SQUAD', 'EMBER CREW', 'VERDANT', 'PHANTOM', 'SOLAR'];

export const BOT_NAMES = [
  'VEX','NOVA','BLAZE','RIPTIDE','ECHO','KILO','SHADOW','PIXEL','TITAN','FROST',
  'JINX','ORBIT','RAVEN','DRIFT','SPARK','ATLAS','ONYX','HAVOC','ZERO','PRISM',
  'KRAKEN','MIST','VOLT','SABLE','QUASAR','HEX','BANSHEE','CINDER','GLITCH','APEX',
  'FALCON','SPECTRE','RUSH','BOLT','LUNA','STRIDE','MAGMA','WRAITH','CLASH','EMBER',
];
