// Fetched into /opt/perftest/vendor when the image is built (see Dockerfile).
import { htmlReport } from '../../vendor/k6-reporter-3.0.4.js'
import { jUnit, textSummary } from '../../vendor/k6-summary-0.0.2.js'

import { RESULTS_DIR } from './config.js'

/**
 * Builds the handleSummary that writes the run's report: index.html (the page
 * the CDP Portal shows from the root of the published results), plus JSON and
 * JUnit. Defining handleSummary turns off k6's default summary, so the text
 * summary is written to stdout here instead.
 *
 * @param {string} [outDir] - Directory to write to.
 * @returns {(data: object) => Record<string, string>} The handleSummary.
 */
function buildHandleSummary (outDir = RESULTS_DIR) {
  return function handleSummary (data) {
    return {
      stdout: textSummary(data, { indent: ' ', enableColors: true }),
      [`${outDir}/index.html`]: htmlReport(data),
      [`${outDir}/summary.json`]: JSON.stringify(data, null, 2),
      [`${outDir}/junit.xml`]: jUnit(data)
    }
  }
}

export { buildHandleSummary }
