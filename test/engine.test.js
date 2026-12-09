import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allFacts, factKey, factorPairs, baseDifficulty, newPlayer, recordResult,
  adjustChallenge, buildBoard, makeRng, sigmoid, loadSave, writeSave,
  emptySave, explainMistake, GRID_COLS, GRID_ROWS, MAX_FACTOR, recentAccuracy,
} from '../src/js/engine.js';

const CELLS = GRID_COLS * GRID_ROWS;

test('there are 78 unique facts up to 12 × 12', () => {
  assert.equal(allFacts().length, 78);
  assert.equal(factKey(7, 3), '3x7');
  assert.equal(factKey(3, 7), '3x7');
});

test('factor pairs stay within 12', () => {
  assert.deepEqual(factorPairs(24), [[2, 12], [3, 8], [4, 6]]);
  assert.deepEqual(factorPairs(49), [[7, 7]]);
  assert.deepEqual(factorPairs(13), []);
});

test('easy tables are easier than hard ones', () => {
  assert.ok(baseDifficulty(2, 3) < baseDifficulty(7, 8));
  assert.ok(baseDifficulty(1, 5) < baseDifficulty(6, 7));
  assert.ok(baseDifficulty(10, 4) < baseDifficulty(8, 4));
});

test('every board is full and every cell is labelled correctly', () => {
  const rng = makeRng(1);
  const player = newPlayer('t', 'middle');
  for (let i = 0; i < 400; i++) {
    player.challenge = rng();
    const board = buildBoard(player, rng);
    assert.equal(board.cells.length, CELLS);
    const nCorrect = board.cells.filter((c) => c.correct).length;
    assert.ok(nCorrect >= 5 && nCorrect <= 7, `correct cells: ${nCorrect}`);
    for (const cell of board.cells) {
      const [a, b] = cell.fact;
      assert.ok(a >= 1 && a <= MAX_FACTOR && b >= 1 && b <= MAX_FACTOR);
      if (board.mode === 'equals') {
        assert.equal(cell.correct, a * b === board.target, cell.label);
        assert.equal(cell.label, `${a} × ${b}`);
      } else {
        const v = Number(cell.label);
        assert.equal(cell.correct, v % board.target === 0, `${cell.label} for ${board.rule}`);
        if (cell.correct) assert.ok(v / board.target <= MAX_FACTOR);
        assert.ok(v > 0);
      }
    }
    assert.ok(explainMistake(board, board.cells[0]).length > 0);
  }
});

test('a beginner starts on easy facts', () => {
  const rng = makeRng(2);
  const player = newPlayer('kid', 'beginner');
  let total = 0;
  for (let i = 0; i < 200; i++) {
    const board = buildBoard(player, rng, 'equals');
    const [a, b] = board.cells.find((c) => c.correct).fact;
    total += baseDifficulty(a, b);
  }
  assert.ok(total / 200 < -0.8, `average difficulty ${total / 200}`);
});

test('recording results updates counts and recent window', () => {
  const p = newPlayer('x');
  recordResult(p, 3, 4, true);
  recordResult(p, 4, 3, false);
  assert.deepEqual(p.facts['3x4'].right, 1);
  assert.deepEqual(p.facts['3x4'].wrong, 1);
  assert.equal(recentAccuracy(p), 0.5);
  const before = p.skill;
  recordResult(p, 8, 7, true);
  assert.ok(p.skill > before);
});

// Simulated kid: knows a fact with probability sigmoid(ability - difficulty).
// Munches every right answer they know; for each right answer they don't know
// they guess some wrong cell; tricky wrong cells sometimes fool them too.
function simulate(ability, seed, levels = 120) {
  const rng = makeRng(seed);
  const player = newPlayer('sim', 'beginner');
  let right = 0;
  let wrong = 0;
  for (let level = 0; level < levels; level++) {
    const board = buildBoard(player, rng);
    let lr = 0;
    let lw = 0;
    for (const cell of board.cells) {
      const [a, b] = cell.fact;
      const knows = rng() < sigmoid(ability - baseDifficulty(a, b));
      if (cell.correct) {
        recordResult(player, a, b, true);
        lr++;
        if (!knows && rng() < 0.6) {
          // Unsure, so they also munch a wrong one by mistake.
          const decoy = board.cells.find((c) => !c.correct);
          recordResult(player, ...decoy.fact, false);
          lw++;
        }
      } else if (!knows && rng() < 0.12) {
        recordResult(player, a, b, false);
        lw++;
      }
    }
    adjustChallenge(player, lr, lw);
    if (level >= levels / 2) {
      right += lr;
      wrong += lw;
    }
  }
  return { acc: right / (right + wrong), player };
}

test('adaptive difficulty settles near 66% for players still learning', () => {
  for (const [ability, seed] of [[-1, 11], [0, 12], [0.5, 13]]) {
    const { acc } = simulate(ability, seed);
    assert.ok(acc > 0.56 && acc < 0.76, `ability ${ability}: accuracy ${acc.toFixed(2)}`);
  }
});

test('players who know every fact get the trickiest boards', () => {
  const { player } = simulate(4, 15);
  assert.ok(player.challenge > 0.9, `challenge ${player.challenge}`);
});

test('stronger players end up with a higher skill estimate', () => {
  const weak = simulate(-1, 21).player.skill;
  const strong = simulate(3, 21).player.skill;
  assert.ok(strong > weak, `weak ${weak} strong ${strong}`);
});

test('save round-trips through storage and survives junk', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(loadSave(storage), emptySave());
  const save = emptySave();
  save.players.Ava = newPlayer('Ava');
  save.current = 'Ava';
  writeSave(storage, save);
  assert.equal(loadSave(storage).players.Ava.name, 'Ava');
  mem.set('multiplication-munchers.v1', '{not json');
  assert.deepEqual(loadSave(storage), emptySave());
});
