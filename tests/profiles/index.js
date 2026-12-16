/**
 * Load profiles. Each maps a PROFILE name to k6 scenarios and thresholds;
 * a level is part of the name because the CDP Portal passes only PROFILE.
 * Shapes follow the plan's load profiles table, shortened to keep each run
 * under an hour.
 *
 * Two reader scenarios run together, both `ramping-arrival-rate`:
 * morning-arrival, where an iteration is a caseworker signing in, and the
 * guide switch (switcher, plus single-guide by weight), where an iteration
 * is one switch. Uploads run only in their own profile.
 *
 * @module profiles
 */
import { LOAD_TAGS } from '../lib/requests.js'
import {
  LAUNCH_USERS,
  LUNCH_BUMP,
  SINGLE_GUIDE_WEIGHT,
  SOAK_ACTIVE_SHARE,
  SOAK_DURATION_S,
  SWITCHER_WEIGHT,
  UAT_ACTIVE_SHARE,
  UAT_USERS,
  UPLOAD_COUNT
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
  UPLOAD_MAX_S,
  vusFor
} from './load-model.js'
import {
  loadFigures,
  scoped,
  thresholds,
  UPLOAD_SCENARIO,
  uploadThresholds
} from './thresholds.js'

/** The plan holds 30 min; 10 is enough at launch's scale. */
const SPIKE_RAMP = 2 * 60
const SPIKE_HOLD = 10 * 60
const RAMP_DOWN = 2 * 60

const SOAK_RAMP = 2 * 60
const SOAK_BUMP_RAMP = 2 * 60
const SOAK_S = SOAK_DURATION_S
const SOAK_HOLDS_S = SOAK_S - SOAK_RAMP - 2 * SOAK_BUMP_RAMP - RAMP_DOWN
const SOAK_HOLD_PARTS = { morning: 8, lunch: 6, afternoon: 8 }
const SOAK_HOLD_TOTAL = Object.values(SOAK_HOLD_PARTS)
  .reduce((sum, part) => sum + part, 0)

const soakHold = (part) =>
  Math.round(SOAK_HOLDS_S * SOAK_HOLD_PARTS[part] / SOAK_HOLD_TOTAL)
const SOAK_MORNING = soakHold('morning')
const SOAK_LUNCH = soakHold('lunch')
const SOAK_AFTERNOON = SOAK_HOLDS_S - SOAK_MORNING - SOAK_LUNCH

const SMOKE_READER_MAX_DURATION = '2m'

/** A second switch proves the session outlasts an iteration. */
const SMOKE_SWITCHES = 2

/** Requests smoke must make, so a skipped branch can't pass with no samples. */
const SMOKE_MUST_REQUEST = Object.fromEntries([
  'name:hub_search,term_kind:title',
  'name:hub_search,term_kind:heading',
  'name:hub_search,term_kind:noResult',
  'name:guide_search',
  'name:hub_recently_opened',
  'name:guide_page_with_search,guide_open:section',
  'name:guide_page_with_search,guide_open:with_search'
].map((filter) => [`http_reqs{${filter}}`, ['count>0']]))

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
    preAllocatedVUs: vusFor(peak, iterationS),
    tags: LOAD_TAGS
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
 * Soak: a working day's traffic shape in a shortened observation window.
 * Mostly switching by the level's active users, a light trickle of later
 * sign-ins, and the lunchtime bump on both. The docs call this a soak test,
 * but the default 30 min doesn't compress session expiry or slow build-ups
 * of memory, connections or queues: a pass isn't evidence of endurance
 * across a working day. SOAK_DURATION_S runs it for longer.
 *
 * @param {number} levelUsers - The level's expected users.
 * @param {number} [activeShare] - Share of them reading guides at a time.
 * @returns {object} k6 options.
 */
function soak (levelUsers, activeShare = SOAK_ACTIVE_SHARE) {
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
    scenarios: readerScenarios(
      day(daytimeArrivalsPerHour(levelUsers)),
      day(switchesPerHour(levelUsers * activeShare))
    ),
    thresholds: thresholds({ abortOnFail: true })
  }
}

/**
 * A scenario for one virtual user, running a set number of iterations.
 *
 * @param {string} exec - Journey function exported from main.js.
 * @param {string} maxDuration - The longest it may take.
 * @param {number} [iterations] - How many, one after another.
 * @returns {object} The scenario.
 */
function oneUser (exec, maxDuration, iterations = 1) {
  return {
    executor: 'per-vu-iterations',
    exec,
    vus: 1,
    iterations,
    maxDuration,
    tags: LOAD_TAGS
  }
}

/**
 * Upload: UPLOAD_COUNT uploads, one after another. One by default, as the UI
 * can't delete what an upload leaves behind.
 *
 * @returns {object} k6 options.
 */
function upload () {
  return {
    scenarios: {
      [UPLOAD_SCENARIO]: oneUser(
        'uploadGuide', `${UPLOAD_COUNT * UPLOAD_MAX_S}s`, UPLOAD_COUNT
      )
    },
    thresholds: uploadThresholds()
  }
}

/**
 * One pass through each reader journey on one VU, and two guide switches,
 * to prove the scripts, checks, sessions and report work.
 *
 * @returns {object} k6 options.
 */
function smoke () {
  return {
    scenarios: {
      morning_arrival: oneUser('morningArrival', SMOKE_READER_MAX_DURATION),
      switcher: oneUser('switcher', SMOKE_READER_MAX_DURATION, SMOKE_SWITCHES),
      single_guide: oneUser('singleGuide', SMOKE_READER_MAX_DURATION)
    },
    thresholds: {
      ...thresholds(),
      [scoped('checks', LOAD_TAGS)]: ['rate==1.0'],
      [scoped('http_req_failed', LOAD_TAGS)]: ['rate==0'],
      [scoped('sign_in_again', LOAD_TAGS)]: ['count==0'],
      ...SMOKE_MUST_REQUEST
    }
  }
}

const PROFILES = {
  smoke,
  spike_launch: () => spike(LAUNCH_USERS),
  soak_launch: () => soak(LAUNCH_USERS),
  uat: () => soak(UAT_USERS, UAT_ACTIVE_SHARE),
  upload
}

/**
 * k6 options for the named profile.
 *
 * @param {string} name - Profile name in lower case, from PROFILE.
 * @returns {object} k6 options with scenarios and thresholds.
 * @throws {Error} If the profile is unknown.
 */
function profileOptions (name) {
  if (PROFILES[name]) {
    const profile = PROFILES[name]()

    return {
      ...COMMON_OPTIONS,
      ...profile,
      thresholds: {
        ...profile.thresholds,
        ...loadFigures(Object.keys(profile.scenarios))
      }
    }
  }

  const known = Object.keys(PROFILES).join(', ')
  throw new Error(`Unknown profile '${name}'. Expected one of: ${known}`)
}

export { profileOptions }
