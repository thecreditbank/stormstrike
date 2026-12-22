import { MAP_SIZE } from './config.js';
import { rand, randInt, pick, weightedPick, dist, clamp } from './utils.js';

const POI_NAMES = [
  'SKYLINE PLAZA', 'RUST DEPOT', 'PINE HAVEN', 'SUNSET DOCK', 'FORT STORM',
  'CRATER BASE', 'NEON MARKET', 'HILLTOP VILLA', 'IRON YARD', 'STORM SPIRE',
];

export function createWorld() {
  const world = {
    size: MAP_SIZE,
    obstacles: [],   // { x,y,w,h, kind, blocksSight, color, ... }
    trees: [],       // { x,y,r, trunkR, shade }
    bushes: [],      // { x,y,r }
    decals: [],      // { x,y,w,h,r, kind, color, angle }
    roads: [],
    pois: [],
    groundPatches: [],
    water: [],
    loot: [],
    pattern: null,
  };

  buildGroundPattern(world);
  generateTerrain(world);
  generatePOIs(world);
  generateNature(world);
  generateDecor(world);
  return world;
}

function buildGroundPattern(world) {
  if (typeof document === 'undefined') { world.pattern = null; return; }
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  // base grass
  g.fillStyle = '#3b6b47';
  g.fillRect(0, 0, 512, 512);
  // subtle large blobs
  for (let i = 0; i < 70; i++) {
    const x = rand(-40, 552), y = rand(-40, 552), r = rand(30, 110);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const light = Math.random() > 0.5;
    grad.addColorStop(0, light ? 'rgba(126,186,96,0.16)' : 'rgba(27,72,48,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // grass blades / texture specks
  for (let i = 0; i < 1800; i++) {
    const x = rand(0, 512), y = rand(0, 512);
    g.fillStyle = Math.random() > 0.5 ? 'rgba(160,214,110,0.14)' : 'rgba(20,60,40,0.14)';
    g.fillRect(x, y, rand(1, 3), rand(2, 6));
  }
  world.pattern = c;
}

function addWall(world, x, y, w, h, style = 'wood') {
  const colors = {
    wood:   { top: '#a4754b', side: '#744e30', line: '#5b3a22' },
    brick:  { top: '#c9b39a', side: '#8c7560', line: '#6d5847' },
    metal:  { top: '#7f96a8', side: '#526878', line: '#3b4e5c' },
    stone:  { top: '#9aa3ab', side: '#6d7680', line: '#545c65' },
    hedge:  { top: '#3f8a4c', side: '#2a6236', line: '#1e4a28' },
  };
  world.obstacles.push({
    x, y, w, h, kind: 'wall', style, blocksSight: true,
    ...(colors[style] || colors.wood),
  });
}

function addBuilding(world, x, y, w, h, style = 'house') {
  const palette = {
    house:  { roof: '#c96b58', trim: '#e69b7c', wall: '#e8dcc8', shadow: '#8c4a3d' },
    concrete: { roof: '#899aa8', trim: '#a9bbc9', wall: '#d5dce0', shadow: '#52626e' },
    metal:  { roof: '#5d7e97', trim: '#80a4be', wall: '#a7bccb', shadow: '#344f64' },
    neon:   { roof: '#6b4c9a', trim: '#9d72d6', wall: '#d2c7e6', shadow: '#3d2b5e' },
    wood:   { roof: '#a87446', trim: '#d19a63', wall: '#e0c7a4', shadow: '#6e4728' },
  };
  const p = palette[style] || palette.house;
  world.obstacles.push({ x, y, w, h, kind: 'building', style, blocksSight: true, ...p });
  // roof detail decal
  world.decals.push({ x: x + 10, y: y + 10, w: w - 20, h: h - 20, r: 4, kind: 'roof', color: p.trim });
  // spawn loot around the building edges
  const sides = [
    [x - 34, y + rand(10, h - 10)],
    [x + w + 34, y + rand(10, h - 10)],
    [x + rand(10, w - 10), y - 34],
    [x + rand(10, w - 10), y + h + 34],
  ];
  for (const [lx, ly] of sides) {
    if (Math.random() < 0.72) spawnLootAt(world, lx, ly);
  }
}

function addRock(world, x, y, r) {
  world.obstacles.push({
    x: x - r * 0.85, y: y - r * 0.7, w: r * 1.7, h: r * 1.4,
    kind: 'rock', blocksSight: true, r, cx: x, cy: y,
  });
}

function addCrate(world, x, y, size = 34) {
  world.obstacles.push({
    x: x - size / 2, y: y - size / 2, w: size, h: size,
    kind: 'crate', blocksSight: false,
  });
}

function generateTerrain(world) {
  const S = world.size;
  // roads: horizontal & vertical main roads + diagonals
  world.roads.push({ x: 0, y: S * 0.48, w: S, h: 130, horizontal: true });
  world.roads.push({ x: S * 0.48, y: 0, w: 130, h: S, horizontal: false });
  world.roads.push({ x: 0, y: S * 0.16, w: S, h: 84, horizontal: true });
  world.roads.push({ x: S * 0.82, y: 0, w: 84, h: S, horizontal: false });

  // grass/dirt biome patches
  for (let i = 0; i < 34; i++) {
    world.groundPatches.push({
      x: rand(0, S), y: rand(0, S), r: rand(160, 420),
      color: pick(['rgba(96,142,74,0.42)', 'rgba(58,104,66,0.42)',
                   'rgba(146,138,86,0.28)', 'rgba(74,122,84,0.35)']),
    });
  }
  // ponds / water
  for (let i = 0; i < 5; i++) {
    let x, y, tries = 0;
    do { x = rand(350, S - 350); y = rand(350, S - 350); tries++; }
    while (tries < 20 && world.roads.some(r => x > r.x - 180 && x < r.x + r.w + 180 && y > r.y - 180 && y < r.y + r.h + 180));
    world.water.push({ x, y, rx: rand(130, 240), ry: rand(90, 170), rot: rand(0, Math.PI) });
  }
}

function generatePOIs(world) {
  const S = world.size;
  const slots = [
    [0.20, 0.22], [0.55, 0.20], [0.84, 0.26], [0.14, 0.52],
    [0.50, 0.50], [0.85, 0.58], [0.24, 0.78], [0.58, 0.82], [0.82, 0.85],
  ];
  for (let i = 0; i < slots.length; i++) {
    const cx = S * slots[i][0] + rand(-100, 100);
    const cy = S * slots[i][1] + rand(-100, 100);
    world.pois.push({ name: POI_NAMES[i], x: cx, y: cy });

    // concrete/dirt plaza pad under POI
    const padW = rand(340, 480), padH = rand(300, 420);
    world.decals.push({
      x: cx - padW / 2, y: cy - padH / 2, w: padW, h: padH, r: 20,
      kind: 'plaza', color: pick(['#8a8f7c', '#9e9682', '#7d8d8e']),
    });

    const style = pick(['house', 'concrete', 'metal', 'neon', 'wood']);
    const count = randInt(2, 4);
    for (let b = 0; b < count; b++) {
      const bw = rand(100, 175), bh = rand(85, 145);
      const bx = cx + rand(-padW / 2 + 20, padW / 2 - bw - 20);
      const by = cy + rand(-padH / 2 + 20, padH / 2 - bh - 20);
      addBuilding(world, bx, by, bw, bh, Math.random() < 0.7 ? style : pick(['house','concrete','metal','neon','wood']));
    }
    // perimeter walls with door gaps
    const wallStyle = pick(['wood', 'brick', 'metal', 'stone']);
    const gap = rand(-60, 60);
    const wx = cx - padW / 2, wy = cy - padH / 2;
    const seg = padW * 0.35;
    addWall(world, wx, wy, seg, 16, wallStyle);
    addWall(world, wx + padW - seg, wy, seg, 16, wallStyle);
    addWall(world, wx, wy + padH - 16, seg, 16, wallStyle);
    addWall(world, wx + padW - seg, wy + padH - 16, seg, 16, wallStyle);
    addWall(world, wx, wy + padH * 0.3 + gap * 0.3, 16, padH * 0.25, wallStyle);
    addWall(world, wx + padW - 16, wy + padH * 0.45 + gap * 0.3, 16, padH * 0.25, wallStyle);

    // crates inside plaza
    for (let k = 0; k < randInt(2, 5); k++) {
      addCrate(world, cx + rand(-padW / 2 + 30, padW / 2 - 30), cy + rand(-padH / 2 + 30, padH / 2 - 30), rand(28, 38));
    }
    // guaranteed loot at POI center
    for (let k = 0; k < randInt(2, 4); k++) {
      spawnLootAt(world, cx + rand(-padW / 2 + 24, padW / 2 - 24), cy + rand(-padH / 2 + 24, padH / 2 - 24));
    }
  }
}

function generateNature(world) {
  const S = world.size;
  // trees clustered in groves
  for (let g = 0; g < 28; g++) {
    const gx = rand(120, S - 120), gy = rand(120, S - 120);
    const n = randInt(4, 10);
    for (let i = 0; i < n; i++) {
      const x = clamp(gx + rand(-150, 150), 60, S - 60);
      const y = clamp(gy + rand(-150, 150), 60, S - 60);
      if (world.obstacles.some(o => dist(x, y, o.x + o.w / 2, o.y + o.h / 2) < 95)) continue;
      world.trees.push({ x, y, r: rand(28, 46), trunkR: rand(8, 12), shade: rand(-12, 12), tier: randInt(0, 2) });
      world.obstacles.push({
        x: x - 10, y: y - 10, w: 20, h: 20, kind: 'trunk', blocksSight: false,
      });
    }
  }
  // bushes (walk-through, visual concealment)
  for (let i = 0; i < 130; i++) {
    world.bushes.push({ x: rand(60, S - 60), y: rand(60, S - 60), r: rand(18, 32), shade: rand(-10, 14) });
  }
  // field rocks
  for (let i = 0; i < 60; i++) {
    const x = rand(100, S - 100), y = rand(100, S - 100);
    if (world.obstacles.some(o => dist(x, y, o.x + o.w / 2, o.y + o.h / 2) < 80)) continue;
    addRock(world, x, y, rand(20, 38));
  }
  // scattered crates
  for (let i = 0; i < 45; i++) {
    addCrate(world, rand(120, S - 120), rand(120, S - 120), rand(30, 40));
  }
}

function generateDecor(world) {
  const S = world.size;
  for (let i = 0; i < 220; i++) {
    world.decals.push({
      x: rand(20, S - 20), y: rand(20, S - 20), r: rand(3, 8),
      kind: pick(['flower', 'flower', 'tuft', 'tuft', 'stump']),
      color: pick(['#ffe27a', '#ff9bb3', '#d5f3ff', '#6fbf6a', '#4f9a57']),
    });
  }
}

// ============ LOOT GENERATION ============
export function rollLoot(world, x, y) {
  const type = weightedPick(['weapon', 'shield', 'medkit', 'ammo'], [44, 22, 14, 20]);
  if (type === 'weapon') {
    const key = weightedPick(['rifle', 'smg', 'shotgun', 'sniper', 'pistol'], [30, 24, 20, 10, 16]);
    const rarity = weightedPick(['common', 'uncommon', 'rare', 'epic', 'legendary'], [28, 28, 24, 14, 6]);
    return { kind: 'weapon', weapon: key, rarity, x, y, bob: rand(0, 6.28), taken: false };
  }
  if (type === 'shield') return { kind: 'shield', x, y, bob: rand(0, 6.28), taken: false };
  if (type === 'medkit') return { kind: 'medkit', x, y, bob: rand(0, 6.28), taken: false };
  return { kind: 'ammo', x, y, amount: randInt(25, 60), bob: rand(0, 6.28), taken: false };
}

let lootUid = 1;
export function spawnLootAt(world, x, y, forced = null) {
  const item = forced || rollLoot(world, x, y);
  item.x = clamp(x, 40, world.size - 40);
  item.y = clamp(y, 40, world.size - 40);
  item.uid = item.uid || lootUid++;
  world.loot.push(item);
  return item;
}

export function generateLoot(world) {
  world.loot = [];
  // scatter across map avoiding obstacles
  let tries = 0;
  while (world.loot.length < 230 && tries < 2000) {
    tries++;
    const x = rand(100, world.size - 100), y = rand(100, world.size - 100);
    if (world.obstacles.some(o => o.kind !== 'crate' && x > o.x - 20 && x < o.x + o.w + 20 && y > o.y - 20 && y < o.y + o.h + 20)) continue;
    spawnLootAt(world, x, y);
  }
}

export function freeSpawnPoint(world, x, y, radius = 20) {
  let best = { x, y }, found = false;
  for (let ring = 0; ring < 12 && !found; ring++) {
    const r = ring * 34;
    const n = ring === 0 ? 1 : ring * 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring;
      const cx = clamp(x + Math.cos(a) * r, 60, world.size - 60);
      const cy = clamp(y + Math.sin(a) * r, 60, world.size - 60);
      if (!world.obstacles.some(o => o.kind === 'trunk' ? dist(cx, cy, o.x + 10, o.y + 10) < radius + 10 : (cx > o.x - radius && cx < o.x + o.w + radius && cy > o.y - radius && cy < o.y + o.h + radius))) {
        return { x: cx, y: cy };
      }
    }
  }
  return best;
}

// ============ WORLD RENDERING ============
export function drawGround(ctx, world, cam, W, H, time) {
  const vw = W / cam.zoom, vh = H / cam.zoom;
  const x0 = cam.x - vw / 2 - 100, y0 = cam.y - vh / 2 - 100;
  const x1 = cam.x + vw / 2 + 100, y1 = cam.y + vh / 2 + 100;

  // base grass pattern
  ctx.save();
  ctx.fillStyle = ctx.createPattern(world.pattern, 'repeat');
  ctx.fillRect(Math.max(0, x0), Math.max(0, y0), Math.min(world.size, x1) - Math.max(0, x0), Math.min(world.size, y1) - Math.max(0, y0));
  ctx.restore();

  // outside map void
  ctx.fillStyle = '#101a16';
  ctx.strokeStyle = '#2a4a3a';
  ctx.lineWidth = 18;
  ctx.strokeRect(0, 0, world.size, world.size);

  // biome patches
  for (const p of world.groundPatches) {
    if (p.x + p.r < x0 || p.x - p.r > x1 || p.y + p.r < y0 || p.y - p.r > y1) continue;
    const g = ctx.createRadialGradient(p.x, p.y, p.r * 0.15, p.x, p.y, p.r);
    g.addColorStop(0, p.color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }

  // water ponds
  for (const w of world.water) {
    if (w.x + w.rx < x0 || w.x - w.rx > x1 || w.y + w.ry < y0 || w.y - w.ry > y1) continue;
    ctx.save();
    ctx.translate(w.x, w.y); ctx.rotate(w.rot);
    ctx.fillStyle = '#2b6d8c';
    ctx.beginPath(); ctx.ellipse(0, 0, w.rx + 12, w.ry + 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3b93b5';
    ctx.beginPath(); ctx.ellipse(0, 0, w.rx, w.ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(190,238,255,0.35)'; ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const t = time * 0.7 + i * 2;
      ctx.beginPath();
      ctx.ellipse(Math.sin(t) * 6, -w.ry * 0.35 + i * w.ry * 0.35, w.rx * (0.35 + 0.06 * Math.sin(t)), 8, 0, 0, Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  // roads
  for (const r of world.roads) {
    if (r.x + r.w < x0 || r.x > x1 || r.y + r.h < y0 || r.y > y1) continue;
    ctx.fillStyle = '#8c826e';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = 'rgba(60,54,44,0.25)';
    if (r.horizontal) {
      ctx.fillRect(r.x, r.y, r.w, 5);
      ctx.fillRect(r.x, r.y + r.h - 5, r.w, 5);
      ctx.fillStyle = 'rgba(240,225,160,0.45)';
      for (let x = Math.floor(Math.max(x0, r.x) / 90) * 90; x < Math.min(x1, r.x + r.w); x += 90) {
        ctx.fillRect(x, r.y + r.h / 2 - 3, 44, 6);
      }
    } else {
      ctx.fillRect(r.x, r.y, 5, r.h);
      ctx.fillRect(r.x + r.w - 5, r.y, 5, r.h);
      ctx.fillStyle = 'rgba(240,225,160,0.45)';
      for (let y = Math.floor(Math.max(y0, r.y) / 90) * 90; y < Math.min(y1, r.y + r.h); y += 90) {
        ctx.fillRect(r.x + r.w / 2 - 3, y, 6, 44);
      }
    }
  }

  // plazas + roof decals + small decor
  for (const d of world.decals) {
    if (d.kind === 'roof') continue;
    if (d.x + (d.w || d.r * 2) < x0 || d.x > x1 || d.y + (d.h || d.r * 2) < y0 || d.y > y1) continue;
    if (d.kind === 'plaza') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      roundRect(ctx, d.x + 7, d.y + 9, d.w, d.h, d.r); ctx.fill();
      ctx.fillStyle = d.color;
      roundRect(ctx, d.x, d.y, d.w, d.h, d.r); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 3;
      roundRect(ctx, d.x + 8, d.y + 8, d.w - 16, d.h - 16, Math.max(2, d.r - 6)); ctx.stroke();
      // tile lines
      ctx.strokeStyle = 'rgba(0,0,0,0.07)'; ctx.lineWidth = 2;
      for (let tx = d.x + 60; tx < d.x + d.w - 20; tx += 60) {
        ctx.beginPath(); ctx.moveTo(tx, d.y + 8); ctx.lineTo(tx, d.y + d.h - 8); ctx.stroke();
      }
    } else {
      ctx.fillStyle = d.color;
      if (d.kind === 'flower') {
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r * 0.45, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'stump') {
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#6b4b30';
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r * 0.65, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillRect(d.x, d.y, d.r * 0.4, d.r * 1.4);
      }
    }
  }
}

export function drawObstacles(ctx, world, cam, W, H) {
  const vw = W / cam.zoom, vh = H / cam.zoom;
  const x0 = cam.x - vw / 2 - 140, y0 = cam.y - vh / 2 - 140;
  const x1 = cam.x + vw / 2 + 140, y1 = cam.y + vh / 2 + 140;
  // sort by bottom y for simple depth
  const list = world.obstacles.filter(o => o.x + o.w > x0 && o.x < x1 && o.y + o.h > y0 && o.y < y1 && o.kind !== 'trunk');
  list.sort((a, b) => (a.y + a.h) - (b.y + b.h));
  for (const o of list) {
    if (o.kind === 'building') {
      // drop shadow
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      roundRect(ctx, o.x + 12, o.y + 14, o.w, o.h, 6); ctx.fill();
      // wall thickness
      ctx.fillStyle = o.shadow;
      roundRect(ctx, o.x, o.y, o.w, o.h, 6); ctx.fill();
      // roof
      ctx.fillStyle = o.roof;
      roundRect(ctx, o.x + 4, o.y + 4, o.w - 8, o.h - 12, 5); ctx.fill();
      // roof highlight & panels
      ctx.fillStyle = o.trim;
      roundRect(ctx, o.x + 10, o.y + 10, o.w - 20, o.h - 26, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = 2;
      for (let lx = o.x + 24; lx < o.x + o.w - 16; lx += 28) {
        ctx.beginPath(); ctx.moveTo(lx, o.y + 10); ctx.lineTo(lx, o.y + o.h - 16); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(o.x + 8, o.y + 6, o.w - 16, 5);
    } else if (o.kind === 'wall') {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(o.x + 5, o.y + 7, o.w, o.h);
      ctx.fillStyle = o.side;
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = o.top;
      ctx.fillRect(o.x + 2, o.y + 2, o.w - 4, Math.max(3, o.h - 6));
      ctx.strokeStyle = o.line; ctx.lineWidth = 2;
      ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
    } else if (o.kind === 'rock') {
      const cx = o.cx, cy = o.cy, r = o.r;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(cx + 6, cy + 8, r, r * 0.75, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6c7680';
      ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.78, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#98a2ac';
      ctx.beginPath(); ctx.ellipse(cx - r * 0.12, cy - r * 0.14, r * 0.8, r * 0.58, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#bcc5cd';
      ctx.beginPath(); ctx.ellipse(cx - r * 0.3, cy - r * 0.28, r * 0.35, r * 0.22, -0.3, 0, Math.PI * 2); ctx.fill();
    } else if (o.kind === 'crate') {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(o.x + 5, o.y + 6, o.w, o.h);
      ctx.fillStyle = '#9b6b3e';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = '#c48b52';
      ctx.fillRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
      ctx.strokeStyle = '#6d4726'; ctx.lineWidth = 3;
      ctx.strokeRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
      ctx.beginPath();
      ctx.moveTo(o.x + 4, o.y + 4); ctx.lineTo(o.x + o.w - 4, o.y + o.h - 4);
      ctx.moveTo(o.x + o.w - 4, o.y + 4); ctx.lineTo(o.x + 4, o.y + o.h - 4);
      ctx.stroke();
      ctx.fillStyle = '#e0b47e';
      ctx.fillRect(o.x + 6, o.y + 6, o.w - 12, 3);
    }
  }
}

export function drawBushes(ctx, world, cam, W, H, above = false) {
  const vw = W / cam.zoom, vh = H / cam.zoom;
  const x0 = cam.x - vw / 2 - 80, y0 = cam.y - vh / 2 - 80;
  const x1 = cam.x + vw / 2 + 80, y1 = cam.y + vh / 2 + 80;
  for (const b of world.bushes) {
    if (b.x + b.r < x0 || b.x - b.r > x1 || b.y + b.r < y0 || b.y - b.r > y1) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.ellipse(b.x + 4, b.y + 6, b.r, b.r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgb(${clamp(50 + b.shade,0,255)|0},${clamp(125 + b.shade,0,255)|0},${clamp(62 + b.shade,0,255)|0})`;
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + b.x;
      ctx.beginPath();
      ctx.arc(b.x + Math.cos(a) * b.r * 0.35, b.y + Math.sin(a) * b.r * 0.28, b.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(140,210,110,0.28)';
    ctx.beginPath(); ctx.arc(b.x - b.r * 0.2, b.y - b.r * 0.25, b.r * 0.4, 0, Math.PI * 2); ctx.fill();
  }
}

export function drawTrees(ctx, world, cam, W, H) {
  const vw = W / cam.zoom, vh = H / cam.zoom;
  const x0 = cam.x - vw / 2 - 120, y0 = cam.y - vh / 2 - 120;
  const x1 = cam.x + vw / 2 + 120, y1 = cam.y + vh / 2 + 120;
  const list = world.trees.filter(t => t.x + t.r < x1 && t.x - t.r > x0 && t.y + t.r < y1 && t.y - t.r > y0);
  list.sort((a, b) => a.y - b.y);
  for (const t of list) {
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath(); ctx.ellipse(t.x + 10, t.y + 14, t.r * 1.05, t.r * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    // trunk
    ctx.fillStyle = '#6b452b';
    ctx.beginPath(); ctx.arc(t.x, t.y, t.trunkR, 0, Math.PI * 2); ctx.fill();
    // canopy layered circles
    const baseG = clamp(72 + t.shade, 0, 255) | 0;
    const cols = [`rgb(${baseG - 25},${baseG + 58},${baseG - 18})`, `rgb(${baseG - 12},${baseG + 84},${baseG - 8})`, `rgb(${baseG + 6},${baseG + 104},${baseG + 14})`];
    for (let layer = 0; layer < 3; layer++) {
      ctx.fillStyle = cols[layer];
      const rr = t.r * (1 - layer * 0.22);
      const oy = -layer * t.r * 0.16;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + layer;
        ctx.beginPath();
        ctx.arc(t.x + Math.cos(a) * rr * 0.32, t.y + oy + Math.sin(a) * rr * 0.28, rr * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(190,240,145,0.24)';
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.42, t.r * 0.32, 0, Math.PI * 2); ctx.fill();
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
