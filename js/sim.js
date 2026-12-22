import { MAP_SIZE, PLAYER, WEAPONS, RARITY, STORM_PHASES, BOT_NAMES, TEAM_COLORS, TEAM_NAMES } from './config.js';
import { clamp, dist, dist2, rand, randInt, pick, weightedPick, angleDiff, resolveCircleRect, losClear, segRect } from './utils.js';
import { createWorld, generateLoot, spawnLootAt, freeSpawnPoint } from './world.js';
import { makeFighter, makeWeapon, activeWeapon, resetIds } from './entities.js';

export class Simulation {
  constructor(opts = {}) {
    resetIds();
    this.mode = opts.mode || 'solo'; // solo | teams | multi
    this.teamsEnabled = opts.teamsEnabled ?? (this.mode === 'teams');
    this.world = createWorld();
    generateLoot(this.world);
    this.fighters = [];
    this.bullets = [];
    this.events = [];
    this.killFeed = [];
    this.inputs = new Map();
    this.pendingLootAdds = [];
    this.time = 0;
    this.ended = false;
    this.winner = null;
    this.winnerTeam = null;
    this.localId = opts.localId || null;
    this.totalFighters = 0;
    this.storm = {
      cx: MAP_SIZE / 2, cy: MAP_SIZE / 2,
      r: 2500, fromR: 2500, targetR: STORM_PHASES[0].radius,
      fromX: MAP_SIZE / 2, fromY: MAP_SIZE / 2,
      nextX: MAP_SIZE / 2, nextY: MAP_SIZE / 2,
      phase: 0, state: 'wait', timer: STORM_PHASES[0].wait,
      dps: STORM_PHASES[0].dps,
      stormSfxT: 0,
    };
    this.stormNumber = 1;
  }

  addFighter(opts) {
    const f = makeFighter(opts);
    this.fighters.push(f);
    this.totalFighters = this.fighters.length;
    return f;
  }

  populateBots(localName = 'STRIKER', localId = 1, teamCount = 4, perTeam = 5) {
    const usedNames = new Set([localName.toUpperCase()]);
    const name = () => {
      let n;
      do { n = pick(BOT_NAMES); } while (usedNames.has(n));
      usedNames.add(n);
      return n;
    };
    const spawnRing = (i, n) => {
      const a = (i / n) * Math.PI * 2 + rand(-0.14, 0.14);
      const r = rand(950, 1500);
      return freeSpawnPoint(this.world, MAP_SIZE / 2 + Math.cos(a) * r, MAP_SIZE / 2 + Math.sin(a) * r, 22);
    };

    if (this.teamsEnabled) {
      // player on team 0 with 4 teammates; 4 total teams x 5
      const p = this.fighters.find(f => f.id === localId) || this.addFighter({
        id: localId, name: localName, isPlayer: true, team: 0,
      });
      const ps = spawnRing(0, teamCount * perTeam);
      p.x = ps.x; p.y = ps.y; p.aimAngle = Math.atan2(MAP_SIZE / 2 - p.y, MAP_SIZE / 2 - p.x);
      let idx = 1;
      for (let t = 0; t < teamCount; t++) {
        for (let m = 0; m < perTeam; m++) {
          if (t === 0 && m === 0) continue;
          const s = spawnRing(idx++, teamCount * perTeam);
          this.addFighter({
            name: name(), isBot: true, team: t, x: s.x, y: s.y,
            skill: t === 0 ? rand(0.42, 0.62) : rand(0.35, 0.8),
          });
        }
      }
    } else {
      const total = 20;
      const p = this.fighters.find(f => f.id === localId) || this.addFighter({
        id: localId, name: localName, isPlayer: true, team: -1,
      });
      const ps = spawnRing(0, total);
      p.x = ps.x; p.y = ps.y; p.aimAngle = Math.atan2(MAP_SIZE / 2 - p.y, MAP_SIZE / 2 - p.x);
      for (let i = 1; i < total; i++) {
        const s = spawnRing(i, total);
        this.addFighter({ name: name(), isBot: true, team: -i - 100, x: s.x, y: s.y, skill: rand(0.35, 0.8) });
      }
    }
    this.totalFighters = this.fighters.length;
  }

  pushEvent(e) { this.events.push({ ...e, time: this.time }); }
  drainEvents() { const e = this.events; this.events = []; return e; }

  setInput(id, input) { this.inputs.set(id, input || {}); }

  aliveFighters() { return this.fighters.filter(f => f.alive); }
  aliveTeams() {
    if (!this.teamsEnabled) return new Set(this.aliveFighters().map(f => f.id));
    return new Set(this.aliveFighters().map(f => f.team));
  }

  step(dt, localInput = null) {
    if (this.ended) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;

    this.updateStorm(dt);

    for (const f of this.fighters) {
      if (!f.alive) continue;
      if (f.spawnProtect > 0) f.spawnProtect -= dt;
      if (f.hitFlash > 0) f.hitFlash -= dt;
      if (f.muzzleT > 0) f.muzzleT -= dt;
      if (f.fireT > 0) f.fireT -= dt;

      let input;
      if (f.isPlayer && localInput && !this.inputs.has(f.id)) input = localInput;
      else input = this.inputs.get(f.id) || (f.isBot ? this.botThink(f, dt) : {});

      this.applyInput(f, input, dt);
      this.moveFighter(f, input, dt);
      this.tryPickup(f);
      this.applyStormDamage(f, dt);
    }

    this.updateBullets(dt);
    this.checkWin();
  }

  // ============ INPUT / ACTIONS ============
  applyInput(f, input, dt) {
    if (input.aim !== undefined && Number.isFinite(input.aim)) f.aimAngle = input.aim;
    if (input.slot === 0 || input.slot === 1) {
      if (input.slot !== f.slot) { f.slot = input.slot; f.fireT = Math.max(f.fireT, 0.16); }
    }
    if (input.reload) this.startReload(f);
    if (input.heal) this.useConsumable(f);
    if (input.pickup) this.pickupNearest(f);

    const w = activeWeapon(f);
    if (w.reloading) {
      w.reloadT -= dt;
      if (w.reloadT <= 0) {
        const def = WEAPONS[w.key];
        const need = def.mag - w.mag;
        const take = Math.min(need, w.reserve);
        w.mag += take; w.reserve -= take;
        w.reloading = false; w.reloadT = 0;
        this.pushEvent({ type: 'reloadDone', id: f.id });
      }
    }
    if (input.shoot) this.tryShoot(f);
  }

  startReload(f) {
    const w = activeWeapon(f);
    const def = WEAPONS[w.key];
    if (w.reloading || w.mag >= def.mag || w.reserve <= 0) return;
    w.reloading = true;
    w.reloadT = def.reload;
    this.pushEvent({ type: 'reload', id: f.id });
  }

  useConsumable(f) {
    if (f.healT > 0) return;
    if (f.shieldItems > 0 && f.shield < PLAYER.maxShield) {
      f.shieldItems--;
      f.healT = 1.4; f.healType = 'shield';
      f.shield = Math.min(PLAYER.maxShield, f.shield + 50);
      this.pushEvent({ type: 'shield', id: f.id, x: f.x, y: f.y });
    } else if (f.medkits > 0 && f.hp < PLAYER.maxHp) {
      f.medkits--;
      f.healT = 1.8; f.healType = 'medkit';
      f.hp = Math.min(PLAYER.maxHp, f.hp + 55);
      this.pushEvent({ type: 'heal', id: f.id, x: f.x, y: f.y });
    }
  }

  tryShoot(f) {
    if (f.fireT > 0 || f.healT > 0) return;
    const w = activeWeapon(f);
    if (w.reloading) return;
    if (w.mag <= 0) {
      if (w.reserve > 0) this.startReload(f);
      else this.pushEvent({ type: 'empty', id: f.id });
      f.fireT = 0.25;
      return;
    }
    const def = WEAPONS[w.key];
    const mult = RARITY[w.rarity].mult;
    w.mag--;
    f.fireT = def.rate;
    f.muzzleT = 0.075;
    const dmg = def.damage * mult;
    const muzzleX = f.x + Math.cos(f.aimAngle) * 30;
    const muzzleY = f.y + Math.sin(f.aimAngle) * 30;
    for (let i = 0; i < def.pellets; i++) {
      const spread = (Math.random() - 0.5) * 2 * def.spread;
      const a = f.aimAngle + spread;
      this.bullets.push({
        x: muzzleX, y: muzzleY, px: muzzleX, py: muzzleY,
        vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed,
        angle: a, speed: def.speed,
        damage: dmg, ownerId: f.id, team: f.team,
        life: def.range / def.speed,
        color: def.tracer, big: w.key === 'sniper',
        pierce: !!def.pierce, hitIds: [],
      });
    }
    this.pushEvent({ type: 'shoot', id: f.id, sound: def.sound, x: muzzleX, y: muzzleY, angle: f.aimAngle, weapon: w.key });
  }

  moveFighter(f, input, dt) {
    let mx = input.mx || 0, my = input.my || 0;
    const mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; }
    const sprint = !!input.sprint && mag > 0.1 && f.healT <= 0;
    f.sprint = sprint;
    const speed = PLAYER.speed * (sprint ? PLAYER.sprintMult : 1) * (f.healT > 0 ? 0.55 : 1);
    f.vx = mx * speed;
    f.vy = my * speed;
    let nx = f.x + f.vx * dt;
    let ny = f.y + f.vy * dt;

    // map bounds
    const r = PLAYER.radius;
    nx = clamp(nx, r + 12, this.world.size - r - 12);
    ny = clamp(ny, r + 12, this.world.size - r - 12);

    // obstacles (2 iterations for corners)
    for (let pass = 0; pass < 2; pass++) {
      for (const o of this.world.obstacles) {
        if (nx + r < o.x || nx - r > o.x + o.w || ny + r < o.y || ny - r > o.y + o.h) continue;
        const res = resolveCircleRect(nx, ny, r, o);
        if (res) { nx = res.x; ny = res.y; }
      }
    }
    // separation from other fighters
    for (const other of this.fighters) {
      if (other === f || !other.alive) continue;
      const d = dist(nx, ny, other.x, other.y);
      const minD = r * 2.05;
      if (d > 0.001 && d < minD) {
        const push = (minD - d) * 0.5;
        nx += ((nx - other.x) / d) * push;
        ny += ((ny - other.y) / d) * push;
      }
    }
    f.x = clamp(nx, r + 12, this.world.size - r - 12);
    f.y = clamp(ny, r + 12, this.world.size - r - 12);
    if (mag > 0.1) f.walkPhase += dt * (sprint ? 16 : 11);
    if (f.healT > 0) f.healT -= dt;
  }

  // ============ LOOT & PICKUP ============
  nearestLoot(f, maxD = 54) {
    let best = null, bd = maxD * maxD;
    for (const item of this.world.loot) {
      if (item.taken) continue;
      const d2 = dist2(f.x, f.y, item.x, item.y);
      if (d2 < bd) { bd = d2; best = item; }
    }
    return best;
  }

  pickupNearest(f) {
    const item = this.nearestLoot(f, 70);
    if (!item) return false;
    return this.collectLoot(f, item);
  }

  collectLoot(f, item) {
    if (item.taken) return false;
    let msg = '';
    if (item.kind === 'shield') {
      if (f.shieldItems >= PLAYER.maxShieldsItems || f.shield >= PLAYER.maxShield) return false;
      f.shieldItems++; msg = '+ SHIELD POTION';
    } else if (item.kind === 'medkit') {
      if (f.medkits >= PLAYER.maxMedkits) return false;
      f.medkits++; msg = '+ MEDKIT';
    } else if (item.kind === 'ammo') {
      let total = 0;
      for (const w of f.weapons) {
        const def = WEAPONS[w.key];
        const add = Math.min(item.amount, Math.floor(def.reserve * 0.6));
        w.reserve += add; total += add;
      }
      if (total === 0) return false;
      msg = `+ ${total} AMMO`;
    } else if (item.kind === 'weapon') {
      const def = WEAPONS[item.weapon];
      const cur = activeWeapon(f);
      // auto-upgrade if same weapon higher rarity, or if current slot is the weak pistol
      const rarityRank = Object.keys(RARITY);
      const better = item.weapon === cur.key &&
        rarityRank.indexOf(item.rarity) > rarityRank.indexOf(cur.rarity);
      const freeSlot = f.weapons.findIndex(w => w.key === 'pistol');
      let slot = better ? f.slot : (freeSlot >= 0 ? freeSlot : f.slot);
      if (!better && freeSlot < 0) {
        // only swap if new weapon rarity is higher or clearly better
        if (rarityRank.indexOf(item.rarity) < rarityRank.indexOf(cur.rarity)) return false;
      }
      f.weapons[slot] = makeWeapon(item.weapon, item.rarity);
      f.slot = slot;
      msg = `${RARITY[item.rarity].name} ${def.short}`;
    }
    item.taken = true;
    this.pushEvent({ type: 'pickup', id: f.id, kind: item.kind, msg, x: item.x, y: item.y });
    return true;
  }

  tryPickup(f) {
    // auto-pick consumables & ammo on touch; weapons on E (or auto if pistol slot)
    const item = this.nearestLoot(f, 30);
    if (!item) return;
    if (item.kind !== 'weapon') this.collectLoot(f, item);
  }

  // ============ STORM ============
  updateStorm(dt) {
    const s = this.storm;
    s.timer -= dt;
    if (s.state === 'wait') {
      if (s.timer <= 0) {
        const ph = STORM_PHASES[Math.min(s.phase, STORM_PHASES.length - 1)];
        s.state = 'shrink';
        s.timer = ph.shrink;
        s.fromR = s.r;
        s.fromX = s.cx; s.fromY = s.cy;
        s.targetR = ph.radius;
        const maxShift = Math.max(0, (s.fromR - s.targetR) * 0.45);
        const a = rand(0, Math.PI * 2), d = rand(0, maxShift);
        s.nextX = clamp(s.cx + Math.cos(a) * d, 300, this.world.size - 300);
        s.nextY = clamp(s.cy + Math.sin(a) * d, 300, this.world.size - 300);
        s.dps = ph.dps;
        this.pushEvent({ type: 'stormShrink', phase: s.phase + 1 });
      }
    } else {
      const ph = STORM_PHASES[Math.min(s.phase, STORM_PHASES.length - 1)];
      const t = clamp(1 - s.timer / ph.shrink, 0, 1);
      s.r = s.fromR + (s.targetR - s.fromR) * t;
      s.cx = s.fromX + (s.nextX - s.fromX) * t;
      s.cy = s.fromY + (s.nextY - s.fromY) * t;
      if (s.timer <= 0) {
        s.r = s.targetR; s.cx = s.nextX; s.cy = s.nextY;
        s.phase++; s.stormNumber++;
        const next = STORM_PHASES[Math.min(s.phase, STORM_PHASES.length - 1)];
        s.state = 'wait'; s.timer = next.wait;
        s.dps = next.dps;
        if (s.phase >= STORM_PHASES.length) s.timer = 8; // sudden death pulse
        // cull loot outside safe zone gradually? keep for now
      }
    }
    s.stormSfxT -= dt;
  }

  applyStormDamage(f, dt) {
    const s = this.storm;
    const d = dist(f.x, f.y, s.cx, s.cy);
    if (d > s.r) {
      this.damageFighter(f, s.dps * dt, null, true);
      if (s.stormSfxT <= 0) {
        s.stormSfxT = 0.55;
        this.pushEvent({ type: 'stormDmg', id: f.id, x: f.x, y: f.y });
      }
    }
  }

  // ============ BULLETS & DAMAGE ============
  updateBullets(dt) {
    const obstacles = this.world.obstacles;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.px = b.x; b.py = b.y;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.life -= dt;
      let remove = b.life <= 0 || b.x < 0 || b.y < 0 || b.x > this.world.size || b.y > this.world.size;

      if (!remove) {
        for (const o of obstacles) {
          if (o.kind === 'trunk') continue;
          if (b.x < o.x - 10 || b.x > o.x + o.w + 10 || b.y < o.y - 10 || b.y > o.y + o.h + 10) continue;
          if (segRect(b.px, b.py, b.x, b.y, o)) {
            remove = true;
            this.pushEvent({ type: 'impact', x: b.x, y: b.y, color: '#d9d2c0' });
            break;
          }
        }
      }
      if (!remove) {
        for (const f of this.fighters) {
          if (!f.alive || f.id === b.ownerId || b.hitIds.includes(f.id)) continue;
          if (this.teamsEnabled && f.team === b.team) continue;
          if (!this.teamsEnabled && b.team === f.team) continue;
          const d = segPointDist(b.px, b.py, b.x, b.y, f.x, f.y);
          if (d <= PLAYER.radius + 2) {
            const attacker = this.fighters.find(x => x.id === b.ownerId);
            this.damageFighter(f, b.damage, attacker, false, b.x, b.y);
            b.hitIds.push(f.id);
            this.pushEvent({ type: 'impact', x: b.x, y: b.y, color: '#ff6b6b' });
            if (!b.pierce) { remove = true; break; }
          }
        }
      }
      if (remove) this.bullets.splice(i, 1);
    }
  }

  damageFighter(f, amount, attacker, fromStorm = false, hx = null, hy = null) {
    if (!f.alive || f.spawnProtect > 0 && fromStorm === false) return;
    let dmg = amount;
    if (!fromStorm && f.shield > 0) {
      const absorbed = Math.min(f.shield, dmg);
      f.shield -= absorbed;
      dmg -= absorbed;
    }
    f.hp -= dmg;
    f.hitFlash = 0.08;
    if (attacker) {
      attacker.damage += amount;
      f.lastDamagedBy = attacker.id;
      f.lastDamagedT = this.time;
    }
    this.pushEvent({
      type: 'damage', id: f.id, byId: attacker ? attacker.id : null,
      amount: Math.round(amount), x: hx ?? f.x, y: hy ?? f.y,
      storm: fromStorm, hp: Math.max(0, Math.round(f.hp)), shield: Math.round(f.shield),
    });
    if (f.hp <= 0) this.eliminate(f, attacker, fromStorm);
  }

  eliminate(f, attacker, fromStorm = false) {
    if (!f.alive) return;
    f.alive = false;
    f.hp = 0;
    // drop loot
    const w = activeWeapon(f);
    this.pendingLootAdds.push(spawnLootAt(this.world, f.x + rand(-14, 14), f.y + rand(-14, 14), {
      kind: 'weapon', weapon: w.key, rarity: w.rarity, bob: rand(0, 6.28), taken: false,
    }));
    if (f.shieldItems > 0) this.pendingLootAdds.push(spawnLootAt(this.world, f.x + rand(-24, 24), f.y + rand(-24, 24), {
      kind: 'shield', bob: rand(0, 6.28), taken: false,
    }));
    if (f.medkits > 0) this.pendingLootAdds.push(spawnLootAt(this.world, f.x + rand(-24, 24), f.y + rand(-24, 24), {
      kind: 'medkit', bob: rand(0, 6.28), taken: false,
    }));
    const killerName = attacker ? attacker.name : (fromStorm ? 'THE STORM' : 'UNKNOWN');
    if (attacker && attacker !== f) attacker.kills++;
    this.killFeed.unshift({ killer: killerName, victim: f.name, storm: fromStorm, byId: attacker?.id, time: this.time });
    if (this.killFeed.length > 6) this.killFeed.pop();
    this.pushEvent({ type: 'elim', id: f.id, byId: attacker?.id, x: f.x, y: f.y, storm: fromStorm });
  }

  checkWin() {
    const alive = this.aliveFighters();
    const teams = this.aliveTeams();
    if (teams.size > 1 && alive.length > 1) return;
    if (this.teamsEnabled && teams.size > 1) return;
    this.ended = true;
    if (this.teamsEnabled) {
      this.winnerTeam = teams.size === 1 ? [...teams][0] : null;
      this.winner = alive[0]?.id ?? null;
    } else {
      this.winner = alive[0]?.id ?? null;
    }
    this.pushEvent({ type: 'matchEnd', winner: this.winner, winnerTeam: this.winnerTeam });
  }

  playerPlacement(f) {
    if (!this.teamsEnabled) {
      const alive = this.aliveFighters().length;
      return f.alive ? 1 : alive + 1;
    }
    const remaining = this.aliveTeams();
    const myAlive = remaining.has(f.team);
    return myAlive ? 1 : remaining.size + 1;
  }

  // ============ BOT AI ============
  botThink(f, dt) {
    const ai = f.ai;
    ai.thinkT -= dt;
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafeDir *= -1; ai.strafeT = rand(0.7, 2.0); }
    const s = this.storm;

    if (ai.thinkT <= 0) {
      ai.thinkT = rand(0.16, 0.30);
      // find nearest visible enemy
      let best = null, bestD = ai.aggro;
      for (const o of this.fighters) {
        if (!o.alive || o.id === f.id) continue;
        if (this.teamsEnabled ? o.team === f.team : o.team === f.team) continue;
        const d = dist(f.x, f.y, o.x, o.y);
        if (d > bestD) continue;
        if (d < 420 || losClear(f.x, f.y, o.x, o.y, this.world.obstacles)) {
          bestD = d; best = o;
        }
      }
      ai.targetId = best ? best.id : null;
      if (best) { ai.targetX = best.x; ai.targetY = best.y; }

      // decide state
      const stormD = dist(f.x, f.y, s.cx, s.cy);
      if (stormD > s.r - 120 || (s.state === 'shrink' && dist(s.nextX, s.nextY, f.x, f.y) > s.targetR - 80)) {
        ai.state = 'storm';
      } else if (best) {
        ai.state = 'fight';
      } else if (f.hp < 60 && f.medkits > 0) {
        ai.state = 'heal';
      } else {
        ai.state = 'roam';
        // seek nearby loot or wander toward center
        let loot = null, ld = 520;
        for (const item of this.world.loot) {
          if (item.taken) continue;
          const d = dist(f.x, f.y, item.x, item.y);
          if (d < ld && dist(item.x, item.y, s.cx, s.cy) < s.r - 60) { ld = d; loot = item; }
        }
        if (loot) { ai.targetX = loot.x; ai.targetY = loot.y; }
        else if (Math.random() < 0.55) {
          // hunt the nearest enemy inside the safe zone
          let foe = null, fd = Infinity;
          for (const o of this.fighters) {
            if (!o.alive || o.id === f.id) continue;
            if (this.teamsEnabled ? o.team === f.team : o.team === f.team) continue;
            if (dist(o.x, o.y, s.cx, s.cy) > s.r - 60) continue;
            const d = dist(f.x, f.y, o.x, o.y);
            if (d < fd) { fd = d; foe = o; }
          }
          if (foe) { ai.targetX = foe.x; ai.targetY = foe.y; }
          else {
            const a = rand(0, Math.PI * 2), r = rand(100, Math.max(140, s.r * 0.7));
            ai.targetX = clamp(s.cx + Math.cos(a) * r, 100, this.world.size - 100);
            ai.targetY = clamp(s.cy + Math.sin(a) * r, 100, this.world.size - 100);
          }
        } else {
          const a = rand(0, Math.PI * 2), r = rand(100, Math.max(140, s.r * 0.7));
          ai.targetX = clamp(s.cx + Math.cos(a) * r, 100, this.world.size - 100);
          ai.targetY = clamp(s.cy + Math.sin(a) * r, 100, this.world.size - 100);
        }
      }
    }

    const input = { mx: 0, my: 0, shoot: false, reload: false, heal: false, pickup: false, sprint: false };
    const target = ai.targetId ? this.fighters.find(x => x.id === ai.targetId && x.alive) : null;
    const w = activeWeapon(f);
    const def = WEAPONS[w.key];

    // consumables
    if (f.shieldItems > 0 && f.shield < 65 && ai.state !== 'fight') input.heal = true;
    else if (f.medkits > 0 && f.hp < 45 && (!target || dist(f.x, f.y, target.x, target.y) > 360)) input.heal = true;

    // reload
    if (w.mag <= 0 && w.reserve > 0) input.reload = true;
    if (w.mag < def.mag * 0.2 && !target && w.reserve > 0) input.reload = true;

    let tx = ai.targetX, ty = ai.targetY;
    if (ai.state === 'storm') {
      tx = s.cx; ty = s.cy;
      input.sprint = true;
    } else if (ai.state === 'fight' && target) {
      const d = dist(f.x, f.y, target.x, target.y);
      const toT = Math.atan2(target.y - f.y, target.x - f.x);
      const preferred = w.key === 'shotgun' ? 160 : w.key === 'sniper' ? 520 : 300;
      // lead + inaccuracy
      const lead = d / def.speed;
      const aimT = Math.atan2(target.y + target.vy * lead * 0.6 - f.y, target.x + target.vx * lead * 0.6 - f.x);
      const err = (1 - ai.skill) * 0.16;
      f.aimAngle = aimT + (Math.sin(this.time * 3.3 + f.id) * 0.6 + rand(-0.4, 0.4)) * err;
      input.aim = f.aimAngle;
      // strafe + approach/retreat
      const radial = d > preferred + 70 ? 0.75 : d < preferred - 70 ? -0.85 : 0;
      const perp = toT + (Math.PI / 2) * ai.strafeDir;
      tx = f.x + Math.cos(perp) * 140 + Math.cos(toT) * radial * 140;
      ty = f.y + Math.sin(perp) * 140 + Math.sin(toT) * radial * 140;
      // fire when reasonably aimed & in range
      const aimErr = Math.abs(angleDiff(f.aimAngle, aimT));
      if (d < def.range * 0.95 && aimErr < 0.16 + (1 - ai.skill) * 0.1 &&
          losClear(f.x, f.y, target.x, target.y, this.world.obstacles)) {
        input.shoot = !def.auto ? (Math.random() < 0.55) : true;
      }
      input.pickup = true;
    } else if (ai.state === 'heal') {
      const away = Math.atan2(f.y - s.cy, f.x - s.cx);
      tx = f.x + Math.cos(away) * 80; ty = f.y + Math.sin(away) * 80;
    } else {
      input.pickup = true;
      input.sprint = dist(f.x, f.y, tx, ty) > 260;
      const a = Math.atan2(ty - f.y, tx - f.x);
      f.aimAngle += angleDiff(f.aimAngle, a) * 0.2;
      input.aim = f.aimAngle;
    }

    if (ai.state !== 'fight' && target) {
      const a = Math.atan2(target.y - f.y, target.x - f.x);
      f.aimAngle += angleDiff(f.aimAngle, a) * 0.25;
      input.aim = f.aimAngle;
    }

    // steering + obstacle avoidance
    let a = Math.atan2(ty - f.y, tx - f.x);
    const d = dist(f.x, f.y, tx, ty);
    if (d > 14) {
      // whisker check for obstacles ahead
      const probe = 58;
      const px = f.x + Math.cos(a) * probe, py = f.y + Math.sin(a) * probe;
      if (this.obstacleAt(px, py, 18)) {
        const left = a - 1.1, right = a + 1.1;
        if (!this.obstacleAt(f.x + Math.cos(left) * probe, f.y + Math.sin(left) * probe, 18)) a = left;
        else if (!this.obstacleAt(f.x + Math.cos(right) * probe, f.y + Math.sin(right) * probe, 18)) a = right;
        else a += Math.PI * 0.7;
      }
      input.mx = Math.cos(a); input.my = Math.sin(a);
    }
    return input;
  }

  obstacleAt(x, y, pad = 0) {
    for (const o of this.world.obstacles) {
      if (o.kind === 'trunk') continue;
      if (x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad) return true;
    }
    return false;
  }

  // ============ SNAPSHOT (for multiplayer) ============
  snapshot() {
    return {
      time: this.time,
      ended: this.ended, winner: this.winner, winnerTeam: this.winnerTeam,
      storm: { ...this.storm },
      fighters: this.fighters.map(f => ({
        id: f.id, name: f.name, isPlayer: f.isPlayer, isBot: f.isBot, team: f.team, color: f.color,
        x: Math.round(f.x * 10) / 10, y: Math.round(f.y * 10) / 10,
        vx: Math.round(f.vx), vy: Math.round(f.vy), aimAngle: Math.round(f.aimAngle * 100) / 100,
        hp: Math.round(f.hp), shield: Math.round(f.shield), alive: f.alive,
        kills: f.kills, damage: Math.round(f.damage), slot: f.slot,
        medkits: f.medkits, shieldItems: f.shieldItems,
        weapons: f.weapons.map(w => ({ key: w.key, rarity: w.rarity, mag: w.mag, reserve: w.reserve, reloading: w.reloading })),
        muzzleT: f.muzzleT, hitFlash: f.hitFlash, healT: f.healT, healType: f.healType,
        walkPhase: f.walkPhase, sprint: f.sprint, spawnProtect: f.spawnProtect,
      })),
      bullets: this.bullets.map(b => ({
        x: Math.round(b.x), y: Math.round(b.y), angle: Math.round(b.angle * 100) / 100,
        color: b.color, big: b.big, speed: b.speed,
      })),
      lootTaken: this.world.loot.map((l, i) => l.taken ? i : -1).filter(i => i >= 0),
      lootAdded: this.pendingLootAdds.slice(),
      killFeed: this.killFeed.slice(0, 5),
    };
  }

  flushLootAdds() { this.pendingLootAdds = []; }

  applySnapshot(s) {
    this.time = s.time;
    this.ended = s.ended; this.winner = s.winner; this.winnerTeam = s.winnerTeam;
    Object.assign(this.storm, s.storm);
    const byId = new Map(this.fighters.map(f => [f.id, f]));
    this.fighters = s.fighters.map(sf => {
      const f = byId.get(sf.id) || { id: sf.id, ai: {}, netTarget: null };
      Object.assign(f, sf);
      return f;
    });
    this.bullets = s.bullets || [];
    const taken = new Set(s.lootTaken || []);
    this.world.loot.forEach((l, i) => { l.taken = taken.has(i); });
    for (const l of (s.lootAdded || [])) {
      if (!this.world.loot.some(x => x.uid && x.uid === l.uid)) this.world.loot.push(l);
    }
    this.killFeed = s.killFeed || [];
  }
}

function segPointDist(x1, y1, x2, y2, px, py) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return dist(x1, y1, px, py);
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = clamp(t, 0, 1);
  return dist(x1 + t * dx, y1 + t * dy, px, py);
}
