# Checks, thresholds, tags and metrics

Summarised from the Grafana k6 docs, read on 2026-11-28. The docs are the source of truth. Check them if anything here looks out of date.

- [Checks](https://grafana.com/docs/k6/latest/using-k6/checks/)
- [Thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/)
- [Tags and groups](https://grafana.com/docs/k6/latest/using-k6/tags-and-groups/)
- [Metrics](https://grafana.com/docs/k6/latest/using-k6/metrics/), with the [built-in metrics reference](https://grafana.com/docs/k6/latest/using-k6/metrics/reference/) and [custom metrics](https://grafana.com/docs/k6/latest/using-k6/metrics/create-custom-metrics/)
- [HTTP requests](https://grafana.com/docs/k6/latest/using-k6/http-requests/), which covers URL grouping

## Checks

- A check is an assertion. **A failed check doesn't abort the test or change the exit code.** Only thresholds do that.
- Each check is recorded in the `checks` rate metric. The summary shows `checks_total`, `checks_succeeded` and `checks_failed`.
- Put several assertions in one `check()` call. The key of each assertion becomes the check's `check` tag.
- Guard body assertions so a failed or empty response can't throw: `(r) => r.body && r.body.includes('...')`. Without the guard you get `TypeError: Cannot read property ... of undefined`.

```javascript
check(res, {
  'search status is 200': (r) => r.status === 200,
  'search returns results': (r) => r.json('results.length') > 0,
})
```

## Thresholds

The syntax is `<aggregation> <operator> <value>`, for example `p(95) < 500`.

| Metric type | Aggregations |
| --- | --- |
| Counter | `count`, `rate` |
| Gauge | `value` |
| Rate | `rate` |
| Trend | `avg`, `min`, `max`, `med`, `p(N)` (N from 0 to 100, for example `p(99.9)`), in milliseconds |

- **Short form:** an array of strings. **Long form:** objects of the form `{ threshold, abortOnFail, delayAbortEval }`.
- **Don't repeat a metric key** in `thresholds`. k6 silently ignores the later key. Put several expressions in one array instead.
- **Sub-metric of a tag:** `'http_req_duration{name:search_guides}': ['p(95)<500']`. This works on any tag, including `scenario`, and on `checks{...}`.
- **Group:** `'group_duration{group:::Search for a guide}': ['avg<400']`. Group names start with `::`.
- **`abortOnFail: true`** stops the run as soon as the threshold fails. Pair it with `delayAbortEval: '10s'` (or similar) so a few early slow samples can't abort the run before it has collected meaningful data.
- If a percentile is outside 0–100, or is `NaN`, parsing fails and the test doesn't start.
- **Exit code:** 0 if every threshold passes. If any threshold fails, k6 exits non-zero and logs `some thresholds have failed`. CI should use this as the pass/fail gate.
- With `--scenario`, thresholds tagged for scenarios that aren't selected are skipped with a warning. Global thresholds still apply.

```javascript
thresholds: {
  http_req_failed: [
    'rate<0.01',
    // Long form: abort a stress or soak run early if errors climb well past target
    { threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '30s' },
  ],
  http_req_duration: ['p(95)<TARGET_MS'],
  checks: ['rate>0.99'],
  'http_req_duration{name:search_guides}': ['p(95)<SEARCH_TARGET_MS'],
  'http_req_duration{name:view_guide}': ['p(95)<VIEW_TARGET_MS'],
  dropped_iterations: ['count<1'],
}
```

Replace every `TARGET` with a figure from the performance test plan.

## Tags

- **Default system tags:** `proto`, `subproto`, `status`, `method`, `url`, `name`, `group`, `check`, `error`, `error_code`, `tls_version`, `scenario`, `service`, `expected_response`.
- **Off by default:** `vu`, `iter`, `ip`, `ocsp_status`. Turn them on with the `systemTags` option.
- **Custom tags** can go on a request (`{ tags: { name: 'x' } }`), as the third argument to `check()`, and as the second argument to `metric.add()`.
- **Test-wide tags** come from `--tag NAME=VALUE`, `K6_TAGS` or `options.tags`. These sources replace each other rather than merge.
- **`expected_response`** is true for statuses 200–399. `http_req_failed` uses this rule. Change it with `http.setResponseCallback(http.expectedStatuses(...))`.

## URL grouping

Every unique URL creates its own time series. Dynamic IDs therefore flood the metrics, use memory and split percentiles. Use one of these:

```javascript
// Explicit name tag. This also sets the url tag to the name.
http.get(`${BASE_URL}/guides/${id}`, { tags: { name: 'view_guide' } })

// http.url template literal. The name becomes "<base>/guides/${}".
http.get(http.url`${BASE_URL}/guides/${id}`)
```

Prefer the explicit `name` tag. It's stable and short, and it's what per-endpoint thresholds point at.

## Groups

- `group()` tags every metric inside it with `group` (nested group names are joined with `::`) and emits `group_duration`.
- Use groups for **steps in a journey** (a page load or a user action). **The docs discourage one group per request.** To label a single request, use the `name` tag instead.
- Groups are only reliable in synchronous code. In async code the `group` tag may not be applied.

## Built-in metrics

| Metric | Type | Meaning |
| --- | --- | --- |
| `http_reqs` | Counter | Total requests |
| `http_req_failed` | Rate | Requests that failed according to the response callback |
| `http_req_duration` | Trend | `sending + waiting + receiving`. Excludes DNS lookup, connecting and the TLS handshake |
| `http_req_waiting` | Trend | Time to first byte |
| `http_req_blocked`, `http_req_connecting`, `http_req_tls_handshaking`, `http_req_sending`, `http_req_receiving` | Trend | Timing for each phase of the request |
| `iterations`, `iteration_duration` | Counter, Trend | |
| `dropped_iterations` | Counter | Scheduled iterations that couldn't start |
| `checks` | Rate | Check pass rate |
| `vus`, `vus_max` | Gauge | |
| `data_sent`, `data_received` | Counter | |

Start from `http_reqs`, `http_req_failed` and `http_req_duration`.

## Custom metrics

- Import `Counter`, `Gauge`, `Rate` and `Trend` from `k6/metrics`. **Create them in the init context**, then call `.add(value, tags)` in VU code.
- Names: up to 128 ASCII letters, digits or underscores, starting with a letter or underscore.
- Custom metrics are collected at the end of each iteration, so in long iterations their values arrive late.
- Each custom metric adds load-generator overhead, so only add the ones you'll use.

```javascript
import { Trend } from 'k6/metrics'
const searchResultCount = new Trend('search_result_count')
// in VU code:
searchResultCount.add(res.json('results.length'))
```
