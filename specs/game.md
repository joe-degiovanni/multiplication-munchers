# Game spec: Multiplication Munchers

This file is the source of truth for how the game behaves. Change the spec
first, then the code and tests. The factory (Claude) reads this before every task.

## Players
- Two kids (3rd and 5th grade) share one browser. Each player has their own
  profile, chosen on the start screen. New players pick a starting level:
  easy (beginner), medium, or hard.
- No accounts, no server. Everything is saved in `localStorage` under the key
  `multiplication-munchers.v1`.

## Content
- Facts are a × b with 1 ≤ a, b ≤ 12 (78 unique facts; 3 × 7 and 7 × 3 are the same fact).
- Two board types, mixed at random by default (a setting can lock one):
  - **Equals N**: cells show problems like `6 × 4`; munch the ones equal to N.
  - **Multiples of N**: cells show numbers; munch the ones in the N times table
    (N × 1 … N × 12). Wrong answers are never divisible by N.
- Board is 6 × 5. 5–7 cells are right answers, the rest are wrong answers.

## Play
- Arrow keys / WASD move, Space / Enter munch. On touch screens: a D-pad with a
  MUNCH button, and tapping a cell walks one step toward it (tap your own cell to munch).
- Right munch: +10 × level points, cell empties.
- Wrong munch: lose a heart and see the correct fact (e.g. "6 × 7 = 42, not 48").
- Every munch (right or wrong) animates the muncher: he lunges and his mouth
  chomps open and shut. A short synthesized sound plays too: happy "nom nom"
  chirp for a right munch, a soft gentle boop for a wrong one. Sounds are made
  with Web Audio (no audio files) and can be turned off with the **Sound
  effects** setting (`settings.sound`; missing in old saves means on). Animation
  is shortened for players who prefer reduced motion.
- 5 hearts, refilled every level. Out of hearts = game over, Play again restarts at level 1.
- Grumbles (monsters) wander the board from level 3 (2 of them from level 7) and
  cost a heart when they bump you. They can be turned off in settings.
- Clearing a level (every right answer munched) gives +50 × level.

## Tracking and difficulty
- Every munch is recorded per fact: right (munched a right answer) or wrong
  (munched a wrong answer). Equals boards record the fact shown; Multiples of N
  boards record N × k (for wrong answers, k is the nearest multiple).
- Each player has a **skill** rating and each fact has a personal **offset**,
  updated Elo-style after every munch. Facts start at a built-in difficulty
  (1s, 2s, 10s, 5s easy; 6s, 7s, 8s, 12s hard).
- Boards are built around a target fact picked by weighted random choice,
  favoring facts near the player's level, facts they miss, and facts they haven't seen.
- **Challenge** (0–1) controls how many wrong answers on the board are tricky
  (close products, off-by-one tables) and shifts the target difficulty. After
  each level it moves toward keeping accuracy at **66%**.
- Players start easy and move up as they get things right.

## Table groups (baseline first)
- Tables are introduced in groups: **2, 5, 10** (with 1s) first, then **3, 4**,
  then **6, 7, 8, 9**, then **11, 12**. A new player starts with the first group
  whatever starting level they pick.
- Locked tables never appear as a target or a right answer. "Multiples of N"
  boards only use unlocked N. Wrong answers on "Equals" boards may include a
  locked table only when the other factor is unlocked.
- The next group unlocks (checked after each level) when accuracy on the tables
  unlocked so far is **80% or higher** over at least 20 answers. The count starts
  fresh after each unlock, so each group must be learned before the next.
- While groups are still locked, challenge is capped at 0.4 so 80% is reachable.
- Saves from before groups existed: players with any history keep all tables;
  empty players start at the first group. Stored as `tier` (0–3) and `tierRecent`.

## Progress screen
- Totals, overall and recent accuracy, facts tried, facts mastered
  (≥ 3 right and ≥ 85% right), levels cleared, best score.
- 12 × 12 colored table of right/wrong per fact, and a "facts to practice" list.
- Settings: Grumbles on/off, sound effects on/off, muncher color, board type.
  The **Muncher color** picker (`settings.color`, a `#rrggbb` string; missing or
  invalid means the default green `#46c46a`) recolors the player's muncher on the
  board; the outline is a darker shade. A "Back to green" button resets it. Reset or remove the player (tap twice to confirm).

## Non-goals
- No build step, no frameworks, no dependencies. Plain HTML, CSS and ES modules
  served as static files from `src/`.
