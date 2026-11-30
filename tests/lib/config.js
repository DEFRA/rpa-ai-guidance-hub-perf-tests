// CDP service name for each part of the Hub under test.
const SERVICES = {
  ui: 'rpa-ai-guidance-hub-ui',
  api: 'rpa-ai-guidance-hub-api',
  search: 'rpa-ai-guidance-hub-search'
}

const REQUEST_TIMEOUT = '60s'

/**
 * The CDP environment the suite runs against, for example `perf-test`.
 *
 * @returns {string} The value of ENVIRONMENT.
 * @throws {Error} If ENVIRONMENT is not set.
 */
function environment () {
  const value = __ENV.ENVIRONMENT

  if (!value) {
    throw new Error('ENVIRONMENT is required, e.g. -e ENVIRONMENT=perf-test')
  }

  return value
}

/**
 * Base URL for a service. Uses `<SERVICE>_BASE_URL` (e.g. `UI_BASE_URL`) if
 * set, otherwise the service's own CDP host.
 *
 * @param {'ui' | 'api' | 'search'} service - Which service.
 * @returns {string} Base URL with no trailing slash.
 * @throws {Error} If the service is unknown.
 */
function baseUrl (service) {
  const name = SERVICES[service]

  if (!name) {
    const known = Object.keys(SERVICES).join(', ')
    throw new Error(`Unknown service '${service}'. Expected one of: ${known}`)
  }

  const override = __ENV[`${service.toUpperCase()}_BASE_URL`]
  if (override) {
    return override.replace(/\/$/, '')
  }

  return `https://${name}.${environment()}.cdp-int.defra.cloud`
}

const PROFILE = __ENV.PROFILE || 'smoke'

const RESULTS_DIR = __ENV.RESULTS_DIR || 'results'

const httpParams = {
  timeout: REQUEST_TIMEOUT
}

export { baseUrl, environment, httpParams, PROFILE, RESULTS_DIR }
