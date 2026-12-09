// UI and game loop. All learning logic lives in engine.js.
import {
  GRID_COLS, GRID_ROWS, MAX_FACTOR, buildBoard, recordResult, adjustChallenge,
  explainMistake, tierOf, newPlayer, loadSave, writeSave, recentAccuracy, factKey,
  predictCorrect, makeRng, normalizeMunchColor, darkenColor, DEFAULT_MUNCHER_COLOR,
} from './engine.js';
import { playMunch, playOops } from './sound.js';

const $ = (id) => document.getElementById(id);
const rng = makeRng(Date.now());
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    const mem = new Map(); // storage blocked: keep progress for this visit only
    return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  }
})();
let save = loadSave(storage);

const START_LIVES = 5; // refilled at the start of every level
const MONSTER_START_LEVEL = 3;

const playerSvg = (color) => {
  const fill = normalizeMunchColor(color);
  const edge = darkenColor(fill);
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
  <ellipse cx="50" cy="92" rx="30" ry="5" fill="rgba(0,0,0,.25)"/>
  <circle cx="50" cy="52" r="38" fill="${fill}" stroke="${edge}" stroke-width="4"/>
  <g class="mouth">
    <path d="M24 58 Q50 88 76 58 Z" fill="#3b1020" stroke="${edge}" stroke-width="3"/>
    <path d="M34 60 l4 7 l4 -6 l4 7 l4 -7 l4 7 l4 -7 l4 6" fill="#fff" />
  </g>
  <circle cx="37" cy="36" r="10" fill="#fff"/><circle cx="63" cy="36" r="10" fill="#fff"/>
  <circle cx="39" cy="38" r="4.5" fill="#222"/><circle cx="61" cy="38" r="4.5" fill="#222"/>
</svg>`;
};

const MONSTER_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true">
  <ellipse cx="50" cy="92" rx="30" ry="5" fill="rgba(0,0,0,.25)"/>
  <path d="M14 86 L20 30 L32 40 L40 14 L50 34 L60 14 L68 40 L80 30 L86 86 Z" fill="#b14cff" stroke="#4d1477" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="38" cy="52" r="9" fill="#ffe14d"/><circle cx="62" cy="52" r="9" fill="#ffe14d"/>
  <circle cx="38" cy="54" r="4" fill="#222"/><circle cx="62" cy="54" r="4" fill="#222"/>
  <path d="M30 42 L44 48 M70 42 L56 48" stroke="#4d1477" stroke-width="4" stroke-linecap="round"/>
  <path d="M34 72 Q50 64 66 72" stroke="#4d1477" stroke-width="4" fill="none" stroke-linecap="round"/>
</svg>`;

// ------------------------------------------------------------- state ---

let player = null; // the saved player record (mutated in place, then saved)
let game = null;

function persist() {
  writeSave(storage, save);
}

function showScreen(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === id);
}

// ----------------------------------------------------- players screen ---

function renderPlayers() {
  const list = $('player-list');
  list.innerHTML = '';
  const names = Object.keys(save.players).sort((a, b) => a.localeCompare(b));
  if (names.length === 0) {
    list.innerHTML = '<p class="muted">No players yet. Add one below!</p>';
  }
  for (const name of names) {
    const p = save.players[name];
    const tries = p.totalRight + p.totalWrong;
    const acc = tries ? Math.round((100 * p.totalRight) / tries) : null;
    const btn = document.createElement('button');
    btn.className = 'btn player-btn';
    btn.innerHTML = `<span class="name"></span><span class="meta"></span>`;
    btn.querySelector('.name').textContent = name;
    btn.querySelector('.meta').textContent = tries
      ? `${acc}% right · best score ${p.bestScore}`
      : 'New player';
    btn.addEventListener('click', () => startGame(name));
    list.appendChild(btn);
  }
}

$('new-player-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('new-player-name').value.trim();
  if (!name) return;
  if (!save.players[name]) save.players[name] = newPlayer(name, $('new-player-level').value);
  $('new-player-name').value = '';
  persist();
  startGame(name);
});

// -------------------------------------------------------------- game ---

function startGame(name) {
  player = save.players[name];
  player.settings ??= { monsters: true, mode: 'mix' };
  save.current = name;
  persist();
  game = {
    level: 1,
    score: 0,
    lives: START_LIVES,
    pos: { r: 2, c: 2 },
    monsters: [],
    board: null,
    munched: [],
    levelRight: 0,
    levelWrong: 0,
    paused: false,
    onMessageClose: null,
    timer: null,
  };
  showScreen('screen-game');
  newLevel();
}

function newLevel() {
  game.board = buildBoard(player, rng);
  game.munched = game.board.cells.map(() => false);
  for (const el of $('board').children) el.classList.remove('wrong', 'yum');
  game.levelRight = 0;
  game.levelWrong = 0;
  game.lives = START_LIVES;
  game.pos = { r: Math.floor(GRID_ROWS / 2), c: Math.floor(GRID_COLS / 2) };
  spawnMonsters();
  renderAll();
  const how = game.board.mode === 'equals'
    ? `Munch every problem that equals <b>${game.board.target}</b>.`
    : `Munch every number in the <b>${game.board.target}</b> times table.`;
  showMessage(`Level ${game.level}`, how, 'Go!');
}

function monstersOn() {
  return player.settings.monsters && game.level >= MONSTER_START_LEVEL;
}

function spawnMonsters() {
  game.monsters = [];
  if (!monstersOn()) return;
  const count = game.level >= 7 ? 2 : 1;
  const corners = [
    { r: 0, c: 0 }, { r: 0, c: GRID_COLS - 1 },
    { r: GRID_ROWS - 1, c: 0 }, { r: GRID_ROWS - 1, c: GRID_COLS - 1 },
  ].sort((a, b) => dist(b, game.pos) - dist(a, game.pos));
  for (let i = 0; i < count; i++) game.monsters.push({ ...corners[i] });
}

function dist(a, b) {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
}

function monsterDelay() {
  const d = 1800 - game.level * 60 - player.challenge * 400;
  return Math.max(650, d);
}

function scheduleMonsters() {
  clearTimeout(game.timer);
  if (!game.monsters.length) return;
  game.timer = setTimeout(() => {
    if (!game.paused) moveMonsters();
    scheduleMonsters();
  }, monsterDelay());
}

function moveMonsters() {
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const m of game.monsters) {
    const options = dirs
      .map(([dr, dc]) => ({ r: m.r + dr, c: m.c + dc }))
      .filter((p) => p.r >= 0 && p.r < GRID_ROWS && p.c >= 0 && p.c < GRID_COLS);
    let next;
    if (rng() < 0.55) {
      options.sort((a, b) => dist(a, game.pos) - dist(b, game.pos));
      next = options[0];
    } else {
      next = options[Math.floor(rng() * options.length)];
    }
    m.r = next.r;
    m.c = next.c;
  }
  renderBoard();
  checkMonsterHit();
}

function checkMonsterHit() {
  if (game.paused) return;
  if (!game.monsters.some((m) => m.r === game.pos.r && m.c === game.pos.c)) return;
  game.lives--;
  renderHud();
  if (game.lives <= 0) return gameOver('A Grumble got you!');
  spawnMonsters();
  renderBoard();
  showMessage('Bumped by a Grumble!', 'You lost a heart. Keep munching!', 'OK');
}

function move(dir) {
  if (game.paused) return;
  const { r, c } = game.pos;
  const next = {
    up: { r: r - 1, c }, down: { r: r + 1, c },
    left: { r, c: c - 1 }, right: { r, c: c + 1 },
  }[dir];
  if (!next || next.r < 0 || next.r >= GRID_ROWS || next.c < 0 || next.c >= GRID_COLS) return;
  game.pos = next;
  renderBoard();
  checkMonsterHit();
}

function munch() {
  if (game.paused) return;
  const i = game.pos.r * GRID_COLS + game.pos.c;
  if (game.munched[i]) return;
  const cell = game.board.cells[i];
  const [a, b] = cell.fact;
  const el = $('board').children[i];
  if (cell.correct) {
    recordResult(player, a, b, true);
    game.munched[i] = true;
    game.levelRight++;
    game.score += 10 * game.level;
    persist();
    renderAll();
    $('board').children[i].classList.add('yum');
    chomp(i);
    if (soundOn()) playMunch();
    if (game.board.cells.every((c, j) => !c.correct || game.munched[j])) levelCleared();
  } else {
    recordResult(player, a, b, false);
    game.levelWrong++;
    game.lives--;
    persist();
    renderHud();
    chomp(i);
    if (soundOn()) playOops();
    el.classList.remove('wrong');
    void el.offsetWidth; // restart the animation
    el.classList.add('wrong');
    const why = explainMistake(game.board, cell);
    if (game.lives <= 0) return gameOver(why);
    showMessage('Oops!', why, 'Got it');
  }
}

function soundOn() {
  return player.settings.sound !== false; // old saves have no setting: on
}

// Make the muncher open wide and chomp (the CSS animation ends by itself).
function chomp(i) {
  const el = $('board').children[i].querySelector('.creature.player');
  if (!el) return;
  el.classList.remove('chomping');
  void el.offsetWidth; // restart the animation
  el.classList.add('chomping');
}

function levelCleared() {
  const tierBefore = tierOf(player);
  adjustChallenge(player, game.levelRight, game.levelWrong);
  const unlocked = tierOf(player) > tierBefore;
  player.levelsCleared++;
  game.score += 50 * game.level;
  persist();
  renderHud();
  const total = game.levelRight + game.levelWrong;
  const pct = Math.round((100 * game.levelRight) / total);
  const cheer = game.levelWrong === 0 ? 'Perfect munching!' : 'Nice work!';
  showMessage(
    'Level cleared!',
    `${cheer}<br>${game.levelRight} right, ${game.levelWrong} wrong (${pct}%).<br>Bonus +${50 * game.level}${unlocked ? '<br>New times tables unlocked!' : ''}`,
    'Next level',
    () => {
      game.level++;
      newLevel();
    },
  );
}

function gameOver(reason) {
  if (game.levelRight + game.levelWrong > 0) adjustChallenge(player, game.levelRight, game.levelWrong);
  const best = game.score > player.bestScore;
  if (best) player.bestScore = game.score;
  persist();
  clearTimeout(game.timer);
  showMessage(
    'Game over',
    `${reason}<br><br>Score: <b>${game.score}</b>${best ? ' (new best!)' : ''}<br>You reached level ${game.level}.`,
    'Play again',
    () => startGame(player.name),
  );
}

function quit() {
  if (game) {
    clearTimeout(game.timer);
    if (game.score > player.bestScore) player.bestScore = game.score;
    persist();
  }
  game = null;
  renderPlayers();
  showScreen('screen-players');
}

// ----------------------------------------------------------- messages ---

function showMessage(title, html, button = 'OK', onClose = null) {
  game.paused = true;
  game.onMessageClose = onClose;
  $('message-title').textContent = title;
  $('message-body').innerHTML = html;
  $('message-ok').textContent = button;
  $('message').classList.remove('hidden');
  setTimeout(() => $('message-ok').focus(), 0);
}

function closeMessage() {
  if (!game || $('message').classList.contains('hidden')) return;
  $('message').classList.add('hidden');
  game.paused = false;
  const cb = game.onMessageClose;
  game.onMessageClose = null;
  if (cb) {
    cb();
    return;
  }
  scheduleMonsters();
  checkMonsterHit();
}

$('message-ok').addEventListener('click', closeMessage);

// ----------------------------------------------------------- rendering ---

function renderAll() {
  renderHud();
  renderBoard();
}

function renderHud() {
  $('hud-player').textContent = player.name;
  $('hud-level').textContent = game.level;
  $('hud-score').textContent = game.score;
  $('hud-rule').textContent = game.board ? game.board.rule : '';
  $('hud-lives').textContent = '❤️'.repeat(Math.max(0, game.lives)) + '🖤'.repeat(Math.max(0, START_LIVES - game.lives));
  const acc = recentAccuracy(player);
  $('hud-accuracy').textContent = acc === null ? '' : `Recent: ${Math.round(acc * 100)}% right`;
}

function renderBoard() {
  const boardEl = $('board');
  const cells = game.board.cells;
  if (boardEl.children.length !== cells.length) {
    boardEl.innerHTML = '';
    cells.forEach((_, i) => {
      const d = document.createElement('div');
      d.className = 'cell';
      d.setAttribute('role', 'gridcell');
      d.addEventListener('click', () => onCellTap(i));
      d.addEventListener('animationend', () => d.classList.remove('wrong', 'yum'));
      boardEl.appendChild(d);
    });
  }
  cells.forEach((cell, i) => {
    const d = boardEl.children[i];
    const r = Math.floor(i / GRID_COLS);
    const c = i % GRID_COLS;
    const hasPlayer = game.pos.r === r && game.pos.c === c;
    const hasMonster = game.monsters.some((m) => m.r === r && m.c === c);
    d.classList.toggle('munched', game.munched[i]);
    d.classList.toggle('has-player', hasPlayer);
    d.classList.toggle('has-monster', hasMonster);
    let html = game.munched[i] ? '' : `<span class="label">${cell.label}</span>`;
    if (hasMonster) html += `<span class="creature monster">${MONSTER_SVG}</span>`;
    if (hasPlayer) html += `<span class="creature player">${playerSvg(player.settings.color)}</span>`;
    d.innerHTML = html;
    d.setAttribute('aria-label', `${game.munched[i] ? 'empty' : cell.label}${hasPlayer ? ', you are here' : ''}${hasMonster ? ', Grumble' : ''}`);
  });
}

function onCellTap(i) {
  if (!game || game.paused) return;
  const r = Math.floor(i / GRID_COLS);
  const c = i % GRID_COLS;
  if (r === game.pos.r && c === game.pos.c) return munch();
  // Step one square toward the tapped cell (rows first, then columns).
  if (r !== game.pos.r) move(r < game.pos.r ? 'up' : 'down');
  else move(c < game.pos.c ? 'left' : 'right');
}

// ----------------------------------------------------------- controls ---

const KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right',
};

document.addEventListener('keydown', (e) => {
  if (!game || !$('screen-game').classList.contains('active')) return;
  if (!$('message').classList.contains('hidden')) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      closeMessage();
    }
    return;
  }
  if (KEYS[e.key]) {
    e.preventDefault();
    move(KEYS[e.key]);
  } else if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    munch();
  }
});

for (const btn of document.querySelectorAll('.dir')) {
  btn.addEventListener('click', () => {
    if (!game) return;
    if (btn.dataset.dir === 'munch') munch();
    else move(btn.dataset.dir);
  });
}

$('btn-quit').addEventListener('click', quit);

// -------------------------------------------------------------- stats ---

let statsReturn = 'screen-players';

function openStats(from) {
  statsReturn = from;
  if (game) {
    game.paused = true;
    clearTimeout(game.timer);
  }
  renderStats();
  showScreen('screen-stats');
}

function renderStats() {
  const p = player;
  const tries = p.totalRight + p.totalWrong;
  const acc = tries ? Math.round((100 * p.totalRight) / tries) : 0;
  const recent = recentAccuracy(p);
  const facts = Object.values(p.facts);
  const mastered = Object.entries(p.facts).filter(([, s]) => s.right >= 3 && s.right / (s.right + s.wrong) >= 0.85).length;
  $('stats-title').textContent = `${p.name}'s progress`;
  $('stats-summary').innerHTML = [
    ['Right', p.totalRight],
    ['Wrong', p.totalWrong],
    ['Overall', tries ? `${acc}%` : '–'],
    ['Recent', recent === null ? '–' : `${Math.round(recent * 100)}%`],
    ['Facts tried', `${facts.length} / 78`],
    ['Mastered', mastered],
    ['Levels cleared', p.levelsCleared],
    ['Best score', p.bestScore],
  ].map(([k, v]) => `<div class="stat">${k}<b>${v}</b></div>`).join('');

  let html = '<tr><th>×</th>';
  for (let b = 1; b <= MAX_FACTOR; b++) html += `<th>${b}</th>`;
  html += '</tr>';
  for (let a = 1; a <= MAX_FACTOR; a++) {
    html += `<tr><th>${a}</th>`;
    for (let b = 1; b <= MAX_FACTOR; b++) {
      const s = p.facts[factKey(a, b)];
      const n = s ? s.right + s.wrong : 0;
      if (!n) {
        html += `<td title="${a} × ${b} = ${a * b}: not tried yet">${a * b}</td>`;
        continue;
      }
      const ratio = s.right / n;
      const lvl = ratio >= 0.9 ? 4 : ratio >= 0.75 ? 3 : ratio >= 0.6 ? 2 : ratio >= 0.4 ? 1 : 0;
      html += `<td class="lvl-${lvl}" title="${a} × ${b} = ${a * b}: ${s.right} right, ${s.wrong} wrong">${a * b}<br>✓${s.right} ✗${s.wrong}</td>`;
    }
    html += '</tr>';
  }
  $('stats-table').innerHTML = html;

  const practice = Object.entries(p.facts)
    .filter(([, s]) => s.wrong > 0)
    .map(([key, s]) => {
      const [a, b] = key.split('x').map(Number);
      return { a, b, s, p: predictCorrect(p, a, b) };
    })
    .sort((x, y) => x.p - y.p)
    .slice(0, 8);
  $('stats-practice').innerHTML = practice.length
    ? practice.map(({ a, b, s }) => `<li><b>${a} × ${b} = ${a * b}</b> <span class="muted">(${s.right} right, ${s.wrong} wrong)</span></li>`).join('')
    : '<li class="muted">Nothing yet. Keep munching!</li>';

  $('setting-monsters').checked = p.settings.monsters;
  $('setting-mode').value = p.settings.mode;
  $('setting-sound').checked = p.settings.sound !== false;
  $('setting-color').value = normalizeMunchColor(p.settings.color);
  resetConfirm($('btn-reset'), "Reset this player's progress");
  resetConfirm($('btn-delete'), 'Remove this player');
}

function resetConfirm(btn, text) {
  btn.dataset.armed = '';
  btn.textContent = text;
}

// Two-tap confirmation so a stray tap can't wipe progress.
function confirmTap(btn, action) {
  if (btn.dataset.armed) {
    action();
  } else {
    btn.dataset.armed = '1';
    btn.textContent = 'Tap again to confirm';
  }
}

$('btn-game-stats').addEventListener('click', () => openStats('screen-game'));

$('btn-stats-back').addEventListener('click', () => {
  showScreen(statsReturn);
  if (statsReturn === 'screen-game' && game) {
    // Rebuild the board if settings changed what it should look like.
    if (!monstersOn()) game.monsters = [];
    else if (!game.monsters.length) spawnMonsters();
    renderAll();
    showMessage('Ready?', `Keep munching: <b>${game.board.rule}</b>`, 'Go!');
  } else {
    renderPlayers();
  }
});

$('setting-monsters').addEventListener('change', (e) => {
  player.settings.monsters = e.target.checked;
  persist();
});

$('setting-sound').addEventListener('change', (e) => {
  player.settings.sound = e.target.checked;
  persist();
});

$('setting-color').addEventListener('input', (e) => {
  player.settings.color = normalizeMunchColor(e.target.value);
  persist();
});

$('btn-color-reset').addEventListener('click', () => {
  player.settings.color = DEFAULT_MUNCHER_COLOR;
  $('setting-color').value = DEFAULT_MUNCHER_COLOR;
  persist();
});

$('setting-mode').addEventListener('change', (e) => {
  player.settings.mode = e.target.value;
  persist();
});

$('btn-reset').addEventListener('click', (e) => confirmTap(e.target, () => {
  const fresh = newPlayer(player.name);
  fresh.settings = player.settings;
  save.players[player.name] = fresh;
  player = fresh;
  persist();
  if (game) quit();
  else renderStats();
}));

$('btn-delete').addEventListener('click', (e) => confirmTap(e.target, () => {
  delete save.players[player.name];
  if (save.current === player.name) save.current = null;
  persist();
  game = null;
  player = null;
  renderPlayers();
  showScreen('screen-players');
}));

// --------------------------------------------------------------- boot ---

renderPlayers();
showScreen('screen-players');
