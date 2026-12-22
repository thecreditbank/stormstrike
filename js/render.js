import { MAP_SIZE, TEAM_COLORS, TEAM_NAMES, RARITY, WEAPONS } from './config.js';
import { clamp, lerp, dist, rand } from './utils.js';
import { drawGround, drawObstacles, drawBushes, drawTrees, roundRect } from './world.js';
import { drawFighter, drawLoot, drawBullet, drawParticle, hexAlpha } from './entities.js';

export class Renderer {
  constructor(canvas, minimap) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minimap = minimap;
    this.mctx = minimap.getContext('2d');
    this.cam = { x: MAP_SIZE / 2, y: MAP_SIZE / 2, zoom: 1, shake: 0 };
    this.particles = [];
    this.damageNumbers = [];
    this.hitMarkerT = 0;
    this.hitMarkerKill = false;
    this.damageVignette = 0;
    this.W = 0; this.H = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.floor(this.W * dpr);
    this.canvas.height = Math.floor(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addShake(amount) { this.cam.shake = Math.min(22, this.cam.shake + amount); }
  spawnBurst(x, y, color, count = 8, speed = 180) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2), s = rand(speed * 0.3, speed);
      const life = rand(0.18, 0.45);
      this.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life, maxLife: life, size: rand(2, 5), color, shape: Math.random() > 0.4 ? 'spark' : 'dot',
      });
    }
  }
  spawnRing(x, y, color, size = 30) {
    this.particles.push({ x, y, vx: 0, vy: 0, life: 0.35, maxLife: 0.35, size, color, shape: 'ring' });
  }
  addDamageNumber(x, y, amount, crit = false) {
    this.damageNumbers.push({
      x: x + rand(-12, 12), y: y - 18, vy: -55, life: 0.85, maxLife: 0.85,
      text: '' + amount, color: crit ? '#ffd166' : '#ffffff', crit,
    });
  }
  showHitMarker(kill = false) {
    this.hitMarkerT = 0.22;
    this.hitMarkerKill = kill;
  }
  updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.92; p.vy *= 0.92;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
      const d = this.damageNumbers[i];
      d.y += d.vy * dt; d.vy *= 0.94; d.life -= dt;
      if (d.life <= 0) this.damageNumbers.splice(i, 1);
    }
    if (this.hitMarkerT > 0) this.hitMarkerT -= dt;
    if (this.damageVignette > 0) this.damageVignette -= dt * 1.8;
  }

  handleEvents(events, localId, teamsEnabled) {
    for (const e of events) {
      if (e.type === 'shoot') {
        this.addShake(e.weapon === 'sniper' ? 7 : e.weapon === 'shotgun' ? 5 : 1.6);
        this.spawnBurst(e.x, e.y, '#ffd98a', 3, 100);
      } else if (e.type === 'impact') {
        this.spawnBurst(e.x, e.y, e.color, 5, 150);
      } else if (e.type === 'damage') {
        if (e.byId === localId) {
          this.addDamageNumber(e.x, e.y, e.amount, false);
          this.showHitMarker(false);
        }
        if (e.id === localId) this.damageVignette = Math.min(1, this.damageVignette + (e.storm ? 0.08 : 0.35));
      } else if (e.type === 'elim') {
        this.spawnBurst(e.x, e.y, '#ff6b6b', 16, 240);
        this.spawnRing(e.x, e.y, '#ffd166', 34);
        if (e.byId === localId) this.showHitMarker(true);
      } else if (e.type === 'pickup') {
        this.spawnRing(e.x, e.y, e.kind === 'weapon' ? '#ffd166' : '#5de3ff', 20);
      } else if (e.type === 'shield' || e.type === 'heal') {
        this.spawnRing(e.x, e.y, e.type === 'shield' ? '#5de3ff' : '#6dff9c', 40);
      }
    }
  }

  render(sim, localId, time, teamsEnabled) {
    const ctx = this.ctx;
    const local = sim.fighters.find(f => f.id === localId);
    // camera target
    if (local) {
      const lookX = (this.W / 2 - local.x) * 0.08; // slight look-ahead handled below
      this.cam.x = lerp(this.cam.x, local.x, 0.16);
      this.cam.y = lerp(this.cam.y, local.y, 0.16);
    }
    const shakeX = this.cam.shake > 0 ? rand(-this.cam.shake, this.cam.shake) : 0;
    const shakeY = this.cam.shake > 0 ? rand(-this.cam.shake, this.cam.shake) : 0;
    this.cam.shake *= 0.84;
    if (this.cam.shake < 0.2) this.cam.shake = 0;

    ctx.save();
    ctx.fillStyle = '#0b1410';
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.translate(this.W / 2 + shakeX, this.H / 2 + shakeY);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    drawGround(ctx, sim.world, this.cam, this.W, this.H, time);
    drawObstacles(ctx, sim.world, this.cam, this.W, this.H);
    drawBushes(ctx, sim.world, this.cam, this.W, this.H, false);

    // POI labels (subtle, painted on ground)
    ctx.font = '700 26px Teko, sans-serif';
    ctx.textAlign = 'center';
    for (const p of sim.world.pois) {
      if (Math.abs(p.x - this.cam.x) > this.W / 2 + 200 || Math.abs(p.y - this.cam.y) > this.H / 2 + 160) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillText(p.name, p.x, p.y - 120);
    }

    // loot
    const vw = this.W / this.cam.zoom, vh = this.H / this.cam.zoom;
    const x0 = this.cam.x - vw / 2 - 80, x1 = this.cam.x + vw / 2 + 80;
    const y0 = this.cam.y - vh / 2 - 80, y1 = this.cam.y + vh / 2 + 80;
    for (const item of sim.world.loot) {
      if (item.taken) continue;
      if (item.x < x0 || item.x > x1 || item.y < y0 || item.y > y1) continue;
      drawLoot(ctx, item, time);
    }

    // nearby pickup prompt on player
    if (local && local.alive) {
      let near = null, bd = 76 * 76;
      for (const item of sim.world.loot) {
        if (item.taken) continue;
        const d2 = (item.x - local.x) ** 2 + (item.y - local.y) ** 2;
        if (d2 < bd) { bd = d2; near = item; }
      }
      if (near && near.kind === 'weapon') {
        const name = RARITY[near.rarity].name + ' ' + WEAPONS[near.weapon].short;
        ctx.font = '700 14px Rajdhani, sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText('[E] ' + name).width + 20;
        ctx.fillStyle = 'rgba(10,16,24,0.82)';
        roundRect(ctx, local.x - tw / 2, local.y + 34, tw, 24, 4); ctx.fill();
        ctx.strokeStyle = RARITY[near.rarity].color; ctx.lineWidth = 1.5;
        roundRect(ctx, local.x - tw / 2, local.y + 34, tw, 24, 4); ctx.stroke();
        ctx.fillStyle = RARITY[near.rarity].color;
        ctx.fillText('[E] ' + name, local.x, local.y + 50);
      }
    }

    // fighters sorted by y
    const fighters = sim.fighters.filter(f => f.alive && f.x > x0 - 60 && f.x < x1 + 60 && f.y > y0 - 60 && f.y < y1 + 60);
    fighters.sort((a, b) => a.y - b.y);
    for (const f of fighters) {
      const ally = teamsEnabled && local && f.team === local.team;
      drawFighter(ctx, f, time, ally);
    }
    // bullets
    for (const b of sim.bullets) drawBullet(ctx, b);

    // tree canopies above fighters (depth)
    drawTrees(ctx, sim.world, this.cam, this.W, this.H);

    // particles
    for (const p of this.particles) drawParticle(ctx, p);

    // damage numbers
    ctx.font = '700 19px Teko, sans-serif';
    ctx.textAlign = 'center';
    for (const d of this.damageNumbers) {
      ctx.globalAlpha = clamp(d.life / d.maxLife, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(d.text, d.x + 1.5, d.y + 1.5);
      ctx.fillStyle = d.color;
      ctx.fillText(d.text, d.x, d.y);
      ctx.globalAlpha = 1;
    }

    // storm visual
    this.drawStorm(ctx, sim.storm, time);

    ctx.restore();

    // screen space overlays
    this.drawScreenEffects(ctx, local, sim.storm);
    this.drawMinimap(sim, localId, teamsEnabled);
  }

  drawStorm(ctx, storm, time) {
    const s = storm;
    // outside storm purple tint (even-odd fill)
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.cam.x - this.W, this.cam.y - this.H, this.W * 2, this.H * 2);
    ctx.arc(s.cx, s.cy, Math.max(0, s.r), 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(104, 52, 196, 0.35)';
    ctx.fill('evenodd');

    // animated storm wall
    const r = Math.max(0, s.r);
    const wallGrad = ctx.createRadialGradient(s.cx, s.cy, r - 45, s.cx, s.cy, r + 45);
    wallGrad.addColorStop(0, 'rgba(120,60,230,0)');
    wallGrad.addColorStop(0.45, 'rgba(155,80,255,0.45)');
    wallGrad.addColorStop(0.55, 'rgba(210,140,255,0.75)');
    wallGrad.addColorStop(1, 'rgba(120,60,230,0)');
    ctx.strokeStyle = wallGrad;
    ctx.lineWidth = 90;
    ctx.beginPath(); ctx.arc(s.cx, s.cy, r, 0, Math.PI * 2); ctx.stroke();

    // electric arcs around wall
    ctx.strokeStyle = 'rgba(220,170,255,0.55)';
    ctx.lineWidth = 3;
    const steps = 90;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const jitter = Math.sin(a * 18 + time * 6) * 7 + Math.cos(a * 31 - time * 4) * 4;
      const rr = r + jitter;
      const px = s.cx + Math.cos(a) * rr, py = s.cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.stroke();

    // next safe zone preview during shrink
    if (s.state === 'shrink') {
      ctx.setLineDash([16, 12]);
      ctx.strokeStyle = 'rgba(93,227,255,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(s.nextX, s.nextY, Math.max(0, s.targetR), 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  drawScreenEffects(ctx, local, storm) {
    // damage vignette
    if (this.damageVignette > 0) {
      const g = ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.28, this.W / 2, this.H / 2, this.H * 0.72);
      g.addColorStop(0, 'rgba(255,0,0,0)');
      g.addColorStop(1, `rgba(220,30,45,${0.42 * this.damageVignette})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    // in storm tint
    if (local && local.alive && dist(local.x, local.y, storm.cx, storm.cy) > storm.r) {
      const pulse = 0.10 + 0.06 * Math.sin(performance.now() * 0.006);
      ctx.fillStyle = `rgba(140,60,240,${pulse})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    // low HP vignette
    if (local && local.alive && local.hp < 35) {
      const a = (1 - local.hp / 35) * (0.22 + 0.08 * Math.sin(performance.now() * 0.005));
      const g = ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.3, this.W / 2, this.H / 2, this.H * 0.75);
      g.addColorStop(0, 'rgba(180,0,0,0)');
      g.addColorStop(1, `rgba(180,0,0,${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    // crosshair
    if (this.hitMarkerT > 0) {
      const cx = this.W / 2, cy = this.H / 2;
      const s = 13, a = this.hitMarkerT / 0.22;
      ctx.save();
      ctx.strokeStyle = this.hitMarkerKill ? `rgba(255,90,90,${a})` : `rgba(255,255,255,${a})`;
      ctx.lineWidth = 2.5;
      for (const [dx, dy] of [[-1,-1],[1,-1],[-1,1],[1,1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * 6, cy + dy * 6);
        ctx.lineTo(cx + dx * (6 + s * 0.55), cy + dy * (6 + s * 0.55));
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawMinimap(sim, localId, teamsEnabled) {
    const m = this.mctx;
    const size = this.minimap.width;
    const scale = size / MAP_SIZE;
    const local = sim.fighters.find(f => f.id === localId);
    m.clearRect(0, 0, size, size);
    m.fillStyle = '#1c3328';
    m.fillRect(0, 0, size, size);

    // roads
    m.fillStyle = 'rgba(170,160,130,0.45)';
    for (const r of sim.world.roads) m.fillRect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
    // water
    m.fillStyle = 'rgba(59,147,181,0.6)';
    for (const w of sim.world.water) {
      m.beginPath(); m.ellipse(w.x * scale, w.y * scale, w.rx * scale, w.ry * scale, w.rot, 0, Math.PI * 2); m.fill();
    }
    // buildings
    m.fillStyle = 'rgba(220,220,210,0.5)';
    for (const o of sim.world.obstacles) {
      if (o.kind !== 'building') continue;
      m.fillRect(o.x * scale, o.y * scale, Math.max(2, o.w * scale), Math.max(2, o.h * scale));
    }
    // storm
    const s = sim.storm;
    m.save();
    m.beginPath(); m.rect(0, 0, size, size);
    m.arc(s.cx * scale, s.cy * scale, Math.max(0, s.r * scale), 0, Math.PI * 2, true);
    m.fillStyle = 'rgba(130,60,220,0.45)'; m.fill('evenodd');
    m.strokeStyle = '#d69bff'; m.lineWidth = 2;
    m.beginPath(); m.arc(s.cx * scale, s.cy * scale, Math.max(0, s.r * scale), 0, Math.PI * 2); m.stroke();
    if (s.state === 'shrink') {
      m.setLineDash([4, 4]); m.strokeStyle = '#5de3ff'; m.lineWidth = 1.2;
      m.beginPath(); m.arc(s.nextX * scale, s.nextY * scale, Math.max(0, s.targetR * scale), 0, Math.PI * 2); m.stroke();
      m.setLineDash([]);
    }
    m.restore();

    // fighters: allies blue, nearby enemies only (or shooting)
    for (const f of sim.fighters) {
      if (!f.alive) continue;
      const ally = teamsEnabled && local && f.team === local.team;
      if (!ally && !f.isPlayer && local) {
        const d = dist(local.x, local.y, f.x, f.y);
        if (d > 780 && f.muzzleT <= 0) continue;
      }
      m.fillStyle = f.isPlayer ? '#ffd166' : ally ? '#4aa3ff' : '#ff5a6a';
      const dot = f.isPlayer ? 4 : 2.6;
      m.beginPath(); m.arc(f.x * scale, f.y * scale, dot, 0, Math.PI * 2); m.fill();
      if (f.isPlayer) {
        m.strokeStyle = '#fff'; m.lineWidth = 1.2; m.stroke();
        // view cone / direction
        m.beginPath();
        m.moveTo(f.x * scale, f.y * scale);
        m.lineTo(f.x * scale + Math.cos(f.aimAngle) * 12, f.y * scale + Math.sin(f.aimAngle) * 12);
        m.stroke();
      }
    }
    // border
    m.strokeStyle = 'rgba(255,255,255,0.25)'; m.lineWidth = 2;
    m.strokeRect(1, 1, size - 2, size - 2);
  }
}
