// Pure game logic: facts, adaptive difficulty, board generation, persistence.
// No DOM access here so it can be unit tested with `node --test`.

export const MAX_FACTOR = 12;
export const GRID_COLS = 6;
export const GRID_ROWS = 5;
export const TARGET_ACCURACY = 0.66;
export const RECENT_WINDOW = 30;
export const UNLOCK_ACCURACY = 0.8; // needed on the tables so far to unlock more
export const UNLOCK_MIN_ANSWERS = 20; // answers needed before we trust that accuracy
export const TIER_WINDOW = 30;
export const STORAGE_KEY = 'multiplication-munchers.v1';

export const START_LEVELS = {
  beginner: -2.0,
  middle: 0.0,
  advanced: 1.5,
};

// ---------------------------------------------------------------- facts ---

/** Canonical key for a fact, smaller factor first: factKey(7, 3) === "3x7". */
export function factKey(a, b) {
  return a <= b ? `${a}x${b}` : `${b}x${a}`;
}

export function parseFactKey(key) {
  const [a, b] = key.split('x').map(Number);
  return [a, b];
}

/** All 78 unique facts a×b with 1 <= a <= b <= 12. */
export function allFacts() {
  const facts = [];
  for (let a = 1; a <= MAX_FACTOR; a++) {
    for (let b = a; b <= MAX_FACTOR; b++) facts.push([a, b]);
  }
  return facts;
}

// ---------------------------------------------------------------- tiers ---

// Times tables are introduced in groups, easiest to remember first. The 1s are
// always included. A player moves to the next group once their accuracy on the
// tables unlocked so far is UNLOCK_ACCURACY or better.
export const TABLE_TIERS = [[2, 5, 10], [3, 4], [6, 7, 8, 9], [11, 12]];
export const MAX_TIER = TABLE_TIERS.length - 1;
// While tables are still locked, boards stay friendly so 80% is reachable.
const LEARNING_CHALLENGE_CAP = 0.4;

export function tierOf(player) {
  const t = player.tier;
  return Number.isInteger(t) ? Math.max(0, Math.min(MAX_TIER, t)) : 0;
}

/** Set of tables (factors) available at a tier. */
export function unlockedTables(tier) {
  const set = new Set([1]);
  for (let t = 0; t <= tier && t < TABLE_TIERS.length; t++) TABLE_TIERS[t].forEach((n) => set.add(n));
  return set;
}

/** Both factors are unlocked: the fact can be a target or a right answer. */
export function factInTier(tier, a, b) {
  const set = unlockedTables(tier);
  return set.has(a) && set.has(b);
}

/** At least one factor is unlocked: fine as a wrong answer on an easy board. */
function factTouchesTier(tier, a, b) {
  const set = unlockedTables(tier);
  return set.has(a) || set.has(b);
}

/** Move up a group if accuracy on the unlocked tables is high enough. Returns true if it did. */
export function maybeUnlockTier(player) {
  const tier = tierOf(player);
  const recent = player.tierRecent ?? [];
  if (tier >= MAX_TIER || recent.length < UNLOCK_MIN_ANSWERS) return false;
  const acc = recent.reduce((s, r) => s + r, 0) / recent.length;
  if (acc < UNLOCK_ACCURACY) return false;
  player.tier = tier + 1;
  player.tierRecent = [];
  return true;
}

// How hard each times table feels, on a logit scale (lower = easier).
const TABLE_DIFFICULTY = {
  1: -3.0, 2: -2.0, 10: -2.0, 5: -1.5, 3: -0.5, 11: -0.5,
  4: -0.3, 9: 0.3, 6: 0.6, 12: 0.8, 7: 1.0, 8: 1.0,
};

/** Built-in difficulty of a fact before we know anything about the player. */
export function baseDifficulty(a, b) {
  let da = TABLE_DIFFICULTY[a];
  let db = TABLE_DIFFICULTY[b];
  // 11 × (1..9) is a pattern (11, 22, 33...), 11 × 11 and 11 × 12 are not.
  if (a === 11 && b <= 9) da = -1.5;
  if (b === 11 && a <= 9) db = -1.5;
  const hi = Math.max(da, db);
  const lo = Math.min(da, db);
  let d = 0.65 * hi + 0.35 * lo;
  if (a === b) d -= 0.4; // squares are memorable
  return d;
}

export function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

export function logit(p) {
  return Math.log(p / (1 - p));
}

// -------------------------------------------------------------- player ---

export function newPlayer(name, startLevel = 'beginner') {
  return {
    name,
    createdAt: Date.now(),
    skill: START_LEVELS[startLevel] ?? START_LEVELS.beginner,
    challenge: 0.3, // 0..1, how tricky the wrong answers on the board are
    facts: {}, // key -> { right, wrong, offset }
    tier: 0, // how many groups of tables are unlocked (see TABLE_TIERS)
    tierRecent: [], // recent results since the last unlock, 1 = right, 0 = wrong
    recent: [], // last RECENT_WINDOW results, 1 = right, 0 = wrong
    totalRight: 0,
    totalWrong: 0,
    levelsCleared: 0,
    bestScore: 0,
    settings: { monsters: true, mode: 'mix' },
  };
}

function factStats(player, key) {
  if (!player.facts[key]) player.facts[key] = { right: 0, wrong: 0, offset: 0 };
  return player.facts[key];
}

/** Difficulty of a fact for this player (base + what we've learned). */
export function factDifficulty(player, a, b) {
  const s = player.facts[factKey(a, b)];
  return baseDifficulty(a, b) + (s ? s.offset : 0);
}

/** Predicted chance this player knows the fact. */
export function predictCorrect(player, a, b) {
  return sigmoid(player.skill - factDifficulty(player, a, b));
}

export function recentAccuracy(player) {
  if (player.recent.length === 0) return null;
  return player.recent.reduce((s, r) => s + r, 0) / player.recent.length;
}

const SKILL_K = 0.15;
const FACT_K = 0.3;

/**
 * Record one munch. `correct` is true when the player munched a right answer,
 * false when they munched a wrong one. Updates the Elo-style skill estimate
 * and the per-fact difficulty offset.
 */
export function recordResult(player, a, b, correct) {
  const p = predictCorrect(player, a, b);
  const r = correct ? 1 : 0;
  const s = factStats(player, factKey(a, b));
  if (correct) {
    s.right++;
    player.totalRight++;
  } else {
    s.wrong++;
    player.totalWrong++;
  }
  player.skill += SKILL_K * (r - p);
  s.offset += FACT_K * (p - r);
  s.offset = Math.max(-3, Math.min(3, s.offset));
  player.recent.push(r);
  if (player.recent.length > RECENT_WINDOW) player.recent.shift();
  if (!player.tierRecent) player.tierRecent = [];
  player.tierRecent.push(r);
  if (player.tierRecent.length > TIER_WINDOW) player.tierRecent.shift();
}

/**
 * Called after each board. Nudges how tricky boards are so the player's
 * accuracy settles near TARGET_ACCURACY.
 */
export function adjustChallenge(player, levelRight, levelWrong) {
  const total = levelRight + levelWrong;
  if (total === 0) return;
  const levelAcc = levelRight / total;
  const recent = recentAccuracy(player) ?? levelAcc;
  const acc = 0.5 * levelAcc + 0.5 * recent;
  player.challenge += 0.6 * (acc - TARGET_ACCURACY);
  const cap = tierOf(player) < MAX_TIER ? LEARNING_CHALLENGE_CAP : 1;
  player.challenge = Math.max(0, Math.min(cap, player.challenge));
  maybeUnlockTier(player);
}

// ------------------------------------------------------------ choosing ---

/** Seedable RNG (mulberry32) so tests are repeatable. */
export function makeRng(seed = Date.now()) {
  let t = seed >>> 0;
  return function rng() {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function weightedPick(items, weights, rng) {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * The difficulty we aim boards at. Facts here are ones the player should get
 * right a bit more than TARGET_ACCURACY of the time; tricky wrong answers make
 * up the rest. Challenge shifts it up or down.
 */
export function targetDifficulty(player) {
  return player.skill - logit(0.72) + 2.5 * (player.challenge - 0.4);
}

/** How much we want to ask about a fact right now. */
export function factWeight(player, a, b) {
  const d = factDifficulty(player, a, b);
  const center = targetDifficulty(player);
  const closeness = Math.exp(-((d - center) ** 2) / (2 * 0.9 ** 2));
  const s = player.facts[factKey(a, b)];
  const seen = s ? s.right + s.wrong : 0;
  const missRate = s && seen ? s.wrong / seen : 0;
  const novelty = seen === 0 ? 1.3 : 1 + 1 / (1 + seen);
  return (0.05 + closeness) * (1 + missRate) * novelty;
}

export function pickTargetFact(player, rng) {
  // 1 × 1 makes a dull board ("Equals 1"), so it is never the target.
  const tier = tierOf(player);
  const facts = allFacts().filter(([a, b]) => b > 1 && factInTier(tier, a, b));
  const weights = facts.map(([a, b]) => factWeight(player, a, b));
  return weightedPick(facts, weights, rng);
}

// --------------------------------------------------------------- boards ---

/** Factor pairs [a, b] (a <= b <= 12) whose product is n. */
export function factorPairs(n) {
  const pairs = [];
  for (let a = 1; a <= MAX_FACTOR; a++) {
    if (n % a === 0) {
      const b = n / a;
      if (b >= a && b <= MAX_FACTOR) pairs.push([a, b]);
    }
  }
  return pairs;
}

function orient([a, b], rng) {
  return rng() < 0.5 ? [a, b] : [b, a];
}

/**
 * Build a board.
 * Returns { mode, target, rule, cells } where each cell is
 *   { label, correct, fact: [a, b] }
 * and `fact` is the fact the cell tests (used for tracking).
 */
export function buildBoard(player, rng, forcedMode) {
  const [a, b] = pickTargetFact(player, rng);
  let mode = forcedMode ?? player.settings?.mode ?? 'mix';
  if (mode === 'mix') mode = rng() < 0.5 ? 'equals' : 'multiples';
  if (mode === 'multiples' && a === 1 && b === 1) mode = 'equals';
  return mode === 'equals'
    ? buildEqualsBoard(player, rng, a, b)
    : buildMultiplesBoard(player, rng, a, b);
}

const CELL_COUNT = GRID_COLS * GRID_ROWS;

function numCorrectCells(rng) {
  return 5 + Math.floor(rng() * 3); // 5..7
}

/** "Equals 24": cells show a × b, munch the ones that make the target. */
export function buildEqualsBoard(player, rng, a, b) {
  const target = a * b;
  const tier = tierOf(player);
  const pairs = factorPairs(target).filter(([x, y]) => factInTier(tier, x, y));
  const nCorrect = numCorrectCells(rng);
  const cells = [];
  for (let i = 0; i < nCorrect; i++) {
    const pair = i < pairs.length ? pairs[i] : pairs[Math.floor(rng() * pairs.length)];
    const [x, y] = orient(pair, rng);
    cells.push({ label: `${x} × ${y}`, correct: true, fact: [x, y] });
  }

  // Wrong answers: some tricky (close product / off by one), the rest easy.
  const others = allFacts().filter(
    ([x, y]) => x * y !== target && factTouchesTier(tier, x, y),
  );
  const tricky = (x, y) => {
    const near = Math.abs(x * y - target) <= Math.max(3, target * 0.2);
    const offByOne =
      (x === a || y === a || x === b || y === b) &&
      (Math.abs(x - a) <= 1 || Math.abs(y - b) <= 1 || Math.abs(x - b) <= 1 || Math.abs(y - a) <= 1);
    return near || offByOne;
  };
  const trickyPool = others.filter(([x, y]) => tricky(x, y));
  const easyPool = others.filter(([x, y]) => !tricky(x, y));
  const nWrong = CELL_COUNT - nCorrect;
  const nTricky = Math.round(nWrong * (0.15 + 0.75 * player.challenge));
  for (let i = 0; i < nWrong; i++) {
    const pool = i < nTricky && trickyPool.length ? trickyPool : easyPool;
    let pick;
    if (pool === easyPool) {
      // Easy wrong answers lean toward facts the player knows well.
      const w = pool.map(([x, y]) => sigmoid(player.skill + 1.5 - factDifficulty(player, x, y)) ** 3 + 0.02);
      pick = weightedPick(pool, w, rng);
    } else {
      // Tricky wrong answers lean toward facts the player is shaky on.
      const w = pool.map(([x, y]) => 1.1 - predictCorrect(player, x, y));
      pick = weightedPick(pool, w, rng);
    }
    const [x, y] = orient(pick, rng);
    cells.push({ label: `${x} × ${y}`, correct: false, fact: [x, y] });
  }
  return { mode: 'equals', target, rule: `Equals ${target}`, cells: shuffle(cells, rng) };
}

/** "Multiples of 7": cells show numbers, munch the ones in the 7 times table. */
export function buildMultiplesBoard(player, rng, a, b) {
  let n;
  if (a === 1) n = b;
  else if (b === 1) n = a;
  else n = rng() < 0.5 ? a : b;
  const firstK = n === a ? b : a;

  const nCorrect = numCorrectCells(rng);
  const ks = [firstK];
  const kOptions = [];
  for (let k = 1; k <= MAX_FACTOR; k++) kOptions.push(k);
  while (ks.length < nCorrect) {
    const unused = kOptions.filter((k) => !ks.includes(k));
    const pool = unused.length ? unused : kOptions;
    const w = pool.map((k) => factWeight(player, n, k));
    ks.push(weightedPick(pool, w, rng));
  }
  const cells = ks.map((k) => ({ label: String(n * k), correct: true, fact: [n, k] }));

  const max = n * MAX_FACTOR + 3;
  // Wrong answers are never divisible by n, even past n × 12, so "Multiples of 2"
  // never shows 36 as a wrong answer.
  const isMultiple = (x) => x % n === 0;
  const trickySet = new Set();
  for (let k = 1; k <= MAX_FACTOR; k++) {
    for (const d of [-2, -1, 1, 2]) trickySet.add(n * k + d);
    if (n > 2) trickySet.add((n - 1) * k);
    trickySet.add((n + 1) * k);
  }
  const trickyPool = [...trickySet].filter((x) => x > 0 && !isMultiple(x));
  const easyPool = [];
  for (let x = 1; x <= max; x++) if (!isMultiple(x) && !trickySet.has(x)) easyPool.push(x);

  const nWrong = CELL_COUNT - nCorrect;
  const nTricky = Math.round(nWrong * (0.15 + 0.75 * player.challenge));
  for (let i = 0; i < nWrong; i++) {
    const pool = i < nTricky || easyPool.length === 0 ? trickyPool : easyPool;
    const x = pool[Math.floor(rng() * pool.length)];
    const k = Math.max(1, Math.min(MAX_FACTOR, Math.round(x / n)));
    cells.push({ label: String(x), correct: false, fact: [n, k] });
  }
  return { mode: 'multiples', target: n, rule: `Multiples of ${n}`, cells: shuffle(cells, rng) };
}

/** Friendly explanation shown after a wrong munch. */
export function explainMistake(board, cell) {
  if (board.mode === 'equals') {
    const [x, y] = cell.fact;
    return `${x} × ${y} = ${x * y}, not ${board.target}.`;
  }
  const value = Number(cell.label);
  const n = board.target;
  const below = Math.floor(value / n);
  const parts = [];
  if (below >= 1) parts.push(`${n} × ${below} = ${n * below}`);
  if (below + 1 <= MAX_FACTOR) parts.push(`${n} × ${below + 1} = ${n * (below + 1)}`);
  return `${value} is not in the ${n} times table. ${parts.join(', ')}.`;
}

// ------------------------------------------------------ muncher color ---

export const DEFAULT_MUNCHER_COLOR = '#46c46a';

/** A valid #rrggbb color (lowercase), or the default green for anything else. */
export function normalizeMunchColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
    ? value.toLowerCase()
    : DEFAULT_MUNCHER_COLOR;
}

/** A darker shade of a #rrggbb color, used for the muncher's outline. */
export function darkenColor(hex, factor = 0.45) {
  const c = normalizeMunchColor(hex);
  let out = '#';
  for (let i = 1; i < 7; i += 2) {
    const v = Math.round(parseInt(c.slice(i, i + 2), 16) * factor);
    out += v.toString(16).padStart(2, '0');
  }
  return out;
}

// ---------------------------------------------------------- persistence ---

export function emptySave() {
  return { version: 1, current: null, players: {} };
}

/** Saves from before table groups existed: players who already played keep every table. */
function migratePlayers(data) {
  for (const p of Object.values(data.players)) {
    if (!p || typeof p !== 'object') continue;
    if (!Number.isInteger(p.tier)) {
      p.tier = (p.totalRight ?? 0) + (p.totalWrong ?? 0) > 0 ? MAX_TIER : 0;
    }
    if (!Array.isArray(p.tierRecent)) p.tierRecent = [];
  }
}

export function loadSave(storage) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptySave();
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !data.players) return emptySave();
    migratePlayers(data);
    return data;
  } catch {
    return emptySave();
  }
}

export function writeSave(storage, save) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Storage full or blocked (private mode). The game still works.
  }
}
