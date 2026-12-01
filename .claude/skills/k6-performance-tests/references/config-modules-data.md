# Configuration, modules and test data

Summarised from the Grafana k6 docs, read on 2026-11-28. The docs are the source of truth. Check them if anything here looks out of date.

- [Environment variables](https://grafana.com/docs/k6/latest/using-k6/environment-variables/)
- [k6 options](https://grafana.com/docs/k6/latest/using-k6/k6-options/): [how to use them](https://grafana.com/docs/k6/latest/using-k6/k6-options/how-to/) and the [reference](https://grafana.com/docs/k6/latest/using-k6/k6-options/reference/)
- [Modules](https://grafana.com/docs/k6/latest/using-k6/modules/)
- [JavaScript and TypeScript compatibility mode](https://grafana.com/docs/k6/latest/using-k6/javascript-typescript-compatibility-mode/)
- [Data parameterization](https://grafana.com/docs/k6/latest/examples/data-parameterization/)
- [SharedArray](https://grafana.com/docs/k6/latest/javascript-api/k6-data/sharedarray/)
- [jslib](https://grafana.com/docs/k6/latest/javascript-api/jslib/)
- [JavaScript API index](https://grafana.com/docs/k6/latest/javascript-api/)

## Environment variables

- Scripts read variables from `__ENV.NAME`. There are two ways to set them, and both reach `__ENV`:
  - `k6 run -e NAME=value script.js` (or `--env`). The docs prefer this way.
  - `NAME=value k6 run script.js`, a system environment variable.
- **`-e` doesn't set k6 options.** `-e K6_ITERATIONS=120` doesn't change iterations. Options come from **system** env vars with the `K6_` prefix (`K6_VUS`, `K6_DURATION`, ...), and not every option supports one.
- `k6 archive`, `k6 cloud run` and `k6 inspect` don't pass system env vars unless you add `--include-system-env-vars`.
- `__ENV` can be changed by the script. The `freeze-env` feature flag (`K6_FEATURES`) makes it read-only.

Fail fast at init when a required variable is missing:

```javascript
function requireEnv (name) {
  const value = __ENV[name]
  if (!value) {
    throw new Error(`${name} is required: k6 run -e ${name}=<value> main.js`)
  }
  return value
}

const BASE_URL = requireEnv('UI_BASE_URL')
const PROFILE = __ENV.PROFILE || 'smoke'

export { BASE_URL, PROFILE }
```

## Options precedence (lowest to highest)

1. k6 default
2. `--config` file
3. `export const options` in the script
4. `K6_*` environment variables
5. CLI flags

A `K6_*` variable on CDP or in compose therefore **overrides** the script's options. Watch for this when debugging a profile that doesn't behave as written.

## Options worth knowing

| Option | Default | Why it matters |
| --- | --- | --- |
| `scenarios` | none | Always use it. See [lifecycle-and-scenarios.md](lifecycle-and-scenarios.md) |
| `thresholds` | none | Required. See [checks-thresholds-metrics.md](checks-thresholds-metrics.md) |
| `discardResponseBodies` | `false` | Set it to `true` for big runs to save memory. Override per request with `responseType: 'text'` where a check reads the body |
| `summaryTrendStats` | `avg,min,med,max,p(90),p(95)` | Add `p(99)` if the plan has p99 targets |
| `setupTimeout` / `teardownTimeout` | `"60s"` | Raise them if token fetching or seeding is slow |
| `tags` | none | Test-wide tags, for example `environment` and `profile` |
| `userAgent` | `Grafana k6/<version>` | Set a recognisable value so the Hub's logs can filter out perf traffic |
| `noConnectionReuse` | `false` | Leave it at the default unless you're modelling clients that don't reuse connections |
| `insecureSkipTLSVerify` | `false` | Don't turn it on for CDP |
| `batch` | `20` | Maximum parallel requests per `http.batch()` |

- `k6 run --once` runs one iteration with one VU but keeps the scenario's function and settings. Use it to debug a scenario quickly.
- `exec.test.options`, from `k6/execution`, reads the final options at runtime.

## Modules

| Kind | Example | Notes |
| --- | --- | --- |
| Built-in | `import http from 'k6/http'` | |
| Local | `import { searchGuides } from './lib/search.js'` | Browser-style resolution. **Include the `.js` extension.** No Node resolution |
| Remote (jslib) | `import { randomItem } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js'` | Fetched at runtime. **Blocked on CDP**: download it in the Dockerfile instead (below) |
| Extension | `import ... from 'k6/x/...'` | Needs a custom k6 build. The official image has none |

- **What doesn't work:** Node APIs (`fs`, `os`, `path`, ...), browser globals (`window`) and anything from `node_modules` without a bundler.
- `require()` works, but only for built-in, local and remote modules. Use ES modules.
- **Timers:** `setTimeout`, `setInterval`, `clearTimeout` and `clearInterval` are global (`k6/timers`), so no import is needed.
- **TypeScript:** from k6 v0.57, `.ts` files run by default. k6 strips the types, so you get no type safety. The team's choice of plain JavaScript stands.
- **Compatibility modes:** `extended` (the default) and `base`. The only difference is that `extended` adds the `global` alias. Set the mode with `--compatibility-mode` or `K6_COMPATIBILITY_MODE`.

### Built-in modules the docs list

`k6`, `k6/http`, `k6/metrics`, `k6/data`, `k6/execution`, `k6/encoding`, `k6/crypto`, `k6/timers`, `k6/html`, `k6/secrets`, `k6/websockets`, `k6/net/grpc`, `k6/browser`, `k6/experimental/*` (`csv`, `fs`, `streams`).

- The `k6/crypto` page says a better, standard API exists: the global WebCrypto `crypto` object. The page doesn't call `k6/crypto` deprecated, but prefer `crypto` for new code.
- The docs call `k6/experimental/*` modules stable, but warn they may introduce breaking changes.

### jslib

> **On CDP, don't import jslib by URL.** CDP's outbound proxy blocks `jslib.k6.io`. Add an `ADD --checksum=sha256:<hash> <url> ./vendor/<name>-<version>.js` line to the Dockerfile, which runs outside CDP at build time, and import the file with a relative path. `k6-summary` 0.0.2 and `k6-reporter` 3.0.4 are already there.

The docs list these jslib modules: `aws`, `httpx`, `k6chaijs`, `http-instrumentation-pyroscope`, `http-instrumentation-tempo`, `testing`, `totp`, `utils`. Imports always take the form `https://jslib.k6.io/<lib>/<version>/index.js`. Some path names differ from the list names, for example `utils` is `k6-utils`. The `k6-summary` and `papaparse` modules are used in the docs' examples but don't appear on the jslib index page.

## Test data

### SharedArray

- Create it **only in the init context**. The callback **must return an array**. The array is read-only, so it can't be used to pass data between VUs.
- k6 loads the data once and every VU shares it, rather than each VU holding its own copy.
- Supported operations: `length`, `arr[i]` and `for...of`. **`.map()` and `.filter()` return normal arrays** and lose the benefit, so filter inside the callback instead.
- Don't return a SharedArray from `setup()`, and don't `JSON.stringify` it. Either one copies the whole array into every VU.
- Don't wrap one large object in a single-element array.
- For small data sets, SharedArray can be slower. The docs' benchmark shows gains at around 10k rows and above.
- `open()` works only in the init context, so call it inside the SharedArray callback. Paths are relative to the script.

```javascript
// Downloaded by the Dockerfile from https://jslib.k6.io/papaparse/5.1.1/index.js
import papaparse from '../../vendor/papaparse-5.1.1.js'
import { SharedArray } from 'k6/data'

const searchTerms = new SharedArray('search terms', () =>
  JSON.parse(open('../data/search-terms.json')),
)

const guides = new SharedArray('guides', () =>
  papaparse.parse(open('../data/guides.csv'), { header: true }).data,
)
```

### Choosing records per VU or iteration

Use `k6/execution`:

| Goal | Executor | Index |
| --- | --- | --- |
| Use each record exactly once | `shared-iterations` with `iterations: data.length` | `data[scenario.iterationInTest]` |
| Give each VU its own record | `per-vu-iterations` | `data[vu.idInTest - 1]` (`idInTest` starts at 1) |
| Round-robin without collisions | `constant-vus` | `data[scenario.iterationInTest % data.length]` |
| Random choice, which defeats caches | any | `randomItem(data)` from `k6-utils` |

`scenario.iterationInTest` is unique within a scenario, not across the whole test.
