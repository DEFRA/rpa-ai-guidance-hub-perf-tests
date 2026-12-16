/**
 * Pass or fail thresholds, from the plan's targets table. The guide-open
 * target applies to the guide page request, as the team decided (discovery
 * §12, question 8). Images have no target yet, and guide_full_load (page
 * plus images) is report-only. Search's target also applies to each kind of
 * term, as common words cost more than rare ones.
 *
 * The overall targets count only the scenarios' work (`phase:load`), so
 * setup()'s discovery can't move them. Setup's own checks must all pass.
 *
 * @module thresholds
 */
import * as guideSizes from '../lib/guide-sizes.js'
import * as requests from '../lib/requests.js'
import * as search from '../lib/search.js'
import * as thresholdResults from '../lib/threshold-results.js'

const OVERALL = { p95: 1000, p99: 2000 }
const SIGN_IN = { p95: 1000, p99: 2000 }
const HUB = { p95: 500, p99: 1000 }
const SEARCH = { p95: 1000, p99: 2000 }
const GUIDE_OPEN = { p95: 800, p99: 1500 }

const ERROR_RATE = 0.01
const CHECK_PASS_RATE = 0.99

const UPLOAD_SCENARIO = 'upload_guide'

const ABORT_DELAY = '1m'

/**
 * A duration threshold for a target.
 *
 * @param {{ p95: number, p99: number }} target - Milliseconds.
 * @returns {string[]} The expressions.
 */
function durations (target) {
  return [`p(95)<${target.p95}`, `p(99)<${target.p99}`]
}

/**
 * Search's duration target for each kind of term.
 *
 * @returns {object} Thresholds keyed by search name and term kind.
 */
function searchByTermKind () {
  const searches = [
    ['hub_search', search.TERM_KINDS],
    ['guide_search', search.TERM_KINDS.filter((kind) => kind !== 'noResult')]
  ]

  return Object.fromEntries(searches.flatMap(([name, kinds]) =>
    kinds.map((kind) => [
      `http_req_duration{name:${name},term_kind:${kind}}`,
      durations(SEARCH)
    ])
  ))
}

/**
 * Each size of guide must be opened, so a run can't pass without covering
 * them all. The timings are for the report and can't fail: the plan has no
 * target for a size, and k6 only reports a tag's figures if it has a
 * threshold.
 *
 * @returns {object} Thresholds keyed by metric and guide size.
 */
function guideSizeCoverage () {
  const { trend } = thresholdResults.REPORT_ONLY

  return Object.fromEntries(guideSizes.GUIDE_SIZES.flatMap((size) => [
    [`http_reqs{type:guide,guide_size:${size}}`, ['count>0']],
    [`http_req_duration{type:guide,guide_size:${size}}`, [trend]],
    [`guide_full_load{guide_size:${size}}`, [trend]]
  ]))
}

/**
 * Each scenario's completed and dropped iterations, for the report's load
 * table. They can't fail.
 *
 * @param {string[]} scenarios - Scenario names.
 * @returns {object} Thresholds keyed by metric and scenario.
 */
function loadFigures (scenarios) {
  return Object.fromEntries(scenarios.flatMap((scenario) =>
    ['iterations', 'dropped_iterations'].map((metric) =>
      [scoped(metric, { scenario }), [thresholdResults.REPORT_ONLY.counter]]
    )
  ))
}

/**
 * A metric's name filtered to a tag, for a threshold's key.
 *
 * @param {string} metric - The metric.
 * @param {object} tags - One tag and its value.
 * @returns {string} The key, such as `checks{phase:load}`.
 */
function scoped (metric, tags) {
  const [[key, value]] = Object.entries(tags)
  return `${metric}{${key}:${value}}`
}

/**
 * Wraps expressions so they stop the run when crossed.
 *
 * @param {string[]} expressions - Threshold expressions.
 * @returns {object[]} Long-form thresholds.
 */
function aborting (expressions) {
  return expressions.map((threshold) => ({
    threshold,
    abortOnFail: true,
    delayAbortEval: ABORT_DELAY
  }))
}

/**
 * Thresholds for a reader profile.
 *
 * @param {object} [options] - Options.
 * @param {boolean} [options.abortOnFail] - Stop the run when a critical
 *   threshold fails: for soak runs.
 * @returns {object} k6 thresholds.
 */
function forReaders ({ abortOnFail = false } = {}) {
  const critical = abortOnFail ? aborting : (expressions) => expressions

  function perName (names, target, errorRate, wrap = (e) => e) {
    return Object.fromEntries(names.flatMap((name) => [
      ...(target
        ? [[`http_req_duration{name:${name}}`, wrap(durations(target))]]
        : []),
      [`http_req_failed{name:${name}}`, [`rate<${errorRate}`]]
    ]))
  }

  const { LOAD_TAGS, SETUP_TAGS } = requests

  return {
    [scoped('http_req_duration', LOAD_TAGS)]: durations(OVERALL),
    [scoped('http_req_failed', LOAD_TAGS)]: critical([`rate<${ERROR_RATE}`]),
    [scoped('checks', LOAD_TAGS)]: critical([`rate>${CHECK_PASS_RATE}`]),
    [scoped('checks', SETUP_TAGS)]: ['rate==1.0'],
    dropped_iterations: ['count<1'],
    ...perName(['sign_in'], SIGN_IN, ERROR_RATE),
    ...perName(['hub', 'hub_pinned', 'hub_recently_opened'], HUB, ERROR_RATE),
    ...perName(['hub_search', 'guide_search'], SEARCH, ERROR_RATE),
    ...searchByTermKind(),
    ...perName(
      ['guide_page', 'guide_page_with_search'],
      GUIDE_OPEN,
      ERROR_RATE,
      critical
    ),
    ...perName(['guide_image'], null, ERROR_RATE),
    ...guideSizeCoverage()
  }
}

/**
 * Thresholds for the upload profile: every check must pass, and every upload
 * must end with search finding it. Its timings have no targets, so they are
 * report-only.
 *
 * @returns {object} k6 thresholds.
 */
function forUpload () {
  return {
    [scoped('http_req_failed', requests.LOAD_TAGS)]: [`rate<${ERROR_RATE}`],
    [scoped('checks', requests.LOAD_TAGS)]: ['rate==1.0'],
    upload_completed: ['rate==1.0']
  }
}

export { forReaders, forUpload, loadFigures, scoped, UPLOAD_SCENARIO }
