# Multiplication Munchers

A munching game for practicing multiplication facts up to 12 × 12. Plain HTML
and JavaScript, no build step, hosted on GitHub Pages.

- Munch every problem that **Equals 24**, or every number in **Multiples of 7**.
- Each player gets their own profile. Right and wrong answers are saved in the
  browser's local storage, per fact.
- Starts easy and gets harder. Boards are tuned so a player gets about **66%**
  of their munches right: hard enough to learn, easy enough to stay fun.
- A progress screen shows a colored 12 × 12 table and the facts to practice.

**Play:** https://mm.degiovanni.family/

## How this repo is built: a dark software factory

Changes come from issues, not hand edits. See [CLAUDE.md](CLAUDE.md) for the rules.

1. Open an issue with the **Factory request** template (it adds the `factory` label),
   or mention `@claude` on an issue or PR.
2. Claude Code (GitHub Action) reads [specs/game.md](specs/game.md), makes the change
   with tests, opens a PR labeled `factory`, and turns on auto-merge.
3. CI runs the tests. When green, the PR auto-merges.
4. Merges to `main` deploy to GitHub Pages.

### One-time setup
- **Pages:** Settings → Pages → Source: **GitHub Actions**, and Custom domain:
  **mm.degiovanni.family** (the same name as the `CNAME` file).
- **Claude:** install the [Claude GitHub App](https://github.com/apps/claude) on this repo and add
  an `ANTHROPIC_API_KEY` (or `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`) repository secret.
- **Auto-merge:** Settings → General → enable **Allow auto-merge**, then add a branch
  rule on `main` requiring the **CI / test** status check.
- **Label:** create a `factory` label (Issues → Labels).

## Develop
    npm test                         # engine + adaptive difficulty tests
    python3 -m http.server -d src    # then open http://localhost:8000
