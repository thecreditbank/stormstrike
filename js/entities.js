import { PLAYER, WEAPONS, RARITY, TEAM_COLORS } from './config.js';
import { clamp, rand, angleDiff, dist } from './utils.js';
import { roundRect } from './world.js';

let nextId = 1;
export function resetIds() { nextId = 1; }

export function makeWeapon(key, rarity = 'common') {
  const w = WEAPONS[key];
  return {
    key, rarity,
    mag: w.mag, reserve: w.reserve,
    reloadT: 0, reloading: false,
  };
}

export function makeFighter(opts = {}) {
  const team = opts.team ?? 0;
  const isPlayer = !!opts.isPlayer;
  const color = isPlayer ? '#f6c14a' : (opts.team !== undefined ? TEAM_COLORS[team % TEAM_COLORS.length] : pickBotColor());
  return {
    id: opts.id || nextId++,
    name: opts.name || 'STRIKER',
    isPlayer, isBot: !!opts.isBot, team, color,
    x: opts.x || 0, y: opts.y || 0,
    vx: 0, vy: 0,
    angle: opts.angle || 0, aimAngle: opts.angle || 0,
    hp: PLAYER.maxHp, shield: 0, alive: true,
    kills: 0, damage: 0,
    weapons: [opts.weapon1 || makeWeapon('rifle', 'common'), opts.weapon2 || makeWeapon('shotgun', 'common')],
    slot: 0,
    medkits: 1, shieldItems: 0,
    fireT: 0, muzzleT: 0, hitFlash: 0, healT: 0, healType: null,
    walkPhase: rand(0, 6.28), sprint: false,
    lastDamagedBy: null, lastDamagedT: -99,
    spawnProtect: 1.2,
    // bot AI state
    ai: {
      state: 'roam', targetId: null, targetX: opts.x || 0, targetY: opts.y || 0,
      thinkT: rand(0, 0.4), fireDelay: 0, strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeT: rand(0.5, 2), skill: opts.skill ?? rand(0.35, 0.8),
      aggro: rand(750, 1050),
    },
    // net interpolation
    netTarget: null,
  };
}

function pickBotColor() {
  const cols = ['#ef6f6c', '#69c8ff', '#a98bff', '#68e39b', '#ffa95e', '#ff83c6', '#62ded6', '#d4d9e3'];
  return cols[Math.floor(Math.random() * cols.length)];
}

export function activeWeapon(f) { return f.weapons[f.slot]; }

export function drawFighter(ctx, f, time, isTeammate = false) {
  const r = PLAYER.radius;
  ctx.save();
  ctx.translate(f.x, f.y);

  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(3, 8, r * 1.12, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();

  // player / teammate ring
  if (f.isPlayer || isTeammate) {
    ctx.strokeStyle = f.isPlayer ? 'rgba(246,193,74,0.85)' : 'rgba(74,163,255,0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, 6, r * 1.35, r * 0.95, 0, 0, Math.PI * 2); ctx.stroke();
  }

  // heal / shield aura
  if (f.healT > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 12);
    ctx.strokeStyle = f.healType === 'shield' ? `rgba(93,227,255,${0.4 + pulse * 0.4})` : `rgba(109,255,156,${0.4 + pulse * 0.4})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, r + 6 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
  }

  // spawn protection bubble
  if (f.spawnProtect > 0) {
    ctx.strokeStyle = `rgba(150,230,255,${clamp(f.spawnProtect, 0, 1) * 0.6})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r + 8, 0, Math.PI * 2); ctx.stroke();
  }

  // rotate body toward aim
  ctx.rotate(f.aimAngle);

  // legs (subtle walk bob)
  const legSwing = Math.sin(f.walkPhase) * 4 * clamp(Math.hypot(f.vx, f.vy) / PLAYER.speed, 0, 1);
  ctx.fillStyle = '#2b3442';
  roundRect(ctx, -8 + legSwing, -13, 10, 8, 3); ctx.fill();
  roundRect(ctx, -8 - legSwing, 5, 10, 8, 3); ctx.fill();

  // backpack
  ctx.fillStyle = '#4a5568';
  roundRect(ctx, -r - 4, -9, 10, 18, 3); ctx.fill();
  ctx.fillStyle = '#384252';
  roundRect(ctx, -r - 3, -7, 4, 14, 2); ctx.fill();

  // torso
  ctx.fillStyle = f.hitFlash > 0 ? '#ffffff' : f.color;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 2.5;
  ctx.stroke();
  // armor vest highlight
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.arc(2, -2, r * 0.52, -1.1, 1.1); ctx.fill();

  // hands
  ctx.fillStyle = '#e8c19b';
  ctx.beginPath(); ctx.arc(9, 8, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(12, -6, 4.5, 0, Math.PI * 2); ctx.fill();

  // weapon
  const w = activeWeapon(f);
  const wDef = WEAPONS[w.key];
  const rarityColor = RARITY[w.rarity].color;
  ctx.fillStyle = '#2b333f';
  roundRect(ctx, 6, -4, wDef.range > 1000 ? 34 : (w.key === 'shotgun' ? 26 : 24), 8, 2); ctx.fill();
  ctx.fillStyle = rarityColor;
  ctx.fillRect(14, -3, 10, 3);
  ctx.fillStyle = '#1a2029';
  ctx.fillRect(8, 3, 7, 4);

  // muzzle flash
  if (f.muzzleT > 0) {
    const s = clamp(f.muzzleT / 0.07, 0, 1);
    const mx = wDef.range > 1000 ? 42 : (w.key === 'shotgun' ? 34 : 32);
    ctx.save();
    ctx.translate(mx, 0);
    ctx.globalAlpha = s;
    const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, 22 * s + 6);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, '#ffe27a');
    grad.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, 22 * s + 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff4c2';
    ctx.beginPath();
    ctx.moveTo(0, -6 * s); ctx.lineTo(16 * s, 0); ctx.lineTo(0, 6 * s);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // head + helmet + visor
  ctx.fillStyle = '#e8c19b';
  ctx.beginPath(); ctx.arc(1, 0, r * 0.56, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.isPlayer ? '#3a4a63' : '#3a4252';
  ctx.beginPath(); ctx.arc(-1, 0, r * 0.58, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
  ctx.fillStyle = '#5de3ff';
  roundRect(ctx, 6, -6, 6, 12, 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();

  // name + health bar above (unrotated)
  if (!f.isPlayer) {
    const top = f.y - r - 20;
    const barW = 46;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, f.x - barW / 2 - 1, top - 1, barW + 2, 7, 2); ctx.fill();
    ctx.fillStyle = isTeammate ? '#4aa3ff' : '#ff5e6c';
    ctx.fillRect(f.x - barW / 2, top, barW * clamp(f.hp / PLAYER.maxHp, 0, 1), 5);
    if (f.shield > 0) {
      ctx.fillStyle = '#5de3ff';
      ctx.fillRect(f.x - barW / 2, top - 4, barW * clamp(f.shield / PLAYER.maxShield, 0, 1), 3);
    }
    ctx.font = '600 12px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isTeammate ? '#a6d6ff' : 'rgba(240,245,255,0.88)';
    ctx.fillText(f.name.toUpperCase(), f.x, top - 7);
  }
}

export function drawLoot(ctx, item, time) {
  const bob = Math.sin(time * 2.6 + item.bob) * 3.5;
  const y = item.y + bob;
  let color = '#e6edf5', label = '', icon = '';
  if (item.kind === 'weapon') {
    color = RARITY[item.rarity].color;
    label = WEAPONS[item.weapon].short;
  } else if (item.kind === 'shield') {
    color = '#5de3ff'; label = 'SHIELD';
  } else if (item.kind === 'medkit') {
    color = '#6dff9c'; label = 'MEDKIT';
  } else {
    color = '#ffca66'; label = 'AMMO';
  }

  // glow pad
  const g = ctx.createRadialGradient(item.x, item.y + 4, 2, item.x, item.y + 4, 30);
  g.addColorStop(0, hexAlpha(color, 0.35));
  g.addColorStop(1, hexAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(item.x, item.y + 4, 30, 18, 0, 0, Math.PI * 2); ctx.fill();

  // beam
  const beam = ctx.createLinearGradient(item.x, y - 46, item.x, y + 4);
  beam.addColorStop(0, hexAlpha(color, 0));
  beam.addColorStop(1, hexAlpha(color, 0.28));
  ctx.fillStyle = beam;
  ctx.fillRect(item.x - 4, y - 46, 8, 50);

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(item.x, item.y + 6, 12, 5, 0, 0, Math.PI * 2); ctx.fill();

  // item badge
  ctx.save();
  ctx.translate(item.x, y);
  ctx.fillStyle = 'rgba(12,18,26,0.82)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  roundRect(ctx, -13, -10, 26, 20, 4); ctx.fill(); ctx.stroke();

  ctx.fillStyle = color;
  if (item.kind === 'shield') {
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.quadraticCurveTo(7, -1, 0, 7); ctx.quadraticCurveTo(-7, -1, 0, -7);
    ctx.fill();
  } else if (item.kind === 'medkit') {
    ctx.fillRect(-2, -6, 4, 12); ctx.fillRect(-6, -2, 12, 4);
  } else if (item.kind === 'ammo') {
    for (let i = -1; i <= 1; i++) { ctx.fillRect(i * 5 - 1.5, -5, 3, 10); }
  } else {
    const wk = item.weapon;
    if (wk === 'sniper') { ctx.fillRect(-8, -2, 16, 3); ctx.fillRect(-2, -5, 4, 8); }
    else if (wk === 'shotgun') { ctx.fillRect(-9, -3, 18, 4); ctx.fillRect(-9, 1, 6, 4); }
    else if (wk === 'pistol') { ctx.fillRect(-5, -3, 10, 4); ctx.fillRect(-4, 1, 4, 4); }
    else { ctx.fillRect(-8, -3, 16, 4); ctx.fillRect(-7, 1, 5, 4); }
  }
  ctx.restore();

  // label
  ctx.font = '700 10px Rajdhani, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(label, item.x, y - 16);
}

export function drawBullet(ctx, b) {
  const tail = Math.min(38, b.speed * 0.022);
  const tx = b.x - Math.cos(b.angle) * tail;
  const ty = b.y - Math.sin(b.angle) * tail;
  const g = ctx.createLinearGradient(tx, ty, b.x, b.y);
  g.addColorStop(0, hexAlpha(b.color, 0));
  g.addColorStop(1, b.color);
  ctx.strokeStyle = g;
  ctx.lineWidth = b.big ? 4 : 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.fillStyle = '#fff9df';
  ctx.beginPath(); ctx.arc(b.x, b.y, b.big ? 2.8 : 1.8, 0, Math.PI * 2); ctx.fill();
}

export function drawParticle(ctx, p) {
  const a = clamp(p.life / p.maxLife, 0, 1);
  ctx.globalAlpha = a;
  ctx.fillStyle = p.color;
  if (p.shape === 'spark') {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = p.size * 0.6;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
    ctx.stroke();
  } else if (p.shape === 'ring') {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 2.5 * a;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - a) + 4, 0, Math.PI * 2); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a + 1, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function hexAlpha(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
