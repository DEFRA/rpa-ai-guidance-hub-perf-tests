/**
 * Settings for the suite, all from `__ENV` with safe defaults. Bad values
 * fail the run at init.
 *
 * @module config
 */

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

/**
 * A number from `__ENV`, or its default when unset.
 *
 * @param {string} name - Variable name.
 * @param {number} fallback - Default when unset or empty.
 * @param {object} [limits] - Allowed range.
 * @param {number} [limits.min] - Smallest allowed value.
 * @param {number} [limits.max] - Largest allowed value.
 * @param {boolean} [limits.integer] - Whether it must be a whole number.
 * @returns {number} The value.
 * @throws {Error} If the value is not a number or is out of range.
 */
function numberSetting (name, fallback, limits = {}) {
  const { min = 0, max = Number.MAX_SAFE_INTEGER, integer = false } = limits
  const raw = __ENV[name]
  const value = raw === undefined || raw === '' ? fallback : Number(raw)

  const valid = Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (!integer || Number.isInteger(value))

  if (!valid) {
    const kind = integer ? 'a whole number' : 'a number'
    throw new Error(
      `${name} must be ${kind} from ${min} to ${max}, got '${raw}'`
    )
  }

  return value
}

/**
 * A share (a fraction from 0 to 1) from `__ENV`.
 *
 * @param {string} name - Variable name.
 * @param {number} fallback - Default when unset.
 * @returns {number} The share.
 * @throws {Error} If the value is not from 0 to 1.
 */
function shareSetting (name, fallback) {
  return numberSetting(name, fallback, { min: 0, max: 1 })
}

/**
 * A `true` or `false` setting from `__ENV`.
 *
 * @param {string} name - Variable name.
 * @param {boolean} fallback - Default when unset.
 * @returns {boolean} The value.
 * @throws {Error} If the value is neither `true` nor `false`.
 */
function booleanSetting (name, fallback) {
  const raw = __ENV[name]

  if (raw === undefined || raw === '') {
    return fallback
  }

  if (raw !== 'true' && raw !== 'false') {
    throw new Error(`${name} must be 'true' or 'false', got '${raw}'`)
  }

  return raw === 'true'
}

/** Lower case, so PROFILE can be given in any case. */
const PROFILE = (__ENV.PROFILE || 'smoke').toLowerCase()

const RESULTS_DIR = __ENV.RESULTS_DIR || 'results'

const IS_SMOKE = PROFILE === 'smoke'

const TEST_GUIDE_TITLE_PREFIX = 'PERF TEST'

const CDP_UPLOADER_BROWSER_URL = (__ENV.CDP_UPLOADER_BROWSER_URL || '')
  .replace(/\/$/, '')

if (CDP_UPLOADER_BROWSER_URL &&
  !/^https?:\/\/[^/]+$/.test(CDP_UPLOADER_BROWSER_URL)) {
  throw new Error(
    'CDP_UPLOADER_BROWSER_URL must be an origin such as ' +
    `http://cdp-uploader:7337, got '${CDP_UPLOADER_BROWSER_URL}'`
  )
}

const DEBUG = booleanSetting('DEBUG', false)

// The CDP environments where the UI allows the perf test sign-in, as its
// own config does. The UI there uses Entra, so the suite needs the secret.
const SIGN_IN_SECRET_ENVIRONMENTS = ['dev', 'test', 'perf-test']

// Sent on sign-in so the UI signs in its perf test user. Never logged.
const PERF_TEST_SIGN_IN_SECRET = __ENV.PERF_TEST_SIGN_IN_SECRET || ''

if (SIGN_IN_SECRET_ENVIRONMENTS.includes(environment()) &&
  !PERF_TEST_SIGN_IN_SECRET) {
  throw new Error(
    `PERF_TEST_SIGN_IN_SECRET is required on ${environment()}. Set it as a ` +
    'secret on this suite in the CDP Portal, with the same value as the ' +
    "UI's secret in that environment"
  )
}

const httpParams = {
  timeout: REQUEST_TIMEOUT
}

/**
 * Where to post an upload: the form's own action, with its origin replaced
 * by CDP_UPLOADER_BROWSER_URL when that is set.
 *
 * @param {string} action - The upload form's action.
 * @returns {string} The URL to post the file to.
 */
function uploaderUrl (action) {
  if (!CDP_UPLOADER_BROWSER_URL) {
    return action
  }

  return action.replace(/^https?:\/\/[^/]+/, CDP_UPLOADER_BROWSER_URL)
}

export {
  baseUrl,
  booleanSetting,
  DEBUG,
  environment,
  httpParams,
  IS_SMOKE,
  numberSetting,
  PERF_TEST_SIGN_IN_SECRET,
  PROFILE,
  RESULTS_DIR,
  shareSetting,
  TEST_GUIDE_TITLE_PREFIX,
  uploaderUrl
}
