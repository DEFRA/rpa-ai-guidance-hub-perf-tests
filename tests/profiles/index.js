/**
 * Load profiles. Each maps a PROFILE name to k6 scenarios and thresholds;
 * a level is part of the name because the CDP Portal passes only PROFILE.
 * Shapes follow the plan's load profiles table, shortened to keep each run
 * under an hour.
 *
 * Two reader scenarios run together, both `ramping-arrival-rate`:
 * morning-arrival, where an iteration is a caseworker signing in, and the
 * guide switch (switcher, plus single-guide by weight), where an iteration
 * is one switch.
 *
 * @module profiles
 */
import {
  LAUNCH_USERS,
  LUNCH_BUMP,
  SINGLE_GUIDE_WEIGHT,
  SMOKE_UPLOAD,
  SOAK_ACTIVE_SHARE,
  SWITCHER_WEIGHT,
  UAT_ACTIVE_SHARE,
  UAT_USERS,
  UPLOAD_INTERVAL_S
} from '../lib/settings.js'
import {
  daytimeArrivalsPerHour,
  MORNING_ARRIVAL_S,
  morningArrivalsPerHour,
  rate,
  RATE_UNIT,
  SINGLE_GUIDE_S,
  SWITCHER_S,
  switchesPerHour,
  UPLOAD_S,
  vusFor
} from './load-model.js'
import { thresholds } from './thresholds.js'

// The plan holds 30 min; 10 is enough at launch's scale. Sign-ins hold for
// the same 10 min: the morning window still sets their rate.
const SPIKE_RAMP = 2 * 60
const SPIKE_HOLD = 10 * 60
const RAMP_DOWN = 2 * 60

// The plan says 1–2 hours; 30 min is our choice.
const SOAK_RAMP = 2 * 60
const SOAK_MORNING = 8 * 60
const SOAK_BUMP_RAMP = 2 * 60
const SOAK_LUNCH = 6 * 60
const SOAK_AFTERNOON = 8 * 60
const SOAK_S = SOAK_RAMP + SOAK_MORNING + 2 * SOAK_BUMP_RAMP + SOAK_LUNCH +
  SOAK_AFTERNOON + RAMP_DOWN

const SMOKE_READER_MAX_DURATION = '2m'

// A second switch proves the session lasts from one iteration to the next.
const SMOKE_SWITCHES = 2
const SMOKE_UPLOAD_MAX_DURATION = '8m'

const COMMON_OPTIONS = {
  // k6 otherwise empties the cookie jar each iteration, losing the session.
  noCookiesReset: true,
  setupTimeout: '5m',
  teardownTimeout: '2m',
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  userAgent: 'rpa-ai-guidance-hub-perf-tests (k6)'
}

/**
 * A stage, with its duration in seconds.
 *
 * @param {number} seconds - How long the stage takes.
 * @param {number} perHour - Rate to reach by its end.
 * @returns {{ duration: string, target: number }} The stage.
 */
function stage (seconds, perHour) {
  return { duration: `${seconds}s`, target: perHour }
}

/**
 * A ramping-arrival-rate scenario.
 *
 * @param {string} exec - Journey function exported from main.js.
 * @param {{ duration: string, target: number }[]} stages - Rates an hour.
 * @param {number} iterationS - Expected iteration length, for VU sizing.
 * @returns {object} The scenario.
 */
function arrivals (exec, stages, iterationS) {
  const rated = stages.map((each) => ({
    duration: each.duration,
    target: each.target === 0 ? 0 : rate(each.target)
  }))
  const peak = Math.max(...rated.map((each) => each.target))

  return {
    executor: 'ramping-arrival-rate',
    exec,
    startRate: 0,
    timeUnit: RATE_UNIT,
    stages: rated,
    preAllocatedVUs: vusFor(peak, iterationS)
  }
}

/**
 * The two reader scenarios. Guide switches split between switcher and
 * single-guide by their weights; a journey weighted 0 is left out.
 *
 * @param {object[]} arrivalStages - morning-arrival's stages.
 * @param {object[]} switchStages - Stages for all guide switches.
 * @returns {object} k6 scenarios.
 */
function readerScenarios (arrivalStages, switchStages) {
  const switchJourneys = [
    ['switcher', 'switcher', SWITCHER_WEIGHT, SWITCHER_S],
    ['single_guide', 'singleGuide', SINGLE_GUIDE_WEIGHT, SINGLE_GUIDE_S]
  ].filter(([, , weight]) => weight > 0)

  const weighted = (weight) => switchStages.map((each) => ({
    ...each,
    target: each.target * weight
  }))

  return {
    morning_arrival: arrivals('morningArrival', arrivalStages,
      MORNING_ARRIVAL_S),
    ...Object.fromEntries(switchJourneys.map(([name, exec, weight, s]) => [
      name,
      arrivals(exec, weighted(weight), s)
    ]))
  }
}

/**
 * Spike: the 9am rush. morning-arrival ramps to the morning window's rate
 * and switching to the full day's rate; both hold, then ramp down. The docs
 * call this shape (with a plateau) an average-load test, not a spike test.
 *
 * @param {number} levelUsers - The level's expected users.
 * @returns {object} k6 options.
 */
function spike (levelUsers) {
  const arrivalPeak = morningArrivalsPerHour(levelUsers)
  const switchPeak = switchesPerHour(levelUsers)

  return {
    scenarios: readerScenarios(
      [
        stage(SPIKE_RAMP, arrivalPeak),
        stage(SPIKE_HOLD, arrivalPeak),
        stage(RAMP_DOWN, 0)
      ],
      [
        stage(SPIKE_RAMP, switchPeak),
        stage(SPIKE_HOLD, switchPeak),
        stage(RAMP_DOWN, 0)
      ]
    ),
    thresholds: thresholds()
  }
}

/**
 * The upload scenario: one upload every UPLOAD_INTERVAL_S. The rate is our
 * choice: the plan leaves upload out of scope.
 *
 * @param {number} startS - When to start, in seconds.
 * @param {number} durationS - How long to run, in seconds.
 * @returns {object} The scenario.
 */
function uploads (startS, durationS) {
  return {
    executor: 'constant-arrival-rate',
    exec: 'uploadGuide',
    rate: 1,
    timeUnit: `${UPLOAD_INTERVAL_S}s`,
    startTime: `${startS}s`,
    duration: `${durationS}s`,
    preAllocatedVUs: vusFor(3600 / UPLOAD_INTERVAL_S, UPLOAD_S)
  }
}

/**
 * Soak: a working day, compressed. Mostly switching by the level's active
 * users, a light trickle of later sign-ins, the lunchtime bump on both, and
 * optionally uploads throughout, to see conversion and indexing cost beside
 * readers. The docs call this a soak test.
 *
 * @param {number} levelUsers - The level's expected users.
 * @param {object} [options] - Options.
 * @param {number} [options.activeShare] - Share of them reading guides at a
 *   time.
 * @param {boolean} [options.withUploads] - Run the upload scenario too.
 * @returns {object} k6 options.
 */
function soak (levelUsers, {
  activeShare = SOAK_ACTIVE_SHARE,
  withUploads = true
} = {}) {
  const day = (base) => [
    stage(SOAK_RAMP, base),
    stage(SOAK_MORNING, base),
    stage(SOAK_BUMP_RAMP, base * LUNCH_BUMP),
    stage(SOAK_LUNCH, base * LUNCH_BUMP),
    stage(SOAK_BUMP_RAMP, base),
    stage(SOAK_AFTERNOON, base),
    stage(RAMP_DOWN, 0)
  ]

  return {
    scenarios: {
      ...readerScenarios(
        day(daytimeArrivalsPerHour(levelUsers)),
        day(switchesPerHour(levelUsers * activeShare))
      ),
      ...(withUploads
        ? {
            upload_guide: uploads(SOAK_RAMP, SOAK_S - SOAK_RAMP - RAMP_DOWN)
          }
        : {})
    },
    thresholds: thresholds({ abortOnFail: true })
  }
}

/**
 * One pass through each reader journey on one VU, and two guide switches,
 * to prove the scripts, checks, sessions and report work. The upload
 * journey runs too only with SMOKE_UPLOAD=true.
 *
 * @returns {object} k6 options.
 */
function smoke () {
  const once = (exec, maxDuration, iterations = 1) => ({
    executor: 'per-vu-iterations',
    exec,
    vus: 1,
    iterations,
    maxDuration
  })

  return {
    scenarios: {
      morning_arrival: once('morningArrival', SMOKE_READER_MAX_DURATION),
      switcher: once('switcher', SMOKE_READER_MAX_DURATION, SMOKE_SWITCHES),
      single_guide: once('singleGuide', SMOKE_READER_MAX_DURATION),
      ...(SMOKE_UPLOAD
        ? { upload_guide: once('uploadGuide', SMOKE_UPLOAD_MAX_DURATION) }
        : {})
    },
    thresholds: {
      ...thresholds(),
      checks: ['rate==1.0'],
      http_req_failed: ['rate==0'],
      sign_in_again: ['count==0']
    }
  }
}

const PROFILES = {
  smoke,
  'spike-launch': () => spike(LAUNCH_USERS),
  'soak-launch': () => soak(LAUNCH_USERS),
  uat: () => soak(UAT_USERS, {
    activeShare: UAT_ACTIVE_SHARE,
    withUploads: false
  })
}

/**
 * k6 options for the named profile.
 *
 * @param {string} name - Profile name, from PROFILE.
 * @returns {object} k6 options with scenarios and thresholds.
 * @throws {Error} If the profile is unknown.
 */
function profileOptions (name) {
  if (PROFILES[name]) {
    return { ...COMMON_OPTIONS, ...PROFILES[name]() }
  }

  const known = Object.keys(PROFILES).join(', ')
  throw new Error(`Unknown profile '${name}'. Expected one of: ${known}`)
}

export { profileOptions }
