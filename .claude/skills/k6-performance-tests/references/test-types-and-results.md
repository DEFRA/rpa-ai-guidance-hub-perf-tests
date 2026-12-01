# Test types, large runs, results and automation

Summarised from the Grafana k6 docs, read on 2026-11-28. The docs are the source of truth. Check them if anything here looks out of date.

- [Test types](https://grafana.com/docs/k6/latest/testing-guides/test-types/): [smoke](https://grafana.com/docs/k6/latest/testing-guides/test-types/smoke-testing/), [average-load](https://grafana.com/docs/k6/latest/testing-guides/test-types/load-testing/), [stress](https://grafana.com/docs/k6/latest/testing-guides/test-types/stress-testing/), [soak](https://grafana.com/docs/k6/latest/testing-guides/test-types/soak-testing/), [spike](https://grafana.com/docs/k6/latest/testing-guides/test-types/spike-testing/), [breakpoint](https://grafana.com/docs/k6/latest/testing-guides/test-types/breakpoint-testing/)
- [API load testing](https://grafana.com/docs/k6/latest/testing-guides/api-load-testing/)
- [Automated performance testing](https://grafana.com/docs/k6/latest/testing-guides/automated-performance-testing/)
- [Running large tests](https://grafana.com/docs/k6/latest/testing-guides/running-large-tests/)
- [End-of-test summary](https://grafana.com/docs/k6/latest/results-output/end-of-test/) and the [custom summary (handleSummary)](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/)
- [Real-time outputs](https://grafana.com/docs/k6/latest/results-output/real-time/)

## Test types

| Type | Load | Duration | Shape | Run after |
| --- | --- | --- | --- | --- |
| Smoke | Minimal. The docs' example uses 3 VUs and say to keep it to 2–3, 5 at most | 30 s to 3 min | Flat | Any change to a script or to the relevant app code |
| Average-load (the docs' name for "load") | Average production traffic | 5–60 min | Ramp up (5–15% of the total time), hold for at least 5 × the ramp-up, ramp down | Smoke |
| Stress | Above average. The docs set no fixed percentage | 5–60 min | Same shape as average-load, at a higher level | Average-load |
| Soak | Average | Hours (the docs give 3, 4, 8, 12, 24, 48–72) | Same shape as average-load, with a long plateau | Smoke and average-load |
| Spike | Very high | A few minutes | Very fast ramp up, little or no plateau, fast ramp down | Smoke |
| Breakpoint | Keeps rising until the system breaks | As long as it takes | Slow, steady ramp with no plateau. Use `ramping-arrival-rate` | Every other type passing |

Examples from the docs (stages):

- Average-load: `5m → 100`, `30m @ 100`, `5m → 0`
- Stress: `10m → 200`, `30m @ 200`, `5m → 0`
- Soak: `5m → 100`, `8h @ 100`, `5m → 0`
- Spike: `2m → 2000`, `1m → 0`

Their figures are VUs, not targets for the Hub. Take the Hub's numbers from the performance test plan.

Guidance from the docs:

- Start with a smoke test. Always keep an average-load test as the baseline for comparison.
- On a first load run, start small or ramp up slowly.
- Spike tests often don't finish cleanly, and errors are expected.
- For breakpoint tests, turn off autoscaling (elasticity) on the components under test, or avoid elastic environments altogether. Stop the run manually or with an `abortOnFail` threshold.
- Soak tests depend on monitoring the backend (memory, connections and queue depth over time), not just k6's numbers.

## API load testing

- To aim for a set number of requests per second, use `rate = target RPS ÷ requests per iteration` with `constant-arrival-rate` or `ramping-arrival-rate`.
- In tests that measure throughput in isolation, the docs suggest a few randomised milliseconds of `sleep()` to avoid accidental synchronisation. VU-based journeys should have realistic think time.
- Parameterise inputs with SharedArray. Use URL grouping for dynamic paths. Guard response handling so a failed response can't throw.
- Keep the load generator in the same place for every run, so results stay comparable.

## Automation and pass/fail

- Thresholds are the gate. If any threshold fails, k6 exits non-zero. **Checks alone never change the exit code.**
- Run smoke tests in CI on branch changes. Run average-load, stress and spike in a dedicated or pre-release environment, not in every deploy pipeline.
- Run each test at least twice in a row before trusting the result. The docs warn that pass/fail can give false negatives, so read the trends as well as the verdict.
- Use `abortOnFail` to stop a run that is clearly overloading the system.

## End-of-test summary

- `--summary-mode`: `compact` (the default), `full` (adds sections for each group and scenario) or `disabled`. The docs say `legacy` mode and `--no-summary` were removed in k6 v2.0.0.
- Other options: `--summary-trend-stats` and `--summary-time-unit`.
- A new machine-readable summary format is available from k6 v1.5.0, using `--new-machine-readable-summary` or `K6_NEW_MACHINE_READABLE_SUMMARY`. The docs say it will become the default in v2 and that it changes the shape of the data object. **Pin the k6 version, and check the summary shape whenever you upgrade.**

### handleSummary

- `export function handleSummary(data)` returns an object. Each key is `stdout`, `stderr` or a file path. Each value is a string or an ArrayBuffer.
- File keys overwrite existing files. The docs don't say whether k6 creates missing directories, so make sure the directory exists, for example `REPORTS_DIR` in the entrypoint.
- **Once you define `handleSummary`, k6 stops printing its default summary.** To keep it, return `textSummary(...)` as `stdout`.
- `data` contains `root_group`, `options`, `state.testRunDurationMs` and `metrics`. Each metric has `type`, `contains`, `values` and `thresholds`, where each threshold carries an `ok` flag.
- Custom summaries don't work for k6 Cloud runs.

```javascript
// Downloaded by the Dockerfile (CDP blocks URL imports)
import { textSummary } from '../../vendor/k6-summary-0.0.2.js'

const REPORTS_DIR = __ENV.REPORTS_DIR || '.'

function handleSummary (data) {
  return {
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
    [`${REPORTS_DIR}/summary.json`]: JSON.stringify(data),
  }
}

export { handleSummary }
```

`k6-summary` also exports `jUnit(data)`, which writes JUnit XML. This repo's real `handleSummary` is in `tests/lib/summary.js`. It writes `index.html` (with `k6-reporter`), `summary.json` and `junit.xml`. Follow it rather than this sketch.

## Real-time outputs

- **Files:** CSV, JSON.
- **Services:** Grafana Cloud k6, CloudWatch, Kafka, Datadog, Dynatrace, Elasticsearch, Prometheus remote write, InfluxDB, New Relic, OpenTelemetry, StatsD, TimescaleDB, Netdata, and custom extensions.
- These apply to local runs only.
- The web dashboard (`K6_WEB_DASHBOARD`) isn't covered on the pages read for these notes. Check the docs before documenting it here.

## Running large tests

- **Capacity:** one k6 instance handles roughly 30,000–40,000 VUs. You only need to distribute the load beyond about 100,000–300,000 RPS.
- **Load generator health:** keep CPU below 80% and memory below 90%, and watch network throughput (some instances cap at 1 Gbit/s). An overloaded generator inflates response times. Check it with tools such as `htop`, `nmon` and `iftop`.
- **Memory:** a simple VU uses about 1–5 MB. Every VU holds its own copy of the JS modules. Use SharedArray for data, and set `discardResponseBodies: true`. Size the run by measuring memory at 100 VUs and multiplying up. Turn swap off.
- **Overhead you can cut:** lots of checks and groups, lots of custom metrics, `abortOnFail` thresholds (the docs suggest removing them for very large runs) and unique URLs (use URL grouping).
- **Errors you'll see at scale:** `connection reset by peer`, `context deadline exceeded` (the default request timeout is 60 s), `i/o timeout` and `too many open files`. A few are always present at high load.
- **OS tuning on Linux:**

  ```
  sysctl -w net.ipv4.ip_local_port_range="1024 65535"
  sysctl -w net.ipv4.tcp_tw_reuse=1
  sysctl -w net.ipv4.tcp_timestamps=1
  ulimit -n 250000
  ```

- **Distributed runs:** use `--execution-segment` with `--execution-segment-sequence`, or the k6-operator on Kubernetes. Each instance evaluates thresholds separately.
