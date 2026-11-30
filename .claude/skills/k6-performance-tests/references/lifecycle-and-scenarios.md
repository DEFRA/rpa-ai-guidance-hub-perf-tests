# Lifecycle, scenarios and executors

Summarised from the Grafana k6 docs, read on 2026-11-28. The docs are the source of truth. Check them if anything here looks out of date.

- [Test lifecycle](https://grafana.com/docs/k6/latest/using-k6/test-lifecycle/)
- [Scenarios](https://grafana.com/docs/k6/latest/using-k6/scenarios/)
- [Executors](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/)
- [Scenario concepts](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/): [open vs closed](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/), [graceful stop](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/graceful-stop/), [dropped iterations](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/dropped-iterations/), [arrival-rate VU allocation](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/arrival-rate-vu-allocation/)

## Lifecycle stages

| Stage | Runs | Can do | Can't do |
| --- | --- | --- | --- |
| init | Once per VU | Imports, `open()`, `options`, globals, `SharedArray`, custom metrics | HTTP requests |
| `setup()` | Once, before VU code | Full k6 API, including HTTP | |
| VU code (`default` or a scenario `exec` function) | Once per iteration | Requests, checks, `sleep()` | Load local files, import modules |
| `teardown()` | Once, after VU code | Full k6 API | |
| `handleSummary()` | Once, at the very end | Build the summary output | |

Rules for passing data:

- Only JSON-serialisable data can pass from `setup()` to VU code and `teardown()`. Functions can't be passed.
- Each VU and each stage gets its own fresh copy of the setup data. Large setup data costs memory on every VU.
- Changes VU code makes to the data don't reach `teardown()`. Teardown can't clean up state created during iterations unless it can find that state another way, for example by a test-record marker.

Failure behaviour:

- If `setup()` throws, no VUs start **and `teardown()` isn't called**. Handle errors inside setup so you can clean up partial work.
- `setupTimeout` and `teardownTimeout` both default to `"60s"`. If setup takes longer, the test fails before VUs start. The docs advise moving long setup work into an external process.
- `--no-setup` and `--no-teardown` skip those stages.

## Options common to every scenario

| Option | Default | Notes |
| --- | --- | --- |
| `executor` | required | |
| `exec` | `"default"` | Name of the exported function to run |
| `startTime` | `"0s"` | Offset from the start of the test. Stagger scenarios with it |
| `gracefulStop` | `"30s"` | How long in-flight iterations get to finish before they're stopped |
| `env` | `{}` | Environment variables for this scenario only |
| `tags` | `{}` | Tags for this scenario only |
| `options` | `{}` | Extra options, for example browser options |

- Scenarios run in parallel. Scenario names must be unique.
- `k6 run --scenario a,b script.js` runs only those scenarios, each with its own load shape. You can't combine it with `--vus`, `--duration`, `--iterations` or `--stage`.
- Top-level `vus`/`duration` is a shortcut for `constant-vus`, `vus`/`iterations` for `shared-iterations`, and `stages` for `ramping-vus`. Use `options.scenarios` instead.

## Executors

**Open model**: iterations start on a schedule, whether or not earlier ones have finished. Only the arrival-rate executors work this way. Use them for throughput (RPS) targets.

**Closed model**: a VU starts its next iteration only when its last one finishes, so slower responses lower the load (coordinated omission). The four VU and iteration executors work this way. Use them only when you want a fixed number of concurrent users.

| Executor | Model | Required | Optional (default) | Use when |
| --- | --- | --- | --- | --- |
| `constant-arrival-rate` | open | `duration`, `rate`, `preAllocatedVUs` | `timeUnit` (`"1s"`), `maxVUs` (= `preAllocatedVUs`) | You need a fixed rate of iterations |
| `ramping-arrival-rate` | open | `stages`, `preAllocatedVUs` | `startRate` (`0`), `timeUnit` (`"1s"`), `maxVUs` | You need the rate to ramp. Also for breakpoint tests |
| `constant-vus` | closed | `duration` | `vus` (`1`) | You need a fixed number of concurrent VUs |
| `ramping-vus` | closed | `stages` | `startVUs` (`1`), `gracefulRampDown` (`"30s"`) | You need the number of concurrent VUs to ramp |
| `per-vu-iterations` | closed | none | `vus` (`1`), `iterations` (`1`), `maxDuration` (`"10m"`) | Each VU works through its own share of fixed data |
| `shared-iterations` | closed | none | `vus` (`1`), `iterations` (`1`), `maxDuration` (`"10m"`) | A fixed total of iterations, with no fixed split between VUs. Use it with `iterations: data.length` to use each record once |

- Arrival-rate executors: **don't put `sleep()` at the end of an iteration.** The schedule already sets the pacing.
- `ramping-arrival-rate` doesn't start new iterations during `gracefulStop`.
- `gracefulRampDown` exists only on `ramping-vus`. Setting it to `0s` can cut iterations off mid-way during ramp-down.
- At `rate: 10` with `timeUnit: '1s'`, a new iteration starts about every 100 ms.
- The docs no longer list the `externally-controlled` executor (its page returns 404).

## Sizing VUs for arrival-rate executors

- Each running iteration takes one VU. Too few VUs means k6 skips scheduled iterations and counts them in `dropped_iterations`.
- Rough guide: `preAllocatedVUs = median_iteration_duration × rate + headroom`. Expect some trial and error.
- **Avoid `maxVUs` in most cases.** Creating VUs mid-run can overload the load generator and skew results. It's acceptable for a first exploratory run, or as a small cushion.
- Dropped iterations early in a run mean you need more VUs. Dropped iterations later on can mean the system under test is slowing down.
- Set a threshold on `dropped_iterations` (a counter) to make dropped iterations fail the run.

## Example: two arrival-rate scenarios

```javascript
const options = {
  scenarios: {
    search: {
      executor: 'constant-arrival-rate',
      exec: 'searchGuides',
      rate: 20,
      timeUnit: '1s',
      duration: '5m',
      preAllocatedVUs: 10,
      tags: { journey: 'search' },
    },
    view: {
      executor: 'constant-arrival-rate',
      exec: 'viewGuide',
      rate: 5,
      timeUnit: '1s',
      duration: '5m',
      preAllocatedVUs: 5,
      tags: { journey: 'view' },
    },
  },
}

function searchGuides () {
  // ...
}

function viewGuide () {
  // ...
}

// Named exports at the bottom (AICE style guide). Every scenario has an
// exec, so no default export is needed.
export { options, searchGuides, viewGuide }
```

The rates are placeholders. Take real numbers from the performance test plan.
