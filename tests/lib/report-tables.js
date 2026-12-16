/**
 * The tables added to the HTML report: what was tested, and the guides the
 * run used by size.
 *
 * @module report-tables
 */
import * as guideSizes from './guide-sizes.js'
import * as thresholdResults from './threshold-results.js'

const BYTES_PER_KB = 1024
const BYTES_PER_MB = BYTES_PER_KB * 1024

const RESULT_CLASSES = {
  [thresholdResults.PASS]: 'tested-pass',
  [thresholdResults.FAIL]: 'tested-fail',
  [thresholdResults.NOT_TESTED]: 'tested-none'
}

const TABLE_STYLES = `
  .added thead { background: #5b21b6; }
  .added caption { text-align: left; padding-bottom: 1rem; }
  .added tbody th { padding: 1rem; text-align: left; font-size: 0.9rem;
    font-weight: 500; border-bottom: 1px solid #e2e8f0; }
  .tested-pass { color: #22543d; font-weight: 600; }
  .tested-fail { color: #9b2c2c; font-weight: 700; }
  .tested-none { color: #4a5568; }
  .added-details { margin: 1rem 0; }
  .added-details summary { cursor: pointer; font-weight: 600; }
`

const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;'
}

/**
 * Escapes text for HTML and XML.
 *
 * @param {string} text - The text.
 * @returns {string} The escaped text.
 */
function escapeMarkup (text) {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character])
}

/**
 * Counts the results of one kind.
 *
 * @param {ReturnType<typeof thresholdResults.fromSummary>} results - The
 *   results.
 * @param {string} wanted - PASS, FAIL or NOT_TESTED.
 * @returns {number} How many.
 */
function countOf (results, wanted) {
  return results.filter(({ result }) => result === wanted).length
}

/**
 * The "What was tested" table.
 *
 * @param {ReturnType<typeof thresholdResults.fromSummary>} results - The
 *   results.
 * @returns {string} HTML.
 */
function testedTable (results) {
  const rows = results.map(({ test, target, actual, result }) => `
    <tr>
      <th scope="row">${escapeMarkup(test)}</th>
      <td>${escapeMarkup(target)}</td>
      <td>${escapeMarkup(actual)}</td>
      <td class="${RESULT_CLASSES[result]}">${result}</td>
    </tr>`)

  return `
    <h2>What was tested</h2>
    <table class="added">
      <caption>
        ${countOf(results, thresholdResults.PASS)} passed,
        ${countOf(results, thresholdResults.FAIL)} failed,
        ${countOf(results, thresholdResults.NOT_TESTED)} not tested.
        "Not tested" means the run recorded nothing to measure, which doesn't
        fail the run.
      </caption>
      <thead>
        <tr>
          <th scope="col">Test</th>
          <th scope="col">Target</th>
          <th scope="col">Actual</th>
          <th scope="col">Result</th>
        </tr>
      </thead>
      <tbody>${rows.join('')}
      </tbody>
    </table>
    `
}

/**
 * Formats a size.
 *
 * @param {number} bytes - The size.
 * @returns {string} Such as `224 KB` or `13.4 MB`.
 */
function formatBytes (bytes) {
  return bytes < BYTES_PER_MB
    ? `${Math.round(bytes / BYTES_PER_KB)} KB`
    : `${(bytes / BYTES_PER_MB).toFixed(1)} MB`
}

/**
 * The smallest and largest of some sizes.
 *
 * @param {number[]} sizes - Bytes.
 * @returns {string} Such as `147 KB to 13.4 MB`, or one size if they match.
 */
function formatRange (sizes) {
  const least = formatBytes(Math.min(...sizes))
  const most = formatBytes(Math.max(...sizes))

  return least === most ? least : `${least} to ${most}`
}

/**
 * A trend's 95th percentile.
 *
 * @param {object} [metric] - The k6 metric.
 * @returns {string} Such as `103.4 ms`, or `no data`.
 */
function p95Of (metric) {
  return metric && thresholdResults.hasSamples(metric)
    ? thresholdResults.formatValue(metric.values['p(95)'], metric)
    : 'no data'
}

/**
 * One size's row: its guides, how often they were opened and how long that
 * took.
 *
 * @param {string} size - One of GUIDE_SIZES.
 * @param {object[]} guides - The guides of that size.
 * @param {object} metrics - k6's metrics.
 * @returns {string} HTML.
 */
function sizeRow (size, guides, metrics) {
  const filter = `{type:guide,guide_size:${size}}`
  const opens = metrics[`http_reqs${filter}`]?.values.count ?? 0

  return `
    <tr>
      <th scope="row">${size[0].toUpperCase()}${size.slice(1)}</th>
      <td>${guides.length}</td>
      <td>${formatRange(guides.map(guideSizes.totalBytes))}</td>
      <td>${opens}</td>
      <td>${p95Of(metrics[`http_req_duration${filter}`])}</td>
      <td>${p95Of(metrics[`guide_full_load{guide_size:${size}}`])}</td>
    </tr>`
}

/**
 * The guides the run used: a summary by size, and each guide's own figures,
 * largest first. Nothing for a run that measured no guides, such as upload.
 *
 * @param {object} data - k6's end-of-test data.
 * @returns {string} HTML.
 */
function guideSizeTables (data) {
  const guides = data.setup_data?.guides || []

  if (guides.length === 0) {
    return ''
  }

  const sizeRows = guideSizes.GUIDE_SIZES
    .map((size) => [size, guides.filter((guide) => guide.size === size)])
    .filter(([, sized]) => sized.length > 0)
    .map(([size, sized]) => sizeRow(size, sized, data.metrics))

  const guideRows = [...guides]
    .sort((a, b) => guideSizes.totalBytes(b) - guideSizes.totalBytes(a))
    .map((guide) => `
    <tr>
      <th scope="row">${escapeMarkup(guide.title)}</th>
      <td>${guide.size}</td>
      <td>${guide.sections.length}</td>
      <td>${formatBytes(guide.pageBytes)}</td>
      <td>${guide.imageCount}</td>
      <td>${formatBytes(guide.imageBytes)}</td>
    </tr>`)

  return `
    <h2>Guides by size</h2>
    <table class="added">
      <caption>
        Each size is a third of the guides found, by page plus images. The
        timings have no targets of their own.
      </caption>
      <thead>
        <tr>
          <th scope="col">Size</th>
          <th scope="col">Guides</th>
          <th scope="col">Page plus images</th>
          <th scope="col">Times opened</th>
          <th scope="col">Page, 95% within</th>
          <th scope="col">Page plus images, 95% within</th>
        </tr>
      </thead>
      <tbody>${sizeRows.join('')}
      </tbody>
    </table>
    <details class="added-details">
      <summary>Size of each guide</summary>
      <table class="added">
        <thead>
          <tr>
            <th scope="col">Guide</th>
            <th scope="col">Size</th>
            <th scope="col">Sections</th>
            <th scope="col">Page</th>
            <th scope="col">Images</th>
            <th scope="col">Size of images</th>
          </tr>
        </thead>
        <tbody>${guideRows.join('')}
        </tbody>
      </table>
    </details>
    `
}

export {
  countOf,
  escapeMarkup,
  guideSizeTables,
  TABLE_STYLES,
  testedTable
}
