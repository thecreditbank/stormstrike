import { Simulation } from './sim.js';
import { Renderer } from './render.js';
import { NetClient } from './net.js';
import { sound } from './audio.js';
import { seedRandom, clamp } from './utils.js';
import { WEAPONS, RARITY, PLAYER, MAP_SIZE, TEAM_COLORS, TEAM_NAMES } from './config.js';

const $ = id => document.getElementById(id);

const canvas = $('game');
const minimap = $('minimap');
const renderer = new Renderer(canvas, minimap);

let sim = null;
let mode = 'solo';
let playerName = 'STRIKER';
let multiplayer = false;
let net = null;
let myId = 1;
let running = false;
let endShown = false;
let lastTime = 0;
let inputSendT = 0;
let latestSnapshot = null;
let pendingEvents = [];
let toastT = 0;

const keys = new Set();
const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2, down: false };
const edge = { reload: false, pickup: false, heal: false, slot: null };

// ============ INPUT ============
window.addEventListener('keydown', e => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  sound.init();
  if (!keys.has(e.code)) {
    if (e.code === 'KeyR') edge.reload = true;
    if (e.code === 'KeyE') edge.pickup = true;
    if (e.code === 'KeyQ') edge.heal = true;
    if (e.code === 'Digit1') edge.slot = 0;
    if (e.code === 'Digit2') edge.slot = 1;
    if (e.code === 'KeyM') { sound.muted = !sound.muted; showToast(sound.muted ? 'AUDIO MUTED' : 'AUDIO ON'); }
    if (e.code === 'Escape' && running) leaveMatch();
  }
  keys.add(e.code);
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); mouse.down = false; });
window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', e => { sound.init(); if (e.button === 0) mouse.down = true; });
window.addEventListener('mouseup', e => { if (e.button === 0) mouse.down = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());

function gatherInput() {
  let mx = 0, my = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  const local = sim?.fighters.find(f => f.id === myId);
  let aim = local ? local.aimAngle : 0;
  if (local) {
    const wx = renderer.cam.x + (mouse.x - renderer.W / 2) / renderer.cam.zoom;
    const wy = renderer.cam.y + (mouse.y - renderer.H / 2) / renderer.cam.zoom;
    aim = Math.atan2(wy - local.y, wx - local.x);
  }
  const inp = {
    mx, my, aim,
    shoot: mouse.down,
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    reload: edge.reload, pickup: edge.pickup, heal: edge.heal,
  };
  if (edge.slot !== null) inp.slot = edge.slot;
  edge.reload = edge.pickup = edge.heal = false;
  edge.slot = null;
  return inp;
}

// ============ MENU WIRING ============
const modeBtns = document.querySelectorAll('.mode-btn');
modeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    mode = btn.dataset.mode;
    modeBtns.forEach(b => b.classList.toggle('selected', b === btn));
    $('multiPanel').classList.toggle('hidden', mode !== 'multi');
  });
});

$('playerName').addEventListener('input', e => {
  playerName = e.target.value.toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 16) || 'STRIKER';
});

$('playBtn').addEventListener('click', () => {
  sound.init();
  if (mode === 'multi') {
    showLobbyStatus('Host a match or join one on your LAN to play with friends.', '');
    return;
  }
  startLocalMatch(mode);
});

$('playAgainBtn').addEventListener('click', () => {
  sound.init();
  startLocalMatch(mode === 'multi' && net?.connected ? 'multi' : mode);
});
$('backMenuBtn').addEventListener('click', () => leaveMatch());

// ============ LAN LOBBY ============
const ON_GITHUB_PAGES = location.hostname.endsWith('github.io');

function serverAddr() {
  if (location.port === '3000') return location.host;
  if (ON_GITHUB_PAGES) return 'localhost:3000';
  return `${location.hostname || 'localhost'}:3000`;
}

async function checkServer() {
  const addr = serverAddr();
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(`http://${addr}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) { $('serverBadge').textContent = `SERVER: ONLINE (${addr})`; $('serverBadge').className = 'server-badge online'; return addr; }
  } catch {}
  $('serverBadge').textContent = ON_GITHUB_PAGES
    ? 'LAN: run `npm start` locally for multiplayer (solo & teams work here)'
    : 'SERVER: OFFLINE — run `npm start` for LAN play';
  $('serverBadge').className = 'server-badge offline';
  return null;
}
checkServer();

function showLobbyStatus(msg, cls = '') {
  const el = $('lobbyStatus');
  el.textContent = msg;
  el.className = 'lobby-status ' + cls;
}

function setupNet() {
  if (net) net.close();
  net = new NetClient({
    onWelcome: msg => {
      myId = msg.id;
      showLobbyStatus(`Connected! Room ${msg.code} — share this code with friends.`, 'ok');
    },
    onLobby: room => renderLobby(room),
    onError: msg => showLobbyStatus(msg, 'err'),
    onClose: () => {
      showLobbyStatus('Disconnected from host.', 'err');
      $('lobbyRoom').classList.add('hidden');
      if (running && multiplayer) leaveMatch();
    },
    onStart: msg => {
      myId = msg.id;
      startNetMatch(msg);
    },
    onSnapshot: snap => { latestSnapshot = snap; },
    onEvents: events => { pendingEvents.push(...events); },
  });
  return net;
}

function renderLobby(room) {
  $('lobbyRoom').classList.remove('hidden');
  $('lobbyRoomInfo').textContent = `${room.code} · ${room.mode === 'teams' ? 'SQUADS' : 'SOLO'}`;
  const list = $('lobbyPlayers');
  list.innerHTML = '';
  for (const p of room.players) {
    const div = document.createElement('div');
    div.className = 'lobby-player';
    div.innerHTML = `<span class="pname">${escapeHtml(p.name)}${p.host ? '<span class="host-badge">HOST</span>' : ''}</span>
      <span class="pready ${p.ready ? 'ready' : ''}">${p.ready ? 'READY' : 'NOT READY'}</span>`;
    list.appendChild(div);
  }
  const isHost = room.hostId === myId;
  $('startMatchBtn').classList.toggle('hidden', !isHost);
  $('startMatchBtn').onclick = () => net?.startMatch();
  $('lobbyRoomHint').textContent = isHost
    ? 'Share your IP and room code. Start when friends are ready (bots fill empty slots).'
    : 'Wait for the host to start the match.';
}

$('hostBtn').addEventListener('click', async () => {
  sound.init();
  const addr = serverAddr();
  try {
    const c = setupNet();
    await c.connect(addr);
    c.join(playerName, $('hostMode').value);
    showLobbyStatus(`Creating lobby on ${addr}...`, '');
  } catch (e) {
    showLobbyStatus(`Cannot reach server at ${addr}. Start it with \`npm start\` in the Stormstrike folder.`, 'err');
  }
});

$('joinBtn').addEventListener('click', async () => {
  sound.init();
  const raw = $('joinAddress').value.trim();
  const m = raw.match(/^(?:([^:/]+):?(\d+)?)(?:\/([A-Z0-9]{4}))?$/i);
  if (!m || !m[3]) { showLobbyStatus('Enter host address WITH room code, e.g. 192.168.1.20:3000/AB12', 'err'); return; }
  const host = (m[1] || 'localhost') + ':' + (m[2] || '3000');
  try {
    const c = setupNet();
    await c.connect(host);
    c.join(playerName, 'solo', m[3].toUpperCase());
    showLobbyStatus(`Joining ${m[3].toUpperCase()} on ${host}...`, '');
  } catch (e) {
    showLobbyStatus(`Could not connect to ${host}. Check the address and that the host's server is running.`, 'err');
  }
});

$('readyBtn').addEventListener('click', () => net?.ready());

// ============ MATCH LIFECYCLE ============
function showScreen(name) {
  $('menu').classList.toggle('active', name === 'menu');
  $('hud').classList.toggle('hidden', name !== 'hud');
  $('endScreen').classList.toggle('active', name === 'end');
}

function startLocalMatch(m) {
  multiplayer = false;
  net?.close();
  const restore = seedRandom(Math.floor(Math.random() * 0xffffffff));
  sim = new Simulation({ mode: m, teamsEnabled: m === 'teams' });
  restore();
  const local = sim.addFighter({ id: 1, name: playerName, isPlayer: true, team: m === 'teams' ? 0 : -1 });
  sim.populateBots(playerName, 1);
  myId = local.id;
  beginLoop();
}

function startNetMatch(msg) {
  multiplayer = true;
  const restore = seedRandom(msg.seed);
  sim = new Simulation({ mode: msg.mode, teamsEnabled: msg.teamsEnabled });
  restore();
  sim.fighters = [];
  latestSnapshot = null;
  pendingEvents = [];
  beginLoop();
}

function beginLoop() {
  endShown = false;
  running = true;
  renderer.particles = [];
  renderer.damageNumbers = [];
  renderer.cam.x = MAP_SIZE / 2;
  renderer.cam.y = MAP_SIZE / 2;
  $('killFeed').innerHTML = '';
  showScreen('hud');
  $('hudMode').textContent = multiplayer
    ? (sim.teamsEnabled ? 'LAN · SQUAD STRIKE' : 'LAN · LAST ONE STANDING')
    : (sim.teamsEnabled ? 'SQUAD STRIKE' : 'LAST ONE STANDING');
  $('hudTeamStat').classList.toggle('hidden', !sim.teamsEnabled);
  lastTime = performance.now();
  requestAnimationFrame(loop);
}

function leaveMatch() {
  running = false;
  multiplayer = false;
  if (net?.connected) net.close();
  sim = null;
  latestSnapshot = null;
  pendingEvents = [];
  showScreen('menu');
  checkServer();
  $('lobbyRoom').classList.add('hidden');
}

function processEvents(events) {
  if (!sim) return;
  renderer.handleEvents(events, myId, sim.teamsEnabled);
  for (const e of events) {
    // audio
    if (e.type === 'shoot') {
      const d = Math.hypot(e.x - (sim.fighters.find(f => f.id === myId)?.x || 0), e.y - (sim.fighters.find(f => f.id === myId)?.y || 0));
      if (d < 900) sound.play(e.sound, clamp(1 - d / 1100, 0.12, 1) * (e.id === myId ? 1 : 0.75));
    } else if (e.type === 'damage') {
      if (e.byId === myId) sound.play('hitmarker', 0.7);
      if (e.id === myId) sound.play('hurt', 0.65);
    } else if (e.type === 'pickup' && e.id === myId) {
      sound.play(e.kind === 'shield' ? 'shield' : 'pickup');
      if (e.msg) showToast(e.msg);
    } else if (e.type === 'reload' && e.id === myId) sound.play('reload');
    else if (e.type === 'empty' && e.id === myId) sound.play('empty');
    else if (e.type === 'shield' && e.id === myId) sound.play('shield');
    else if (e.type === 'heal' && e.id === myId) sound.play('heal');
    else if (e.type === 'elim' && e.byId === myId) sound.play('elim');
    else if (e.type === 'stormShrink') { sound.play('countdown'); showToast(`STORM PHASE ${e.phase} — MOVE TO THE SAFE ZONE`); }
    else if (e.type === 'matchEnd') { /* handled via death / window */ }
    if (e.type === 'elim') addKillFeed(e);
  }
  // kill feed from sim (local)
  if (!multiplayer && sim.killFeed.length) renderKillFeed(sim.killFeed);
}

function addKillFeed(e) {
  const killer = e.byId ? sim.fighters.find(f => f.id === e.byId)?.name || 'FIGHTER' : 'THE STORM';
  const victim = sim.fighters.find(f => f.id === e.id)?.name || 'FIGHTER';
  if (!sim.killFeed.some(k => k.time === e.time && k.victim === victim)) {
    sim.killFeed.unshift({ killer, victim, storm: e.storm });
    if (sim.killFeed.length > 5) sim.killFeed.pop();
  }
  renderKillFeed(sim.killFeed);
}

function renderKillFeed(feed) {
  const el = $('killFeed');
  el.innerHTML = feed.slice(0, 5).map(k =>
    `<div class="kf-row"><span class="kf-killer">${escapeHtml(k.killer)}</span><span class="kf-icon">${k.storm ? '⚡' : '✕'}</span><span class="kf-victim">${escapeHtml(k.victim)}</span></div>`
  ).join('');
}

function showToast(text) {
  const el = $('pickupToast');
  el.textContent = text;
  el.classList.add('show');
  toastT = 2.2;
}

function loop(now) {
  if (!running || !sim) return;
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  const input = gatherInput();
  if (multiplayer) {
    if (net?.connected) {
      inputSendT += dt;
      if (inputSendT >= 0.045) { inputSendT = 0; net.input(input); }
    }
    if (latestSnapshot) {
      sim.applySnapshot(latestSnapshot);
      latestSnapshot = null;
    }
    if (pendingEvents.length) { processEvents(pendingEvents); pendingEvents = []; }
  } else {
    sim.step(dt, input);
    processEvents(sim.drainEvents());
  }

  renderer.updateEffects(dt);
  renderer.render(sim, myId, sim.time, sim.teamsEnabled);
  updateHUD(dt);

  const local = sim.fighters.find(f => f.id === myId);
  if (!endShown && local && (!local.alive || sim.ended)) {
    showEndScreen(local);
  }
  requestAnimationFrame(loop);
}

function updateHUD(dt) {
  const local = sim.fighters.find(f => f.id === myId);
  if (!local) return;
  const alive = sim.fighters.filter(f => f.alive).length;
  $('hudAlive').textContent = alive;
  $('hudKills').textContent = local.kills;
  if (sim.teamsEnabled) {
    const teamAlive = sim.fighters.filter(f => f.alive && f.team === local.team).length;
    $('hudTeamAlive').textContent = teamAlive;
  }
  // storm timer
  const s = sim.storm;
  const t = Math.max(0, Math.ceil(s.timer));
  const mm = Math.floor(t / 60), ss = String(t % 60).padStart(2, '0');
  $('hudStormTimer').textContent = s.state === 'shrink'
    ? `STORM SHRINKING · ${mm}:${ss}`
    : `STORM SHRINK IN ${mm}:${ss}`;
  $('hudStormTimer').classList.toggle('urgent', t <= 10);

  // health & shield
  $('healthBar').style.width = `${clamp(local.hp / PLAYER.maxHp * 100, 0, 100)}%`;
  $('healthText').textContent = Math.max(0, Math.round(local.hp));
  $('shieldBar').style.width = `${clamp(local.shield / PLAYER.maxShield * 100, 0, 100)}%`;
  $('shieldText').textContent = Math.round(local.shield);
  $('medCount').textContent = local.medkits;

  // weapons
  const shift = (e, n) => { e.style.width = n; };
  for (let i = 0; i < 2; i++) {
    const w = local.weapons[i];
    const def = WEAPONS[w.key];
    const rar = RARITY[w.rarity];
    const slot = $(`weaponSlot${i + 1}`);
    slot.classList.toggle('active', local.slot === i);
    slot.querySelector('.weapon-slot-name').textContent = def.short;
    slot.querySelector('.weapon-slot-name').style.color = rar.color;
    slot.querySelector('.weapon-slot-ammo').textContent = `${w.mag}/${w.reserve}`;
    slot.style.borderBottomColor = rar.color;
  }
  const aw = local.weapons[local.slot];
  $('ammoCurrent').textContent = aw.reloading ? '…' : aw.mag;
  $('ammoReserve').textContent = aw.reserve;

  const inStorm = Math.hypot(local.x - s.cx, local.y - s.cy) > s.r;
  $('stormWarning').classList.toggle('hidden', !inStorm || !local.alive);
  if (toastT > 0) {
    toastT -= dt;
    if (toastT <= 0) $('pickupToast').classList.remove('show');
  }
}

function showEndScreen(local) {
  endShown = true;
  running = false;
  if (multiplayer) net?.close();
  const victory = local.alive && (sim.teamsEnabled ? sim.winnerTeam === local.team : sim.winner === local.id);
  const placement = sim.playerPlacement(local);
  $('endBanner').textContent = victory ? 'VICTORY ROYALE' : 'ELIMINATED';
  $('endBanner').className = 'end-banner ' + (victory ? 'victory' : 'defeat');
  $('endTitle').textContent = victory ? 'YOU OUTLASTED THE STORM' : 'BETTER LUCK NEXT DROP';
  const modeLabel = sim.teamsEnabled ? 'Squad Strike' : 'Last One Standing';
  $('endSubtitle').textContent = victory
    ? `Champion of ${modeLabel}!`
    : `You placed #${placement} in ${modeLabel}.`;
  $('endKills').textContent = local.kills;
  $('endDamage').textContent = Math.round(local.damage);
  const sec = Math.floor(sim.time);
  $('endSurvived').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  $('endPlace').textContent = '#' + (victory ? 1 : placement);
  sound.play(victory ? 'victory' : 'defeat');
  showScreen('end');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
