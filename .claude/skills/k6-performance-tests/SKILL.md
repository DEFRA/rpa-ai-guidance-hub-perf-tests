---
name: k6-performance-tests
description: Standards for writing, changing or reviewing k6 performance tests for the RPA Guidance Hub (UI, API or search) in plain JavaScript, run on CDP perf-test. Use whenever creating, editing or reviewing a k6 script, scenario, load profile, threshold or handleSummary in this repo.
---

# k6 performance test skill (draft)

This skill tells agents how to write performance tests for the RPA Guidance Hub using k6, in plain JavaScript. The tests run on CDP perf-test. Follow these standards every time, and don't take shortcuts.

## When to use this skill

Use it whenever you create, change or review a k6 test for the Hub, for the UI, API or search service.

## Language and tooling

- Write plain JavaScript (ES modules). Don't use TypeScript, bundlers or Node-only packages, because k6 isn't Node.
- Import only k6 built-in modules (`k6`, `k6/http`, `k6/metrics`, `k6/data`, `k6/execution`, `k6/encoding`, `k6/html`) and vetted third-party modules that the Dockerfile downloads into `/opt/perftest/vendor/`. **Never import from a URL**: CDP's outbound proxy blocks `jslib.k6.io` and `raw.githubusercontent.com` while a test runs. The image is built outside CDP, so add a module with an `ADD --checksum=sha256:... <url> ./vendor/<name>-<version>.js` line in the Dockerfile, pinned to one exact release, with its licence noted. Import it from `tests/` with a relative path such as `../../vendor/k6-summary-0.0.2.js`. Don't commit third-party code to the repo, and don't use npm for it: these modules aren't published to npm, and k6 can't resolve package names.
- Don't add npm dependencies.
- Pin the k6 version in the Docker image by tag and digest. Don't use `latest`. Stay on k6 v1 until `k6-summary` is confirmed to work with k6 v2's new summary format.

## Repository structure

```
tests/
  scenarios/        one file per user journey, for example search-guides.js
  lib/              shared helpers: config, auth, checks, data
  data/             test data (CSV/JSON), made-up or approved only
  profiles/         load profiles
main.js             entry point that composes scenarios and profiles
```

- Keep each journey in its own module that exports a function. `main.js` wires journeys to scenarios.
- Put shared logic in `lib/`. Never copy and paste request code between scenarios.

## Configuration

- Read every environment-specific value from `__ENV`: the base URL, the profile, credentials and the run duration.
- Fail fast at init if a required variable is missing, with a clear error message.
- Never hard-code URLs, tokens, passwords or user IDs.
- Choose the load profile with one variable, for example `PROFILE=load`, and give it a safe default of `smoke`.

## Test structure

- Use `options.scenarios`, not top-level `vus` and `duration`.
- Prefer arrival-rate executors (`constant-arrival-rate`, `ramping-arrival-rate`) for throughput targets. Use VU-based executors only when you're modelling concurrent users on purpose.
- Do one-off work in `setup()`, such as getting a token or seeding data. Clean up in `teardown()`.
- Load large test data once with `SharedArray`.
- Use `group()` for steps in a journey, so results read like the journey.
- Add realistic think time with `sleep()` and some randomness in journeys that model a user, between steps and never at the end of an iteration. Don't add think time to tests that measure one endpoint's throughput.

## Checks and thresholds

- Every request needs at least one `check()`: the status code, and a meaningful part of the body where that matters. For example, check that search returns results.
- Checks don't fail a run on their own, so always pair them with thresholds.

### Writing good checks

These rules adapt the naming and assertion sections (2.1 and 2.3) of the `aice-javascript:javascript-testing-standards` skill. Load that skill for its full reasoning and examples. Only those two sections apply: its folder structure, Vitest, mocking and `describe` rules don't apply to k6 scripts.

- **Name checks after the behaviour they observe.** Write each name as a present-tense sentence, because it is the failure message someone reads in the summary. Write `'search returns at least one guide'`, not `'ok'`, `'check 1'` or `'should work'`. Name groups the same way, after the user action, for example `group('Search for a guide', ...)`.
- **Don't overpromise.** A name must not claim more than the check asserts. `'guide page shows the guide title'` must actually compare the title, not just check for a 200.
- **Checks must be able to fail.** Assert on something only a correct response contains. `r.body.includes('guide')` passes on an error page that mentions "guide". Prefer `r.json('results.length') > 0`, or the specific heading or ID you requested.
- **Check relationships, not just presence.** Where a response should echo the input, compare the two: the guide you asked for has the ID you sent, and search results match the term you used.
- **Never assert on a value the script set up itself.** For example, a check that a request header equals the value you put in it tests the script, not the service.
- **A status check alone isn't enough when the body matters.** A 200 that carries an error page or an empty result set is a failure for the journey.

```javascript
check(res, {
  'search returns 200': (r) => r.status === 200,
  'search returns at least one guide': (r) => r.json('results.length') > 0,
  'every result matches the search term': (r) =>
    r.json('results').every((g) => g.title.toLowerCase().includes(term)),
})
```

Only add a check like the last one if the search behaves that way. Base checks on the service's real contract, not on guesses.
- Every test must define thresholds. A test without them isn't finished. As a minimum:
  - `http_req_failed: ['rate<0.01']`
  - `http_req_duration: ['p(95)<TARGET']`, using the target from the performance test plan
  - Per request type, the targets from the performance test plan, using a `type` tag
  - `checks: ['rate>0.99']`
- Tag requests (`tags: { name: 'search_guides' }`) and set thresholds for each endpoint, so one slow endpoint can't hide inside an average.
- Group dynamic URLs under one name tag so metrics don't split per ID.
- Use `abortOnFail` on critical thresholds for stress and soak runs.

## Load profiles

Profiles live in `tests/profiles/index.js`. `smoke` proves the scripts and reporting work (1 VU, one pass, 1–2 minutes). The others are named for their scenario, with the level added where a scenario runs at more than one (`spike_launch`), because the CDP Portal passes only `PROFILE`. Name them in lower case with underscores; `PROFILE` is read in any case. Uploads run only in the `upload` profile. Keep each run under an hour.

- Always run smoke before any bigger profile.
- Take target numbers, shapes and levels from the performance test plan. Don't invent them. If a target is missing, stop and ask.
- Keep every figure a named setting (levels, journey weights, think times), so it can be changed without touching journey code.

## Authentication

The suite signs in with `GET /login`. On the dev stack that is the UI's local mock (`AUTH_PROVIDER=local`). On CDP (`dev`, `test` and `perf-test`) the UI uses Entra, and `/login` signs in its perf test user when the request carries `PERF_TEST_SIGN_IN_SECRET` in the `x-perf-test-sign-in-secret` header and the UI has `PERF_TEST_SIGN_IN_ENABLED=true` and the same secret (see the README's Sign-in section). The UI uses a session cookie, not tokens from the client.

- Never log `PERF_TEST_SIGN_IN_SECRET` or the sign-in request's headers.
- Never script the interactive Entra sign-in page in k6.
- **One `GET /login` per virtual user.** With redirects turned off it returns a 302 to `/hub` and sets the `userSessionCookie` cookie. k6 keeps a cookie jar per virtual user, so the session then rides on every request. Set `noCookiesReset: true` in the options: by default k6 empties the jar at the start of every iteration, which would end the session after one iteration.
- **Arrival scenarios that model a caseworker starting their day** sign in on every iteration: clear the jar first (`http.cookieJar().clear(url)`), so each iteration creates a real new session.
- **Check a sign-in by the redirect, the `userSessionCookie` cookie and the `/hub` heading**, not by status alone. Against an Entra UI a missing or wrong secret is also a 302, to Entra instead of `/hub`.
- **Sign in again on a redirect to `/`.** Get signed-in pages with redirects off; if one redirects to `/`, the session has gone, so sign in and retry once. Count these (`sign_in_again`).
- **Post the UI's forms with `postPage`** (`tests/lib/session.js`), which adds the CSRF token. The UI answers 403 without it.
- **Never share a session through `setup()`.** One cookie shared by every virtual user means one session and one Redis key, which is unrealistic. `setup()` may sign in for its own work (finding guides, pinning), under `setup_` name tags, and must return no cookie.
- The mock is **one user**: on CDP the perf test user, with every Hub role (`Hub.Viewer`, `Hub.Editor`, `Hub.Admin`); locally the dev user, with the roles in the UI's `DEV_USER_ROLES`. Every virtual user shares that user's records, so don't write per-user state (pins, preferences) during a load.
- Never log cookies or secrets.

## Test data

- Use made-up data or approved guidance documents only. Never use personal data.
- Parameterise inputs, such as search terms and guide IDs, so caches don't flatter the results.
- Tests that create data must clean it up, or use clearly marked test records.

## Code standards

Follow the AICE JavaScript style guide. Load the `aice-javascript:javascript-style-guide` skill before writing or reviewing any test code. It covers ES modules, named exports at the bottom of the file, import order, kebab-case file names, 2-space indentation, no semicolons, an 80-character line limit, `const`/`let` (never `var`) and pragmatic JSDoc.

k6 isn't Node, so these exceptions apply:

- **Default export:** k6 runs `export default function` when a scenario has no `exec`. Avoid needing it: give every scenario an `exec` that points at a named export. Then the style guide's ban on default exports holds.
- **k6 lifecycle exports:** `options`, `setup`, `teardown`, `handleSummary` and the scenario functions must be named exports from `main.js`. The style guide's `export { ... }` block at the bottom of the file works for them.
- **Imports:** "external libraries" means `k6/*` built-ins and the modules the Dockerfile downloads into `vendor/`. k6 test code has no npm runtime dependencies.
- **Namespace imports:** import our own modules whole (`import * as settings from '../lib/settings.js'`, then `settings.LAUNCH_USERS`), named after the file in camelCase. Use a named import only for a module with a single export, for k6's and vendored modules, and for the journeys `main.js` re-exports to k6. Don't name a local variable after a namespace. This is our choice: the AICE style guide has no rule on it.
- **npm:** `package.json` and `.npmrc` (`save-exact=true`, `ignore-scripts=true`, `min-release-age=7`) are only for dev tooling, such as ESLint and neostandard, with exact versions pinned. The k6 scripts must never import from `node_modules`.
- **Testing:** the style guide's Vitest rules apply only if you write unit tests for pure helpers in `lib/`. The k6 scripts themselves are checked by a smoke run.

On top of the style guide:

- Use clear names: `searchGuides()`, not `test1()`.
- Don't clump code together. Leave a blank line between logical groups: setup, the call, the checks, the return. This applies to shell scripts and the Dockerfile too.
- Each scenario file starts with a short comment saying what journey it models and why.
- No `console.log` in load runs except behind a `DEBUG` flag.
- No commented-out code, and no magic numbers. Put them in named constants or config.
- Lint and format with ESLint using neostandard, as the style guide requires, with k6 globals (`__ENV`, `__VU`, `__ITER`, `open`) declared. Don't add Prettier alongside it.

## Results and reporting

- Every run writes these files to one results directory: `index.html`, `summary.json`, `junit.xml`, `run-info.json` and `logs/k6.log`, plus `dashboard.html` on longer runs. `index.html` must sit at the root, because that's the page the CDP Portal shows.
- `handleSummary` is built by `buildHandleSummary()` in `tests/lib/summary.js` and exported from `main.js`. Don't write a separate `handleSummary` in a scenario.
- The report's "What was tested" table lists every threshold in plain English. When you add a threshold on a new request name, tag value or metric, add its label to `tests/lib/threshold-results.js`. Keep targets out of group and check names.
- Don't make k6's web dashboard export the `index.html`. It skips its report on short runs, which would leave smoke runs with no report.
- A run passes only if every threshold passes. The exit code must reflect that, and `entrypoint.sh` passes k6's exit code through.
- `run-info.json` records the run ID, environment, profile, k6 version and start time. The commit SHA isn't recorded yet.

## Running on CDP

Test any change to the runner with `uv run task perf` in rpa-ai-guidance-hub-dev.

- **Image:** based on `grafana/k6`, pinned by tag and digest, with `aws-cli`, `curl`, `tzdata` (for `TZ=Europe/London`) and `tini` added. These match what the CDP perf-test image (`defradigital/cdp-perf-test-docker`, which is `alpine/jmeter` underneath) adds, without JMeter and Java 8, which a k6 suite never uses. The image runs as root because the dev stack bind-mounts its reports folder.
- **Stopping a run:** `tini` passes SIGTERM to `entrypoint.sh`, which forwards it to k6 alone. k6 stops gracefully, writes its report and exits with 105, and the script still publishes the results. Don't run k6 in a plain pipeline, and don't add `-g` to `tini`: either one loses the report when CDP stops a run.
- **Inputs from CDP:** `ENVIRONMENT` (required), `PROFILE` (the profile chosen in the Portal), `RESULTS_OUTPUT_S3_PATH` and `HTTP_PROXY`. The dev orchestrator passes `PERF_PROFILE` instead, and it takes precedence over `PROFILE`.
- **Service URLs:** each defaults to `https://<service>.${ENVIRONMENT}.cdp-int.defra.cloud`. `UI_BASE_URL`, `API_BASE_URL` and `SEARCH_BASE_URL` override them. The suite runs either on CDP or locally (the dev stack or `compose.yml`), never from a laptop against CDP. Always get URLs from `baseUrl()` in `tests/lib/config.js`.
- **Publishing:** `entrypoint.sh` copies the results directory to `RESULTS_OUTPUT_S3_PATH` with `aws s3 cp --recursive` (using `S3_ENDPOINT`). If the path is empty, publishing is skipped rather than failing the run. A missing `index.html` or a failed upload fails the run.
- **Long runs:** the runner doesn't block long profiles such as soak or stress. Confirm the load allowed on perf-test before a large run.
- **New profiles:** add them to `tests/profiles/index.js`. A profile without journeys yet fails at init with a message saying so.

## Review checklist for agents

Before you say a test is done, confirm all of these:

- It's plain JavaScript, with k6 built-in imports and Dockerfile-pinned modules only, and no URL imports.
- It follows the AICE JavaScript style guide (with the k6 exceptions above) and passes neostandard lint.
- All config comes from `__ENV`, and nothing secret is hard-coded.
- It uses scenarios, with the right executor.
- Every request has checks and a name tag.
- Check and group names describe observable behaviour, and every check can fail. See "Writing good checks".
- Thresholds are defined, both global and per request type, using the performance test plan's targets.
- A smoke run passes locally.
- Test data is safe, and anything the test creates is cleaned up.
- The summary output works with the CDP setup.

## References

Grafana's k6 docs are the source of truth. Where this skill and the docs disagree, follow the docs and flag the difference.

Load the reference file for the area you're working in. Each one summarises the docs (read and link-checked on 2026-11-28) and links to the source pages:

| Reference | Covers |
| --- | --- |
| [references/lifecycle-and-scenarios.md](references/lifecycle-and-scenarios.md) | init, setup, VU code and teardown rules; scenario options; every executor's options; open vs closed models; sizing `preAllocatedVUs`; `dropped_iterations` |
| [references/checks-thresholds-metrics.md](references/checks-thresholds-metrics.md) | Check semantics; threshold syntax for each metric type; per-tag and per-group thresholds; `abortOnFail`; exit codes; tags; URL grouping; when to use groups; built-in and custom metrics |
| [references/config-modules-data.md](references/config-modules-data.md) | `__ENV`, `-e` vs `K6_*`; options precedence; key options; module types and what k6 can't run; built-in module list; jslib; SharedArray; choosing data per VU or iteration |
| [references/test-types-and-results.md](references/test-types-and-results.md) | Smoke, average-load, stress, soak, spike and breakpoint shapes; API load-testing advice; CI gating; `handleSummary` and `textSummary`; summary modes; real-time outputs; running large tests |
| [references/docs-vs-skill.md](references/docs-vs-skill.md) | Where this skill differs from the docs, and open decisions |
