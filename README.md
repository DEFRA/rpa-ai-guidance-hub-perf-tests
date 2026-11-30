# rpa-ai-guidance-hub-perf-tests

k6 performance tests for the RPA AI Guidance Hub (UI, API and search), run on the CDP Platform.

Standards for writing the tests are in the Claude Code skill at [.claude/skills/k6-performance-tests](.claude/skills/k6-performance-tests/SKILL.md).

- [How a run works](#how-a-run-works)
- [Layout](#layout)
- [Configuration](#configuration)
- [Profiles](#profiles)
- [Running](#running)
- [Licence](#licence)

## How a run works

1. The CDP Portal starts the image as an ECS task, passing `ENVIRONMENT`, `PROFILE` and `RESULTS_OUTPUT_S3_PATH`.
2. `entrypoint.sh` runs `k6 run main.js` with the chosen profile.
3. `handleSummary` writes the report to the results directory:

   | File | What it is |
   | --- | --- |
   | `index.html` | HTML report ([k6-reporter](https://github.com/benc-uk/k6-reporter)). The CDP Portal shows this page from the root of the published results |
   | `summary.json` | k6's full end-of-test summary data |
   | `junit.xml` | One test case per threshold |
   | `run-info.json` | Run ID, environment, profile, k6 version and start time |
   | `logs/k6.log` | The full k6 console output |
   | `dashboard.html` | k6 web dashboard report with time-series charts. Skipped on short runs such as smoke |

4. `entrypoint.sh` copies the results directory to `RESULTS_OUTPUT_S3_PATH` with `aws s3 cp --recursive` (using `S3_ENDPOINT`). If the path is empty, publishing is skipped.
5. The container exits with k6's exit code, so a failed threshold fails the run in the Portal. A missing `index.html` or a failed upload also fails the run.

If the run is stopped (for example from the Portal), k6 finishes gracefully, writes the report and exits with code 105, and the results are still published.

The image is built on `grafana/k6` with the same additions as the CDP perf-test image (`curl`, `aws-cli` and `TZ=Europe/London`), plus `tini`. It doesn't use `defradigital/cdp-perf-test-docker` itself, because that is `alpine/jmeter` underneath, and a k6 suite doesn't need JMeter or Java 8.

## Layout

```
main.js                 entry point: picks the profile, exports scenario functions and handleSummary
tests/
  scenarios/            one file per journey (service-health.js for now)
  lib/                  config (base URLs, env), summary (report files)
  profiles/             load profiles: smoke now; the others once journeys exist
  data/                 test data (made-up or approved only)
```

The Dockerfile downloads two third-party k6 modules, `k6-summary` and [k6-reporter](https://github.com/benc-uk/k6-reporter), into `/opt/perftest/vendor` when the image is built, each pinned by version and checksum. They can't be imported by URL because CDP's proxy blocks remote imports while a test runs.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | required | CDP environment, for example `perf-test`. Builds each service's URL |
| `PROFILE` | `smoke` | Load profile. The CDP Portal sets it. `PERF_PROFILE` takes precedence (the dev orchestrator uses it). See [Profiles](#profiles) |
| `RESULTS_OUTPUT_S3_PATH` | none | Where to publish results. CDP sets it. Empty skips publishing |
| `S3_ENDPOINT` | `https://s3.eu-west-2.amazonaws.com` | S3 endpoint for publishing (LocalStack or floci locally) |
| `UI_BASE_URL`, `API_BASE_URL`, `SEARCH_BASE_URL` | `https://<service>.$ENVIRONMENT.cdp-int.defra.cloud` | Override a service's URL |
| `REPORTS_DIR` | `/opt/perftest/results` | Results directory |

Arguments to the container are passed to `k6 run`.

## Profiles

| `PROFILE` | What it does | Status |
| --- | --- | --- |
| `smoke` | One pass over each service's health endpoint, to prove the scripts and reporting work | Ready |
| `spike-launch`, `spike-rollout` | Peak load | Waiting for journeys |
| `soak-launch`, `soak-rollout` | Sustained load over a long run | Waiting for journeys |
| `stress-launch`, `stress-rollout` | Step up until the service breaks | Waiting for journeys |
| `search-launch`, `search-rollout` | Search service on its own | Waiting for journeys |

Profiles waiting for journeys stop at start-up with a message saying so.

## Running

**On CDP:** pick the suite and a profile in the CDP Portal. Images are built and published by [.github/workflows/publish.yml](.github/workflows/publish.yml) on every push to `main`.

**Against the local Hub stack:** from [rpa-ai-guidance-hub-dev](https://github.com/DEFRA/rpa-ai-guidance-hub-dev), run `uv run task perf`. Reports land in `reports/perf/<RUN_ID>/` and are published to floci. Locally this is a smoke check of the scripts, not a benchmark.

**Standalone, against services on the host:** `docker compose up --build`. Results go to `./results` and to LocalStack's `s3://test-results`.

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
