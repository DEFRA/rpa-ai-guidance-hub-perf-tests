# Where the skill and the k6 docs differ

The skill says to follow the docs where the two disagree, and to flag the difference. This file lists the differences found on 2026-11-28. Until the team decides on each one, follow the column marked "Do this for now".

| Skill rule | What the docs say | Do this for now |
| --- | --- | --- |
| Allowed imports: k6 built-ins plus jslib modules pinned in the Dockerfile (the docs show URL imports from jslib.k6.io) | `k6/execution` is the documented way to choose unique data for each VU or iteration. Timers are global. For `k6/crypto`, the docs point to the global WebCrypto `crypto` instead | `k6/execution` is now on the allowed list. Use global `crypto` rather than `k6/crypto`. Don't use `k6/experimental/*` without agreement. **Download jslib modules in the Dockerfile with `ADD --checksum`, never import them by URL**: CDP's proxy blocks jslib.k6.io at run time |
| Smoke: 1 VU, one pass | 2–3 VUs (5 at most), 30 s to 3 min | Keep one pass while smoke only checks health endpoints. Revisit once journeys exist |
| `spike-<level>`, if it ramps up and holds a plateau | That shape is what the docs call **average-load** (or a peak load test). A docs spike has little or no plateau | Keep the repo's profile name, and say in the profile's comment which docs type it is |
| `stress-<level>`, if it steps up until the service breaks | That is what the docs call **breakpoint** (`ramping-arrival-rate`, `abortOnFail`), run only after every other type passes, with autoscaling turned off | Run it last. Ask whether autoscaling stays on |
| Checks threshold `rate>0.99` | The docs' example uses `rate>0.9` | Keep 0.99. It's stricter and still valid |
| `abortOnFail` on critical thresholds for stress and soak | The docs give no guidance for particular test types. They do recommend `delayAbortEval` so early samples can't abort the run, and suggest dropping `abortOnFail` on very large runs to save overhead | Always pair `abortOnFail` with `delayAbortEval` |
| Think time in user journeys under `ramping-arrival-rate` | The docs advise realistic think time in user journeys, and no `sleep()` at the end of an iteration. A few randomised milliseconds help in throughput tests | Think time between steps, never at the end of an iteration. Size `preAllocatedVUs` for the longer iterations. No think time in single-endpoint throughput tests |
| "Use group() for steps in a journey" | The docs agree, but **discourage one group per request**. Use the `name` tag for a single request | Use groups for journey steps only |
| Teardown cleans up | Teardown doesn't run if `setup()` throws, and it can't see data changed during iterations | Clean up inside `setup()` when it fails. Mark created records so teardown can find them |
| No `console.log` except behind `DEBUG` | The docs say nothing either way, and their own examples use `console.log` | Keep the skill rule |
| Write plain JavaScript, no TypeScript | k6 has run `.ts` by default since v0.57, stripping types with no type safety | Keep the skill rule. It's a team choice |
| `handleSummary` output | Defining it turns off the default terminal summary. A new machine-readable summary format is due to become the default in k6 v2. `--no-summary` and `legacy` mode are gone | Return `textSummary` as `stdout`. Pin the k6 version, and check the summary shape whenever you upgrade |

## Confirmed on real runs (2026-11-29)

- An error thrown in the init context (the fail-fast pattern) stops the run before any VU starts. k6 logs the message with `hint="script exception"` and exits with code **107**.
- A failed threshold logs `thresholds on metrics '...' have been crossed` and k6 exits with code **99**.

## Links that no longer resolve

- `.../using-k6/scenarios/executors/externally-controlled/` returns 404, and the executors index no longer lists that executor.

## Not yet checked

- The k6 web dashboard (`K6_WEB_DASHBOARD`, `K6_WEB_DASHBOARD_EXPORT`), which the dev repo's `uv run task perf` uses on port 5665. Seen on 2026-11-29: it skips its HTML export on short runs ("The test run was short, report generation was skipped"), so it can't be the report's `index.html`.
- Whether `--summary-export` is still supported.
