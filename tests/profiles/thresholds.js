/**
 * Pass or fail thresholds, from the plan's targets table. Page and image
 * requests on their own are report-only; guide_full_load carries the
 * guide-open target, so a slow part shows without failing the run twice.
 * Search's target also applies to each kind of term, as common words cost
 * more than rare ones.
 *
 * @module thresholds
 */
import { TERM_KINDS } from '../lib/search.js'

const OVERALL = { p95: 1000, p99: 2000 }
const SIGN_IN = { p95: 1000, p99: 2000 }
const HUB = { p95: 500, p99: 1000 }
const SEARCH = { p95: 1000, p99: 2000 }
const GUIDE_OPEN = { p95: 800, p99: 1500 }

const ERROR_RATE = 0.01
const GUIDE_ERROR_RATE = 0.001
const CHECK_PASS_RATE = 0.99

// Long enough for a ramp to collect meaningful samples before an abort.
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
    ['hub_search', TERM_KINDS],
    ['guide_search', TERM_KINDS.filter((kind) => kind !== 'noResult')]
  ]

  return Object.fromEntries(searches.flatMap(([name, kinds]) =>
    kinds.map((kind) => [
      `http_req_duration{name:${name},term_kind:${kind}}`,
      durations(SEARCH)
    ])
  ))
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
 * Thresholds for a profile.
 *
 * @param {object} [options] - Options.
 * @param {boolean} [options.abortOnFail] - Stop the run when a critical
 *   threshold fails: for soak runs.
 * @returns {object} k6 thresholds.
 */
function thresholds ({ abortOnFail = false } = {}) {
  const critical = abortOnFail ? aborting : (expressions) => expressions

  const perName = (names, target, errorRate) => Object.fromEntries(
    names.flatMap((name) => [
      ...(target
        ? [[`http_req_duration{name:${name}}`, durations(target)]]
        : []),
      [`http_req_failed{name:${name}}`, [`rate<${errorRate}`]]
    ])
  )

  return {
    http_req_duration: durations(OVERALL),
    http_req_failed: critical([`rate<${ERROR_RATE}`]),
    checks: critical([`rate>${CHECK_PASS_RATE}`]),
    dropped_iterations: ['count<1'],
    guide_full_load: critical(durations(GUIDE_OPEN)),
    ...perName(['sign_in'], SIGN_IN, ERROR_RATE),
    ...perName(['hub', 'hub_pinned', 'hub_recently_opened'], HUB, ERROR_RATE),
    ...perName(['hub_search', 'guide_search'], SEARCH, ERROR_RATE),
    ...searchByTermKind(),
    ...perName(
      ['guide_page', 'guide_page_with_search'], null, GUIDE_ERROR_RATE
    ),
    ...perName(['guide_image'], null, ERROR_RATE)
  }
}

export { thresholds }
