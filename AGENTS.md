# Hangry (free-now)

Invite-only friends PWA. Product name Hangry; npm name `free-now`.

## Workflow

- Work on an `oc/<topic>` branch cut from current `origin/main`.
- Never push to `main`. Never merge. Leave the PR unmerged until the human says yes.

## Working principles

1. Goal first: every PR description starts with the goal in one sentence.
2. Smallest change that meets the goal. Remove dead weight before adding.
3. Bugs: write the failing test first, then fix.
4. Fix root causes: find the first place it went wrong instead of patching symptoms. After two fixes that share one premise, test the premise.
5. Prove it works against the real app (e2e, screenshots), not "it compiles". Test behavior, not implementation.
6. Before the PR: strip junk from the diff (needless comments, dead code, AI tone) and check the blast radius: what else could this break?
7. After the PR: watch it until merged. Keep CI green, fix failing CI, resolve conflicts, answer review comments.
8. PR text and reports: short, plain, no filler.

## CI

GitHub Actions runs checks and 8 UI shards on every PR and push to main. Merge a PR only when CI is green. The local `scripts/check.sh` stays the pre-PR check.

### Playwright quarantine

CI retries failures once and reports flaky tests in each job summary. The required UI shards exclude the entries in `test/ui/quarantine.json`; the non-blocking `ui-quarantine` job still runs them. Locally all tests run by default; set `QUARANTINE=skip` to exclude them or `QUARANTINE=only` to run only them. Fix quarantined tests and remove them from the list promptly, never leave them to rot. New specs never go straight into quarantine.

## Tests with every change

Every behavior change or bug fix adds or extends an `npm test` (`test/*.test.ts`) that fails without the change. Every visible UI change or new user flow adds a Playwright spec (`test/ui/*.spec.ts`) that clicks through it. Bug fixes get a regression test. Skip tests only for docs, copy, or config-only changes and say so in the PR.

## Gates

The full check runs all three from the repo root (the bot runs it; see below for what you run). It reports pass, fail, and skip counts. Expect 0 skipped.

- `npm run typecheck`
- `npm test` runs `node:test` via tsx on `test/**/*.test.ts`. It talks to a real Hangry server with in-memory SQLite (`withApp` in `test/http.ts`, or `openDb(":memory:")`).
- `npm run test:ui` runs `@playwright/test` (`playwright.config.ts`) with per-file parallelism: `fullyParallel: false`, `workers: 4`, `retries: 0` locally and `1` in CI. Each spec file gets its own app, in-memory db and Chrome from `useHangry`, so files run side by side. Tests inside one file share that db and server, so they stay serial; do not turn on `fullyParallel` or raise `workers` as a casual tweak (more load on the box makes timing-sensitive specs flaky). `useHangry` in `test/ui/harness.ts` registers `test.beforeAll` / `test.afterAll`, starts the real app on `127.0.0.1` with a random port and an in-memory db, then launches headless system Chrome through `playwright-core` (Chrome channel, else `/usr/bin/google-chrome`; no downloaded browser). Specs seed fake users through the real API, log in, and drive the UI at `SIZES` 320x568, 360x640 and 412x915, plus 1280x800 when the desktop layout matters.

Full `scripts/check.sh` takes about 17 minutes with 4 workers, mostly `test:ui`.

- Build unit-test inputs in the shape the server really sends: copy them from an API response or the e2e seed, not hand-made objects. Private event objects include the host in `invitees` with no entry in `joined` (the host cannot reply to their own event); a fixture that leaves the host out can pass while the feature never fires. For logic that changes what users see, add at least one UI spec that drives it through the real app.
- If you change existing markup or CSS (move or rename a class or id, add a wrapper, change a size), first use the grep tool on `test/` for each old selector, class and size, and run every spec file that matches. Those specs are the only ui tests you run, so they are the only place a broken selector shows up before the bot's full check.
- Do not run `scripts/check.sh` or the full `npm run test:ui`: the dispatching bot runs the full check after your session, once, on the shared lock. Your verification is: `npm run build`, then `npm run typecheck && npm test` (fix every failure), then each spec file you added or changed and each spec that covers a file you changed, one file at a time (`npx playwright test test/ui/<name>.spec.ts > /tmp/opencode/ui-<name>-$(basename "$PWD").out 2>&1; echo exit=$?; tail -n 5 /tmp/opencode/ui-<name>-$(basename "$PWD").out`), in the foreground. In your report, quote each spec's Playwright summary line (`N passed`, `N failed`, `N flaky`), not only its exit code. Cap: at most 10 distinct spec files per session and at most 4 per bash call. Pick the specs you added or changed first, then the ones that exercise the screen you changed. When a grep for old text or helpers matches more files than that, update every matching spec, run the 10 most direct ones, and list the rest under "not run" in your report: the full check runs them. Keep the worktree name in every scratch output file (`/tmp/opencode/<what>-$(basename "$PWD").out`, never a bare `check.out`, `unit.out` or `build.out`): several worktrees and bots run at once and a shared name gets overwritten.
- Run those once after your last edit. If a spec fails, fix the cause and rerun only that file until it passes. If a spec run hits load timeouts (`page.goto` or `beforeAll` timeouts across many tests), the box is overloaded: stop rerunning it and report it as not verified, with the timeout count.
- In your final report, list exactly what ran after your last edit (build, typecheck, unit counts, each spec file and its result) and say "full check not run (left to the bot)". Never report a spec as passing that you didn't run after your last edit.

## Tools

- Search code and logs with the grep tool, find files with the glob tool, and view files with the read tool (use offset/limit for long logs). Do not use `rg`, `grep`, `cat`, `sed -n`, `head`, `tail` or `ls -R` in bash to read or search files. Trimming a command's own output (`npm run typecheck 2>&1 | tail -80`) is fine.
- Bash is for running commands (`npm run typecheck`, `npm`, `npx tsx --test`, git). Keep grep tool searches to `src/` or `test/` paths; searching `dist/` or log files can fail on minified lines over 64 KB.
- Create new files with the write tool. Never `cat > file`, heredocs or `echo >` into repo files, also not behind `cd ... &&`.

## UI specs and screenshots

Every UI change needs a `test/ui/*.spec.ts` that asserts visible behavior and writes screenshots to gitignored `test/ui/screenshots/<feature>/`. Use fake data only: no real names, tokens, recovery codes, or production data. Mask secrets in shots (the calendar specs mask the feed URL). Read the PNGs before claiming the UI is done.

The mascot's mood depends on the local hour: `moodReason` in `public/js/home/mascot-mood.js` returns "late" (sleepy) from 23:00 to 06:00, which changes the face, bubble copy and taco art. Any spec that asserts or screenshots mascot mood, faces, bubble copy or taco joy art must pin a daytime clock before `page.goto`: `await page.clock.install({ time: new Date(DAYTIME) })` with a fixed afternoon `DAYTIME` (see `mascot-faces.spec.ts`, `mascot-flair.spec.ts`). Without it the spec passes by day and fails at night. To test the late mood, pin a late clock instead; no faketime needed.

When you remove or rename a button, label, heading or other visible text, use the grep tool on `test/` for the old text and role name, and update or delete every spec that still uses it in the same change (a spec still clicking a removed "Plan for another day" button stays red until someone else finds it). When you change the height or layout of a sheet or its header (new tabs, taller head, moved footer), also run `keyboard.spec.ts`, `free-sheet.spec.ts`, `map-edit-sheet.spec.ts` and `ios-safari.spec.ts` in your touched-spec run: they check the small sizes and keyboard-open layout, and a taller head breaks them without matching any changed selector.

The install dialog opens on every app open while not installed, so it would block clicks in other specs. `test/ui/harness.ts` sets `localStorage.fn_no_install_modal = "1"` in every context made from its browsers (`launchBrowser` / `launchChrome`).
A spec about install UI removes that flag in its own `addInitScript` (see `pwa-install.spec.ts`).

## Push

`useHangry` defaults to `createNoopPushSender()`. `withApp` records into a stub. Real push delivery is only verified on production, never from these runs.

## Version and What's New

For user-facing changes:

- Bump `export const APP_VERSION` in `public/js/app.js` to the next `hangry-vN` label. It is the only build label, and feedback sends it. There is no `CACHE` constant and no hand-maintained `SHELL` list: the service worker source is `sw/sw.js`, and Vite (`vite.config.ts`, vite-plugin-pwa `injectManifest`) builds it into `dist/client/sw.js` with a Workbox precache of the app shell, bundled JS and CSS, `/whats-new.json`, icons, manifest and vendor files. A new build gets new precache revisions, and on activate the worker deletes old `hangry-vN` caches.
- Before picking the next `hangry-vN`, check open PRs for versions they already claim: `for n in $(gh pr list --state open --json number -q '.[].number'); do gh pr diff $n | grep -E '^\+.*APP_VERSION'; done`. Use the next number above the highest on main or any open PR. Never reuse a version an open PR has taken.
- Add a newest-first entry to `public/whats-new.json`: `id` matching `^[a-z0-9-]{1,64}$` (usually `YYYY-MM-DD-short-slug`), `date` as `YYYY-MM-DD`, `title` of at most 60 characters, and 2 to 4 bullets of at most 140 characters each. No em dashes. Add or update a test in `test/whats-new.test.ts` for the new entry, and keep older entries. In that test, look an entry up by id (`const byId = (id: string) => RAW.find((e) => e.id === id)!`) and check order with `RAW.findIndex`, never a fixed `RAW[n]`: a new entry must not shift the other tests, and needs no index-shift script. Don't pin an entry to a literal position (`findIndex(...) === 0`, `=== 1`); express order relative to a neighbouring entry's id (`findIndex(a) === findIndex(b) + 1` or `findIndex(a) < findIndex(b)`). Only the newest entry's own test may assert `=== 0`. When a new entry pushes an older entry down, don't bump that older test's literal position: rewrite its order check to compare against a neighbouring entry's id. `test/whats-new.test.ts` also checks `APP_VERSION` and that the built worker precaches `/whats-new.json`. The version label is also hard-coded in three tests, and every bump updates all of them with `app.js`: `test/whats-new.test.ts` (the build-label test), `test/sw.test.ts` (the `APP_VERSION` assert) and `test/ui/app-update.spec.ts` (both `hangry-vN` strings in the bundle check and the `replaceAll`). After the bump, search `public` and `test` for `hangry-v<old>` with the grep tool (the bash `grep -rn` form is denied by the global opencode config). It must find nothing except the lower `hangry-v<N-1>-` string in that `replaceAll`.
- `npm run build` runs `tsc` (server, `dist/`) then `vite build` (client, `dist/client/`). The server serves `dist/client` when it exists and raw `public/` otherwise. Tests that read the built worker or bundle need the build first. `scripts/check.sh` runs `npm ci`, typecheck, build, `npm test` and `npm run test:ui` in that order, so a partial test run after a source change needs `npm run build` first.

Docs-only or test-only changes do not bump the version or add a What's New entry. Internal folder moves that change public URLs bump `APP_VERSION` but do not add a What's New entry.

## Style

- Never use em dashes in code comments, copy, commits, or PR text.
- Mobile first. Match existing styles. Prefer fixing within existing sheets and components over new chrome.
- No secrets, tokens, or recovery codes in output, screenshots, commits, or PR text.

## Code rules

- Keep functions short. Split anything that grows past roughly 40-50 lines. `render()`, `view()`, `welcome()`, `boot()`, and `refresh()` are already too long; do not grow them.
- Give key functions a one-line comment saying what they do, especially `render`, `view`, `shell`, `el`, and similar helpers.
- Domain folders in `public/js`, not one flat level: `accounts`, `circles`, `free-now` / plans / events, `chat`, `map-places`, `calendar`, `money`, `notifications`, `buzzer`, `app-meta` (install guide, What's New, feedback, admin API, welcome and privacy). New files go in their domain folder. Moving existing files is a separate refactor PR.
- UI copy (user-facing strings, such as the friendly messages in `session.js`) lives outside logic files, in a copy or strings module per domain.
- Keep logic and UI separate. Pure logic modules (state, rules, calculations) do not touch the DOM. UI modules render and call logic. `bills.js` mixing both is the counter-example.
- No unused folders or dead files. `docs/` is currently unused.
- Before finishing, grep for each function, constant and copy key you added. If nothing outside its definition uses it, delete it.

## Production

Never touch production, Railway, env vars, or real data. Do not hit the live app from agent runs.
