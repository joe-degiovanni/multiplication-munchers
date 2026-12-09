# CLAUDE.md: factory rules

This repo is a "dark software factory": humans write issues and specs, Claude
writes the code, CI decides whether it ships. Nobody needs to edit code by hand.

## Pipeline
1. A human opens an issue with the **factory** label (use the "Factory request"
   template) or mentions `@claude` on an issue or PR.
2. `.github/workflows/claude.yml` runs Claude Code on it.
3. Claude updates `specs/game.md` if behavior changes, then the code, then tests.
4. Claude opens a PR with the **factory** label (`gh pr create --label factory`)
   and turns on auto-merge (`gh pr merge --auto --squash`).
5. `.github/workflows/ci.yml` runs `npm test` and the site check.
6. GitHub squash-merges the PR once CI is green.
7. `.github/workflows/pages.yml` re-runs tests and deploys `src/` to GitHub Pages.

## Layout
- `src/index.html`, `src/css/style.css`: the page.
- `src/js/engine.js`: all game logic that can be tested (facts, difficulty,
  board building, saving). **No DOM access here.**
- `src/js/game.js`: DOM, input, rendering, game loop.
- `test/*.test.js`: `node --test` unit tests. Run with `npm test`.
- `scripts/check-site.mjs`: checks file references and element ids.
- `specs/game.md`: the behavior spec. Keep it in sync with the code.

## Rules for every change
- Read `specs/game.md` first. If the issue changes behavior, update the spec in the same PR.
- Keep it static: no build step, no npm dependencies, no external scripts or fonts.
- Put logic in `engine.js` and cover it with tests. Keep `game.js` thin.
- Never weaken the adaptive-difficulty test (target ~66% accuracy) to get green.
- Don't change the `localStorage` key or break existing saves. If the save shape
  changes, migrate old saves in `loadSave`.
- The players are 8 and 10 years old: friendly wording, big tap targets, no
  timers that punish slow readers, nothing scary.
- `npm test` and `node scripts/check-site.mjs` must pass before opening a PR.
- Open PRs against `main` with the `factory` label and a short summary that links the issue.

## Run locally
    npm test
    npx serve src     # or: python3 -m http.server -d src
