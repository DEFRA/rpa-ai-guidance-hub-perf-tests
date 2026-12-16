/**
 * The report's opening tables: which run this was, and whether it reached
 * the load its profile planned.
 *
 * @module run-report
 */
import * as config from './config.js'
import * as reportTables from './report-tables.js'

/** Where entrypoint.sh adds the dashboard's link, if k6 wrote a dashboard. */
const DASHBOARD_POSITION = '<!-- Dashboard link -->'

const UNIT_SECONDS = { s: 1, m: 60, h: 3600 }

const JOURNEY_LABELS = {
  morning_arrival: 'Morning arrival',
  switcher: 'Switching guides',
  single_guide: 'Single guide',
  upload_guide: 'Upload a guide'
}

/**
 * Reads a k6 duration of one unit, as the profiles write them.
 *
 * @param {string} duration - Such as `120s`, `2m` or `1h`.
 * @returns {number} Seconds.
 */
function secondsOf (duration) {
  return parseFloat(duration) * UNIT_SECONDS[duration.slice(-1)]
}

/**
 * Formats a length of time.
 *
 * @param {number} seconds - The length.
 * @returns {string} Such as `14 min` or `1 min 5 s`.
 */
function formatLength (seconds) {
  const whole = Math.round(seconds)
  const minutes = Math.floor(whole / UNIT_SECONDS.m)
  const rest = whole % UNIT_SECONDS.m

  return [
    minutes > 0 && `${minutes} min`,
    (rest > 0 || minutes === 0) && `${rest} s`
  ].filter(Boolean).join(' ')
}

/**
 * How long the profile plans to run.
 *
 * @param {object} scenarios - The profile's k6 scenarios.
 * @returns {string} The length, or the longest it may take when it ends
 *   after a set number of journeys.
 */
function plannedLength (scenarios) {
  const all = Object.values(scenarios)
  const longest = Math.max(...all.map(({ stages, maxDuration }) => stages
    ? stages.reduce((sum, { duration }) => sum + secondsOf(duration), 0)
    : secondsOf(maxDuration)
  ))
  const limit = all.some(({ stages }) => !stages) ? 'up to ' : ''

  return limit + formatLength(longest)
}

/**
 * How many journeys a scenario plans to start: for arrival rates, the area
 * under the stages' ramps.
 *
 * @param {object} scenario - A k6 scenario from the profiles.
 * @returns {number} Iterations.
 */
function plannedIterations ({ stages, startRate, timeUnit, vus, iterations }) {
  if (!stages) {
    return vus * iterations
  }

  const rates = [startRate, ...stages.map(({ target }) => target)]
  const started = stages.reduce((sum, { duration }, index) => {
    const meanRate = (rates[index] + rates[index + 1]) / 2
    return sum + meanRate * secondsOf(duration) / secondsOf(timeUnit)
  }, 0)

  return Math.round(started)
}

/**
 * Which run this was.
 *
 * @param {object} data - k6's end-of-test data.
 * @param {object} scenarios - The profile's k6 scenarios.
 * @returns {string} HTML.
 */
function runDetailsTable (data, scenarios) {
  const details = [
    ['Environment', config.environment()],
    ['Profile', config.PROFILE],
    ['Run ID', __ENV.RUN_ID],
    ['Planned length', plannedLength(scenarios)],
    ['Actual length', formatLength(data.state.testRunDurationMs / 1000)],
    ['Most virtual users at once', data.metrics.vus?.values.max]
  ].filter(([, value]) => value !== undefined && value !== '')

  const rows = details.map(([name, value]) => `
        <tr>
          <th scope="row">${name}</th>
          <td>${reportTables.escapeMarkup(String(value))}</td>
        </tr>`)

  return `
    <h2>About this run</h2>
    <table class="added">
      <tbody>${rows.join('')}
      </tbody>
    </table>
    ${DASHBOARD_POSITION}
    `
}

/**
 * Each journey's planned load against what the run managed.
 *
 * @param {object} data - k6's end-of-test data.
 * @param {object} scenarios - The profile's k6 scenarios.
 * @returns {string} HTML.
 */
function loadTable (data, scenarios) {
  function count (metric, name) {
    return data.metrics[`${metric}{scenario:${name}}`]?.values.count ?? 0
  }

  const rows = Object.entries(scenarios).map(([name, scenario]) => `
        <tr>
          <th scope="row">${reportTables.escapeMarkup(
            JOURNEY_LABELS[name] || name
          )}</th>
          <td>${plannedIterations(scenario)}</td>
          <td>${count('iterations', name)}</td>
          <td>${count('dropped_iterations', name)}</td>
        </tr>`)

  return `
    <h2>Load: planned and completed</h2>
    <table class="added">
      <caption>
        How many times each journey ran. Journeys still going when the load
        ends can be cut short, so completed may be a little under planned.
      </caption>
      <thead>
        <tr>
          <th scope="col">Journey</th>
          <th scope="col">Planned</th>
          <th scope="col">Completed</th>
          <th scope="col">Could not start on time</th>
        </tr>
      </thead>
      <tbody>${rows.join('')}
      </tbody>
    </table>
    `
}

export { loadTable, runDetailsTable }
