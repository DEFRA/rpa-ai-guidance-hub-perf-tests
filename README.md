# rpa-ai-guidance-hub-perf-tests

k6 performance tests for the RPA AI Guidance Hub (UI, API and search), run on the CDP Platform.

Standards for writing the tests are in the Claude Code skill at [.claude/skills/k6-performance-tests](.claude/skills/k6-performance-tests/SKILL.md).

- [How a run works](#how-a-run-works)
- [Journeys](#journeys)
- [Profiles](#profiles)
- [How the rates are worked out](#how-the-rates-are-worked-out)
- [Thresholds](#thresholds)
- [Data each journey needs](#data-each-journey-needs)
- [Sign-in](#sign-in)
- [Limits of the single mock user](#limits-of-the-single-mock-user)
- [Configuration](#configuration)
- [Layout](#layout)
- [Running](#running)
- [Licence](#licence)

## How a run works

1. The CDP Portal starts the image as an ECS task, passing `ENVIRONMENT`, `PROFILE` and `RESULTS_OUTPUT_S3_PATH`.
2. `entrypoint.sh` runs `k6 run main.js` with the chosen profile.
3. `handleSummary` writes the report to the results directory:

   | File | What it is |
   | --- | --- |
   | `index.html` | HTML report ([k6-reporter](https://github.com/benc-uk/k6-reporter)), with a "What was tested" table listing every threshold's target, actual figure and result, the run's details, its planned and completed load, and a "Guides by size" table. It links to `dashboard.html` when there is one. The CDP Portal shows this page from the root of the published results |
   | `summary.json` | k6's full end-of-test summary data |
   | `junit.xml` | One test case per threshold, named as in that table |
   | `run-info.json` | Run ID, environment, profile, k6 version and start time |
   | `logs/k6.log` | The full k6 console output |
   | `dashboard.html` | k6 web dashboard report with time-series charts. Skipped on short runs such as smoke |

4. `entrypoint.sh` copies the results directory to `RESULTS_OUTPUT_S3_PATH` with `aws s3 cp --recursive` (using `S3_ENDPOINT`). If the path is empty, publishing is skipped.
5. The container exits with k6's exit code, so a failed threshold fails the run in the Portal. A missing `index.html` or a failed upload also fails the run.

If the run is stopped (for example from the Portal), k6 finishes gracefully, writes the report and exits with code 105, and the results are still published.

The image is built on `grafana/k6` with the same additions as the CDP perf-test image (`curl`, `aws-cli` and `TZ=Europe/London`), plus `tini`. It doesn't use `defradigital/cdp-perf-test-docker` itself, because that is `alpine/jmeter` underneath, and a k6 suite doesn't need JMeter or Java 8.

## Journeys

Every request goes to the UI, except the upload journey's one browser POST to cdp-uploader. Nothing calls the API or search directly. Each journey is a module in `tests/scenarios/`.

| Journey | One iteration | Sign-in |
| --- | --- | --- |
| `morning-arrival` | A caseworker starting their day: sign in, `/hub`, the Pinned page, then open 3 guides, the next in turn | Every iteration, with an emptied cookie jar |
| `switcher` | One guide switch: 1–2 searches (sometimes the second one inside a guide), then open a result from the last results page (the next guide in turn, if it is listed), with `?q=` and sometimes `&section=`. Now and then the Recently opened page first. In smoke it follows a fixed plan instead (see Profiles) | Once per virtual user |
| `single-guide` | `/hub`, then open one guide and stay (an open guide makes no requests) | Once per virtual user |
| `upload-guide` | An editor uploads `tests/data/mock-guide.docx`, answers the details and converts it, then waits for search to show the new version | Once per virtual user |

- Virtual users keep their cookie jar between iterations (`noCookiesReset: true`; k6 empties it each iteration by default). Any page that redirects to `/` makes the virtual user sign in again (counted in `sign_in_again`; setup's own are tagged `phase:setup`). Smoke requires none in its journeys; under load, a count above 0 means the UI lost sessions.
- **Opening a guide** fetches the page, then **all** of its images in parallel, every time: a cold-cache worst case. Static files (CSS, app JS, logo, guide JS bundles) are fetched once per virtual user.
- **Guides are found at run time.** `setup()` signs in, clears any hub filter with the page's own link, checks the "N guides" heading matches the links, and opens each guide for its section headings. Guides titled `PERF TEST…` are left out. No guide titles are committed.
- **Guides are measured and mixed by size.** `setup()` adds up each guide's page and images (image sizes come from `HEAD` requests, so nothing is downloaded) and splits the guides into small, medium and large thirds. The sizes are relative to the guides found, not fixed limits. The report's "Guides by size" table shows how often each size was opened.
- **Virtual users open different guides.** Each iteration takes the next guides in turn, small, medium then large, and every guide is used before any repeats (`guidesForTurn`). `morning-arrival` takes 3 a time. It opens those rather than the pinned guides, because every virtual user shares one user's pins. `switcher` takes one: it searches for that guide's own words and opens it if the results list it. Otherwise, such as after a search for a common word, it opens another result, so its spread is close to even but not exact.
- **Search terms** are the titles and headings of guides search can find, as phrases, single words from those headings, and `tests/data/search-terms.json` (generic and no-result terms). They give search a realistic mix of costs.
- **Index coverage** is checked once in `setup()`: it searches for each guide's title and logs any it can't find. Fewer than `MIN_SEARCHABLE_SHARE` found (all of them by default) fails the run before the load starts: an empty or partial index would leave out result pages, searches in a guide and opening guides from results.
- **Search checks tell a working search from an empty one.** Every search must show search results (not the guide list the UI falls back to when search fails) with a count. A title must list its own guide; a heading or word from a searchable guide must find at least one guide; a no-result term must say no guides have it; a search inside a guide must find matches and link only to that guide. Generic terms may find anything. Ranking and relevance are for the journey tests.
- **Pins:** `setup()` pins 3 guides of different sizes and checks `/hub/pinned` lists them; `teardown()` unpins only what the run pinned. Nothing is pinned during the load.
- **Uploads go live at once and can't be deleted**, so each upload adds a version to one dedicated guide, `PERF TEST k6 upload guide`, found with the new-or-update page's own title search. It is created only if it doesn't exist. Each version's title carries a unique token; the journey searches for the guide's title until the result shows that token. Form values (schemes, systems, audiences) are read from the forms, never hard-coded.

## Profiles

Set with `PROFILE` (or `PERF_PROFILE` on the dev stack), in upper or lower case. Shapes come from the plan's load profiles table; durations are shortened to keep runs short (the plan holds a spike 30 min and soaks for 1–2 h).

| `PROFILE` | What it does | Length | Docs test type |
| --- | --- | --- | --- |
| `smoke` | One pass through each reader journey, and two guide switches, on one virtual user. The switches follow a fixed plan: Recently opened, a heading search, a search in a guide and a section opened; then a no-result search, a title search and a guide opened. Thresholds require a request on each of those paths | under 1 min | Smoke |
| `spike_launch` | morning-arrival ramps over 2 min to the morning window's rate and guide switching to the day's rate; both hold for 10 min, then ramp down over 2 min. Peaks at launch's 100 users | 14 min | Average-load (it has a plateau) |
| `soak_launch` | A working day's traffic shape at launch, in a shortened window: switching by 50 active users (half of 100), a light trickle of later sign-ins, and the lunchtime bump of 1.5× on both. Critical thresholds abort the run | 30 min (`SOAK_DURATION_S`) | Soak |
| `uat` | The `soak_launch` day at UAT's size: 20 testers, all active, with the same later sign-ins and lunchtime bump | 30 min (`SOAK_DURATION_S`) | Soak |
| `upload` | One upload on one virtual user, from the form until search shows the new version. `UPLOAD_COUNT` runs more, one after another. No readers, so setup doesn't find or pin guides | a few minutes, 13 at most for each upload | None: it measures one journey |

The soaks squeeze a working day's shape into 30 minutes by default. That doesn't compress session expiry or slow build-ups of memory, connections or queues, so a pass isn't evidence of endurance across a real working day. Set `SOAK_DURATION_S` (up to 7,200, the plan's 2 h) for a longer run: the ramps stay the same and the morning, lunch and afternoon holds stretch.

Always run smoke before a bigger profile. Uploads run only in `upload`, because every upload leaves a version on the upload guide that the UI can't delete. No profile runs uploads beside readers.

## How the rates are worked out

Both reader scenarios use `ramping-arrival-rate`, with rates in iterations an hour so launch-level rates stay precise. The sums are in `tests/profiles/load-model.js`.

- **morning-arrival** (one iteration is one sign-in): users × `MORNING_SIGN_IN_SHARE` ÷ `MORNING_WINDOW_S`. At 1,000 users: 1,000 × 0.8 ÷ 900 s ≈ 0.89 a second. At 100: ≈ 0.09.
- **Later sign-ins** (soak): users × (1 − `MORNING_SIGN_IN_SHARE`) ÷ `WORKING_DAY_S`. At 1,000 users ≈ 27 an hour; at 100, ≈ 2.7.
- **Guide switches** (one iteration is one switch): active users ÷ `SWITCH_INTERVAL_S`. At 1,000 users: 1,000 ÷ 240 s ≈ 4.2 a second; at 100, ≈ 0.42. Switches split between switcher and single-guide by `SWITCHER_WEIGHT` and `SINGLE_GUIDE_WEIGHT` (100% and 0%).
- **`preAllocatedVUs`** is peak rate × expected iteration time (think times plus `STEP_ALLOWANCE_S` per step) × `VU_HEADROOM`, plus one. A `dropped_iterations` threshold fails the run if k6 couldn't start an iteration on time.

## Thresholds

The report's "What was tested" table lists these in plain English. The targets come from the run's thresholds, and the labels from `tests/lib/threshold-results.js`. A threshold the run recorded nothing for passes in k6, so the table shows it as "Not tested" (and `junit.xml` as skipped).

From the plan's targets table. Every request has a `name` tag (one per URL pattern) and a `type` tag.

| `name` | `type` | p95 | p99 | Errors |
| --- | --- | --- | --- | --- |
| `sign_in` | sign-in | 1 s | 2 s | <1% |
| `hub`, `hub_pinned`, `hub_recently_opened` | hub | 500 ms | 1 s | <1% |
| `hub_search`, `guide_search`, overall and for each `term_kind` | search | 1 s | 2 s | <1% |
| `guide_page`, `guide_page_with_search` | guide | 800 ms | 1.5 s | <1% |
| `guide_image` | image | report only | | <1% |
| `static_asset` | static | report only | | |
| `upload_*` | upload | report only | | |

- **The guide-open target applies to the guide page request**, as the team decided (discovery §12, question 8). **`guide_full_load`** (a custom trend: requesting a guide page until its last image has loaded) is report-only. It and the guide page requests are tagged `guide_open` (`plain`, `with_search` or `section`) and `guide_size` (`small`, `medium` or `large`). Every reader run must open each size at least once, or it fails. The timings by size are report-only: their thresholds (`REPORT_ONLY`) can't fail, and exist because k6 only reports a tag's figures if it has a threshold.
- **The guide-open error limit is 1%, not the plan's 0.1%.** A launch-sized run opens only a few hundred guides, so at 0.1% a single failed request would fail it.
- Image targets will be set from the first baseline.
- Overall, for the scenarios' work only (`phase:load`): `http_req_duration` p95 under 1 s and p99 under 2 s; `http_req_failed` under 1%; `checks` above 99%. `dropped_iterations` zero.
- Every `setup()` and `teardown()` check (`phase:setup`) must pass.
- The `upload` profile has its own thresholds: every check must pass, and `http_req_failed` must be under 1%. `upload_completed` records, for every upload, whether it got as far as search finding the new version, and must be 100%, so an upload that stops early still fails the run. `upload_started` counts every upload begun; more starts than `upload_completed` samples means an upload was cut off. Upload timings stay report-only.
- Soak adds `abortOnFail` (with a 1-minute `delayAbortEval`) to `http_req_failed`, `checks` and the guide page durations.
- The upload journey reports `upload_scan_time`, `upload_convert_time` and `upload_time_to_searchable` (conversion complete until search shows the new version).
- **Search speed by term:** every search is also tagged `term_kind` (`title`, `heading`, `word`, `generic` or `noResult`), and the search target applies to each kind, because search costs more for terms with many hits. Times are through the UI, so they include the page's 2 API calls and its render, not the search service alone.
- `setup()` and `teardown()` requests are named `setup_*`, so they stay out of each request's figures. k6 gives them no scenario tags, so the overall thresholds count only requests and checks tagged `phase:load`, which every scenario sets.

## Data each journey needs

- **Guides:** at least `MIN_GUIDES` (19 on perf-test, which has 19), not counting `PERF TEST…` guides. Everything else about them is discovered at run time.
- **Mock document:** the upload journey sends `tests/data/mock-guide.docx`, a made-up guide (a title, 3 sections of 2 subsections each, and bullet lists) with no real guidance or personal data. Without it, `upload` stops at start-up with "add tests/data/mock-guide.docx". Don't commit any other .docx.
- **Discovery notes and HAR files** live in the [dev orchestrator](https://github.com/DEFRA/rpa-ai-guidance-hub-dev), under `docs/perf-tests/`. The HAR files hold real guide content and session cookies, so they are git-ignored there. Only `docs/perf-tests/har/README.md` is tracked.

## Sign-in

Every virtual user signs in with `GET /login`, which answers at once with a redirect to `/hub` and a session cookie. Which user it signs in depends on where the UI runs:

- **Locally** the UI runs with `AUTH_PROVIDER=local` and signs in its dev user, `dev-user-123`.
- **On CDP** (`dev`, `test` or `perf-test`) the UI uses Entra, which k6 can't complete. When `/login` carries `PERF_TEST_SIGN_IN_SECRET` in the `x-perf-test-sign-in-secret` header, the UI signs in its perf test user, `perf-test-user`, instead. This only works when the UI has perf test sign-in switched on and the same secret. Otherwise the request goes on to Entra, so the sign-in checks fail.

This is a stopgap until there is an Entra stub. To set it up in each CDP environment that runs the suite:

| Where | Setting | Value |
| --- | --- | --- |
| UI | `CDP_ENVIRONMENT` | The environment's name, for example `perf-test` |
| UI | `PERF_TEST_SIGN_IN_ENABLED` | `true` |
| UI (secret) | `PERF_TEST_SIGN_IN_SECRET` | At least 32 characters, for example from `openssl rand -base64 48` |
| This suite (secret) | `PERF_TEST_SIGN_IN_SECRET` | The same value as the UI's |

The UI allows this only on `dev`, `test` and `perf-test`. It refuses to start if the flag or the secret is set in any other environment, or if the flag is on without the secret.

The run stops at start-up if `ENVIRONMENT` is `dev`, `test` or `perf-test` and `PERF_TEST_SIGN_IN_SECRET` is not set.

The UI refuses any form post without its CSRF token. Signing in sets the token as a cookie, and `postPage` in `tests/lib/session.js` sends it with each post.

## Limits of the single mock user

Every virtual user is the same user: the perf test user on CDP, which has `Hub.Viewer`, `Hub.Editor` and `Hub.Admin`, or the dev user locally, whose roles come from the UI's `DEV_USER_ROLES` (the dev orchestrator's `.env.example` sets `Hub.Editor,Hub.Viewer`). So:

- They all read and write the same user's records: pins, recently opened guides and preferences. Compared with 1,000 real users, this may **overstate contention** on that one user's documents, and may **hide problems that only appear with many separate users** (for example a cold working set). Treat `hub_pinned` and `hub_recently_opened` results with that in mind.
- Pinning during a load would make virtual users fight over one record, so it only happens once in `setup()`.
- The mock user also uploads, so it sees the upload journey's guide. Reader journeys skip `PERF TEST…` guides.

## Configuration

Every setting comes from the environment (`-e NAME=value`, or the container's environment) and has a safe default. A bad value stops the run at start-up.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | required | CDP environment, for example `perf-test`. Builds each service's URL |
| `PROFILE` | `smoke` | Load profile, in upper or lower case. The CDP Portal sets it. `PERF_PROFILE` takes precedence (the dev orchestrator uses it) |
| `UI_BASE_URL`, `API_BASE_URL`, `SEARCH_BASE_URL` | `https://<service>.$ENVIRONMENT.cdp-int.defra.cloud` | Override a service's URL. Only the UI's is used |
| `CDP_UPLOADER_BROWSER_URL` | none | Replaces the origin of the upload form's action, for runners that can't reach the uploader's browser host. The dev stack's `.env` sets `http://cdp-uploader:7337` |
| `RESULTS_OUTPUT_S3_PATH` | none | Where to publish results. CDP sets it. Empty skips publishing |
| `S3_ENDPOINT` | `https://s3.eu-west-2.amazonaws.com` | S3 endpoint for publishing |
| `REPORTS_DIR` | `/opt/perftest/results` | Results directory |
| `PERF_TEST_SIGN_IN_SECRET` | none; required on `dev`, `test` and `perf-test` | Sent on sign-in so the UI signs in its perf test user. Set it as a CDP Portal secret. See [Sign-in](#sign-in) |
| `DEBUG` | `false` | Logs failed sign-ins |

**Load model** (plan figures unless marked):

| Variable | Default | Purpose |
| --- | --- | --- |
| `LAUNCH_USERS` | `100` | Users at launch |
| `UAT_USERS`, `UAT_ACTIVE_SHARE` | `20`, `1` | Our choice: UAT's testers (the top of 15–20), all active |
| `MORNING_SIGN_IN_SHARE` | `0.8` | Share of users signing in during the morning window |
| `MORNING_WINDOW_S` | `900` | The morning window (15 min) |
| `WORKING_DAY_S` | `27000` | Our choice: the day the remaining sign-ins spread over (7.5 h) |
| `SWITCH_INTERVAL_S` | `240` | Time between guide switches (the plan's 3–5 min) |
| `SOAK_ACTIVE_SHARE` | `0.5` | Share of users active through the day in soak (the plan's 400–600 of 1,000 at rollout, applied to launch) |
| `LUNCH_BUMP` | `1.5` | Lunchtime multiplier in soak |
| `SWITCHER_WEIGHT`, `SINGLE_GUIDE_WEIGHT` | `1`, `0` | Journey mix for guide switches; must add up to 1 |
| `MIN_GUIDES` | `19` on perf-test, else `PINNED_GUIDES_ON_ARRIVAL` | Fewest guides setup must find |
| `MIN_SEARCHABLE_SHARE` | `1` | Share of those guides search must find by title before the load starts |
| `SOAK_DURATION_S` | `1800` | Length of `soak_launch` and `uat`, 1,800 to 7,200 s |
| `VU_HEADROOM`, `STEP_ALLOWANCE_S` | `1.5`, `2` | Our choice: `preAllocatedVUs` sizing |

**Journey shape:**

| Variable | Default | Purpose |
| --- | --- | --- |
| `THINK_TIME_MIN_S`, `THINK_TIME_MAX_S` | `5`, `30` (smoke: `1`, `2`) | Random think time between steps, never at the end of an iteration |
| `PINNED_GUIDES_ON_ARRIVAL` | `3` | Guides pinned in setup, and how many each arrival opens |
| `SEARCHES_PER_SWITCH_MIN`, `SEARCHES_PER_SWITCH_MAX` | `1`, `2` | Searches before each guide |
| `NO_RESULT_TERM_SHARE`, `GENERIC_TERM_SHARE` | `0.1`, `0.2` | Our choice: share of searches using committed terms; the rest use discovered terms |
| `GUIDE_SEARCH_SHARE` | `0.5` | Our choice: chance a later search looks inside a guide found earlier |
| `SECTION_OPEN_SHARE` | `0.5` | Our choice: chance of opening a section result rather than a guide result |
| `RECENTLY_OPENED_SHARE` | `0.1` | Our choice: chance a switch starts at the Recently opened page |
| `UPLOAD_COUNT` | `1` | Our choice: uploads in the `upload` profile, one after another, 1 to 20 |
| `UPLOAD_POLL_INTERVAL_S`, `UPLOAD_POLL_TIMEOUT_S` | `5`, `120` | Status polling, as the UI's page polls |
| `UPLOAD_SEARCH_POLL_INTERVAL_S`, `UPLOAD_SEARCHABLE_TIMEOUT_S` | `10`, `300` | Polling search for the new version |

Arguments to the container are passed to `k6 run`, so `-e NAME=value` works there too.

## Layout

```
main.js                 entry point: profile, setup (find and pin guides), teardown, journey exports
tests/
  scenarios/            one file per journey
  lib/                  config, settings, session (sign-in), pages (HTML parsing), guide, search,
                        static assets, pins, guide discovery, metrics, summary (report files),
                        threshold results, guide sizes and turns, report tables, run report
  profiles/             profiles, load model (rates and VU sizing), thresholds
  data/                 search-terms.json; mock-guide.docx once the team adds it
eslint.config.js        lint config (dev only, with package.json and .npmrc)
```

The Dockerfile downloads two third-party k6 modules, `k6-summary` and [k6-reporter](https://github.com/benc-uk/k6-reporter), into `/opt/perftest/vendor` when the image is built, each pinned by version and checksum. They can't be imported by URL because CDP's proxy blocks remote imports while a test runs.

## Running

**Against the local Hub stack:** from [rpa-ai-guidance-hub-dev](https://github.com/DEFRA/rpa-ai-guidance-hub-dev), run `uv run task perf`. Reports land in `reports/perf/<RUN_ID>/` and are published to floci. Locally this is a check of the scripts, not a benchmark.

**On CDP:** pick the suite and a profile in the CDP Portal. Images are built and published by [.github/workflows/publish.yml](.github/workflows/publish.yml) on every push to `main`.

**Standalone, against services on the host:** `docker compose up --build`. Results go to `./results` and to LocalStack's `s3://test-results`.

**Lint:** `npm ci`, then `npm run lint` (ESLint with neostandard). The npm packages are dev tooling only; the k6 scripts never import from `node_modules`.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government licence v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
