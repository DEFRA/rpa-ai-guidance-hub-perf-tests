/**
 * Turns the thresholds in k6's end-of-test data into plain-English results
 * for the report. Targets and figures come from the run itself, so they can't
 * drift from tests/profiles/thresholds.js. Only the labels live here: a
 * request or metric without one is shown by its k6 name.
 *
 * @module threshold-results
 */

/**
 * Thresholds that always pass, there only so k6 reports a tag's figures.
 * They are left out of the results, as they test nothing.
 */
const REPORT_ONLY = { counter: 'count>=0', trend: 'max>=0' }

const PASS = 'Pass'
const FAIL = 'Fail'
const NOT_TESTED = 'Not tested'

/** Failures first, and what the run never exercised last. */
const RESULT_ORDER = [FAIL, PASS, NOT_TESTED]

const REQUEST_LABELS = {
  sign_in: 'Sign in',
  hub: 'Hub page',
  hub_pinned: 'Pinned guides page',
  hub_recently_opened: 'Recently opened page',
  hub_search: 'Search all guides',
  guide_search: 'Search in a guide',
  guide_page: 'Open a guide',
  guide_page_with_search: 'Open a guide from a search',
  guide_image: 'Guide images'
}

const TAG_LABELS = {
  term_kind: {
    title: 'by guide title',
    heading: 'by section heading',
    word: 'by a word from a heading',
    generic: 'by a common word',
    noResult: 'for a word no guide has'
  },
  guide_open: {
    section: 'at a section',
    with_search: 'at the top'
  }
}

const METRIC_LABELS = {
  'checks{phase:load}': 'Checks during the journeys: passed',
  'checks{phase:setup}': 'Checks during setup and teardown: passed',
  'http_reqs{type:guide,guide_size:small}': 'Small guides: times opened',
  'http_reqs{type:guide,guide_size:medium}': 'Medium guides: times opened',
  'http_reqs{type:guide,guide_size:large}': 'Large guides: times opened',
  dropped_iterations: 'Journeys k6 could not start on time',
  'sign_in_again{phase:load}': 'Sessions lost during the journeys',
  upload_completed: 'Uploads that search then found'
}

const MEASURE_LABELS = {
  http_req_failed: 'failed requests',
  http_reqs: 'requests made'
}

const OPERATOR_LABELS = {
  '<': 'under ',
  '<=': 'at most ',
  '>': 'over ',
  '>=': 'at least ',
  '==': '',
  '===': '',
  '!=': 'not '
}

const METRIC_KEY = /^([^{]+)(?:\{(.*)\})?$/
const EXPRESSION = /^(.+?)\s*(<=|>=|===?|!=|<|>)\s*(.+)$/
const PERCENTILE = /^p\((.+)\)$/

/**
 * Splits a threshold's metric key into its metric and tags.
 *
 * @param {string} key - Such as `http_reqs{name:hub,phase:load}`.
 * @returns {{ metric: string, tags: Record<string, string> }} The parts.
 */
function parseKey (key) {
  const [, metric, filter = ''] = key.match(METRIC_KEY) || [null, key]

  const tags = filter.split(',').filter(Boolean).map((tag) => {
    const [name, ...value] = tag.split(':')
    return [name, value.join(':')]
  })

  return { metric, tags: Object.fromEntries(tags) }
}

/**
 * Names the requests a threshold covers.
 *
 * @param {Record<string, string>} tags - The threshold's tags.
 * @returns {string} Such as `Search all guides by guide title`.
 */
function requestLabel ({ name, phase, ...tags }) {
  const request = name
    ? REQUEST_LABELS[name] || name
    : 'All requests during the journeys'

  const details = Object.entries(tags).map(([tag, value]) =>
    TAG_LABELS[tag]?.[value] || `${tag}:${value}`
  )

  return [request, ...details].join(' ')
}

/**
 * Says what a threshold measures.
 *
 * @param {string} key - The metric key.
 * @param {string} statistic - Such as `p(95)` or `rate`.
 * @returns {string} Such as `Hub page: 95% of requests`.
 */
function testLabel (key, statistic) {
  if (METRIC_LABELS[key]) {
    return METRIC_LABELS[key]
  }

  const { metric, tags } = parseKey(key)
  const percentile = statistic.match(PERCENTILE)

  if (metric === 'http_req_duration' && percentile) {
    return `${requestLabel(tags)}: ${percentile[1]}% of requests`
  }

  if (MEASURE_LABELS[metric]) {
    return `${requestLabel(tags)}: ${MEASURE_LABELS[metric]}`
  }

  return `${key}: ${statistic}`
}

/**
 * Formats a value in its metric's unit.
 *
 * @param {number} value - The value.
 * @param {{ type: string, contains: string }} metric - The k6 metric.
 * @returns {string} Such as `103.4 ms`, `0.1%` or `3`.
 */
function formatValue (value, { type, contains }) {
  if (type === 'rate') {
    return `${Number((value * 100).toFixed(3))}%`
  }

  if (contains === 'time') {
    return `${Number(value.toFixed(1))} ms`
  }

  return String(Number(value.toFixed(3)))
}

/**
 * Whether the run recorded anything for a metric. k6 passes a threshold that
 * has no samples and reports its figures as zero. A count of zero is a real
 * answer, so counters always have samples.
 *
 * @param {{ type: string, values: Record<string, number> }} metric - The k6
 *   metric.
 * @returns {boolean} Whether there are samples.
 */
function hasSamples ({ type, values }) {
  if (type === 'rate') {
    return values.passes + values.fails > 0
  }

  if (type === 'trend') {
    return values.max !== 0
  }

  return true
}

/**
 * One threshold's result.
 *
 * @param {string} key - The metric key.
 * @param {object} metric - The k6 metric.
 * @param {string} expression - Such as `p(95)<500`.
 * @param {boolean} ok - Whether k6 passed it.
 * @returns {{ key: string, expression: string, test: string,
 *   target: string, actual: string, result: string }} The result.
 */
function thresholdResult (key, metric, expression, ok) {
  const [, statistic, operator, target] =
    expression.match(EXPRESSION) || [null, expression]

  const value = metric.values[statistic]
  const sampled = hasSamples(metric)
  const passed = sampled ? PASS : NOT_TESTED

  return {
    key,
    expression,
    test: testLabel(key, statistic),
    target: operator
      ? OPERATOR_LABELS[operator] + formatValue(Number(target), metric)
      : expression,
    actual: sampled && value !== undefined
      ? formatValue(value, metric)
      : 'no data',
    result: ok ? passed : FAIL
  }
}

/**
 * Every real threshold's result, failures first, then by name.
 *
 * @param {object} data - k6's end-of-test data.
 * @returns {ReturnType<typeof thresholdResult>[]} The results.
 */
function fromSummary (data) {
  const results = Object.entries(data.metrics).flatMap(([key, metric]) =>
    Object.entries(metric.thresholds || {})
      .filter(([expression]) =>
        !Object.values(REPORT_ONLY).includes(expression))
      .map(([expression, { ok }]) =>
        thresholdResult(key, metric, expression, ok)
      )
  )

  function order ({ result }) {
    return RESULT_ORDER.indexOf(result)
  }

  function compare (a, b) {
    return a < b ? -1 : Number(a > b)
  }

  return results.sort((a, b) =>
    order(a) - order(b) ||
    compare(a.test, b.test) ||
    compare(a.expression, b.expression)
  )
}

export {
  FAIL,
  formatValue,
  fromSummary,
  hasSamples,
  NOT_TESTED,
  PASS,
  REPORT_ONLY
}
