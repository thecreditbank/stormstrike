import http from 'node:http';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { Simulation } from './js/sim.js';
import { seedRandom, randInt } from './js/utils.js';
import { BOT_NAMES, MAP_SIZE } from './js/config.js';
import { freeSpawnPoint } from './js/world.js';

const PORT = Number(process.env.PORT || 3000);
const rooms = new Map();
let nextPlayerId = 1;

const codeGen = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => chars[randInt(0, chars.length - 1)]).join(''); }
  while (rooms.has(c));
  return c;
};

const send = (ws, obj) => { try { ws.send(JSON.stringify(obj)); } catch {} };

function broadcastRoom(room) {
  const info = {
    code: room.code, mode: room.mode, hostId: room.hostId,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, ready: p.ready, host: p.id === room.hostId })),
  };
  for (const p of room.players.values()) send(p.ws, { t: 'lobby', room: info });
}

function localIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) out.push(iface.address);
    }
  }
  return out;
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('stormstrike ok'); return; }
  // serve static files for convenience (so friends on LAN can open http://IP:3000 too)
  import('node:fs').then(async ({ default: fs }) => {
    const path = await import('node:path');
    const fileURL = await import('node:url');
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel === '/') rel = '/index.html';
    const root = path.dirname(fileURL.fileURLToPath(import.meta.url));
    const full = path.join(root, rel);
    if (!full.startsWith(root)) { res.writeHead(403); res.end(); return; }
    try {
      const data = await fs.promises.readFile(full);
      const ext = path.extname(full);
      const ct = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': ct });
      res.end(data);
    } catch { res.writeHead(404); res.end('not found'); }
  });
});

const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  const id = nextPlayerId++;
  let room = null;
  let player = null;

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.t) {
      case 'join': {
        const name = String(msg.name || 'STRIKER').toUpperCase().slice(0, 16) || 'STRIKER';
        const mode = msg.mode === 'teams' ? 'teams' : 'solo';
        if (msg.room && rooms.has(msg.room)) {
          room = rooms.get(msg.room);
          if (room.sim) { send(ws, { t: 'error', msg: 'Match already in progress' }); return; }
        } else {
          const code = codeGen();
          room = { code, mode, hostId: id, players: new Map(), sim: null, seed: 0, loop: null };
          rooms.set(code, room);
        }
        player = { id, ws, name, ready: id === room.hostId, input: {} };
        room.players.set(id, player);
        send(ws, { t: 'welcome', id, code: room.code });
        broadcastRoom(room);
        break;
      }
      case 'mode': {
        if (!room || room.hostId !== id || room.sim) return;
        room.mode = msg.mode === 'teams' ? 'teams' : 'solo';
        broadcastRoom(room);
        break;
      }
      case 'ready': {
        if (!room || !player || room.sim) return;
        player.ready = !player.ready;
        broadcastRoom(room);
        break;
      }
      case 'start': {
        if (!room || room.hostId !== id || room.sim) return;
        startMatch(room);
        break;
      }
      case 'input': {
        if (player && msg.input) player.input = msg.input;
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!room || !player) return;
    room.players.delete(id);
    if (room.sim) {
      const f = room.sim.fighters.find(x => x.id === id);
      if (f) room.sim.eliminate(f, null, false);
    }
    if (room.players.size === 0) {
      if (room.loop) clearInterval(room.loop);
      rooms.delete(room.code);
    } else {
      if (room.hostId === id) {
        room.hostId = [...room.players.keys()][0];
        broadcastRoom(room);
      }
    }
  });
});

function startMatch(room) {
  const seed = Math.floor(Math.random() * 0xffffffff);
  const restore = seedRandom(seed);
  const sim = new Simulation({ mode: room.mode, teamsEnabled: room.mode === 'teams' });
  restore();
  room.sim = sim;
  room.seed = seed;

  const humans = [...room.players.values()];
  const total = 20;
  const teamsEnabled = room.mode === 'teams';
  const usedNames = new Set(humans.map(p => p.name.toUpperCase()));

  const botName = () => {
    let n;
    do { n = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]; } while (usedNames.has(n));
    usedNames.add(n);
    return n;
  };
  const spawnAt = (i, n) => {
    const a = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
    const r = 900 + Math.random() * 600;
    return freeSpawnPoint(sim.world, MAP_SIZE / 2 + Math.cos(a) * r, MAP_SIZE / 2 + Math.sin(a) * r, 22);
  };

  humans.forEach((p, i) => {
    const s = spawnAt(i, total);
    const team = teamsEnabled ? (i % 4) : (-100 - i);
    sim.addFighter({ id: p.id, name: p.name, isPlayer: true, team, x: s.x, y: s.y });
  });

  for (let i = humans.length; i < total; i++) {
    const s = spawnAt(i, total);
    let team;
    if (teamsEnabled) {
      // fill teams evenly to 5 each
      const counts = [0, 0, 0, 0];
      for (const f of sim.fighters) if (f.team >= 0 && f.team < 4) counts[f.team]++;
      team = counts.indexOf(Math.min(...counts));
    } else team = -100 - i;
    sim.addFighter({ name: botName(), isBot: true, team, x: s.x, y: s.y, skill: 0.35 + Math.random() * 0.45 });
  }

  // send start to all with their id + seed + room info
  for (const p of humans) {
    send(p.ws, { t: 'start', id: p.id, seed, mode: room.mode, teamsEnabled, code: room.code });
  }

  let last = Date.now();
  let snapT = 0;
  room.loop = setInterval(() => {
    const now = Date.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    sim.step(dt);
    const events = sim.drainEvents();
    snapT += dt;
    if (snapT >= 0.066 || events.length || sim.ended) {
      snapT = 0;
      const snap = sim.snapshot();
      for (const p of room.players.values()) {
        send(p.ws, { t: 'snapshot', ...snap, yourEvents: events.filter(e => e.byId === p.id || e.id === p.id) });
      }
      if (events.length) {
        for (const p of room.players.values()) send(p.ws, { t: 'events', events });
      }
      sim.flushLootAdds();
    }
    if (sim.ended) {
      clearInterval(room.loop);
      room.loop = null;
      setTimeout(() => {
        room.sim = null;
        room.players.forEach(p => { p.ready = false; });
        broadcastRoom(room);
      }, 4000);
    }
  }, 33);
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = localIPs();
  console.log('\n  STORMSTRIKE LAN SERVER');
  console.log('  ──────────────────────────────────');
  console.log(`  Local:  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  LAN:    http://${ip}:${PORT}`);
  console.log('  Share a LAN address with friends to play together.\n');
});
