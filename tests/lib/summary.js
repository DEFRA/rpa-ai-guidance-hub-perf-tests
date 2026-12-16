/**
 * The run's report files. k6-reporter's page shows thresholds only as a count
 * and by raw metric name, so tables of the run, its load, what was tested and
 * the guides used are added to it.
 *
 * @module summary
 */
import { htmlReport } from '../../vendor/k6-reporter-3.0.4.js'
import { textSummary } from '../../vendor/k6-summary-0.0.2.js'

import { RESULTS_DIR } from './config.js'
import {
  countOf,
  escapeMarkup,
  guideSizeTables,
  TABLE_STYLES,
  testedTable
} from './report-tables.js'
import { loadTable, runDetailsTable } from './run-report.js'
import {
  FAIL,
  NOT_TESTED,
  thresholdResults
} from './threshold-results.js'

/** Where k6-reporter's page ends its headline figures and starts its tabs. */
const TABLE_POSITION = '<!-- Tabs Section -->'

/**
 * k6-reporter's page with our tables added.
 *
 * @param {object} data - k6's end-of-test data.
 * @param {ReturnType<typeof thresholdResults>} results - The results.
 * @param {object} scenarios - The profile's k6 scenarios.
 * @returns {string} HTML.
 */
function reportPage (data, results, scenarios) {
  const added = [
    `<style>${TABLE_STYLES}</style>`,
    runDetailsTable(data, scenarios),
    loadTable(data, scenarios),
    testedTable(results),
    guideSizeTables(data)
  ].join('')

  return htmlReport(data).replace(
    TABLE_POSITION,
    (position) => added + position
  )
}

/**
 * JUnit with one test case per threshold, named as in the table. The class
 * name is the k6 metric, to find it in summary.json.
 *
 * @param {ReturnType<typeof thresholdResults>} results - The results.
 * @returns {string} XML.
 */
function junitReport (results) {
  const outcome = ({ actual, result }) => {
    if (result === FAIL) {
      return `<failure message="${escapeMarkup(`actual: ${actual}`)}" />`
    }

    return result === NOT_TESTED ? '<skipped />' : ''
  }

  const cases = results.map((each) => {
    const name = escapeMarkup(`${each.test}, target ${each.target}`)
    const metric = escapeMarkup(each.key)

    return `<testcase classname="${metric}" name="${name}">` +
      `${outcome(each)}</testcase>`
  })

  const totals = `tests="${results.length}" ` +
    `failures="${countOf(results, FAIL)}" ` +
    `skipped="${countOf(results, NOT_TESTED)}"`

  return [
    '<?xml version="1.0"?>',
    `<testsuites ${totals}>`,
    `<testsuite name="k6 thresholds" ${totals}>`,
    ...cases,
    '</testsuite>',
    '</testsuites>'
  ].join('\n')
}

/**
 * Builds the handleSummary that writes the run's report: index.html (the page
 * the CDP Portal shows from the root of the published results), plus JSON and
 * JUnit. Defining handleSummary turns off k6's default summary, so the text
 * summary is written to stdout here instead.
 *
 * @param {object} scenarios - The profile's k6 scenarios.
 * @param {string} [outDir] - Directory to write to.
 * @returns {(data: object) => Record<string, string>} The handleSummary.
 */
function buildHandleSummary (scenarios, outDir = RESULTS_DIR) {
  return function handleSummary (data) {
    const results = thresholdResults(data)

    return {
      stdout: textSummary(data, { indent: ' ', enableColors: true }),
      [`${outDir}/index.html`]: reportPage(data, results, scenarios),
      [`${outDir}/summary.json`]: JSON.stringify(data, null, 2),
      [`${outDir}/junit.xml`]: junitReport(results)
    }
  }
}

export { buildHandleSummary }
